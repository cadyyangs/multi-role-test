/**
 * CommonJS 版 OpenClaw 调用，供纯 Node 脚本（如 dingtalk-stream）require。
 * 逻辑与 lib/openclaw-agent.ts 保持一致；修改时请同步两处。
 */
const { execFile } = require('node:child_process');
const { createHash, createPrivateKey, generateKeyPairSync, randomUUID, sign } = require('node:crypto');
const { promisify } = require('node:util');
const { WebSocket } = require('ws');

const execFileAsync = promisify(execFile);
const DEFAULT_OPENCLAW_CMD = 'npx openclaw agent --local';
const DEFAULT_HERMES_CMD = 'hermes';

/** 与 lib/openclaw-child-env.ts 同步：OpenClaw 需 Node 22+ */
function getOpenClawChildEnv() {
    const extra = String(process.env.GUANGDADA_NODE_BIN_DIR || '').trim();
    if (!extra) {
        return process.env;
    }
    const sep = process.platform === 'win32' ? ';' : ':';
    return { ...process.env, PATH: `${extra}${sep}${String(process.env.PATH || '')}` };
}

function getOpenClawShellPreamble() {
    const extra = String(process.env.GUANGDADA_NODE_BIN_DIR || '').trim();
    if (!extra) {
        return '';
    }
    return `export PATH=${shellQuote(extra)}:$PATH && `;
}
const DEFAULT_AGENT_ID = 'main';
const DEFAULT_TIMEOUT_SEC = 180;
let cachedOpenClawWsDeviceIdentity = null;

function isOpenClawLocalCliDisabled() {
    return String(process.env.GUANGDADA_OPENCLAW_DISABLE_LOCAL_CLI || '').trim() === '1';
}

function getDeepAgentProvider() {
    const explicit = String(process.env.GUANGDADA_DEEP_AGENT_PROVIDER || '')
        .trim()
        .toLowerCase();
    return explicit === 'openclaw' ? 'openclaw' : 'hermes';
}

function shouldFallbackToOpenClaw() {
    return String(process.env.GUANGDADA_HERMES_FALLBACK_OPENCLAW || '1').trim() !== '0';
}

function encodeBase64Url(bytes) {
    return Buffer.from(bytes)
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
}

function decodeBase64Url(value) {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4 || 4)) % 4);
    return new Uint8Array(Buffer.from(padded, 'base64'));
}

function getOpenClawWsDeviceIdentity() {
    if (cachedOpenClawWsDeviceIdentity) {
        return cachedOpenClawWsDeviceIdentity;
    }
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const publicJwk = publicKey.export({ format: 'jwk' });
    const privateJwk = privateKey.export({ format: 'jwk' });
    if (!publicJwk.x || !privateJwk.d) {
        throw new Error('无法生成 OpenClaw WS device identity');
    }
    const deviceId = createHash('sha256')
        .update(Buffer.from(decodeBase64Url(publicJwk.x)))
        .digest('hex');
    cachedOpenClawWsDeviceIdentity = {
        deviceId,
        publicKey: publicJwk.x,
        privateJwk,
    };
    return cachedOpenClawWsDeviceIdentity;
}

function buildOpenClawWsDevicePayload(input) {
    const identity = getOpenClawWsDeviceIdentity();
    const message = [
        'v2',
        identity.deviceId,
        input.clientId,
        input.clientMode,
        input.role,
        input.scopes.join(','),
        String(input.signedAtMs),
        input.token ?? '',
        input.nonce,
    ].join('|');
    const key = createPrivateKey({ key: identity.privateJwk, format: 'jwk' });
    const signature = sign(null, Buffer.from(message, 'utf8'), key);
    return {
        id: identity.deviceId,
        publicKey: identity.publicKey,
        signature: encodeBase64Url(signature),
        signedAt: input.signedAtMs,
        nonce: input.nonce,
    };
}

function shellQuote(value) {
    return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function stripAnsi(text) {
    return String(text || '').replace(/\u001b\[[0-9;]*m/g, '');
}

function decodeJsonStringLiteral(value) {
    try {
        return JSON.parse(`"${value}"`);
    } catch {
        return '';
    }
}

function parseAgentJsonText(text) {
    const trimmed = stripAnsi(text).trim();
    if (!trimmed) {
        return '';
    }

    const visibleMatch = trimmed.match(
        /"finalAssistantVisibleText"\s*:\s*"((?:\\.|[^"])*)"/s,
    );
    if (visibleMatch?.[1]) {
        const decoded = decodeJsonStringLiteral(visibleMatch[1]).trim();
        if (decoded) {
            return decoded;
        }
    }

    const payloadMatch = trimmed.match(/"payloads"\s*:\s*\[\s*\{\s*"text"\s*:\s*"((?:\\.|[^"])*)"/s);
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
            const parsed = JSON.parse(candidate);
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

function compactOutput(text) {
    return stripAnsi(text)
        .split(/\r?\n/)
        .map((line) => line.trimEnd())
        .filter((line) => !/^session[_\s-]*id:/i.test(line.trim()))
        .join('\n')
        .trim();
}

function getHermesTimeoutSec(inputTimeoutSec) {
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

async function invokeHermesAgent(input) {
    const timeoutSec = getHermesTimeoutSec(input.timeoutSec);
    const baseCommand = String(process.env.GUANGDADA_HERMES_CMD || '').trim() || DEFAULT_HERMES_CMD;
    const model = String(process.env.GUANGDADA_HERMES_MODEL || '').trim();
    const cwd =
        (input.cwd && String(input.cwd).trim()) ||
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
            durationMs: Date.now() - startedAt,
            commandPreview,
        };
    } catch (error) {
        const details =
            error && typeof error === 'object'
                ? [
                      typeof error.message === 'string' ? error.message : '',
                      compactOutput(typeof error.stdout === 'string' ? error.stdout : ''),
                      compactOutput(typeof error.stderr === 'string' ? error.stderr : ''),
                  ]
                      .filter(Boolean)
                      .join('\n')
                : String(error);
        throw new Error(details || 'Hermes 调用失败');
    }
}

function getOpenClawRemoteChatUrl() {
    const full = String(process.env.GUANGDADA_OPENCLAW_REMOTE_CHAT_URL || '').trim();
    if (full) {
        return full;
    }
    const base = String(process.env.GUANGDADA_OPENCLAW_REMOTE_URL || '')
        .trim()
        .replace(/\/$/, '');
    if (!base) {
        return null;
    }
    const pathRaw = String(process.env.GUANGDADA_OPENCLAW_REMOTE_PATH || '/api/openclaw/chat').trim();
    const path = pathRaw.startsWith('/') ? pathRaw : `/${pathRaw}`;
    let url = `${base}${path}`;
    const query = String(process.env.GUANGDADA_OPENCLAW_REMOTE_QUERY || '').trim();
    if (query) {
        const q = query.replace(/^\?/, '');
        url = url.includes('?') ? `${url}&${q}` : `${url}?${q}`;
    }
    return url;
}

function getOpenClawRemoteTransport() {
    const explicit = String(process.env.GUANGDADA_OPENCLAW_REMOTE_TRANSPORT || '')
        .trim()
        .toLowerCase();
    if (explicit === 'http' || explicit === 'ws') {
        return explicit;
    }
    const url = getOpenClawRemoteChatUrl() || '';
    return url.includes('/app/trim-openclaw/') ? 'ws' : 'http';
}

function parseExtraHeadersJson() {
    const raw = String(process.env.GUANGDADA_OPENCLAW_REMOTE_EXTRA_HEADERS_JSON || '').trim();
    if (!raw) {
        return {};
    }
    try {
        const obj = JSON.parse(raw);
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
            return {};
        }
        const out = {};
        for (const [k, v] of Object.entries(obj)) {
            if (typeof v === 'string') {
                out[k] = v;
            }
        }
        return out;
    } catch {
        return {};
    }
}

function pickRemoteBearer(auth) {
    if (auth && Object.prototype.hasOwnProperty.call(auth, 'bearer')) {
        const v = auth.bearer;
        return typeof v === 'string' ? v.trim() : '';
    }
    return String(process.env.GUANGDADA_OPENCLAW_REMOTE_BEARER || '').trim();
}

function pickRemoteCookie(auth) {
    if (auth && Object.prototype.hasOwnProperty.call(auth, 'cookie')) {
        const v = auth.cookie;
        return typeof v === 'string' ? v.trim() : '';
    }
    return String(process.env.GUANGDADA_OPENCLAW_REMOTE_COOKIE || '').trim();
}

function buildRemoteHeaders(auth) {
    const headers = {
        'Content-Type': 'application/json',
        Accept:
            String(process.env.GUANGDADA_OPENCLAW_REMOTE_ACCEPT || 'application/json').trim() ||
            'application/json',
    };
    const token = pickRemoteBearer(auth);
    if (token) {
        headers.Authorization = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
    }
    const cookie = pickRemoteCookie(auth);
    if (cookie) {
        headers.Cookie = cookie;
    }
    Object.assign(headers, parseExtraHeadersJson());
    return headers;
}

function isOpenClawRemoteUnauthorizedError(error) {
    const msg = error instanceof Error ? error.message : String(error);
    return (
        /\b401\b/.test(msg) ||
        /Unauthorized/i.test(msg) ||
        /Gateway error:\s*401/i.test(msg) ||
        /Unexpected server response:\s*401/i.test(msg)
    );
}

function buildOpenClawRemoteBody(input) {
    const mode = String(process.env.GUANGDADA_OPENCLAW_REMOTE_BODY_MODE || 'quality-hub')
        .trim()
        .toLowerCase();
    if (mode === 'message' || mode === 'message-only') {
        return { message: input.message };
    }
    if (mode === 'openai' || mode === 'openai-compat') {
        return { messages: [{ role: 'user', content: input.message }] };
    }
    return { message: input.message, timeoutSec: input.timeoutSec };
}

function extractOpenClawMessageContentText(value) {
    if (typeof value === 'string' && value.trim()) {
        return value.trim();
    }
    if (!value || typeof value !== 'object') {
        return '';
    }
    const obj = value;
    if (typeof obj.text === 'string' && obj.text.trim()) {
        return obj.text.trim();
    }
    if (typeof obj.content === 'string' && obj.content.trim()) {
        return obj.content.trim();
    }
    if (Array.isArray(obj.content)) {
        const text = obj.content
            .map((item) => {
                if (!item || typeof item !== 'object') {
                    return '';
                }
                const part = item;
                if (part.type === 'text' && typeof part.text === 'string') {
                    return part.text.trim();
                }
                return '';
            })
            .filter(Boolean)
            .join('\n')
            .trim();
        if (text) {
            return text;
        }
    }
    return '';
}

function extractOpenClawRemoteReplyText(parsed) {
    if (!parsed || typeof parsed !== 'object') {
        return '';
    }
    const o = parsed;
    if (o.success === true && o.data && typeof o.data === 'object' && o.data !== null) {
        const d = o.data;
        if (typeof d.text === 'string' && d.text.trim()) {
            return d.text.trim();
        }
        if (typeof d.message === 'string' && d.message.trim()) {
            return d.message.trim();
        }
    }
    for (const key of ['text', 'message', 'reply', 'content', 'answer', 'output']) {
        const v = o[key];
        if (typeof v === 'string' && v.trim()) {
            return v.trim();
        }
        const nested = extractOpenClawMessageContentText(v);
        if (nested) {
            return nested;
        }
    }
    if (typeof o.data === 'string' && o.data.trim()) {
        return o.data.trim();
    }
    if (o.result && typeof o.result === 'object' && o.result !== null) {
        const r = o.result;
        if (typeof r.text === 'string' && r.text.trim()) {
            return r.text.trim();
        }
    }
    if (Array.isArray(o.choices) && o.choices.length > 0 && typeof o.choices[0] === 'object') {
        const c = o.choices[0];
        const m = c.message;
        if (m && typeof m.content === 'string' && m.content.trim()) {
            return m.content.trim();
        }
        if (typeof c.text === 'string' && c.text.trim()) {
            return c.text.trim();
        }
    }
    if (o.data && typeof o.data === 'object' && o.data !== null) {
        const d = o.data;
        for (const key of ['text', 'message', 'reply']) {
            const v = d[key];
            if (typeof v === 'string' && v.trim()) {
                return v.trim();
            }
        }
    }
    return '';
}

function looksLikeHtml(text) {
    const t = String(text || '')
        .slice(0, 200)
        .trim()
        .toLowerCase();
    return t.startsWith('<!doctype') || t.startsWith('<html');
}

function buildOpenClawRemoteErrorHint(url, status, rawText) {
    if (status === 401) {
        return '（飞牛/OpenClaw 监控页常需登录：请配置 GUANGDADA_OPENCLAW_REMOTE_COOKIE 或 GUANGDADA_OPENCLAW_REMOTE_BEARER）';
    }
    if (
        status === 404 &&
        String(url || '').includes('/app/trim-openclaw/') &&
        String(rawText || '')
            .trim()
            .toLowerCase()
            .startsWith('not found')
    ) {
        return '（当前地址更像飞牛 OpenClaw Control UI 路由，不一定提供兼容 HTTP POST 的聊天 API。浏览器侧通常走 Gateway WebSocket；请在 DevTools Network 中确认真实消息接口，或继续让钉钉/quality-hub 通过本机 /api/openclaw/chat 转发，并为远程配置可用的兼容 HTTP 接口）';
    }
    return '';
}

function deriveOpenClawRemoteWsUrl(httpUrl) {
    const explicit = String(process.env.GUANGDADA_OPENCLAW_REMOTE_WS_URL || '').trim();
    if (explicit) {
        return explicit;
    }
    try {
        const u = new URL(httpUrl);
        const parts = u.pathname.split('/').filter(Boolean);
        const chatIdx = parts.lastIndexOf('chat');
        if (chatIdx >= 0) {
            parts.splice(chatIdx);
        }
        u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
        u.pathname = `/${parts.join('/')}`;
        u.search = '';
        u.hash = '';
        return u.toString();
    } catch {
        return null;
    }
}

function getOpenClawRemoteOrigin(httpUrl) {
    try {
        return new URL(httpUrl).origin;
    } catch {
        return '';
    }
}

function getOpenClawRemoteSessionKey(defaultAgentId) {
    const explicit = String(process.env.GUANGDADA_OPENCLAW_REMOTE_SESSION_KEY || '').trim();
    if (explicit) {
        return explicit;
    }
    const url = getOpenClawRemoteChatUrl() || '';
    try {
        const u = new URL(url);
        const fromQuery = u.searchParams.get('session');
        if (fromQuery && fromQuery.trim()) {
            return fromQuery.trim();
        }
    } catch {
        // ignore
    }
    return defaultAgentId || 'main';
}

async function invokeOpenClawRemoteWs({ message, timeoutSec, agentId, remoteAuth }) {
    const httpUrl = getOpenClawRemoteChatUrl();
    if (!httpUrl) {
        throw new Error(
            '未配置远程 OpenClaw：请设置 GUANGDADA_OPENCLAW_REMOTE_CHAT_URL 或 GUANGDADA_OPENCLAW_REMOTE_URL',
        );
    }
    const wsUrl = deriveOpenClawRemoteWsUrl(httpUrl);
    if (!wsUrl) {
        throw new Error(`无法从远程地址推导 Gateway WebSocket：${httpUrl}`);
    }

    const startedAt = Date.now();
    const sessionKey = getOpenClawRemoteSessionKey(agentId);
    const headers = buildRemoteHeaders(remoteAuth);
    const origin = getOpenClawRemoteOrigin(httpUrl);
    let connectRequestId = randomUUID();
    const requestId = randomUUID();
    const idempotencyKey = randomUUID();

    return await new Promise((resolve, reject) => {
        const ws = new WebSocket(wsUrl, {
            headers,
            origin: origin || undefined,
            handshakeTimeout: Math.max((timeoutSec + 10) * 1000, 30000),
        });
        const rawFrames = [];
        let runId = '';
        let latestStream = '';
        let latestAssistantText = '';
        let acceptedSessionKeys = new Set([sessionKey]);
        let settled = false;

        const timeout = setTimeout(() => {
            finishError(new Error(`OpenClaw 远程 WS 超时：${wsUrl}`));
        }, (timeoutSec + 15) * 1000);

        function pushFrame(text) {
            rawFrames.push(text);
            if (rawFrames.join('\n').length > 80000) {
                rawFrames.splice(0, Math.max(1, rawFrames.length - 20));
            }
        }

        function cleanup() {
            clearTimeout(timeout);
            ws.removeAllListeners();
            try {
                if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
                    ws.close();
                }
            } catch {
                // ignore close error
            }
        }

        function finishSuccess(text) {
            if (settled) {
                return;
            }
            settled = true;
            cleanup();
            resolve({
                agentId,
                text,
                rawOutput: rawFrames.join('\n').slice(0, 80000),
                durationMs: Date.now() - startedAt,
                commandPreview: `WS ${wsUrl} -> chat.send`,
            });
        }

        function finishError(error) {
            if (settled) {
                return;
            }
            settled = true;
            cleanup();
            reject(error);
        }

        function sendConnect(nonce = '') {
            connectRequestId = randomUUID();
            const clientId = 'openclaw-control-ui';
            const clientMode = 'webchat';
            const role = 'operator';
            const scopes = ['operator.admin', 'operator.approvals', 'operator.pairing'];
            const signedAtMs = Date.now();
            ws.send(
                JSON.stringify({
                    type: 'req',
                    id: connectRequestId,
                    method: 'connect',
                    params: {
                        minProtocol: 3,
                        maxProtocol: 3,
                        client: {
                            id: clientId,
                            version: 'control-ui',
                            platform: process.platform,
                            mode: clientMode,
                        },
                        role,
                        scopes,
                        ...(nonce
                            ? {
                                  device: buildOpenClawWsDevicePayload({
                                      clientId,
                                      clientMode,
                                      role,
                                      scopes,
                                      signedAtMs,
                                      token: null,
                                      nonce,
                                  }),
                              }
                            : {}),
                        caps: ['tool-events'],
                        userAgent: 'quality-hub',
                        locale: 'zh-CN',
                    },
                }),
            );
        }

        ws.on('open', () => {
            sendConnect('');
        });

        ws.on('message', (data) => {
            const text = typeof data === 'string' ? data : Buffer.from(data).toString('utf8');
            pushFrame(text);

            let frame;
            try {
                frame = JSON.parse(text);
            } catch {
                return;
            }
            if (!frame || typeof frame !== 'object') {
                return;
            }

            const obj = frame;
            if (obj.type === 'event' && obj.event === 'connect.challenge') {
                // 服务端可能会先发 challenge 再返回 connect ok；当前 Cookie + 同源 Origin 场景下，
                // 首次 connect 已可成功，额外重发反而会触发 “connect is only valid as the first request”。
                return;
            }
            if (obj.type === 'res' && obj.id === connectRequestId) {
                if (obj.ok === false) {
                    finishError(
                        new Error(
                            `OpenClaw 远程 WS connect 失败：${JSON.stringify(obj.error ?? obj.payload ?? obj).slice(0, 400)}`,
                        ),
                    );
                    return;
                }
                ws.send(
                    JSON.stringify({
                        type: 'req',
                        id: requestId,
                        method: 'chat.send',
                        params: {
                            sessionKey,
                            message,
                            deliver: false,
                            idempotencyKey,
                        },
                    }),
                );
                if (obj.payload && typeof obj.payload === 'object') {
                    const payload = obj.payload;
                    const snapshot =
                        payload.snapshot && typeof payload.snapshot === 'object'
                            ? payload.snapshot
                            : null;
                    const sessionDefaults =
                        snapshot?.sessionDefaults && typeof snapshot.sessionDefaults === 'object'
                            ? snapshot.sessionDefaults
                            : null;
                    const mainSessionKey =
                        sessionDefaults && typeof sessionDefaults.mainSessionKey === 'string'
                            ? sessionDefaults.mainSessionKey.trim()
                            : '';
                    if (mainSessionKey) {
                        acceptedSessionKeys = new Set([sessionKey, mainSessionKey]);
                    }
                }
                return;
            }
            if (obj.type === 'res' && obj.id === requestId) {
                if (obj.ok === false) {
                    finishError(
                        new Error(
                            `OpenClaw 远程 WS 请求失败：${JSON.stringify(obj.payload ?? obj.error ?? obj).slice(0, 400)}`,
                        ),
                    );
                    return;
                }
                if (obj.payload && typeof obj.payload === 'object') {
                    const payload = obj.payload;
                    if (typeof payload.runId === 'string' && payload.runId.trim()) {
                        runId = payload.runId.trim();
                    }
                }
                return;
            }

            if (obj.type === 'event' && obj.event === 'chat' && obj.payload && typeof obj.payload === 'object') {
                const payload = obj.payload;
                if (typeof payload.sessionKey === 'string' && !acceptedSessionKeys.has(payload.sessionKey)) {
                    return;
                }
                if (runId && typeof payload.runId === 'string' && payload.runId !== runId) {
                    return;
                }
                const state = String(payload.state || '');
                if (state === 'delta') {
                    const delta = extractOpenClawMessageContentText(payload.message);
                    if (delta && (!latestStream || delta.length >= latestStream.length)) {
                        latestStream = delta;
                    }
                    return;
                }
                if (state === 'final' || state === 'aborted') {
                    const reply =
                        extractOpenClawMessageContentText(payload.message) ||
                        latestAssistantText.trim() ||
                        latestStream.trim();
                    if (!reply) {
                        finishError(
                            new Error(`OpenClaw 远程 WS 无有效正文：${JSON.stringify(payload).slice(0, 500)}`),
                        );
                        return;
                    }
                    finishSuccess(reply.trim());
                    return;
                }
                if (state === 'error') {
                    finishError(new Error(`OpenClaw 远程 WS error：${String(payload.errorMessage || 'chat error')}`));
                }
                return;
            }

            if (obj.type === 'event' && obj.event === 'agent' && obj.payload && typeof obj.payload === 'object') {
                const payload = obj.payload;
                if (typeof payload.sessionKey === 'string' && !acceptedSessionKeys.has(payload.sessionKey)) {
                    return;
                }
                if (runId && typeof payload.runId === 'string' && payload.runId !== runId) {
                    return;
                }

                const stream = String(payload.stream || '');
                if (stream === 'assistant' && payload.data && typeof payload.data === 'object') {
                    const data = payload.data;
                    if (typeof data.text === 'string' && data.text.trim()) {
                        latestAssistantText = data.text.trim();
                    } else if (typeof data.delta === 'string' && data.delta.trim()) {
                        latestAssistantText = `${latestAssistantText}${data.delta}`.trim();
                    }
                    return;
                }

                if (
                    stream === 'lifecycle' &&
                    payload.data &&
                    typeof payload.data === 'object' &&
                    payload.data.phase === 'end' &&
                    latestAssistantText.trim()
                ) {
                    finishSuccess(latestAssistantText.trim());
                }
            }
        });

        ws.on('error', (error) => {
            finishError(new Error(`OpenClaw 远程 WS 连接失败：${String(error)}`));
        });

        ws.on('close', (code, reason) => {
            if (settled) {
                return;
            }
            const reasonText =
                typeof reason === 'string'
                    ? reason
                    : Buffer.isBuffer(reason)
                      ? reason.toString('utf8')
                      : '';
            if (latestAssistantText.trim() || latestStream.trim()) {
                finishSuccess((latestAssistantText.trim() || latestStream.trim()).trim());
                return;
            }
            finishError(new Error(`OpenClaw 远程 WS 提前关闭：code=${code} reason=${reasonText || '(empty)'}`));
        });
    });
}

async function postOpenClawRemoteHttp({ message, timeoutSec, agentId, remoteAuth }) {
    const url = getOpenClawRemoteChatUrl();
    if (!url) {
        throw new Error(
            '未配置远程 OpenClaw：请设置 GUANGDADA_OPENCLAW_REMOTE_CHAT_URL 或 GUANGDADA_OPENCLAW_REMOTE_URL',
        );
    }
    const startedAt = Date.now();
    const headers = buildRemoteHeaders(remoteAuth);

    const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(buildOpenClawRemoteBody({ message, timeoutSec })),
    });
    const durationMs = Date.now() - startedAt;
    const rawText = await response.text();
    if (!response.ok) {
        const hint = buildOpenClawRemoteErrorHint(url, response.status, rawText);
        throw new Error(`OpenClaw 远程 HTTP ${response.status}：${rawText.slice(0, 400)}${hint}`);
    }
    if (looksLikeHtml(rawText)) {
        throw new Error(
            'OpenClaw 远程返回了 HTML 而非 JSON，多为未登录或 URL 指向页面而非 API。',
        );
    }
    let parsed;
    try {
        parsed = JSON.parse(rawText);
    } catch {
        throw new Error(`OpenClaw 远程返回非 JSON：${rawText.slice(0, 300)}`);
    }
    const reply = extractOpenClawRemoteReplyText(parsed);
    if (!reply) {
        throw new Error(
            `OpenClaw 远程无有效正文：${rawText.slice(0, 500)}`,
        );
    }
    return {
        agentId,
        text: reply,
        rawOutput: rawText.length > 80000 ? `${rawText.slice(0, 80000)}…` : rawText,
        durationMs,
        commandPreview: `POST ${url}`,
    };
}

async function invokeOpenClawRemoteHttp({ message, timeoutSec, agentId, remoteAuth }) {
    const url = getOpenClawRemoteChatUrl();
    if (!url) {
        throw new Error(
            '未配置远程 OpenClaw：请设置 GUANGDADA_OPENCLAW_REMOTE_CHAT_URL 或 GUANGDADA_OPENCLAW_REMOTE_URL',
        );
    }
    const transport = getOpenClawRemoteTransport();
    if (transport === 'http') {
        return postOpenClawRemoteHttp({ message, timeoutSec, agentId, remoteAuth });
    }
    const allowWs401Fallback = String(process.env.GUANGDADA_OPENCLAW_WS_401_FALLBACK_HTTP || '').trim() !== '0';
    try {
        return await invokeOpenClawRemoteWs({ message, timeoutSec, agentId, remoteAuth });
    } catch (error) {
        if (allowWs401Fallback && isOpenClawRemoteUnauthorizedError(error)) {
            return postOpenClawRemoteHttp({ message, timeoutSec, agentId, remoteAuth });
        }
        throw error;
    }
}

async function invokeOpenClawAgent(input) {
    if (getDeepAgentProvider() === 'hermes') {
        try {
            return await invokeHermesAgent(input);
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
        (input.agentId && String(input.agentId).trim()) ||
        String(process.env.GUANGDADA_OPENCLAW_AGENT_ID || '').trim() ||
        DEFAULT_AGENT_ID;
    const timeoutSec =
        input.timeoutSec && input.timeoutSec > 0
            ? input.timeoutSec
            : Number(process.env.GUANGDADA_OPENCLAW_TIMEOUT_SEC) > 0
              ? Number(process.env.GUANGDADA_OPENCLAW_TIMEOUT_SEC)
              : DEFAULT_TIMEOUT_SEC;

    if (getOpenClawRemoteChatUrl()) {
        return invokeOpenClawRemoteHttp({
            message: input.message,
            timeoutSec,
            agentId,
            remoteAuth: input.remoteAuth,
        });
    }

    if (isOpenClawLocalCliDisabled()) {
        throw new Error(
            '已设置 GUANGDADA_OPENCLAW_DISABLE_LOCAL_CLI=1，但未配置远程 OpenClaw。请设置 GUANGDADA_OPENCLAW_REMOTE_CHAT_URL 或 GUANGDADA_OPENCLAW_REMOTE_URL。',
        );
    }

    const baseCommand =
        String(process.env.GUANGDADA_OPENCLAW_CMD || '').trim() || DEFAULT_OPENCLAW_CMD;
    const cwd =
        (input.cwd && String(input.cwd).trim()) ||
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
        const text = parsedStdout || parsedStderr || normalizedStdout || normalizedStderr;

        if (!text) {
            throw new Error('OpenClaw 返回为空，请检查本机 agent 配置或 CLI 输出。');
        }

        return {
            agentId,
            text,
            rawOutput: [normalizedStdout, normalizedStderr].filter(Boolean).join('\n\n'),
            durationMs,
            commandPreview,
        };
    } catch (error) {
        const details =
            error && typeof error === 'object'
                ? [
                      typeof error.message === 'string' ? error.message : '',
                      compactOutput(
                          typeof error.stdout === 'string' ? error.stdout : '',
                      ),
                      compactOutput(
                          typeof error.stderr === 'string' ? error.stderr : '',
                      ),
                  ]
                      .filter(Boolean)
                      .join('\n')
                : String(error);
        throw new Error(details || 'OpenClaw 调用失败');
    }
}

module.exports = {
    invokeOpenClawAgent,
    getOpenClawRemoteChatUrl,
};
