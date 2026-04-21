#!/usr/bin/env node
// 测试远程 OpenClaw 调用

const path = require('path');
const { loadEnvConfig } = require('@next/env');

const projectDir = path.resolve(__dirname, '..');
loadEnvConfig(projectDir);

console.log('=========================================\n');
console.log('🧪 测试远程 OpenClaw 调用\n');
console.log('=========================================\n');

const remoteUrl = process.env.GUANGDADA_OPENCLAW_REMOTE_CHAT_URL;
const cookie = process.env.GUANGDADA_OPENCLAW_REMOTE_COOKIE;

console.log('📋 配置信息:\n');
console.log(`  URL: ${remoteUrl || '❌ 未配置'}`);
console.log(`  Cookie: ${cookie ? '✅ 已配置 (' + cookie.slice(0, 50) + '...)' : '❌ 未配置'}\n`);

async function testRemoteCall() {
    if (!remoteUrl || !cookie) {
        console.log('❌ 配置不完整，无法测试');
        return;
    }

    console.log('🌐 测试调用远程 OpenClaw...\n');

    try {
        const response = await fetch(remoteUrl, {
            method: 'GET',
            headers: {
                'Cookie': cookie,
                'User-Agent': 'Mozilla/5.0 (compatible; QualityHub/1.0)',
            },
        });

        console.log(`  HTTP 状态：${response.status} ${response.statusText}`);
        
        const contentType = response.headers.get('content-type') || '';
        console.log(`  Content-Type: ${contentType}`);

        // 尝试读取响应
        const text = await response.text();
        
        if (text.includes('<html') || text.includes('<!DOCTYPE')) {
            console.log('  ⚠️  返回 HTML，可能是页面而非 API');
            
            // 检查是否是登录页面
            if (text.includes('登录') || text.includes('login') || text.includes('fnos')) {
                console.log('  ⚠️  可能是飞牛登录页面，Cookie 可能已过期');
            }
        } else if (text.includes('success') || text.includes('data')) {
            console.log('  ✅ 返回 JSON 格式，API 可用');
        } else {
            console.log(`  📄 响应内容：${text.slice(0, 200)}...`);
        }

        console.log('\n=========================================\n');
        console.log('✅ 测试完成\n');
        console.log('提示：如果看到 HTML 页面，请：');
        console.log('  1. 在浏览器重新登录飞牛');
        console.log('  2. 复制新 Cookie 到 .env.local');
        console.log('  3. 重启钉钉机器人\n');
        console.log('=========================================\n');

    } catch (error) {
        console.log(`  ❌ 调用失败：${error.message}`);
        console.log('\n=========================================\n');
        console.log('❌ 测试失败\n');
        console.log('可能原因：');
        console.log('  1. 服务器不可访问');
        console.log('  2. Cookie 已过期');
        console.log('  3. 网络问题\n');
        console.log('=========================================\n');
    }
}

testRemoteCall();
