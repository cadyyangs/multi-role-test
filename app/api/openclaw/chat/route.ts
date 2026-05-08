import { NextResponse } from 'next/server';
import { probeHermesCli } from '@/lib/hermes-agent';
import { invokeOpenClawAgent } from '@/lib/openclaw-agent';
import { probeOpenClawCli } from '@/lib/openclaw-cli-probe';
import {
    getOpenClawRemoteChatUrl,
    isOpenClawRemoteConfigured,
    type OpenClawRemoteAuth,
} from '@/lib/openclaw-remote-http';

/** 未设置显式 0/1 时：development 默认信任钉钉转发的鉴权头；production 默认不信任（须在 Next 侧设 GUANGDADA_OPENCLAW_TRUST_FORWARDED_AUTH=1） */
function shouldTrustForwardedOpenClawAuth(): boolean {
    const v = String(process.env.GUANGDADA_OPENCLAW_TRUST_FORWARDED_AUTH || '')
        .trim()
        .toLowerCase();
    if (v === '0' || v === 'false' || v === 'no') {
        return false;
    }
    if (v === '1' || v === 'true' || v === 'yes') {
        return true;
    }
    return process.env.NODE_ENV === 'development';
}

let warnedIgnoredForwardedCookieInProduction = false;

function parseForwardedRemoteAuth(request: Request): OpenClawRemoteAuth | undefined {
    const trust = shouldTrustForwardedOpenClawAuth();
    const hasForwardedCookie = Boolean(
        request.headers.get('x-guangdada-remote-cookie')?.trim(),
    );

    if (
        !trust &&
        hasForwardedCookie &&
        process.env.NODE_ENV === 'production' &&
        !warnedIgnoredForwardedCookieInProduction
    ) {
        warnedIgnoredForwardedCookieInProduction = true;
        console.warn(
            '[openclaw/chat] 生产环境收到 X-Guangdada-Remote-Cookie，但未启用 GUANGDADA_OPENCLAW_TRUST_FORWARDED_AUTH=1，已忽略该头；远程将仅用进程环境变量中的 GUANGDADA_OPENCLAW_REMOTE_COOKIE。若钉钉 Stream 与 Next 分进程部署，请在 Next 的环境变量中设置 GUANGDADA_OPENCLAW_TRUST_FORWARDED_AUTH=1 并重启。',
        );
    }

    if (!trust) {
        return undefined;
    }
    const cookie = request.headers.get('x-guangdada-remote-cookie');
    const bearer =
        request.headers.get('x-guangdada-remote-bearer') ||
        request.headers.get('x-guangdada-remote-authorization');
    const out: OpenClawRemoteAuth = {};
    if (cookie != null && String(cookie).trim()) {
        out.cookie = String(cookie).trim();
    }
    if (bearer != null && String(bearer).trim()) {
        out.bearer = String(bearer).trim();
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/** GET：本机 OpenClaw CLI 探测 + 接口说明（不调用模型，不消耗 token） */
export async function GET() {
    try {
        const [hermesCli, cli] = await Promise.all([probeHermesCli(), probeOpenClawCli()]);
        const cmd =
            String(process.env.GUANGDADA_OPENCLAW_CMD || '').trim() || 'npx openclaw agent --local';
        const hermesCmd = String(process.env.GUANGDADA_HERMES_CMD || '').trim() || 'hermes';
        const deepAgentProvider = String(process.env.GUANGDADA_DEEP_AGENT_PROVIDER || 'hermes')
            .trim()
            .toLowerCase();

        return NextResponse.json({
            success: true,
            data: {
                deepAgentProvider,
                hermesCli,
                openclawCli: cli,
                openclawRemote: {
                    configured: isOpenClawRemoteConfigured(),
                    chatUrl: getOpenClawRemoteChatUrl(),
                    /** 为 true 时 POST 才会使用 X-Guangdada-Remote-Cookie / Bearer（钉钉 Stream 转发） */
                    trustForwardedAuth: shouldTrustForwardedOpenClawAuth(),
                    nodeEnv: process.env.NODE_ENV || '(unset)',
                },
                nodeVersion: process.version,
                guangdadaNodeBinDir: Boolean(
                    String(process.env.GUANGDADA_NODE_BIN_DIR || '').trim(),
                ),
                invokeCommandPreview: isOpenClawRemoteConfigured()
                    ? `POST ${getOpenClawRemoteChatUrl()}`
                    : deepAgentProvider === 'openclaw'
                      ? `${cmd} --agent <id> --message <text> --timeout <sec> --json`
                      : `${hermesCmd} chat -q <text> -Q --source quality-hub`,
                postBody: {
                    message: 'string（必填）',
                    timeoutSec: 'number（可选，默认与 GUANGDADA_HERMES_* / GUANGDADA_OPENCLAW_* 一致）',
                },
                envHints: [
                    'GUANGDADA_DEEP_AGENT_PROVIDER：默认 hermes；设为 openclaw 可回到旧链路',
                    'GUANGDADA_HERMES_CMD：默认 hermes',
                    'GUANGDADA_HERMES_MODEL：可选，覆盖 Hermes 默认模型',
                    'GUANGDADA_HERMES_TIMEOUT_SEC：Hermes 调用超时秒数',
                    'GUANGDADA_HERMES_WORKDIR：Hermes 工作目录；未设时复用 GUANGDADA_OPENCLAW_WORKDIR 或当前目录',
                    'GUANGDADA_HERMES_FALLBACK_OPENCLAW：默认 1，Hermes 失败时回退 OpenClaw；设为 0 可关闭',
                    'GUANGDADA_OPENCLAW_REMOTE_CHAT_URL：整段 POST 地址（可含 ?session=），优先级高于 REMOTE_URL+PATH',
                    'GUANGDADA_OPENCLAW_REMOTE_URL：内网根地址；与 REMOTE_PATH、REMOTE_QUERY 拼接',
                    'GUANGDADA_OPENCLAW_REMOTE_PATH：默认 /api/openclaw/chat',
                    'GUANGDADA_OPENCLAW_REMOTE_QUERY：追加到 URL 的查询串（如 session=main）',
                    'GUANGDADA_OPENCLAW_REMOTE_COOKIE：飞牛/OpenClaw 监控页未登录会 401，可从浏览器 DevTools 复制 Cookie',
                    'GUANGDADA_OPENCLAW_REMOTE_BEARER：可选 Bearer',
                    'GUANGDADA_OPENCLAW_TRUST_FORWARDED_AUTH：生产（NODE_ENV=production）须在 Next 进程设 1，才会采纳钉钉 Stream 发来的 X-Guangdada-Remote-*；未设时仅 development 默认采纳；设为 0 强制不采纳',
                    'GUANGDADA_OPENCLAW_WS_401_FALLBACK_HTTP：设为 0 可禁用 Gateway WebSocket 401 后自动改走 HTTP POST',
                    'GUANGDADA_OPENCLAW_REMOTE_BODY_MODE：quality-hub（默认）| message | openai-compat',
                    'GUANGDADA_OPENCLAW_DISABLE_LOCAL_CLI=1：仅允许远程；未配远程 URL 时直接报错，不执行本机 npx openclaw',
                    '钉钉：若配 GUANGDADA_OPENCLAW_REMOTE_CHAT_URL，仍 POST 本机 /api/openclaw/chat（由 Next 转发），勿把飞牛根地址误设为 REMOTE_URL',
                    'GUANGDADA_OPENCLAW_CMD：未配置远程且未禁本机 CLI 时，覆盖默认 npx openclaw agent --local',
                    'GUANGDADA_OPENCLAW_AGENT_ID：默认 main',
                    'GUANGDADA_OPENCLAW_WORKDIR：agent 工作目录',
                    'GUANGDADA_NODE_BIN_DIR：Node 22+ 的 bin（父进程为 Node 18 时 OpenClaw 子进程必需）',
                ],
            },
        });
    } catch (error) {
        console.error('openclaw chat GET error', error);
        return NextResponse.json(
            { success: false, error: String(error) },
            { status: 500 },
        );
    }
}

export async function POST(request: Request) {
    try {
        const body = (await request.json()) as {
            message?: string;
            timeoutSec?: number;
        };

        if (!body.message || typeof body.message !== 'string') {
            return NextResponse.json(
                { success: false, error: '请提供 message 字段' },
                { status: 400 },
            );
        }

        const forwardedAuth = parseForwardedRemoteAuth(request);

        const result = await invokeOpenClawAgent({
            message: body.message,
            timeoutSec: body.timeoutSec ?? 120,
            remoteAuth: forwardedAuth,
        });

        return NextResponse.json({
            success: true,
            data: result,
        });
    } catch (error) {
        console.error('openclaw chat error', error);
        return NextResponse.json(
            { success: false, error: String(error) },
            { status: 500 },
        );
    }
}
