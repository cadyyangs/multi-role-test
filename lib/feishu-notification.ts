/**
 * 飞书通知工具
 * 
 * 功能：
 * 1. 发送测试执行结果通知
 * 2. 支持自定义消息卡片
 * 3. 支持@指定接收人
 */

import fetch from 'node-fetch';

interface TestRunNotification {
  runId: string;
  environment: string;
  testType: string;
  status: 'success' | 'failure' | 'running';
  passRate?: number;
  totalCases?: number;
  passedCases?: number;
  failedCases?: number;
  durationMs?: number;
  startTime: string;
  endTime?: string;
  error?: string;
}

interface FeishuCard {
  msg_type: 'interactive' | 'text' | 'post';
  card?: {
    header: {
      title: {
        tag: 'plain_text' | 'lark_md';
        content: string;
      };
      template: 'blue' | 'wathet' | 'turquoise' | 'green' | 'yellow' | 'orange' | 'red' | 'carmine' | 'violet' | 'purple' | 'indigo' | 'grey';
    };
    elements: Array<{
      tag: string;
      [key: string]: any;
    }>;
  };
  content?: {
    text: string;
  };
  at?: {
    user_id?: string[];
    open_id?: string[];
    all?: boolean;
  };
}

/**
 * 构建测试通知卡片
 */
function buildTestNotificationCard(data: TestRunNotification): FeishuCard {
  const isSuccess = data.status === 'success';
  const isFailure = data.status === 'failure';
  
  // 标题和颜色
  const title = isSuccess ? '✅ 测试通过' : isFailure ? '❌ 测试失败' : '⏳ 测试执行中';
  const template = isSuccess ? 'green' : isFailure ? 'red' : 'blue';
  
  // 计算耗时
  const durationText = data.durationMs 
    ? `${(data.durationMs / 1000).toFixed(2)}秒`
    : '计算中...';
  
  // 通过率颜色
  let passRateColor = 'red';
  if (data.passRate !== undefined) {
    if (data.passRate >= 90) passRateColor = 'green';
    else if (data.passRate >= 70) passRateColor = 'yellow';
  }
  
  // 构建卡片内容
  const elements: any[] = [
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
  
  // 添加测试结果（如果有）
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
  
  // 添加错误信息（如果失败）
  if (isFailure && data.error) {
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
  
  // 添加操作按钮
  elements.push({
    tag: 'hr'
  });
  elements.push({
    tag: 'div',
    text: {
      tag: 'lark_md',
      content: isSuccess 
        ? '🎉 所有测试通过，系统运行正常！'
        : '⚠️  发现失败用例，请查看详细报告'
    }
  });
  
  // 添加查看详情按钮
  const qualityHubUrl = process.env.QUALITY_HUB_URL || 'http://localhost:3000';
  elements.push({
    tag: 'action',
    actions: [
      {
        tag: 'button',
        text: {
          tag: 'plain_text',
          content: '查看详细报告'
        },
        url: `${qualityHubUrl}/test-runs/${encodeURIComponent(data.runId)}`,
        type: 'primary'
      }
    ]
  });
  
  return {
    msg_type: 'interactive',
    card: {
      header: {
        title: {
          tag: 'plain_text',
          content: title
        },
        template
      },
      elements
    }
  };
}

/**
 * 发送飞书通知
 */
export async function sendFeishuNotification(
  data: TestRunNotification,
  options?: {
    webhook?: string;
    receivers?: string;
    enabled?: boolean;
  }
) {
  const webhook = options?.webhook || process.env.FEISHU_WEBHOOK;
  const enabled = options?.enabled !== false && process.env.FEISHU_ENABLED !== 'false';
  
  if (!enabled) {
    console.log('ℹ️  飞书通知已禁用');
    return { success: false, message: 'Notification disabled' };
  }
  
  if (!webhook) {
    console.warn('⚠️  飞书 Webhook 未配置');
    return { success: false, message: 'Webhook not configured' };
  }
  
  try {
    const card = buildTestNotificationCard(data);
    
    // 添加@接收人
    if (options?.receivers || process.env.FEISHU_RECEIVERS) {
      const receivers = options?.receivers || process.env.FEISHU_RECEIVERS;
      if (receivers && receivers.includes('@')) {
        card.at = {
          user_id: receivers.split(',').map(r => r.trim())
        };
      }
    }
    
    const response = await fetch(webhook, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(card)
    });
    
    const result = (await response.json()) as { StatusCode?: number; msg?: string };

    if (response.ok && result.StatusCode === 0) {
      console.log('📬 飞书通知已发送');
      return { success: true, message: 'Notification sent' };
    } else {
      console.error('❌ 飞书通知失败:', result);
      return { success: false, message: result.msg || 'Failed to send notification' };
    }
  } catch (error) {
    console.error('❌ 飞书通知错误:', error);
    return { 
      success: false, 
      message: error instanceof Error ? error.message : 'Unknown error'
    };
  }
}

/**
 * 发送简单文本通知（用于调试）
 */
export async function sendFeishuTextMessage(
  text: string,
  options?: {
    webhook?: string;
    atAll?: boolean;
  }
) {
  const webhook = options?.webhook || process.env.FEISHU_WEBHOOK;
  
  if (!webhook) {
    return { success: false, message: 'Webhook not configured' };
  }
  
  const message: any = {
    msg_type: 'text',
    content: { text }
  };
  
  if (options?.atAll) {
    message.at = { all: true };
  }
  
  try {
    const response = await fetch(webhook, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(message)
    });
    
    const result = (await response.json()) as { StatusCode?: number; msg?: string };

    if (response.ok && result.StatusCode === 0) {
      console.log('📬 飞书消息已发送');
      return { success: true };
    } else {
      return { success: false, message: result.msg };
    }
  } catch (error) {
    return { 
      success: false, 
      message: error instanceof Error ? error.message : 'Unknown error'
    };
  }
}

/**
 * 测试飞书通知
 */
export async function testFeishuNotification() {
  console.log('🧪 测试飞书通知...');
  
  const testData: TestRunNotification = {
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
  
  const result = await sendFeishuNotification(testData);
  
  if (result.success) {
    console.log('✅ 飞书通知测试通过');
  } else {
    console.log('❌ 飞书通知测试失败:', result.message);
  }
  
  return result;
}
