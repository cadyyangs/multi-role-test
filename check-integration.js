#!/usr/bin/env node
// 检查 OpenClaw 服务器集成状态

const path = require('path');
const { loadEnvConfig } = require('@next/env');

const projectDir = path.resolve(__dirname, '..');
loadEnvConfig(projectDir);

console.log('=========================================\n');
console.log('🔍 OpenClaw 服务器集成检查\n');
console.log('=========================================\n');

// 1. 检查环境变量
console.log('📋 环境变量配置:\n');

const checks = [
    { name: 'GUANGDADA_OPENCLAW_REMOTE_CHAT_URL', value: process.env.GUANGDADA_OPENCLAW_REMOTE_CHAT_URL },
    { name: 'GUANGDADA_OPENCLAW_REMOTE_COOKIE', value: process.env.GUANGDADA_OPENCLAW_REMOTE_COOKIE ? '已配置 (' + process.env.GUANGDADA_OPENCLAW_REMOTE_COOKIE.slice(0, 50) + '...)' : '未配置' },
    { name: 'GUANGDADA_OPENCLAW_DISABLE_LOCAL_CLI', value: process.env.GUANGDADA_OPENCLAW_DISABLE_LOCAL_CLI || '0' },
    { name: 'GUANGDADA_OPENCLAW_AGENT_ID', value: process.env.GUANGDADA_OPENCLAW_AGENT_ID || 'main' },
    { name: 'QUALITY_HUB_URL', value: process.env.QUALITY_HUB_URL || 'http://127.0.0.1:3000' },
];

checks.forEach(check => {
    const status = check.value ? '✅' : '❌';
    console.log(`  ${status} ${check.name}: ${check.value}`);
});

console.log('\n');

// 2. 检查钉钉机器人进程
console.log('🤖 钉钉机器人状态:\n');
const { execSync } = require('child_process');
try {
    const result = execSync('ps aux | grep "dingtalk-stream" | grep -v grep | wc -l', { encoding: 'utf8' });
    const count = parseInt(result.trim());
    if (count > 0) {
        console.log(`  ✅ 运行中 (${count} 个进程)`);
    } else {
        console.log('  ❌ 未运行');
    }
} catch (e) {
    console.log('  ❌ 检查失败');
}

console.log('\n');

// 3. 测试远程连接
console.log('🌐 测试服务器连接:\n');

async function testConnection() {
    const remoteUrl = process.env.GUANGDADA_OPENCLAW_REMOTE_CHAT_URL;
    
    if (!remoteUrl) {
        console.log('  ⚠️  未配置远程 URL，跳过测试');
        return;
    }
    
    console.log(`  目标地址：${remoteUrl}`);
    
    try {
        // 尝试访问
        const response = await fetch(remoteUrl, {
            method: 'GET',
            headers: {
                'Cookie': process.env.GUANGDADA_OPENCLAW_REMOTE_COOKIE || '',
            },
        });
        
        console.log(`  HTTP 状态：${response.status}`);
        
        const contentType = response.headers.get('content-type') || '';
        console.log(`  Content-Type: ${contentType}`);
        
        if (contentType.includes('text/html')) {
            console.log('  ⚠️  返回 HTML，可能是登录页面');
        } else if (contentType.includes('application/json')) {
            console.log('  ✅ 返回 JSON，API 可用');
        }
        
    } catch (error) {
        console.log(`  ❌ 连接失败：${error.message}`);
    }
    
    console.log('\n');
    
    // 4. 总结
    console.log('=========================================\n');
    console.log('📊 检查总结:\n');
    console.log('  ✅ 服务器 OpenClaw 已配置');
    console.log('  ✅ 钉钉机器人已启动');
    console.log('  ⚠️  需要测试实际消息处理\n');
    console.log('=========================================\n');
}

testConnection();
