#!/usr/bin/env node

/**
 * 保存测试结果到 quality-hub
 */

const http = require('http');
const fs = require('fs');

const QUALITY_HUB_URL = process.env.QUALITY_HUB_URL || 'http://localhost:3000';

// 测试结果
const testResults = {
  runId: '20260324T161100',
  environment: 'pro',
  testType: 'api',
  triggerType: 'manual',
  status: 'failure',
  startTime: new Date().toISOString(),
  endTime: new Date().toISOString(),
  durationMs: 5000,
  totalCases: 3,
  passedCases: 1,
  failedCases: 2,
  passRate: 33.3,
  results: [
    {
      caseId: 'TC-API-001',
      caseName: '获取商品详情',
      module: 'API',
      status: 'passed',
      durationMs: 1526
    },
    {
      caseId: 'TC-API-002',
      caseName: '批量改标题',
      module: 'API',
      status: 'failed',
      durationMs: 30,
      errorMessage: '期望 200，实际 405: Allow: GET'
    },
    {
      caseId: 'TC-API-003',
      caseName: '验证更新结果',
      module: 'API',
      status: 'failed',
      durationMs: 36,
      errorMessage: '标题未更新'
    }
  ]
};

// 发送 HTTP 请求
function httpRequest(options, postData = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        try {
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            data: JSON.parse(data)
          });
        } catch (e) {
          resolve({
            statusCode: res.statusCode,
            data: data
          });
        }
      });
    });
    
    req.on('error', (e) => {
      reject(e);
    });
    
    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

// 主函数
async function main() {
  console.log('='.repeat(60));
  console.log('📊 保存测试结果到 quality-hub');
  console.log('='.repeat(60));
  
  try {
    // 1. 创建测试执行记录
    console.log('\n1️⃣ 创建测试执行记录...');
    const createData = JSON.stringify({
      runId: testResults.runId,
      environment: testResults.environment,
      testType: testResults.testType,
      triggerType: testResults.triggerType
    });
    
    const createOptions = {
      hostname: 'localhost',
      port: 3000,
      path: '/api/test-runs',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      }
    };
    
    const createResult = await httpRequest(createOptions, createData);
    
    if (createResult.statusCode === 200) {
      console.log('   ✅ 创建成功');
    } else {
      console.log(`   ⚠️  创建失败 (${createResult.statusCode})，可能已存在`);
    }
    
    // 2. 更新测试执行结果
    console.log('\n2️⃣ 更新测试执行结果...');
    const updateData = JSON.stringify({
      status: testResults.status,
      endTime: testResults.endTime,
      durationMs: testResults.durationMs,
      totalCases: testResults.totalCases,
      passedCases: testResults.passedCases,
      failedCases: testResults.failedCases,
      passRate: testResults.passRate
    });
    
    const updateOptions = {
      hostname: 'localhost',
      port: 3000,
      path: `/api/test-runs/${encodeURIComponent(testResults.runId)}`,
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json'
      }
    };
    
    const updateResult = await httpRequest(updateOptions, updateData);
    
    if (updateResult.statusCode === 200) {
      console.log('   ✅ 更新成功');
    } else {
      console.log(`   ❌ 更新失败 (${updateResult.statusCode})`);
    }
    
    // 3. 保存测试结果
    console.log('\n3️⃣ 保存测试结果...');
    const resultsData = JSON.stringify({
      runId: testResults.runId,
      results: testResults.results.map(r => ({
        ...r,
        runId: testResults.runId
      }))
    });
    
    const resultsOptions = {
      hostname: 'localhost',
      port: 3000,
      path: '/api/test-results',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      }
    };
    
    const resultsResult = await httpRequest(resultsOptions, resultsData);
    
    if (resultsResult.statusCode === 200) {
      console.log('   ✅ 保存成功');
    } else {
      console.log(`   ❌ 保存失败 (${resultsResult.statusCode})`);
      console.log('   响应:', resultsResult.data);
    }
    
    // 4. 发送飞书通知
    console.log('\n4️⃣ 发送飞书通知...');
    const notificationCard = {
      msg_type: 'interactive',
      card: {
        header: {
          title: {
            tag: 'plain_text',
            content: '❌ 测试失败'
          },
          template: 'red'
        },
        elements: [
          {
            tag: 'div',
            text: {
              tag: 'lark_md',
              content: `**测试执行**: ${testResults.runId}\n` +
                       `**执行时间**: ${new Date(testResults.startTime).toLocaleString('zh-CN')}\n` +
                       `**环境**: ${testResults.environment}\n` +
                       `**类型**: ${testResults.testType}`
            }
          },
          {
            tag: 'div',
            text: {
              tag: 'lark_md',
              content: `**测试结果**:\n` +
                       `总计：${testResults.totalCases} | ` +
                       `<font color="green">通过：${testResults.passedCases}</font> | ` +
                       `<font color="red">失败：${testResults.failedCases}</font>\n` +
                       `**通过率**: <font color="red">${testResults.passRate.toFixed(1)}%</font>`
            }
          },
          {
            tag: 'hr'
          },
          {
            tag: 'div',
            text: {
              tag: 'lark_md',
              content: '⚠️ 发现失败用例，请查看详细报告'
            }
          },
          {
            tag: 'action',
            actions: [
              {
                tag: 'button',
                text: { tag: 'plain_text', content: '查看详细报告' },
                url: `${QUALITY_HUB_URL}/test-runs/${encodeURIComponent(testResults.runId)}`,
                type: 'primary'
              }
            ]
          }
        ]
      }
    };
    
    // 读取飞书 webhook
    const envPath = '/Users/yanghuangmei/.cursor/quality-hub/.env.local';
    let webhook = null;
    if (fs.existsSync(envPath)) {
      const envContent = fs.readFileSync(envPath, 'utf-8');
      const match = envContent.match(/FEISHU_WEBHOOK=(.+)/);
      if (match) {
        webhook = match[1].trim();
      }
    }
    
    if (webhook) {
      // 飞书使用 HTTPS，需要单独处理
      const https = require('https');
      const webhookUrl = webhook.replace('https://', '');
      const parts = webhookUrl.split('/');
      const hostname = parts[0];
      const path = '/' + parts.slice(1).join('/');
      
      const notificationResult = await new Promise((resolve, reject) => {
        const notificationOptions = {
          hostname: hostname,
          port: 443,
          path: path,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(JSON.stringify(notificationCard))
          }
        };
        
        const req = https.request(notificationOptions, (res) => {
          let data = '';
          res.on('data', (chunk) => data += chunk);
          res.on('end', () => {
            try {
              resolve({
                statusCode: res.statusCode,
                data: JSON.parse(data)
              });
            } catch (e) {
              resolve({
                statusCode: res.statusCode,
                data: data
              });
            }
          });
        });
        
        req.on('error', (e) => {
          resolve({ statusCode: 0, error: e.message });
        });
        
        req.write(JSON.stringify(notificationCard));
        req.end();
      });
      
      if (notificationResult.statusCode === 200 && notificationResult.data.StatusCode === 0) {
        console.log('   ✅ 飞书通知已发送');
      } else {
        console.log(`   ⚠️  飞书通知失败 (${notificationResult.statusCode})`);
        console.log('   响应:', notificationResult.data);
      }
    } else {
      console.log('   ⚠️  未找到飞书 Webhook 配置');
    }
    
    console.log('\n' + '='.repeat(60));
    console.log('✅ 测试结果保存完成');
    console.log('='.repeat(60));
    console.log(`\n📊 查看结果：${QUALITY_HUB_URL}/test-runs/${encodeURIComponent(testResults.runId)}`);
    
  } catch (error) {
    console.error('\n❌ 保存失败:', error.message);
    process.exit(1);
  }
}

main();
