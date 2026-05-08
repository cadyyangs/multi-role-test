/**
 * Hermes 本地 Agent 调用封装
 * 用于在保持现有 OpenClaw 外部接口不变的前提下，优先使用本机 Hermes 做深度分析。
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { getOpenClawChildEnv, getOpenClawShellPreamble } from '@/lib/openclaw-child-env';

const execFileAsync = promisify(execFile);
const DEFAULT_HERMES_CMD = 'hermes';
const DEFAULT_TIMEOUT_SEC = 180;

export type HermesAgentResult = {
    agentId: string;
    text: string;
    rawOutput: string;
    durationMs: number;
    commandPreview: string;
};

export type HermesCliProbe = {
    ok: boolean;
    versionLine: string | null;
    commandUsed: string;
    error?: string;
};

function shellQuote(value: string) {
    return `'${value.replace(/'/g, `'\\''`)}'`;
}

function stripAnsi(text: string) {
    return text.replace(/\u001b\[[0-9;]*m/g, '');
}

function compactOutput(text: string) {
    return stripAnsi(text)
        .split(/\r?\n/)
        .map((line) => line.trimEnd())
        .filter((line) => !/^session[_\s-]*id:/i.test(line.trim()))
        .join('\n')
        .trim();
}

function getHermesBaseCommand() {
    return String(process.env.GUANGDADA_HERMES_CMD || '').trim() || DEFAULT_HERMES_CMD;
}

function getHermesTimeoutSec(inputTimeoutSec?: number) {
    if (inputTimeoutSec && inputTimeoutSec > 0) {
        return inputTimeoutSec;
    }
    if (Number(process.env.GUANGDADA_HERMES_TIMEOUT_SEC) > 0) {
        return Number(process.env.GUANGDADA_HERMES_TIMEOUT_SEC);
    }
    if (Number(process.env.GUANGDADA_OPENCLAW_TIMEOUT_SEC) > 0) {
        return Number(process.env.GUANGDADA_OPENCLAW_TIMEOUT_SEC);
    }
    return DEFAULT_TIMEOUT_SEC;
}

async function runVersion(bin: string, args: string[]): Promise<string | null> {
    try {
        const { stdout = '', stderr = '' } = await execFileAsync(bin, args, {
            encoding: 'utf8',
            timeout: 25000,
            maxBuffer: 512 * 1024,
            env: getOpenClawChildEnv(),
        });
        const line = (stdout || stderr).trim().split(/\r?\n/)[0]?.trim();
        return line || null;
    } catch {
        return null;
    }
}

/**
 * 检测本机是否可执行 Hermes，不发起模型调用。
 */
export async function probeHermesCli(): Promise<HermesCliProbe> {
    const cmd = getHermesBaseCommand();
    const version = await runVersion(cmd, ['--version']);
    if (version) {
        return {
            ok: true,
            versionLine: version,
            commandUsed: `${cmd} --version`,
        };
    }

    return {
        ok: false,
        versionLine: null,
        commandUsed: `${cmd} --version`,
        error: '未检测到 Hermes：请确认 hermes 已安装且在 PATH 中，或设置 GUANGDADA_HERMES_CMD。',
    };
}

export async function invokeHermesAgent(input: {
    message: string;
    cwd?: string;
    timeoutSec?: number;
}) {
    const timeoutSec = getHermesTimeoutSec(input.timeoutSec);
    const baseCommand = getHermesBaseCommand();
    const model = String(process.env.GUANGDADA_HERMES_MODEL || '').trim();
    const cwd =
        input.cwd?.trim() ||
        String(process.env.GUANGDADA_HERMES_WORKDIR || '').trim() ||
        String(process.env.GUANGDADA_OPENCLAW_WORKDIR || '').trim() ||
        process.cwd();
    const source = String(process.env.GUANGDADA_HERMES_SOURCE || 'quality-hub').trim();

    const agentCommand = [
        baseCommand,
        'chat',
        '-q',
        shellQuote(input.message),
        '-Q',
        '--source',
        shellQuote(source),
        model ? `--model ${shellQuote(model)}` : '',
    ]
        .filter(Boolean)
        .join(' ');
    const command = `${getOpenClawShellPreamble()}${agentCommand}`;
    const commandPreview = `${baseCommand} chat -q <omitted> -Q --source ${source}${model ? ` --model ${model}` : ''}`;
    const startedAt = Date.now();

    try {
        const { stdout = '', stderr = '' } = await execFileAsync('/bin/zsh', ['-lc', command], {
            cwd,
            encoding: 'utf8',
            timeout: (timeoutSec + 15) * 1000,
            maxBuffer: 8 * 1024 * 1024,
            env: getOpenClawChildEnv(),
        });
        const durationMs = Date.now() - startedAt;
        const normalizedStdout = compactOutput(stdout);
        const normalizedStderr = compactOutput(stderr);
        const text = normalizedStdout || normalizedStderr;

        if (!text) {
            throw new Error('Hermes 返回为空，请检查本机 Hermes 配置或模型鉴权。');
        }

        return {
            agentId: 'hermes',
            text,
            rawOutput: [normalizedStdout, normalizedStderr].filter(Boolean).join('\n\n'),
            durationMs,
            commandPreview,
        } satisfies HermesAgentResult;
    } catch (error) {
        const details =
            error && typeof error === 'object'
                ? [
                      typeof (error as { message?: unknown }).message === 'string'
                          ? (error as { message: string }).message
                          : '',
                      compactOutput(
                          typeof (error as { stdout?: unknown }).stdout === 'string'
                              ? (error as { stdout: string }).stdout
                              : '',
                      ),
                      compactOutput(
                          typeof (error as { stderr?: unknown }).stderr === 'string'
                              ? (error as { stderr: string }).stderr
                              : '',
                      ),
                  ]
                      .filter(Boolean)
                      .join('\n')
                : String(error);
        throw new Error(details || 'Hermes 调用失败');
    }
}
