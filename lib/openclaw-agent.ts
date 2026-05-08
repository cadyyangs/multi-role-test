/** 纯 Node 脚本请使用 lib/openclaw-invoke-cli.js（逻辑需与此文件保持一致） */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { invokeHermesAgent } from '@/lib/hermes-agent';
import { getOpenClawChildEnv, getOpenClawShellPreamble } from '@/lib/openclaw-child-env';
import {
    invokeOpenClawRemoteHttp,
    isOpenClawRemoteConfigured,
    type OpenClawRemoteAuth,
} from '@/lib/openclaw-remote-http';

const execFileAsync = promisify(execFile);
const DEFAULT_OPENCLAW_CMD = 'npx openclaw agent --local';
const DEFAULT_AGENT_ID = 'main';
const DEFAULT_TIMEOUT_SEC = 180;

function isOpenClawLocalCliDisabled(): boolean {
    return String(process.env.GUANGDADA_OPENCLAW_DISABLE_LOCAL_CLI || '').trim() === '1';
}

function getDeepAgentProvider(): 'hermes' | 'openclaw' {
    const explicit = String(process.env.GUANGDADA_DEEP_AGENT_PROVIDER || '')
        .trim()
        .toLowerCase();
    if (explicit === 'openclaw') {
        return 'openclaw';
    }
    return 'hermes';
}

function shouldFallbackToOpenClaw(): boolean {
    return String(process.env.GUANGDADA_HERMES_FALLBACK_OPENCLAW || '1').trim() !== '0';
}

export type OpenClawAgentResult = {
    agentId: string;
    text: string;
    rawOutput: string;
    durationMs: number;
    commandPreview: string;
};

function shellQuote(value: string) {
    return `'${value.replace(/'/g, `'\\''`)}'`;
}

function stripAnsi(text: string) {
    return text.replace(/\u001b\[[0-9;]*m/g, '');
}

function decodeJsonStringLiteral(value: string) {
    try {
        return JSON.parse(`"${value}"`) as string;
    } catch {
        return '';
    }
}

function parseAgentJsonText(text: string) {
    const trimmed = stripAnsi(text).trim();
    if (!trimmed) {
        return '';
    }

    const visibleMatch = trimmed.match(
        /"finalAssistantVisibleText"\s*:\s*"((?:\\.|[^"])*)"/,
    );
    if (visibleMatch?.[1]) {
        const decoded = decodeJsonStringLiteral(visibleMatch[1]).trim();
        if (decoded) {
            return decoded;
        }
    }

    const payloadMatch = trimmed.match(
        /"payloads"\s*:\s*\[\s*\{\s*"text"\s*:\s*"((?:\\.|[^"])*)"/,
    );
    if (payloadMatch?.[1]) {
        const decoded = decodeJsonStringLiteral(payloadMatch[1]).trim();
        if (decoded) {
            return decoded;
        }
    }

    const candidates = [
        trimmed,
        ...trimmed
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter((line) => line.startsWith('{') && line.endsWith('}')),
    ];

    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
        candidates.unshift(trimmed.slice(firstBrace, lastBrace + 1));
    }

    for (const candidate of candidates) {
        try {
            const parsed = JSON.parse(candidate) as {
                text?: string;
                finalAssistantVisibleText?: string;
                finalAssistantRawText?: string;
                payloads?: Array<{ text?: string }>;
            };
            if (
                typeof parsed.finalAssistantVisibleText === 'string' &&
                parsed.finalAssistantVisibleText.trim()
            ) {
                return parsed.finalAssistantVisibleText.trim();
            }
            if (
                typeof parsed.finalAssistantRawText === 'string' &&
                parsed.finalAssistantRawText.trim()
            ) {
                return parsed.finalAssistantRawText.trim();
            }
            if (typeof parsed.text === 'string' && parsed.text.trim()) {
                return parsed.text.trim();
            }
            if (Array.isArray(parsed.payloads)) {
                const payloadText = parsed.payloads
                    .map((item) => (typeof item?.text === 'string' ? item.text.trim() : ''))
                    .filter(Boolean)
                    .join('\n\n')
                    .trim();
                if (payloadText) {
                    return payloadText;
                }
            }
        } catch {
            // ignore invalid json candidates
        }
    }

    return '';
}

function compactOutput(text: string) {
    return stripAnsi(text)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .map((line) => line.trimEnd())
        .join('\n')
        .trim();
}

export async function invokeOpenClawAgent(input: {
    message: string;
    cwd?: string;
    timeoutSec?: number;
    agentId?: string;
    /** 覆盖进程级 GUANGDADA_OPENCLAW_REMOTE_*（如钉钉转发 Cookie 到 Next） */
    remoteAuth?: OpenClawRemoteAuth;
}) {
    if (getDeepAgentProvider() === 'hermes') {
        try {
            return (await invokeHermesAgent(input)) satisfies OpenClawAgentResult;
        } catch (error) {
            if (!shouldFallbackToOpenClaw()) {
                throw error;
            }
            console.warn(
                '[deep-agent] Hermes 调用失败，回退 OpenClaw:',
                error instanceof Error ? error.message : String(error),
            );
        }
    }

    const agentId =
        input.agentId?.trim() ||
        String(process.env.GUANGDADA_OPENCLAW_AGENT_ID || '').trim() ||
        DEFAULT_AGENT_ID;
    const timeoutSec =
        input.timeoutSec && input.timeoutSec > 0
            ? input.timeoutSec
            : Number(process.env.GUANGDADA_OPENCLAW_TIMEOUT_SEC) > 0
              ? Number(process.env.GUANGDADA_OPENCLAW_TIMEOUT_SEC)
              : DEFAULT_TIMEOUT_SEC;

    if (isOpenClawRemoteConfigured()) {
        return (await invokeOpenClawRemoteHttp({
            message: input.message,
            timeoutSec,
            agentId,
            remoteAuth: input.remoteAuth,
        })) satisfies OpenClawAgentResult;
    }

    if (isOpenClawLocalCliDisabled()) {
        throw new Error(
            '已设置 GUANGDADA_OPENCLAW_DISABLE_LOCAL_CLI=1，但未配置远程 OpenClaw。请设置 GUANGDADA_OPENCLAW_REMOTE_CHAT_URL 或 GUANGDADA_OPENCLAW_REMOTE_URL。',
        );
    }

    const baseCommand =
        String(process.env.GUANGDADA_OPENCLAW_CMD || '').trim() || DEFAULT_OPENCLAW_CMD;
    const cwd =
        input.cwd?.trim() ||
        String(process.env.GUANGDADA_OPENCLAW_WORKDIR || '').trim() ||
        process.cwd();

    const agentCommand = [
        baseCommand,
        '--agent',
        shellQuote(agentId),
        '--message',
        shellQuote(input.message),
        '--timeout',
        shellQuote(String(timeoutSec)),
        '--json',
    ].join(' ');
    const command = `${getOpenClawShellPreamble()}${agentCommand}`;

    const commandPreview = `${baseCommand} --agent ${agentId} --message <omitted> --timeout ${timeoutSec} --json`;
    const startedAt = Date.now();

    try {
        const { stdout = '', stderr = '' } = await execFileAsync(
            '/bin/zsh',
            ['-lc', command],
            {
                cwd,
                encoding: 'utf8',
                timeout: (timeoutSec + 15) * 1000,
                maxBuffer: 8 * 1024 * 1024,
                env: getOpenClawChildEnv(),
            },
        );

        const durationMs = Date.now() - startedAt;
        const normalizedStdout = compactOutput(stdout);
        const normalizedStderr = compactOutput(stderr);
        const parsedStdout = parseAgentJsonText(normalizedStdout);
        const parsedStderr = parseAgentJsonText(normalizedStderr);
        const text =
            parsedStdout ||
            parsedStderr ||
            normalizedStdout ||
            normalizedStderr;

        if (!text) {
            throw new Error('OpenClaw 返回为空，请检查本机 agent 配置或 CLI 输出。');
        }

        return {
            agentId,
            text,
            rawOutput: [normalizedStdout, normalizedStderr].filter(Boolean).join('\n\n'),
            durationMs,
            commandPreview,
        } satisfies OpenClawAgentResult;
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
        throw new Error(details || 'OpenClaw 调用失败');
    }
}
