#!/usr/bin/env node

/**
 * Quality-Hub 质量回归测试执行脚本
 * 
 * 功能:
 * 1. 调用 multi-role-test 执行测试
 * 2. 将结果写入 quality-hub 数据库
 * 3. 发送飞书通知
 * 
 * 使用:
 * node scripts/run-qa-regression.js [--env <env>] [--test-types <types>]
 */

const { execSync } = require('child_process');
const https = require('https');
const path = require('path');
const fs = require('fs');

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

const QUALITY_HUB_URL = process.env.QUALITY_HUB_URL || 'http://localhost:3000';
const MULTI_ROLE_TEST_DIR = path.join(process.env.HOME, '.openclaw/workspace/multi-role-test');

// 飞书配置
const FEISHU_WEBHOOK = process.env.FEISHU_WEBHOOK;
const FEISHU_RECEIVERS = process.env.FEISHU_RECEIVERS;
const FEISHU_ENABLED = process.env.FEISHU_ENABLED !== 'false';

// 生成运行 ID（与 Web 新建测试一致：YYYY-MM-DD HH:mm:ss）
function generateRunId() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

// 创建测试执行记录
async function createTestRun(runId, options) {
  try {
    const response = await fetch(`${QUALITY_HUB_URL}/api/test-runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        runId,
        environment: options.env,
        testType: options.testTypes.join(','),
        triggerType: options.triggerType || 'manual',
      }),
    });
    
    if (!response.ok) {
      throw new Error(`Failed to create test run: ${response.statusText}`);
    }
    
    const data = await response.json();
    console.log('✅ 已创建测试执行记录');
    return data.testRun;
  } catch (error) {
    console.error('⚠️  创建测试记录失败:', error.message);
    throw error;
  }
}

// 更新测试执行结果
async function updateTestRun(runId, result) {
  try {
    const response = await fetch(`${QUALITY_HUB_URL}/api/test-runs/${encodeURIComponent(runId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(result),
    });
    
    if (!response.ok) {
      throw new Error(`Failed to update test run: ${response.statusText}`);
    }
    
    const data = await response.json();
    console.log('✅ 已更新测试执行结果');
    return data.testRun;
  } catch (error) {
    console.error('⚠️  更新测试结果失败:', error.message);
  }
}

// 保存测试结果
async function saveTestResults(runId, results) {
  try {
    const response = await fetch(`${QUALITY_HUB_URL}/api/test-results`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runId, results }),
    });
    
    if (!response.ok) {
      throw new Error(`Failed to save test results: ${response.statusText}`);
    }
    
    const data = await response.json();
    console.log(`✅ 已保存 ${data.count} 条测试结果`);
    return data;
  } catch (error) {
    console.error('⚠️  保存测试结果失败:', error.message);
  }
}

// 解析测试结果
function parseTestResults(runDir) {
  const results = [];
  
  try {
    // 读取 UI 测试结果
    const uiResultsFile = path.join(runDir, 'test-results.json');
    if (fs.existsSync(uiResultsFile)) {
      const uiResults = JSON.parse(fs.readFileSync(uiResultsFile, 'utf-8'));
      
      if (uiResults.tests && Array.isArray(uiResults.tests)) {
        uiResults.tests.forEach(test => {
          results.push({
            caseId: test.testId || `UI-${Date.now()}`,
            caseName: test.title,
            module: 'UI',
            status: test.status === 'passed' ? 'passed' : 'failed',
            durationMs: test.duration,
            errorMessage: test.error?.message,
          });
        });
      }
    }
    
    // 读取 API 测试结果
    const apiResultsFile = path.join(runDir, 'api-test-results.json');
    if (fs.existsSync(apiResultsFile)) {
      const apiResults = JSON.parse(fs.readFileSync(apiResultsFile, 'utf-8'));
      
      if (apiResults.tests && Array.isArray(apiResults.tests)) {
        apiResults.tests.forEach(test => {
          results.push({
            caseId: test.testId || `API-${Date.now()}`,
            caseName: test.title,
            module: 'API',
            status: test.status === 'passed' ? 'passed' : 'failed',
            durationMs: test.duration,
            errorMessage: test.error?.message,
          });
        });
      }
    }
  } catch (error) {
    console.error('⚠️  解析测试结果失败:', error.message);
  }
  
  return results;
}

// 执行测试
async function runTests(options) {
  const { requirement, env, testTypes } = options;
  
  console.log('🚀 开始执行质量回归测试...');
  console.log(`   环境：${env}`);
  console.log(`   类型：${testTypes.join(', ')}`);
  console.log(`   需求：${requirement}`);
  
  const startTime = Date.now();
  
  try {
    // 调用 multi-role-test
    const command = `node scripts/orchestrate.js -r "${requirement}" -e "${env}" -t ${testTypes.join(',')}`;
    
    console.log(`\n📋 执行命令：${command}`);
    console.log(`📁 工作目录：${MULTI_ROLE_TEST_DIR}`);
    console.log(`📄 需求文件：${requirement}`);
    
    // 验证文件存在
    if (!fs.existsSync(requirement)) {
      throw new Error(`需求文件不存在：${requirement}`);
    }
    
    execSync(command, {
      cwd: MULTI_ROLE_TEST_DIR,
      stdio: 'inherit',
      timeout: 600000,
      env: { ...process.env, HOME: process.env.HOME }
    });
    
    const endTime = Date.now();
    const duration = endTime - startTime;
    
    console.log(`\n✅ 测试执行完成，耗时：${(duration / 1000).toFixed(2)}s`);
    
    return {
      success: true,
      duration,
      startTime: new Date(startTime).toISOString(),
      endTime: new Date(endTime).toISOString()
    };
  } catch (error) {
    const endTime = Date.now();
    const duration = endTime - startTime;
    
    console.error('\n❌ 测试执行失败');
    console.error(error.message);
    
    return {
      success: false,
      duration,
      startTime: new Date(startTime).toISOString(),
      endTime: new Date(endTime).toISOString(),
      error: error.message
    };
  }
}

// 发送飞书通知
function sendFeishuNotification(card) {
  return new Promise((resolve, reject) => {
    const url = new URL(FEISHU_WEBHOOK);
    const data = JSON.stringify(card);
    
    const options = {
      hostname: url.hostname,
      port: 443,
      path: url.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': data.length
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
          reject(e);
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

// 发送飞书通知
async function sendNotification(runId, executionResult, testResults = null) {
  if (!FEISHU_ENABLED || !FEISHU_WEBHOOK) {
    console.log('ℹ️  飞书通知未启用');
    return;
  }
  
  const status = executionResult.success ? 'success' : 'failure';
  
  // 构建通知数据
  const notificationData = {
    runId,
    environment: options.env,
    testType: testTypes.join(','),
    status,
    startTime: executionResult.startTime,
    endTime: executionResult.endTime,
    durationMs: executionResult.duration,
    error: executionResult.error,
  };
  
  // 如果有测试结果，添加统计信息
  if (testResults && testResults.length > 0) {
    const total = testResults.length;
    const passed = testResults.filter(r => r.status === 'passed').length;
    const failed = total - passed;
    const passRate = total > 0 ? (passed / total) * 100 : 0;
    
    notificationData.totalCases = total;
    notificationData.passedCases = passed;
    notificationData.failedCases = failed;
    notificationData.passRate = passRate;
  }
  
  // 发送通知
  try {
    const card = buildNotificationCard(notificationData);
    const { response, result } = await sendFeishuNotification(card);
    
    if (response.statusCode === 200 && result.StatusCode === 0) {
      console.log('📬 飞书通知已发送');
    } else {
      console.warn('⚠️  飞书通知失败:', result);
    }
  } catch (error) {
    console.error('⚠️  发送飞书通知错误:', error.message);
  }
}

// 构建通知卡片
function buildNotificationCard(data) {
  const isSuccess = data.status === 'success';
  const title = isSuccess ? '✅ 测试通过' : '❌ 测试失败';
  const template = isSuccess ? 'green' : 'red';
  
  const durationText = data.durationMs 
    ? `${(data.durationMs / 1000).toFixed(2)}秒`
    : '-';
  
  let passRateColor = 'red';
  if (data.passRate !== undefined) {
    if (data.passRate >= 90) passRateColor = 'green';
    else if (data.passRate >= 70) passRateColor = 'yellow';
  }
  
  const elements = [
    {
      tag: 'div',
      text: {
        tag: 'lark_md',
        content: `**测试执行**: ${data.runId}\n` +
                 `**执行时间**: ${new Date(data.startTime).toLocaleString('zh-CN')}\n` +
                 `**环境**: ${data.environment} | **类型**: ${data.testType}\n` +
                 `**耗时**: ${durationText}`
      }
    }
  ];
  
  if (data.totalCases !== undefined) {
    elements.push({
      tag: 'div',
      text: {
        tag: 'lark_md',
        content: `**测试结果**:\n` +
                 `总计：${data.totalCases} | ` +
                 `<font color="green">通过：${data.passedCases}</font> | ` +
                 `<font color="red">失败：${data.failedCases}</font>\n` +
                 `**通过率**: <font color="${passRateColor}">${data.passRate?.toFixed(1)}%</font>`
      }
    });
  }
  
  if (data.status === 'failure' && data.error) {
    elements.push({
      tag: 'hr'
    });
    elements.push({
      tag: 'div',
      text: {
        tag: 'lark_md',
        content: `**错误信息**:\n${data.error.substring(0, 200)}${data.error.length > 200 ? '...' : ''}`
      }
    });
  }
  
  elements.push({ tag: 'hr' });
  elements.push({
    tag: 'div',
    text: {
      tag: 'lark_md',
      content: isSuccess 
        ? '🎉 所有测试通过，系统运行正常！'
        : '⚠️  发现失败用例，请查看详细报告'
    }
  });
  
  elements.push({
    tag: 'action',
    actions: [
      {
        tag: 'button',
        text: { tag: 'plain_text', content: '查看详细报告' },
        url: `${QUALITY_HUB_URL}/test-runs/${encodeURIComponent(data.runId)}`,
        type: 'primary'
      }
    ]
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

// 主函数
async function main() {
  console.log('='.repeat(60));
  console.log('🧪 Quality-Hub 质量回归测试');
  console.log('='.repeat(60));
  
  if (FEISHU_ENABLED && FEISHU_WEBHOOK) {
    console.log('📬 飞书通知：已启用');
  } else {
    console.log('ℹ️  飞书通知：未启用');
  }
  
  const args = process.argv.slice(2);
  const options = {
    requirement: 'requirements/auto-test.md',
    env: 'dev',
    testTypes: ['ui', 'api'],
    triggerType: 'manual',
  };
  
  // 解析参数
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--requirement' || args[i] === '-r') {
      let reqPath = args[++i];
      // 如果是相对路径，转换为绝对路径
      if (!reqPath.startsWith('/')) {
        reqPath = path.join(process.cwd(), reqPath);
      }
      options.requirement = reqPath;
    } else if (args[i] === '--env' || args[i] === '-e') {
      // 环境名称映射
      let envValue = args[++i];
      const envMap: any = {
        'dev': 'dev',
        'development': 'dev',
        'test': 'dev',
        'stage': 'stage',
        'staging': 'stage',
        'pre': 'stage',
        'pro': 'pro',
        'prod': 'pro',
        'production': 'pro'
      };
      options.env = envMap[envValue] || envValue;
    } else if (args[i] === '--test-types' || args[i] === '-t') {
      options.testTypes = args[++i].split(',');
    } else if (args[i] === '--trigger' || args[i] === '-T') {
      options.triggerType = args[++i];
    }
  }
  
  const runId = generateRunId();
  console.log(`\n🆔 运行 ID: ${runId}`);
  
  try {
    // 创建数据库记录
    await createTestRun(runId, options);
    
    // 执行测试
    const executionResult = await runTests(options);
    
    // 解析测试结果
    const resultsDir = path.join(MULTI_ROLE_TEST_DIR, 'results');
    const testResults = parseTestResults(resultsDir);
    
    // 保存测试结果
    if (testResults.length > 0) {
      await saveTestResults(runId, testResults);
      
      // 计算统计
      const total = testResults.length;
      const passed = testResults.filter(r => r.status === 'passed').length;
      const failed = total - passed;
      const passRate = total > 0 ? (passed / total) * 100 : 0;
      
      // 更新执行状态
      await updateTestRun(runId, {
        status: executionResult.success ? 'success' : 'failure',
        endTime: executionResult.endTime,
        durationMs: executionResult.duration,
        totalCases: total,
        passedCases: passed,
        failedCases: failed,
        passRate,
      });
      
      // 发送飞书通知
      await sendNotification(runId, executionResult, testResults);
    } else {
      // 没有测试结果，只更新执行状态
      await updateTestRun(runId, {
        status: executionResult.success ? 'success' : 'failure',
        endTime: executionResult.endTime,
        durationMs: executionResult.duration,
      });
      
      // 发送飞书通知
      await sendNotification(runId, executionResult);
    }
    
    console.log('\n' + '='.repeat(60));
    console.log('✅ 质量回归测试完成');
    console.log('='.repeat(60));
    console.log(`\n📊 查看结果：${QUALITY_HUB_URL}/test-runs/${encodeURIComponent(runId)}`);
    
    process.exit(executionResult.success ? 0 : 1);
  } catch (error) {
    console.error('\n💥 未捕获的错误:', error);
    process.exit(1);
  }
}

main();
