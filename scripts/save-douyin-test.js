#!/usr/bin/env node

/**
 * 保存抖店批量改标题测试结果到 quality-hub
 */

const http = require('http');
const fs = require('fs');

const QUALITY_HUB_URL = 'http://localhost:3000';
const TEST_RESULTS_FILE = '/tmp/douyin-batch-title-test-2026-03-24T0848.json';

// 读取测试结果
const testResults = JSON.parse(fs.readFileSync(TEST_RESULTS_FILE, 'utf-8'));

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
  
  const runId = testResults.runId;
  
  try {
    // 1. 创建测试执行记录
    console.log('\n1️⃣ 创建测试执行记录...');
    const createData = JSON.stringify({
      runId: runId,
      platform: 'douyin',
      taskName: '批量改标题',
      environment: testResults.config.environment,
      testType: testResults.config.testType,
      triggerType: 'manual'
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
    console.log(createResult.statusCode === 200 ? '   ✅ 创建成功' : `   ⚠️  状态码：${createResult.statusCode}`);
    
    // 2. 更新测试执行结果
    console.log('\n2️⃣ 更新测试执行结果...');
    const updateData = JSON.stringify({
      status: testResults.stats.passed === testResults.stats.total ? 'success' : 'failure',
      endTime: new Date().toISOString(),
      durationMs: testResults.tests.reduce((sum, t) => sum + (t.durationMs || 0), 0),
      totalCases: testResults.stats.total,
      passedCases: testResults.stats.passed,
      failedCases: testResults.stats.failed,
      passRate: parseFloat(testResults.stats.passRate),
      summary: JSON.stringify(testResults.config)
    });
    
    const updateOptions = {
      hostname: 'localhost',
      port: 3000,
      path: `/api/test-runs/${encodeURIComponent(runId)}`,
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json'
      }
    };
    
    const updateResult = await httpRequest(updateOptions, updateData);
    console.log(updateResult.statusCode === 200 ? '   ✅ 更新成功' : `   ⚠️  状态码：${updateResult.statusCode}`);
    
    // 3. 保存测试结果
    console.log('\n3️⃣ 保存测试结果...');
    const resultsData = JSON.stringify({
      runId: runId,
      results: testResults.tests.map(r => ({
        ...r,
        runId: runId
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
    console.log(resultsResult.statusCode === 200 ? '   ✅ 保存成功' : `   ❌ 状态码：${resultsResult.statusCode}`);
    
    // 4. 发送飞书通知
    console.log('\n4️⃣ 发送飞书通知...');
    const isSuccess = testResults.stats.passed === testResults.stats.total;
    const notificationCard = {
      msg_type: 'interactive',
      card: {
        header: {
          title: {
            tag: 'plain_text',
            content: isSuccess ? '✅ 测试通过' : '❌ 测试失败'
          },
          template: isSuccess ? 'green' : 'red'
        },
        elements: [
          {
            tag: 'div',
            text: {
              tag: 'lark_md',
              content: `**测试项目**: 抖店稿定商品 - 批量改标题\n` +
                       `**测试执行**: ${runId}\n` +
                       `**执行时间**: ${new Date().toLocaleString('zh-CN')}\n` +
                       `**环境**: ${testResults.config.environment}\n` +
                       `**平台**: ${testResults.config.platform}`
            }
          },
          {
            tag: 'div',
            text: {
              tag: 'lark_md',
              content: `**测试结果**:\n` +
                       `总计：${testResults.stats.total} | ` +
                       `<font color="green">通过：${testResults.stats.passed}</font> | ` +
                       `<font color="red">失败：${testResults.stats.failed}</font>\n` +
                       `**通过率**: <font color="${isSuccess ? 'green' : 'red'}">${testResults.stats.passRate}</font>`
            }
          },
          {
            tag: 'hr'
          },
          {
            tag: 'div',
            text: {
              tag: 'lark_md',
              content: isSuccess 
                ? '🎉 所有测试通过！'
                : '⚠️ 发现失败用例，请查看详细报告'
            }
          },
          {
            tag: 'action',
            actions: [
              {
                tag: 'button',
                text: { tag: 'plain_text', content: '查看详细报告' },
                url: `${QUALITY_HUB_URL}/test-runs/${encodeURIComponent(runId)}`,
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
      const https = require('https');
      const webhookUrl = webhook.replace('https://', '');
      const parts = webhookUrl.split('/');
      const hostname = parts[0];
      const path = '/' + parts.slice(1).join('/');
      
      const notificationResult = await new Promise((resolve) => {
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
      }
    } else {
      console.log('   ⚠️  未找到飞书 Webhook 配置');
    }
    
    console.log('\n' + '='.repeat(60));
    console.log('✅ 测试结果保存完成');
    console.log('='.repeat(60));
    console.log(`\n📊 查看结果：${QUALITY_HUB_URL}/test-runs/${encodeURIComponent(runId)}`);
    
  } catch (error) {
    console.error('\n❌ 保存失败:', error.message);
    process.exit(1);
  }
}

main();
