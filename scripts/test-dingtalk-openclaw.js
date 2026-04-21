#!/usr/bin/env node
/**
 * 验证与钉钉一致的 OpenClaw 调用（invokeOpenClawAgent → 远程 HTTP）。
 *
 * 用法（在项目根目录）：
 *   node --env-file=.env.local scripts/test-dingtalk-openclaw.js
 *   npm run test:dingtalk-openclaw
 *
 * 可选：再测 Next 代理（钉钉默认 DINGTALK_OPENCLAW_USE_API 非 0 时先 POST 本地 /api/openclaw/chat）：
 *   QUALITY_HUB_URL=http://127.0.0.1:3000 node --env-file=.env.local scripts/test-dingtalk-openclaw.js --http
 */

const { invokeOpenClawAgent, getOpenClawRemoteChatUrl } = require('../lib/openclaw-invoke-cli.js');

const wantHttp = process.argv.includes('--http');
const base = String(process.env.QUALITY_HUB_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');

function printRemoteHint(message, remote) {
    const text = String(message || '');
    if (text.includes('401') || text.includes('missing_credentials')) {
        console.error(
            '\n若出现 401 / missing_credentials：在浏览器登录飞牛后，将 Cookie 写入 .env.local 的 GUANGDADA_OPENCLAW_REMOTE_COOKIE，重启 dev / dingtalk:stream。',
        );
        return;
    }
    if (
        text.includes('404') &&
        remote &&
        remote.includes('/app/trim-openclaw/')
    ) {
        console.error(
            '\n当前 trim 地址大概率是 Control UI 路由，不是兼容 HTTP POST 的聊天 API。浏览器侧通常走 Gateway WebSocket；请在 DevTools Network 中确认真实消息接口，或保留由本机 /api/openclaw/chat 转发到可用远程 HTTP 接口。',
        );
    }
}

async function main() {
    const remote = getOpenClawRemoteChatUrl();
    console.log('GUANGDADA_OPENCLAW_REMOTE_CHAT_URL / REMOTE_URL 解析为:', remote || '(空，将走本机 CLI)');
    console.log(
        '已配置 Cookie:',
        Boolean(String(process.env.GUANGDADA_OPENCLAW_REMOTE_COOKIE || '').trim()),
        '| Bearer:',
        Boolean(String(process.env.GUANGDADA_OPENCLAW_REMOTE_BEARER || '').trim()),
    );

    if (wantHttp) {
        const ac = new AbortController();
        const t = setTimeout(() => ac.abort(), 120000);
        const res = await fetch(`${base}/api/openclaw/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: 'HTTP 路径测试：请一句话回复', timeoutSec: 90 }),
            signal: ac.signal,
        });
        clearTimeout(t);
        const text = await res.text();
        console.log('\nPOST', `${base}/api/openclaw/chat`, '→ HTTP', res.status);
        try {
            console.log(JSON.stringify(JSON.parse(text), null, 2));
        } catch {
            console.log(text.slice(0, 600));
        }
        const ok = res.ok && text.includes('"success":true');
        process.exit(ok ? 0 : 1);
    }

    const t0 = Date.now();
    try {
        const r = await invokeOpenClawAgent({
            message: 'CLI 路径测试：请一句话回复',
            timeoutSec: 90,
        });
        console.log('\n--- invokeOpenClawAgent 成功（与钉钉 tryCli 一致）---');
        console.log(r.text.slice(0, 1200));
        console.log('\n', r.commandPreview, '|', Date.now() - t0, 'ms');
        process.exit(0);
    } catch (e) {
        console.error('\n--- 失败 ---');
        const message = e instanceof Error ? e.message : String(e);
        console.error(message);
        printRemoteHint(message, remote);
        process.exit(1);
    }
}

main();
