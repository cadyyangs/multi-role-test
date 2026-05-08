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

function resolveTimeoutMs() {
    const seconds =
        Number(process.env.HERMES_INVOKE_TIMEOUT_SEC) ||
        Number(process.env.OPENCLAW_AGENT_TIMEOUT_SEC) ||
        Number(process.env.GUANGDADA_HERMES_TIMEOUT_SEC) ||
        600;
    return Math.max(seconds, 1) * 1000;
}

function resolveOutputPath(parsed) {
    if (!parsed.output) {
        return null;
    }
    if (/[/\\]$/.test(parsed.output) || parsed.output.endsWith('/')) {
        throw new Error(`Hermes role 适配器要求 --output 指向文件，当前像目录：${parsed.output}`);
    }
    return path.isAbsolute(parsed.output)
        ? parsed.output
        : path.resolve(process.cwd(), parsed.output);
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

function buildRolePrompt(parsed, extraArgv) {
    const cwd = process.cwd();
    const absIn = parsed.input ? path.resolve(cwd, parsed.input) : '';
    const absOut = parsed.output ? path.resolve(cwd, parsed.output) : '';
    const inputContent = readInputFile(parsed.input);

    return [
        `你正在执行 multi-role-test 管线角色：${parsed.role}`,
        `当前工作目录 cwd：${cwd}`,
        absIn ? `输入文件路径：${absIn}` : '',
        absOut ? `输出文件路径：${absOut}` : '',
        `命令行参数：${[parsed.role, ...extraArgv].join(' ')}`,
        '',
        '请严格按该角色职责处理输入内容。',
        '最终回复必须是要写入 --output 的完整文件内容；不要输出解释、寒暄或 Markdown 包裹。',
        '本脚本会负责把你的最终回复写入 --output 文件。',
        inputContent ? `\n以下是输入文件内容：\n${inputContent}` : '',
    ]
        .filter(Boolean)
        .join('\n');
}

function runHermes(prompt) {
    const hermesCmd = String(process.env.GUANGDADA_HERMES_CMD || 'hermes').trim();
    const model = String(process.env.GUANGDADA_HERMES_MODEL || '').trim();
    const source = String(process.env.HERMES_INVOKE_SOURCE || 'multi-role-test').trim();
    const args = ['chat', '-q', prompt, '-Q', '--source', source];
    if (model) {
        args.push('--model', model);
    }

    return spawnSync(hermesCmd, args, {
        encoding: 'utf8',
        timeout: resolveTimeoutMs(),
        maxBuffer: 8 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: process.env,
        shell: false,
    });
}

function validateOutputFile(absOut) {
    if (!fs.existsSync(absOut)) {
        throw new Error(`期望输出文件不存在：${absOut}`);
    }
    const st = fs.statSync(absOut);
    if (!st.isFile()) {
        throw new Error(`期望输出路径不是文件：${absOut}`);
    }
    if (st.size === 0) {
        throw new Error(`输出文件为空：${absOut}`);
    }
}

function main() {
    const parsed = parseRoleArgs(roleName, extra);
    const absOut = resolveOutputPath(parsed);
    const prompt = buildRolePrompt(parsed, extra);
    const result = runHermes(prompt);

    const stderr = compactHermesStderr(result.stderr);
    if (stderr) {
        process.stderr.write(`${stderr}\n`);
    }

    if (result.error) {
        throw result.error;
    }
    if ((result.status ?? 0) !== 0) {
        throw new Error(`Hermes role 调用失败，exitCode=${result.status}`);
    }

    const text = compactHermesOutput(result.stdout || '', '');
    if (!text) {
        throw new Error('Hermes 未返回可写入 --output 的内容');
    }

    if (absOut) {
        fs.mkdirSync(path.dirname(absOut), { recursive: true });
        fs.writeFileSync(absOut, `${text.trim()}\n`, 'utf8');
        validateOutputFile(absOut);
        console.error(`[hermes-invoke-role] 已写入 ${absOut}`);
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
