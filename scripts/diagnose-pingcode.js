#!/usr/bin/env node
/**
 * PingCode 连接诊断脚本
 */

const fs = require('fs');
const path = require('path');

// 手动加载.env.local
const envPath = path.join(__dirname, '..', '.env.local');
if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, 'utf-8');
    envContent.split('\n').forEach(line => {
        const [key, ...valueParts] = line.split('=');
        if (key && valueParts.length > 0) {
            process.env[key.trim()] = valueParts.join('=').trim();
        }
    });
    console.log('✅ 已加载.env.local\n');
}

const { resolvePingCodeAccessToken } = require('../lib/pingcode-auth');
const { fetchPingCodeItemsForRange } = require('../lib/pingcode-workitems');

async function diagnose() {
    console.log('🔍 PingCode 连接诊断\n');
    console.log('='.repeat(60));
    
    // 1. 检查环境变量
    console.log('\n1️⃣  环境变量检查:');
    console.log('   PINGCODE_CLIENT_ID:', process.env.PINGCODE_CLIENT_ID ? '✅ 已配置' : '❌ 未配置');
    console.log('   PINGCODE_CLIENT_SECRET:', process.env.PINGCODE_CLIENT_SECRET ? '✅ 已配置' : '❌ 未配置');
    console.log('   PINGCODE_API_TOKEN:', process.env.PINGCODE_API_TOKEN ? '✅ 已配置' : '❌ 未配置');
    console.log('   PINGCODE_API_BASE:', process.env.PINGCODE_API_BASE || '使用默认');
    
    // 2. 获取 Token
    console.log('\n2️⃣  获取 Access Token:');
    const token = await resolvePingCodeAccessToken();
    if (token) {
        console.log('   ✅ Token 获取成功:', token.substring(0, 20) + '...');
    } else {
        console.log('   ❌ Token 获取失败');
    }
    
    // 3. 测试 API 调用
    console.log('\n3️⃣  测试 PingCode API 调用:');
    const start = new Date('2025-01-01');
    const end = new Date('2025-12-31');
    
    try {
        const items = await fetchPingCodeItemsForRange(start, end);
        console.log('   ✅ API 调用成功');
        console.log('   获取到', items.length, '条工作项');
        
        if (items.length > 0) {
            console.log('\n   示例数据:');
            items.slice(0, 3).forEach((item, i) => {
                console.log(`   [${i + 1}] ${item.title}`);
                console.log(`       状态：${item.state}, 优先级：${item.priority}, 平台：${item.platform}`);
            });
        } else {
            console.log('   ⚠️  未获取到数据（可能是查询条件或权限问题）');
        }
    } catch (error) {
        console.log('   ❌ API 调用失败:', error.message);
    }
    
    console.log('\n' + '='.repeat(60));
}

diagnose().catch(console.error);
