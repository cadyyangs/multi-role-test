# 🎯 钉钉机器人智能回复功能说明

**更新时间:** 2026-04-20 15:35 (Asia/Shanghai)

---

## 📋 功能概述

`@逛逛助手` 现在可以**智能识别**消息类型，自动选择最合适的处理方式：

1. **问题分析模式** - 针对业务问题，走逛答答专业分析链路
2. **通用聊天模式** - 针对日常对话，调用 OpenClaw Agent 智能回复

---

## 🔍 智能判断逻辑

### 问题分析模式 📊

当消息包含以下关键词时，自动进入问题分析模式：

| 类别 | 关键词 |
|------|--------|
| 错误相关 | 错误、失败、报错、异常、提示、崩溃、卡住、没反应 |
| 疑问词 | 怎么办、为什么、怎么弄、如何解决、咋办、为啥、怎么回事 |
| 业务操作 | 商品、类目、复制、导入、上货、搬家、裂变、克隆 |
| 电商平台 | 抖音、淘宝、天猫、京东、拼多多、小红书、微信 |
| 业务数据 | ID、宝贝、订单、活动、sku、库存、价格 |

**处理流程：**
```
问题分析 → 知识库匹配 → 代码分析 → LLM 生成排查建议
```

**示例：**
```
@逛逛助手 抖音复制商品失败，提示类目不符合
@逛逛助手 导入上货报错：商品 ID 不存在
@逛逛助手 商品克隆后库存不对，怎么办？
@逛逛助手 为什么无法同步库存？
```

---

### 通用聊天模式 💬

当消息**不包含**上述关键词时，进入通用聊天模式：

**处理流程：**
```
通用对话 → OpenClaw Agent → LLM 直接回复
```

**示例：**
```
@逛逛助手 你好
@逛逛助手 今天天气怎么样
@逛逛助手 帮我写个函数
@逛逛助手 讲讲你的爱好
@逛逛助手 你是谁
```

---

## 🧪 测试结果

关键词匹配测试：**13/13 通过** ✅

### 问题分析类（正确识别）
- ✅ "抖音复制商品失败，提示类目不符合"
- ✅ "导入上货报错：商品 ID 不存在"
- ✅ "商品克隆后库存不对，怎么办？"
- ✅ "1688 搬家到抖音，价格显示异常"
- ✅ "裂变商品失败，错误码 110210112"
- ✅ "为什么无法同步库存？"
- ✅ "淘宝天猫京东拼多多都不行"

### 通用聊天类（正确识别）
- ✅ "你好"
- ✅ "今天天气怎么样"
- ✅ "帮我写个函数"
- ✅ "讲讲你的爱好"
- ✅ "你是谁"
- ✅ "早上好"

---

## 🚀 使用方式

### 1. 启动机器人

```bash
cd /Users/yanghuangmei/.cursor/quality-hub
source ~/.nvm/nvm.sh && nvm use 22
node scripts/dingtalk-stream.js
```

### 2. 在钉钉中测试

**问题分析：**
```
@逛逛助手 抖音
ID：小抖即时速达
从小时达授权复制商品到抖音，提示：商品类目不符合平台规则
```

**通用聊天：**
```
@逛逛助手 你好，介绍一下你自己
@逛逛助手 帮我写一个 JavaScript 排序函数
```

---

## 🔧 技术实现

### 核心代码

**文件：** `lib/dingtalk-guangdada.js`

```javascript
// 问题分析类关键词
const TROUBLESHOOTING_KEYWORDS = [
    '错误', '失败', '报错', '问题', '异常', '提示',
    '商品', '类目', '复制', '导入', '上货', '搬家',
    '抖音', '淘宝', '天猫', '京东', '拼多多',
    // ... 更多关键词
];

// 判断是否是问题分析类问题
function isTroubleshootingQuestion(text) {
    const normalized = text.toLowerCase();
    return TROUBLESHOOTING_KEYWORDS.some((keyword) =>
        normalized.includes(keyword.toLowerCase()),
    );
}

// 根据问题类型选择处理模式
function parseExecutionRequest(text) {
    const isTroubleshooting = isTroubleshootingQuestion(normalized);
    return {
        mode: isTroubleshooting ? 'knowledge' : 'openclaw',
        cleanedText: normalized,
    };
}
```

### 处理流程

```javascript
async function processDingTalkRobotMessage(message) {
    // ... 消息解析 ...
    
    if (executionRequest.mode === 'knowledge') {
        // 问题分析模式：走逛答答分析链路
        const analysis = await analyzeByQualityHub(text, 'knowledge');
        replyText = buildReplyText(analysis);
    } else {
        // 通用聊天模式：调用 OpenClaw Agent
        const agentResult = await invokeOpenClawAgent({ message: text });
        replyText = agentResult.text;
    }
    
    await replyBySessionWebhook(message, replyText);
}
```

---

## 📝 自定义关键词

如需添加或修改关键词，编辑 `lib/dingtalk-guangdada.js`：

```javascript
const TROUBLESHOOTING_KEYWORDS = [
    // 添加你的关键词
    '你的关键词',
];
```

---

## ✅ 总结

现在 `@逛逛助手` 具备**智能对话能力**：
- ✅ 自动识别业务问题，提供专业排查建议
- ✅ 支持通用聊天，回答各种问题
- ✅ 无需记忆指令，自然对话即可
- ✅ 关键词可灵活配置

**让机器人更懂你！** 🎉
