#!/usr/bin/env node

/**
 * multi-role-test 与 OpenClaw 2026+ 的兼容层：替代已移除的 `openclaw run <role> ...`
 *
 * 用法与旧 CLI 一致（由 orchestrate.js 中 openclawRun 拼出）：
 *   node scripts/openclaw-invoke-role.js <roleName> --input <path> --output <path> [其它参数]
 *
 * 策略：先尝试 `npx openclaw run`（旧版 CLI）；失败且疑似无 run 子命令时，再尝试
 * `npx openclaw agent --local`（需本机已配置模型与 Gateway/embedded，效果因环境而异）。
 *
 * 在 quality-hub 的 .env.local 中设置（示例）：
 *   OPENCLAW_RUN_CMD=node /绝对路径/quality-hub/scripts/openclaw-invoke-role.js
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const argv = process.argv.slice(2);

if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
    console.log(`
用法: node openclaw-invoke-role.js <roleName> [--input PATH] [--output PATH] ...

环境变量:
  OPENCLAW_INVOKE_SKIP_LEGACY=1     跳过「npx openclaw run」，直接使用 agent --local
  OPENCLAW_AGENT_TIMEOUT_SEC=600      agent 超时（秒），默认 600
  OPENCLAW_INVOKE_AGENT_ID=main       openclaw agent 使用的 agent id（默认 main，见 openclaw agents list）
  OPENCLAW_INVOKE_JSON_TO_OUTPUT=0    禁止把 agent --json 的正文落盘到 --output（默认会尝试）

说明: 与 ~/.openclaw/workspace/multi-role-test/scripts/orchestrate.js 中 OPENCLAW_RUN_CMD 配合使用。
文档: https://docs.openclaw.ai/cli/agent
`);
    process.exit(argv.length === 0 ? 1 : 0);
}

const roleName = argv[0];
const extra = argv.slice(1);

/**
 * 解析 role 后的 --input / --output 等（与 shell 传入 argv 一致，不含引号）
 */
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

/**
 * 校验 --output 是否已在 cwd 下生成（agent 常返回 0 但未写盘，导致阶段 2 找不到文件）
 */
function validateOutputWritten(parsed) {
    if (!parsed.output) {
        return { ok: true };
    }
    const cwd = process.cwd();
    const target = path.isAbsolute(parsed.output)
        ? parsed.output
        : path.resolve(cwd, parsed.output);
    const isDirHint = /[/\\]$/.test(parsed.output) || parsed.output.endsWith('/');
    if (isDirHint) {
        if (!fs.existsSync(target)) {
            return {
                ok: false,
                msg: `期望输出目录不存在：${target}（cwd=${cwd}）`,
            };
        }
        return { ok: true };
    }
    if (!fs.existsSync(target)) {
        return {
            ok: false,
            msg: `期望输出文件不存在：${target}（cwd=${cwd}）。openclaw agent 未写入磁盘时请改用能落盘的 OPENCLAW_RUN_CMD 或旧版含 openclaw run 的 CLI。`,
        };
    }
    const st = fs.statSync(target);
    if (st.isFile() && st.size === 0) {
        return { ok: false, msg: `输出文件为空：${target}` };
    }
    if (st.isFile() && st.size > 0) {
        const head = fs.readFileSync(target, 'utf8').slice(0, 400);
        if (/Request timed out before a response was generated/i.test(head)) {
            return {
                ok: false,
                msg:
                    `输出文件为 agent 超时占位内容：${target}。请增大 OPENCLAW_AGENT_TIMEOUT_SEC 或 OpenClaw 配置中的 agents.defaults.timeoutSeconds。`,
            };
        }
    }
    return { ok: true };
}

function runLegacyOpenclawRun() {
    const r = spawnSync(
        process.platform === 'win32' ? 'npx.cmd' : 'npx',
        ['openclaw', 'run', roleName, ...extra],
        {
            encoding: 'utf-8',
            stdio: ['ignore', 'pipe', 'pipe'],
            shell: false,
        },
    );
    return {
        status: r.status,
        stdout: r.stdout || '',
        stderr: r.stderr || '',
    };
}

function looksLikeNoRunCommand(stderr, stdout) {
    const t = `${stderr}\n${stdout}`;
    return /unknown command ['"]?run['"]?/i.test(t) || /Did you mean cron/i.test(t);
}

/**
 * 从 agent --json 的 stdout 中解析 JSON（可能混有其它行），取出 payloads 文本
 */
function extractTextFromAgentJsonStdout(stdoutStr) {
    const trimmed = stdoutStr.trim();
    if (!trimmed) {
        return '';
    }
    let jsonStr = trimmed;
    const lastBrace = trimmed.lastIndexOf('\n{');
    if (lastBrace >= 0) {
        jsonStr = trimmed.slice(lastBrace + 1);
    }
    const start = jsonStr.indexOf('{');
    if (start < 0) {
        return '';
    }
    jsonStr = jsonStr.slice(start);
    try {
        const obj = JSON.parse(jsonStr);
        if (obj && Array.isArray(obj.payloads)) {
            return obj.payloads
                .map((p) => (p && typeof p.text === 'string' ? p.text : ''))
                .filter(Boolean)
                .join('\n\n');
        }
    } catch {
        return '';
    }
    return '';
}

/**
 * 若 agent 未写盘但 JSON 里带有正文，则写入 --output（目录型输出不自动写）
 */
function tryPersistAgentJsonToOutputFile(parsed, agentStdout) {
    if (!parsed.output || /[/\\]$/.test(parsed.output) || parsed.output.endsWith('/')) {
        return false;
    }
    if (process.env.OPENCLAW_INVOKE_JSON_TO_OUTPUT === '0') {
        return false;
    }
    const cwd = process.cwd();
    const absOut = path.isAbsolute(parsed.output)
        ? parsed.output
        : path.resolve(cwd, parsed.output);
    if (fs.existsSync(absOut) && fs.statSync(absOut).size > 0) {
        return true;
    }
    const text = extractTextFromAgentJsonStdout(agentStdout);
    if (!text || !text.trim()) {
        return false;
    }
    fs.mkdirSync(path.dirname(absOut), { recursive: true });
    fs.writeFileSync(absOut, text.trim() + '\n', 'utf8');
    console.error(`[openclaw-invoke-role] 已将 agent 回复正文写入 ${absOut}\n`);
    return true;
}

function runAgentLocal(parsed) {
    const timeoutSec = String(
        Number(process.env.OPENCLAW_AGENT_TIMEOUT_SEC) > 0
            ? Number(process.env.OPENCLAW_AGENT_TIMEOUT_SEC)
            : 600,
    );
    const agentId = (process.env.OPENCLAW_INVOKE_AGENT_ID || 'main').trim() || 'main';
    const cwd = process.cwd();
    const absIn = parsed.input ? path.resolve(parsed.input) : '';
    const absOut = parsed.output ? path.resolve(cwd, parsed.output) : '';
    const message = [
        `【multi-role-test 编排】请扮演 OpenClaw 管线角色：${roleName}`,
        `工作目录 cwd（必须在此路径下写文件）：${cwd}`,
        absIn ? `必须读取输入文件：${absIn}` : '',
        absOut ? `必须将完整结果写入此路径（新建或覆盖）：${absOut}` : '',
        '仅回复文字不算完成；必须在上述路径产生实际文件内容。',
        `命令行参数：${[roleName, ...extra].join(' ')}`,
    ]
        .filter(Boolean)
        .join('\n');

    const r = spawnSync(
        process.platform === 'win32' ? 'npx.cmd' : 'npx',
        [
            'openclaw',
            'agent',
            '--local',
            '--agent',
            agentId,
            '--message',
            message,
            '--timeout',
            timeoutSec,
            '--json',
        ],
        {
            encoding: 'utf-8',
            stdio: ['pipe', 'pipe', 'pipe'],
            shell: false,
        },
    );
    if (r.stderr) {
        process.stderr.write(r.stderr);
    }
    if (r.stdout) {
        process.stdout.write(r.stdout);
        tryPersistAgentJsonToOutputFile(parsed, r.stdout);
    }
    return r.status ?? 1;
}

const parsedArgs = parseRoleArgs(roleName, extra);

let skipLegacy = process.env.OPENCLAW_INVOKE_SKIP_LEGACY === '1';

if (!skipLegacy) {
    const first = runLegacyOpenclawRun();
    if (first.status === 0) {
        process.stdout.write(first.stdout);
        const v = validateOutputWritten(parsedArgs);
        if (!v.ok) {
            console.error(`\n[openclaw-invoke-role] ${v.msg}\n`);
            process.exit(1);
        }
        process.exit(0);
    }
    process.stderr.write(first.stderr);
    process.stdout.write(first.stdout);

    if (!looksLikeNoRunCommand(first.stderr, first.stdout)) {
        process.exit(first.status === null ? 1 : first.status);
    }
    console.error('\n[openclaw-invoke-role] 检测到 CLI 无 openclaw run，改用 openclaw agent --local …\n');
}

const code = runAgentLocal(parsedArgs);
if (code !== 0) {
    process.exit(code || 1);
}
const vAfter = validateOutputWritten(parsedArgs);
if (!vAfter.ok) {
    console.error(`\n[openclaw-invoke-role] ${vAfter.msg}\n`);
    process.exit(1);
}
process.exit(0);
