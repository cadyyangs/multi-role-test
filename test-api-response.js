#!/usr/bin/env node
// 测试 API 返回的数据结构

const path = require('path');
const { loadEnvConfig } = require('@next/env');

const projectDir = path.resolve(__dirname, '..');
loadEnvConfig(projectDir);

const QUALITY_HUB_URL = process.env.QUALITY_HUB_URL || 'http://127.0.0.1:3000';

async function test() {
    const testText = '登记问题 ID：隆辰蔬菜苗基地\n从抖音授权复制到微信小店，用户反馈一直解析不出来';
    
    console.log('测试 API 返回结构...\n');
    console.log('请求内容:', testText);
    console.log('API 地址:', QUALITY_HUB_URL + '/api/guangdada/analyze\n');
    
    try {
        const response = await fetch(`${QUALITY_HUB_URL}/api/guangdada/analyze`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                text: testText,
                manualOwner: { name: 'Test', userId: 'test' },
            }),
        });
        
        console.log('HTTP 状态:', response.status);
        
        const result = await response.json();
        
        if (!result.success || !result.data) {
            console.log('❌ API 返回错误:', result);
            return;
        }
        
        const data = result.data;
        
        console.log('\n✅ API 返回结构:\n');
        console.log('matched:', data.matched);
        console.log('needsHuman:', data.needsHuman);
        console.log('matchedKnowledge:', data.matchedKnowledge ? '有' : '无');
        console.log('troubleshootingResult:', data.troubleshootingResult ? data.troubleshootingResult.slice(0, 100) + '...' : '无');
        console.log('structuredReply:', data.structuredReply ? '有' : '无');
        
        console.log('\n完整 data 对象 keys:', Object.keys(data));
        
    } catch (error) {
        console.log('❌ 请求失败:', error.message);
    }
}

test();
