#!/usr/bin/env node
/**
 * 检查「服务器 + 钉钉 Stream + 飞牛 OpenClaw」关键环境变量（不打印密钥内容）。
 * 用法：npm run check:guangdada-deploy
 */

const path = require('node:path');
const { loadEnvConfig } = require('@next/env');

loadEnvConfig(path.resolve(__dirname, '..'));

function has(v) {
    return Boolean(String(v || '').trim());
}

function isLocalhostBase(url) {
    try {
        const u = new URL(url);
        return u.hostname === '127.0.0.1' || u.hostname === 'localhost';
    } catch {
        return false;
    }
}

function main() {
    const errs = [];
    const warns = [];

    if (!has(process.env.DINGTALK_APP_KEY)) {
        errs.push('缺少 DINGTALK_APP_KEY');
    }
    if (!has(process.env.DINGTALK_APP_SECRET)) {
        errs.push('缺少 DINGTALK_APP_SECRET');
    }
    if (!has(process.env.DINGTALK_AGENT_ID)) {
        errs.push('缺少 DINGTALK_AGENT_ID');
    }

    const qualityUrl = String(process.env.QUALITY_HUB_URL || 'http://127.0.0.1:3000').trim();
    const publicUrl = String(process.env.QUALITY_HUB_PUBLIC_URL || '').trim();
    const remoteChat = String(process.env.GUANGDADA_OPENCLAW_REMOTE_CHAT_URL || '').trim();
    const disableCli = String(process.env.GUANGDADA_OPENCLAW_DISABLE_LOCAL_CLI || '').trim() === '1';

    if (disableCli && !has(remoteChat)) {
        errs.push('已设置 GUANGDADA_OPENCLAW_DISABLE_LOCAL_CLI=1，但未配置 GUANGDADA_OPENCLAW_REMOTE_CHAT_URL');
    }

    if (has(remoteChat) && isLocalhostBase(qualityUrl) && !has(publicUrl)) {
        warns.push(
            'QUALITY_HUB_URL 为 127.0.0.1/localhost，且已配置飞牛 OpenClaw。飞牛拉钉钉附图需可访问的 URL：请设置 QUALITY_HUB_PUBLIC_URL 为 quality-hub 的内网/公网根地址（与端口），例如 http://10.x.x.x:3000',
        );
    }

    if (has(publicUrl) && isLocalhostBase(publicUrl)) {
        warns.push('QUALITY_HUB_PUBLIC_URL 不应为 127.0.0.1/localhost（飞牛无法访问你本机环回地址）');
    }

    const trust = String(process.env.GUANGDADA_OPENCLAW_TRUST_FORWARDED_AUTH || '').trim();
    if (process.env.NODE_ENV === 'production' && trust !== '1' && trust !== 'true') {
        warns.push(
            'NODE_ENV=production 时建议设置 GUANGDADA_OPENCLAW_TRUST_FORWARDED_AUTH=1，以便 Next 采纳钉钉 Stream 转发的 X-Guangdada-Remote-Cookie（与 Stream 进程 Cookie 一致）',
        );
    }

    if (!has(process.env.GUANGDADA_OPENCLAW_REMOTE_COOKIE) && has(remoteChat)) {
        warns.push('未设置 GUANGDADA_OPENCLAW_REMOTE_COOKIE：飞牛若需登录，OpenClaw 可能 401（可在浏览器登录飞牛后从 DevTools 复制 Cookie）');
    }

    console.log('=== 逛答答 / 钉钉 / OpenClaw 部署检查 ===\n');
    console.log('QUALITY_HUB_URL:', qualityUrl.replace(/^(https?:\/\/)[^/]+/i, '$1<host>'));
    console.log(
        'QUALITY_HUB_PUBLIC_URL:',
        has(publicUrl) ? publicUrl.replace(/^(https?:\/\/)[^/]+/i, '$1<host>') : '(未设置，附图链接与 QUALITY_HUB_URL 相同)',
    );
    console.log('GUANGDADA_OPENCLAW_REMOTE_CHAT_URL:', has(remoteChat) ? '(已设置)' : '(未设置)');
    console.log('GUANGDADA_OPENCLAW_DISABLE_LOCAL_CLI:', disableCli ? '1' : '0');
    console.log('NODE_ENV:', process.env.NODE_ENV || '(unset)');
    console.log('GUANGDADA_OPENCLAW_TRUST_FORWARDED_AUTH:', trust || '(unset)');
    console.log('');

    for (const w of warns) {
        console.warn('⚠ ', w);
    }
    if (warns.length) {
        console.log('');
    }

    if (errs.length) {
        console.error('✗ 未通过：');
        for (const e of errs) {
            console.error('  -', e);
        }
        process.exit(1);
    }

    console.log(warns.length ? '△ 有告警，请视情况修正。' : '✓ 关键项已配置（请结合告警与线上日志验证）。');
}

main();
