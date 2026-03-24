#!/usr/bin/env node

/**
 * 测试飞书通知
 * 
 * 使用：
 * node scripts/test-feishu-notification.js
 */

const https = require('https');
const fs = require('fs');
const path = require('path');

// 加载 .env.local
const envPath = path.join(__dirname, '..', '.env.local');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf-8');
  envContent.split('\n').forEach(line => {
    const [key, value] = line.split('=');
    if (key && value && !key.startsWith('#')) {
      process.env[key.trim()] = value.trim();
    }
  });
}

const FEISHU_WEBHOOK = process.env.FEISHU_WEBHOOK;
const QUALITY_HUB_URL = process.env.QUALITY_HUB_URL || 'http://localhost:3000';

// 测试数据
const testData = {
  runId: 'TEST-' + Date.now(),
  environment: 'test',
  testType: 'ui,api',
  status: 'success',
  passRate: 95.5,
  totalCases: 20,
  passedCases: 19,
  failedCases: 1,
  durationMs: 45230,
  startTime: new Date().toISOString()
};

// 构建通知卡片
function buildNotificationCard(data) {
  const isSuccess = data.status === 'success';
  const title = isSuccess ? '✅ 测试通过' : '❌ 测试失败';
  const template = isSuccess ? 'green' : 'red';
  
  const durationText = data.durationMs 
    ? `${(data.durationMs / 1000).toFixed(2)}秒`
    : '-';
  
  const passRateText = data.passRate ? `${data.passRate.toFixed(1)}%` : 'N/A';
  
  const elements = [
    {
      tag: 'div',
      text: {
        tag: 'lark_md',
        content: `**测试执行**: ${data.runId}\n` +
                 `**执行时间**: ${new Date(data.startTime).toLocaleString('zh-CN')}\n` +
                 `**环境**: ${data.environment}\n` +
                 `**耗时**: ${durationText}`
      }
    }
  ];
  
  if (data.totalCases !== undefined) {
    elements.push({
      tag: 'div',
      text: {
        tag: 'lark_md',
        content: `**测试结果**: 总计 ${data.totalCases} | 通过 ${data.passedCases} | 失败 ${data.failedCases}\n` +
                 `**通过率**: ${passRateText}`
      }
    });
  }
  
  elements.push({
    tag: 'div',
    text: {
      tag: 'lark_md',
      content: isSuccess 
        ? '🎉 所有测试通过，系统运行正常！'
        : '⚠️ 发现失败用例，请查看详细报告'
    }
  });
  
  return {
    msg_type: 'interactive',
    card: {
      header: {
        title: { tag: 'plain_text', content: title },
        template
      },
      elements
    }
  };
}

// 发送通知
function sendNotification(card) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(card);
    
    // 解析 webhook URL
    const webhookUrl = FEISHU_WEBHOOK.replace('https://', '');
    const parts = webhookUrl.split('/');
    const hostname = parts[0];
    const path = '/' + parts.slice(1).join('/');
    
    const options = {
      hostname: hostname,
      port: 443,
      path: path,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data)
      }
    };
    
    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => {
        try {
          const result = JSON.parse(body);
          resolve({ response: res, result });
        } catch (e) {
          reject(new Error('Failed to parse response: ' + body));
        }
      });
    });
    
    req.on('error', (e) => {
      reject(e);
    });
    
    req.write(data);
    req.end();
  });
}

// 主函数
async function main() {
  console.log('='.repeat(60));
  console.log('🧪 飞书通知测试');
  console.log('='.repeat(60));
  
  if (!FEISHU_WEBHOOK) {
    console.log('❌ 飞书 Webhook 未配置');
    console.log('\n请在 .env.local 中配置:');
    console.log('FEISHU_WEBHOOK=https://open.feishu.cn/open-apis/bot/v2/hook/xxx');
    process.exit(1);
  }
  
  console.log(`\n📬 Webhook: ${FEISHU_WEBHOOK.substring(0, 50)}...`);
  console.log(`📊 测试数据:`);
  console.log(`   运行 ID: ${testData.runId}`);
  console.log(`   状态：${testData.status}`);
  console.log(`   通过率：${testData.passRate}%`);
  console.log(`   用例：${testData.passedCases}/${testData.totalCases}`);
  
  console.log('\n🚀 发送通知...');
  
  try {
    // 先用简单文本消息测试
    const textMsg = {
      msg_type: 'text',
      content: {
        text: `🧪 飞书通知测试\n\n测试执行：${testData.runId}\n状态：${testData.status}\n通过率：${testData.passRate}%\n\n来自 Quality-Hub`
      }
    };
    
    const { response, result } = await sendNotification(textMsg);
    
    console.log('\n📋 响应结果:');
    console.log(`   状态码：${response.statusCode}`);
    console.log(`   返回：${JSON.stringify(result)}`);
    
    if (response.statusCode === 200 && result.StatusCode === 0) {
      console.log('\n✅ 飞书通知测试通过！');
      console.log('请查看飞书群消息确认收到通知。');
      process.exit(0);
    } else {
      console.log('\n❌ 飞书通知测试失败');
      console.log('错误信息:', result.msg || result);
      process.exit(1);
    }
  } catch (error) {
    console.error('\n❌ 发送通知时出错:', error.message);
    process.exit(1);
  }
}

main();
