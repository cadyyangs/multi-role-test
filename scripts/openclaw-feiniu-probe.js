#!/usr/bin/env node
/**
 * 探测飞牛 trim-openclaw 的 control-ui-config（需 GUANGDADA_OPENCLAW_REMOTE_COOKIE）。
 * 用于确认 Cookie 仍有效、basePath / assistantAgentId 与 .env 一致。
 *
 * 用法：
 *   node --env-file=.env.local scripts/openclaw-feiniu-probe.js
 *   npm run probe:openclaw-feiniu
 *
 * 说明：OpenClaw Control UI 经 WebSocket 连接 Gateway（见下方推导的 ws URL），
 * 聊天不是简单 HTTP POST 到 /chat；此 JSON 仅作会话与元数据探测。
 */

function deriveFeiniuTrimBase() {
    const explicit = String(process.env.GUANGDADA_OPENCLAW_FEINIU_BASE || '').trim().replace(/\/$/, '');
    if (explicit) {
        return explicit;
    }
    const chatUrl = String(process.env.GUANGDADA_OPENCLAW_REMOTE_CHAT_URL || '').trim();
    if (!chatUrl) {
        return 'http://172.16.2.210:5666/app/trim-openclaw/default';
    }
    try {
        const u = new URL(chatUrl);
        const parts = u.pathname.split('/').filter(Boolean);
        const chatIdx = parts.lastIndexOf('chat');
        if (chatIdx >= 0) {
            parts.splice(chatIdx);
        }
        u.pathname = `/${parts.join('/')}`;
        u.search = '';
        u.hash = '';
        return u.toString().replace(/\/$/, '');
    } catch {
        return 'http://172.16.2.210:5666/app/trim-openclaw/default';
    }
}

const root = deriveFeiniuTrimBase();

/** 与 OpenClaw Control UI 内逻辑一致：同 host + basePath（非 https 用 ws） */
function deriveGatewayWsHint(httpRoot) {
    try {
        const u = new URL(httpRoot);
        const wsProto = u.protocol === 'https:' ? 'wss' : 'ws';
        const basePath = u.pathname.replace(/\/$/, '') || '';
        return `${wsProto}://${u.host}${basePath}`;
    } catch {
        return '';
    }
}

const configPath = `${root}/__openclaw/control-ui-config.json`;

async function main() {
    const cookie = String(process.env.GUANGDADA_OPENCLAW_REMOTE_COOKIE || '').trim();
    if (!cookie) {
        console.error('缺少 GUANGDADA_OPENCLAW_REMOTE_COOKIE');
        process.exit(1);
    }

    const wsHint = deriveGatewayWsHint(root);
    if (wsHint) {
        console.log('Gateway WebSocket（浏览器 Control UI 使用；需 Gateway token，非仅 Cookie）:', wsHint);
        console.log('');
    }

    const res = await fetch(configPath, {
        headers: {
            Accept: 'application/json',
            'Accept-Language': 'zh',
            Cookie: cookie,
        },
    });
    const text = await res.text();
    console.log('GET', configPath);
    console.log('HTTP', res.status);
    if (!res.ok) {
        console.error(text.slice(0, 500));
        process.exit(1);
    }
    try {
        const j = JSON.parse(text);
        console.log(JSON.stringify(j, null, 2));
        const agent = String(process.env.GUANGDADA_OPENCLAW_AGENT_ID || '').trim() || 'main';
        if (j.assistantAgentId && j.assistantAgentId !== agent) {
            console.warn(
                `\n提示: 服务端 assistantAgentId=${j.assistantAgentId}，与 GUANGDADA_OPENCLAW_AGENT_ID=${agent} 不一致时可改为一致。`,
            );
        }
        if (j.basePath && wsHint) {
            console.log(
                '\n若需程序直连 Gateway（非当前 HTTP 封装），见 OpenClaw 文档 gateway 与 device token；quality-hub 仍推荐走 /api/openclaw/chat + REMOTE_COOKIE。',
            );
        }
    } catch {
        console.log(text.slice(0, 800));
    }
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
