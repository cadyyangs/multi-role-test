#!/usr/bin/env node
/**
 * Hermes 多角色编排适配器
 * 模拟 multi-role-test 既有 `openclaw run <role> --input --output` 协议：
 * 读取角色名与输入/输出路径，调用本机 Hermes，并确保将角色产物写入 --output 文件。
 *
 * 用法：
 *   node scripts/hermes-invoke-role.js <roleName> --input <path> --output <path> [其它参数]
 *
 * 在 quality-hub 的 .env.local 中设置：
 *   OPENCLAW_RUN_CMD=node /绝对路径/quality-hub/scripts/hermes-invoke-role.js
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const argv = process.argv.slice(2);

if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
    console.log(`
用法: node hermes-invoke-role.js <roleName> [--input PATH] [--output PATH] ...

环境变量:
  GUANGDADA_HERMES_CMD=hermes          Hermes CLI 路径
  GUANGDADA_HERMES_MODEL=...           可选，指定 Hermes 模型
  HERMES_INVOKE_TIMEOUT_SEC=600        超时秒数；未设时读取 OPENCLAW_AGENT_TIMEOUT_SEC，默认 600
  HERMES_INVOKE_SOURCE=multi-role-test Hermes session source 标记

说明: 与 ~/.openclaw/workspace/multi-role-test/scripts/orchestrate.js 中 OPENCLAW_RUN_CMD 配合使用。
`);
    process.exit(argv.length === 0 ? 1 : 0);
}

const roleName = argv[0];
const extra = argv.slice(1);

function parseRoleArgs(role, rest) {
    const out = { role, input: null, output: null };
    for (let i = 0; i < rest.length; i++) {
        if (rest[i] === '--input' && rest[i + 1]) {
            out.input = rest[++i];
        } else if (rest[i] === '--output' && rest[i + 1]) {
            out.output = rest[++i];
        } else if (rest[i] === '--mode' && rest[i + 1]) {
            out.mode = rest[++i];
        } else if (rest[i] === '--rule' && rest[i + 1]) {
            out.rule = rest[++i];
        } else if (rest[i] === '--webhook' && rest[i + 1]) {
            out.webhook = rest[++i];
        }
    }
    return out;
}

function resolveTimeoutMs(parsed) {
    const isDirectoryOutput = parsed?.output && isDirectoryOutputHint(parsed.output);
    const defaultSeconds = isDirectoryOutput ? 60 : 120;
    const directorySeconds = isDirectoryOutput
        ? Number(process.env.HERMES_DIRECTORY_INVOKE_TIMEOUT_SEC)
        : 0;
    const seconds =
        Number(process.env.HERMES_INVOKE_TIMEOUT_SEC) ||
        directorySeconds ||
        Number(process.env.OPENCLAW_AGENT_TIMEOUT_SEC) ||
        Number(process.env.GUANGDADA_HERMES_TIMEOUT_SEC) ||
        defaultSeconds;
    return Math.max(seconds, 1) * 1000;
}

function isDirectoryOutputHint(output) {
    return Boolean(output && /[/\\]$/.test(output));
}

function resolveOutputTarget(parsed) {
    if (!parsed.output) {
        return null;
    }
    const abs = path.isAbsolute(parsed.output)
        ? parsed.output
        : path.resolve(process.cwd(), parsed.output);
    const existsAsDir = fs.existsSync(abs) && fs.statSync(abs).isDirectory();
    return {
        path: abs,
        kind: isDirectoryOutputHint(parsed.output) || existsAsDir ? 'directory' : 'file',
    };
}

function readInputFile(inputPath) {
    if (!inputPath) {
        return '';
    }
    const abs = path.isAbsolute(inputPath) ? inputPath : path.resolve(process.cwd(), inputPath);
    if (!fs.existsSync(abs)) {
        return `（输入文件不存在：${abs}）`;
    }
    const raw = fs.readFileSync(abs, 'utf8');
    if (raw.length > 120000) {
        return `${raw.slice(0, 120000)}\n\n（输入文件较大，以上为前 120000 字符；完整路径：${abs}）`;
    }
    return raw;
}

function stripWrappingFence(text) {
    const trimmed = String(text || '').trim();
    const matched = trimmed.match(/^```(?:[a-zA-Z0-9_-]+)?\s*([\s\S]*?)\s*```$/);
    return matched ? matched[1].trim() : trimmed;
}

function compactHermesOutput(stdout, stderr) {
    const text = [stdout, stderr]
        .filter(Boolean)
        .join('\n')
        .split(/\r?\n/)
        .filter((line) => !/^session[_\s-]*id:/i.test(line.trim()))
        .join('\n')
        .trim();
    return stripWrappingFence(text);
}

function compactHermesStderr(stderr) {
    return String(stderr || '')
        .split(/\r?\n/)
        .filter((line) => !/^session[_\s-]*id:/i.test(line.trim()))
        .join('\n')
        .trim();
}

function buildRolePrompt(parsed, extraArgv, outputTarget) {
    const cwd = process.cwd();
    const absIn = parsed.input ? path.resolve(cwd, parsed.input) : '';
    const absOut = outputTarget?.path || (parsed.output ? path.resolve(cwd, parsed.output) : '');
    const inputContent = readInputFile(parsed.input);
    const outputInstruction =
        outputTarget?.kind === 'directory'
            ? [
                `输出目录路径：${absOut}`,
                '最终回复必须是 JSON，不要 Markdown 包裹，格式如下：',
                '{"files":[{"path":"run-all-tests.sh","content":"#!/usr/bin/env bash\\nset -euo pipefail\\n..."},{"path":"generated.spec.ts","content":"..."}]}',
                'path 必须是相对输出目录的文件路径；如生成 shell 聚合脚本，必须包含 run-all-tests.sh 且可直接 bash 执行。',
            ].join('\n')
            : '最终回复必须是要写入 --output 的完整文件内容；不要输出解释、寒暄或 Markdown 包裹。';

    return [
        `你正在执行 multi-role-test 管线角色：${parsed.role}`,
        `当前工作目录 cwd：${cwd}`,
        absIn ? `输入文件路径：${absIn}` : '',
        absOut ? `输出文件路径：${absOut}` : '',
        `命令行参数：${[parsed.role, ...extraArgv].join(' ')}`,
        '',
        '请严格按该角色职责处理输入内容。',
        outputInstruction,
        '本脚本会负责把你的最终回复写入 --output 目标。',
        inputContent ? `\n以下是输入文件内容：\n${inputContent}` : '',
    ]
        .filter(Boolean)
        .join('\n');
}

function runHermes(prompt, parsed) {
    const hermesCmd = String(process.env.GUANGDADA_HERMES_CMD || 'hermes').trim();
    const model = String(process.env.GUANGDADA_HERMES_MODEL || '').trim();
    const source = String(process.env.HERMES_INVOKE_SOURCE || 'multi-role-test').trim();
    const args = ['chat', '-q', prompt, '-Q', '--source', source];
    if (model) {
        args.push('--model', model);
    }

    return spawnSync(hermesCmd, args, {
        encoding: 'utf8',
        timeout: resolveTimeoutMs(parsed),
        maxBuffer: 8 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: process.env,
        shell: false,
    });
}

function buildHermesFailureText(result, stderr) {
    const parts = [
        'Hermes 未能生成可执行自动化脚本。',
        result.error ? `error: ${result.error.message || String(result.error)}` : '',
        (result.status ?? 0) !== 0 ? `exitCode: ${result.status}` : '',
        stderr ? `stderr:\n${stderr}` : '',
    ].filter(Boolean);
    return parts.join('\n\n');
}

function canFallbackFileOutput(parsed) {
    return parsed.role === 'role-requirement-analyst';
}

function buildFallbackRequirementCases(parsed, result, stderr) {
    const input = readInputFile(parsed.input);
    const failure = buildHermesFailureText(result, stderr);
    const titleMatch = input.match(/##\s*任务名称\s*\n+([^\n]+)/);
    const platformMatch = input.match(/##\s*平台\s*\n+([^\n]+)/);
    const taskName = titleMatch?.[1]?.trim() || '未命名需求';
    const platform = platformMatch?.[1]?.trim() || '未指定平台';
    return [
        `# ${taskName} 测试用例（轻量兜底版）`,
        '',
        `- 平台：${platform}`,
        '- 生成方式：Hermes 需求分析超时/失败后的质量中台兜底',
        '',
        '## 兜底原因',
        '',
        '```text',
        failure,
        '```',
        '',
        '## 核心用例',
        '',
        '| 用例类型 | 优先级 | 模块 | 用例 ID | 场景/操作 | 预期结果 |',
        '|---------|--------|------|---------|-----------|----------|',
        '| 功能测试 | P0 | 批量修改 | FALLBACK-FUNC-001 | 批量修改商品标题/库存/价格等核心字段 | 系统完成提交并展示处理结果，成功数据与平台侧一致 |',
        '| 功能测试 | P0 | 批量修改 | FALLBACK-FUNC-002 | 多商品批量提交并查看任务进度 | 任务状态、成功数、失败数展示准确 |',
        '| 异常测试 | P0 | 批量修改 | FALLBACK-ERR-001 | 输入非法价格、库存或超长标题 | 前端/接口拦截并给出明确错误提示 |',
        '| 异常测试 | P0 | 权益/回滚 | FALLBACK-ERR-002 | 部分商品修改失败 | 成功项保留，失败项可重试；如涉及扣点需回退失败部分 |',
        '| 边界测试 | P1 | 批量边界 | FALLBACK-BOUND-001 | 单次选择 1 个商品与最大批量商品 | 最小/最大边界均按规则处理，不出现脏数据 |',
        '| 稳定性测试 | P1 | 幂等性 | FALLBACK-STAB-001 | 重复提交同一批修改任务 | 不重复执行或产生重复扣费，任务结果可追溯 |',
        '',
        '## 后续建议',
        '',
        '- 重新上传或解析需求图片，补齐字段级规则后再生成完整质量契约与自动化脚本。',
        '- 本兜底用例仅保证流程可沉淀失败原因，不替代正式测试设计。',
        '',
    ].join('\n');
}

function validateOutputTarget(outputTarget) {
    if (!outputTarget) {
        return;
    }
    if (!fs.existsSync(outputTarget.path)) {
        throw new Error(`期望输出路径不存在：${outputTarget.path}`);
    }
    const st = fs.statSync(outputTarget.path);
    if (outputTarget.kind === 'directory') {
        if (!st.isDirectory()) {
            throw new Error(`期望输出路径不是目录：${outputTarget.path}`);
        }
        if (!hasAnyFile(outputTarget.path)) {
            throw new Error(`输出目录为空：${outputTarget.path}`);
        }
        return;
    }
    if (!st.isFile()) {
        throw new Error(`期望输出路径不是文件：${outputTarget.path}`);
    }
    if (st.size === 0) {
        throw new Error(`输出文件为空：${outputTarget.path}`);
    }
}

function hasAnyFile(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
        const p = path.join(dir, entry.name);
        if (entry.isFile()) {
            return true;
        }
        if (entry.isDirectory() && hasAnyFile(p)) {
            return true;
        }
    }
    return false;
}

function stripJsonFence(text) {
    const stripped = stripWrappingFence(text);
    return stripped.replace(/^```json\s*/i, '').replace(/\s*```$/, '').trim();
}

function tryParseJson(text) {
    const stripped = stripJsonFence(text);
    const candidates = [stripped];
    const objStart = stripped.indexOf('{');
    const objEnd = stripped.lastIndexOf('}');
    if (objStart >= 0 && objEnd > objStart) {
        candidates.push(stripped.slice(objStart, objEnd + 1));
    }
    const arrayStart = stripped.indexOf('[');
    const arrayEnd = stripped.lastIndexOf(']');
    if (arrayStart >= 0 && arrayEnd > arrayStart) {
        candidates.push(stripped.slice(arrayStart, arrayEnd + 1));
    }
    for (const candidate of candidates) {
        try {
            return JSON.parse(candidate);
        } catch {
            /* try next */
        }
    }
    return null;
}

function parseStructuredFiles(text) {
    const parsed = tryParseJson(text);
    if (!parsed) {
        return [];
    }
    const files = Array.isArray(parsed) ? parsed : parsed.files;
    if (Array.isArray(files)) {
        return files
            .map((file) => ({
                path: String(file?.path || file?.name || '').trim(),
                content: typeof file?.content === 'string'
                    ? file.content
                    : typeof file?.body === 'string'
                        ? file.body
                        : '',
            }))
            .filter((file) => file.path && file.content);
    }
    if (parsed && typeof parsed === 'object') {
        return Object.entries(parsed)
            .filter(([, content]) => typeof content === 'string')
            .map(([filePath, content]) => ({ path: filePath, content }));
    }
    return [];
}

function sanitizeRelativeFilePath(filePath, fallbackName) {
    const clean = String(filePath || '')
        .replace(/\\/g, '/')
        .replace(/^\/+/, '')
        .split('/')
        .filter((part) => part && part !== '.' && part !== '..')
        .join('/');
    if (!clean || clean.endsWith('/')) {
        return fallbackName;
    }
    return clean;
}

function safeOutputPath(rootDir, filePath, fallbackName) {
    const root = path.resolve(rootDir);
    const rel = sanitizeRelativeFilePath(filePath, fallbackName);
    const abs = path.resolve(root, rel);
    if (abs === root || !abs.startsWith(`${root}${path.sep}`)) {
        return path.join(root, fallbackName);
    }
    return abs;
}

function looksLikePlaywrightSpec(text) {
    return /from ['"]@playwright\/test['"]/.test(text) || /\btest\s*\(/.test(text);
}

function looksLikeShellScript(text) {
    return /^#!\/.*\b(?:bash|sh|zsh)\b/m.test(text) || /\bset -euo pipefail\b/.test(text);
}

function makeHereDocMarker(text, base) {
    let marker = base;
    let i = 1;
    while (String(text || '').includes(marker)) {
        marker = `${base}_${i++}`;
    }
    return marker;
}

function fallbackDirectoryFiles(parsed, text) {
    const trimmed = String(text || '').trim();
    if (looksLikePlaywrightSpec(trimmed)) {
        return [{ path: 'generated.spec.ts', content: `${trimmed}\n` }];
    }
    if (looksLikeShellScript(trimmed)) {
        return [{ path: 'run-all-tests.sh', content: `${trimmed}\n` }];
    }

    const raw = trimmed || 'Hermes 未返回可执行测试脚本。';
    const runAll = [
        '#!/usr/bin/env bash',
        'set -euo pipefail',
        'ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"',
        'PLAN_FILE="$ROOT_DIR/generated-test-plan.md"',
        'echo "Hermes 未返回结构化测试脚本，已保存原始生成内容："',
        'echo "$PLAN_FILE"',
        'if [ -f "$PLAN_FILE" ]; then',
        '  sed -n "1,160p" "$PLAN_FILE"',
        'fi',
        'echo "请重新生成自动化脚本或调整角色输出格式。" >&2',
        'exit 1',
        '',
    ].join('\n');
    return [
        { path: 'generated-test-plan.md', content: `${raw}\n` },
        { path: 'run-all-tests.sh', content: runAll },
    ];
}

function writeDirectoryOutput(outputDir, text, parsed) {
    fs.mkdirSync(outputDir, { recursive: true });
    const files = parseStructuredFiles(text);
    const finalFiles = files.length > 0 ? files : fallbackDirectoryFiles(parsed, text);
    for (const file of finalFiles) {
        const fallbackName = file.path.endsWith('.sh') ? 'run-all-tests.sh' : 'generated-output.md';
        const abs = safeOutputPath(outputDir, file.path, fallbackName);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, `${String(file.content).replace(/\s*$/, '')}\n`, 'utf8');
        if (abs.endsWith('.sh')) {
            fs.chmodSync(abs, 0o755);
        }
    }
    if (!finalFiles.some((file) => sanitizeRelativeFilePath(file.path, '').endsWith('run-all-tests.sh'))) {
        const markerText = String(text || '').slice(0, 12000);
        const marker = makeHereDocMarker(markerText, 'HERMES_GENERATED_SUMMARY');
        const runAll = [
            '#!/usr/bin/env bash',
            'set -euo pipefail',
            'echo "已生成测试文件，但未生成 tests/run-all-tests.sh；如无 Playwright spec，编排器将无法执行。"',
            'echo "生成内容摘要："',
            `cat <<'${marker}'`,
            markerText,
            marker,
            'exit 1',
            '',
        ].join('\n');
        const runAllPath = path.join(outputDir, 'run-all-tests.sh');
        fs.writeFileSync(runAllPath, runAll, 'utf8');
        fs.chmodSync(runAllPath, 0o755);
    }
}

function main() {
    const parsed = parseRoleArgs(roleName, extra);
    const outputTarget = resolveOutputTarget(parsed);
    const prompt = buildRolePrompt(parsed, extra, outputTarget);
    const result = runHermes(prompt, parsed);

    const stderr = compactHermesStderr(result.stderr);
    if (stderr) {
        process.stderr.write(`${stderr}\n`);
    }

    if (result.error || (result.status ?? 0) !== 0) {
        const failureText = buildHermesFailureText(result, stderr);
        if (outputTarget?.kind === 'directory') {
            writeDirectoryOutput(outputTarget.path, failureText, parsed);
            validateOutputTarget(outputTarget);
            console.error(`[hermes-invoke-role] ${failureText}`);
            process.stdout.write(`${JSON.stringify({
                payloads: [{ text: failureText }],
                finalAssistantVisibleText: failureText,
            })}\n`);
            return;
        }
        if (outputTarget?.kind === 'file' && canFallbackFileOutput(parsed)) {
            const fallbackText = buildFallbackRequirementCases(parsed, result, stderr);
            fs.mkdirSync(path.dirname(outputTarget.path), { recursive: true });
            fs.writeFileSync(outputTarget.path, `${fallbackText.trim()}\n`, 'utf8');
            validateOutputTarget(outputTarget);
            console.error(`[hermes-invoke-role] 已写入需求分析兜底文件 ${outputTarget.path}`);
            process.stdout.write(`${JSON.stringify({
                payloads: [{ text: fallbackText }],
                finalAssistantVisibleText: fallbackText,
            })}\n`);
            return;
        }
        if (result.error) {
            throw result.error;
        }
        throw new Error(`Hermes role 调用失败，exitCode=${result.status}`);
    }

    const text = compactHermesOutput(result.stdout || '', '');
    if (!text) {
        if (outputTarget?.kind === 'directory') {
            const failureText = 'Hermes 未返回可写入 --output 目录的内容。';
            writeDirectoryOutput(outputTarget.path, failureText, parsed);
            validateOutputTarget(outputTarget);
            console.error(`[hermes-invoke-role] ${failureText}`);
            process.stdout.write(`${JSON.stringify({
                payloads: [{ text: failureText }],
                finalAssistantVisibleText: failureText,
            })}\n`);
            return;
        }
        if (outputTarget?.kind === 'file' && canFallbackFileOutput(parsed)) {
            const fallbackText = buildFallbackRequirementCases(
                parsed,
                { error: new Error('Hermes 未返回可写入 --output 文件的内容') },
                stderr,
            );
            fs.mkdirSync(path.dirname(outputTarget.path), { recursive: true });
            fs.writeFileSync(outputTarget.path, `${fallbackText.trim()}\n`, 'utf8');
            validateOutputTarget(outputTarget);
            console.error(`[hermes-invoke-role] 已写入需求分析兜底文件 ${outputTarget.path}`);
            process.stdout.write(`${JSON.stringify({
                payloads: [{ text: fallbackText }],
                finalAssistantVisibleText: fallbackText,
            })}\n`);
            return;
        }
        throw new Error('Hermes 未返回可写入 --output 的内容');
    }

    if (outputTarget) {
        if (outputTarget.kind === 'directory') {
            writeDirectoryOutput(outputTarget.path, text, parsed);
            validateOutputTarget(outputTarget);
            console.error(`[hermes-invoke-role] 已写入目录 ${outputTarget.path}`);
        } else {
            fs.mkdirSync(path.dirname(outputTarget.path), { recursive: true });
            fs.writeFileSync(outputTarget.path, `${text.trim()}\n`, 'utf8');
            validateOutputTarget(outputTarget);
            console.error(`[hermes-invoke-role] 已写入 ${outputTarget.path}`);
        }
    }

    const synthetic = JSON.stringify({
        payloads: [{ text }],
        finalAssistantVisibleText: text,
    });
    process.stdout.write(`${synthetic}\n`);
}

try {
    main();
} catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
}
