#!/usr/bin/env node
// 测试 structuredReply 内容

const path = require('path');
const { loadEnvConfig } = require('@next/env');

const projectDir = path.resolve(__dirname, '..');
loadEnvConfig(projectDir);

const QUALITY_HUB_URL = process.env.QUALITY_HUB_URL || 'http://127.0.0.1:3000';

async function test() {
    const testText = '登记问题 ID：隆辰蔬菜苗基地\n从抖音授权复制到微信小店，用户反馈一直解析不出来';
    
    try {
        const response = await fetch(`${QUALITY_HUB_URL}/api/guangdada/analyze`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                text: testText,
                manualOwner: { name: 'Test', userId: 'test' },
            }),
        });
        
        const result = await response.json();
        const data = result.data;
        
        console.log('structuredReply.text:\n');
        console.log(data.structuredReply?.text);
        console.log('\n\ntroubleshootingResult:\n');
        console.log(data.troubleshootingResult);
        
    } catch (error) {
        console.log('❌ 请求失败:', error.message);
    }
}

test();
