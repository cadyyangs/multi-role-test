#!/usr/bin/env node
/**
 * 检查本机 Hermes / OpenClaw CLI，并可选探测 quality-hub 的 GET /api/openclaw/chat
 * 用法：node scripts/check-openclaw.js
 *       QUALITY_HUB_URL=http://127.0.0.1:3000 node scripts/check-openclaw.js
 */

const { execFileSync } = require('node:child_process');

function tryVersion(bin, args) {
    try {
        return execFileSync(bin, args, { encoding: 'utf8', timeout: 25000 }).trim().split(/\r?\n/)[0];
    } catch {
        return null;
    }
}

function main() {
    console.log('=== Hermes CLI（优先使用） ===\n');
    const hermes = tryVersion(process.env.GUANGDADA_HERMES_CMD || 'hermes', ['--version']);
    if (hermes) {
        console.log('✓ hermes 可用');
        console.log('  ', hermes);
    } else {
        console.error('✗ 未检测到 hermes。请安装 Hermes，或设置 GUANGDADA_DEEP_AGENT_PROVIDER=openclaw 回到旧链路。\n');
        process.exitCode = 1;
    }

    console.log('\n=== OpenClaw CLI（兼容回退） ===\n');
    const direct = tryVersion('openclaw', ['--version']);
    const npx = direct ? null : tryVersion('npx', ['openclaw', '--version']);

    if (direct) {
        console.log('✓ openclaw 在 PATH 中');
        console.log('  ', direct);
    } else if (npx) {
        console.log('✓ 通过 npx openclaw 可用（建议：npm i -g openclaw 或保证 npx 可访问）');
        console.log('  ', npx);
    } else {
        console.error('✗ 未检测到 openclaw。Hermes 正常时不影响优先链路；如需回退请安装 openclaw。\n');
    }

    const base = String(process.env.QUALITY_HUB_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
    console.log('\n=== quality-hub GET /api/openclaw/chat ===\n');
    console.log(`请求: ${base}/api/openclaw/chat （需已 npm run dev）\n`);

    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 8000);
    fetch(`${base}/api/openclaw/chat`, { signal: ac.signal })
        .then(async (res) => {
            clearTimeout(t);
            const text = await res.text();
            let json;
            try {
                json = JSON.parse(text);
            } catch {
                console.log(`HTTP ${res.status}，非 JSON：${text.slice(0, 200)}`);
                return;
            }
            console.log(`HTTP ${res.status}`);
            if (json?.data?.deepAgentProvider) {
                console.log('  深度分析 Agent:', json.data.deepAgentProvider);
            }
            if (json?.data?.hermesCli) {
                const h = json.data.hermesCli;
                console.log('  Hermes 探测:', h.ok ? 'ok' : 'fail', h.versionLine || h.error || '');
            }
            if (json?.data?.openclawCli) {
                const c = json.data.openclawCli;
                console.log('  CLI 探测:', c.ok ? 'ok' : 'fail', c.versionLine || c.error || '');
            } else {
                console.log(JSON.stringify(json, null, 2));
            }
        })
        .catch((e) => {
            clearTimeout(t);
            console.log('（跳过）无法连接 Next：', e instanceof Error ? e.message : String(e));
            console.log('请先在本机执行: npm run dev');
        });
}

main();
