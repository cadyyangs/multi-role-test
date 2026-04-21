# OpenClaw 配置报告 - 逛答答

**生成时间:** 2026-04-20 15:21 (Asia/Shanghai)  
**项目:** `/Users/yanghuangmei/.cursor/quality-hub`

---

## ✅ 配置状态总览

| 组件 | 状态 | 版本/配置 |
|------|------|----------|
| Node.js | ✅ 已升级 | v22.22.0 (原 v18.16.0) |
| OpenClaw CLI | ✅ 已安装 | 2026.4.15 (041266a) |
| OpenClaw Gateway | ✅ 运行中 | pid 3921, port 18789 |
| OpenClaw Agent | ✅ 已配置 | `main` (default) |
| 飞书渠道 | ✅ 已启用 | 2 个机器人运行中 |
| 钉钉配置 | ✅ 已配置 | 逛逛助手 |
| 百炼 API | ✅ 已配置 | qwen-plus |

---

## 📋 环境变量配置

### OpenClaw 相关
```bash
GUANGDADA_OPENCLAW_CMD=npx --yes openclaw agent --local
GUANGDADA_OPENCLAW_AGENT_ID=main
GUANGDADA_OPENCLAW_TIMEOUT_SEC=180
GUANGDADA_OPENCLAW_WORKDIR=/Users/yanghuangmei/.cursor/quality-hub
OPENCLAW_RUN_CMD=node /Users/yanghuangmei/.cursor/quality-hub/scripts/openclaw-invoke-role.js
```

### LLM 配置
```bash
OPENAI_API_KEY=sk-sp-03c60d16cb6744afa96e8af5bdc66a3f
OPENAI_API_BASE=https://dashscope.aliyuncs.com/compatible-mode/v1
OPENAI_MODEL=qwen-plus
```

### 钉钉机器人配置
```bash
DINGTALK_APP_KEY=dingdhzfcyupfbh7hjjk
DINGTALK_APP_SECRET=Y5PbT3Z8N-6tDeZd8yPSn5obGYZjjPMoSh-JuAm-pris5Q7hOJ6pEnvdsHgF3WVj
DINGTALK_AGENT_ID=4485572932
DINGTALK_BOT_NAME=逛逛助手
DINGTALK_STREAM_TOPIC=/v1.0/im/bot/messages/get
DINGTALK_OPENCLAW_PREFIXES=#openclaw,#agent,/openclaw,/agent
```

---

## 🤖 OpenClaw Agent 配置

**Agent:** `main` (default)  
**工作目录:** `~/.openclaw/workspace`  
**模型:** `bailian/qwen3.5-plus`  
**渠道:**
- Feishu default (OpenClaw AI 助手): ✅ configured
- Feishu xiaomu (小沐机器人): ✅ configured

---

## 💬 钉钉机器人集成

### 消息处理流程

```
钉钉消息 → scripts/dingtalk-stream.js
          ↓
    lib/dingtalk-guangdada.js
          ↓
    判断问题类型
          ↓
    ┌─────────────────┬─────────────────┐
    │  问题分析模式   │   通用聊天模式   │
    └─────────────────┴─────────────────┘
          ↓                    ↓
    POST /api/guangdada/   invokeOpenClawAgent
          ↓                    ↓
    lib/guangdada.ts      OpenClaw Agent
          ↓                    ↓
    [知识库匹配] →         [LLM 直接回复]
    [代码分析] →
    [LLM 分析]
          ↓                    ↓
    返回分析结果 → 钉钉机器人回复
```

### 触发条件

消息满足以下任一条件时被处理：
1. **@机器人** - 消息中包含 `@逛逛助手` 或 `@逛答答`
2. **OpenClaw 前缀** - 消息以 `#openclaw`、`#agent`、`/openclaw`、`/agent` 开头
3. **在 @ 列表中** - 机器人在消息的 @ 用户列表中

### 处理模式判断

**问题分析模式** (走逛答答分析链路) - 包含以下关键词：
- 错误相关：`错误` `失败` `报错` `异常` `提示` `崩溃` `卡住` `没反应`
- 疑问词：`怎么办` `为什么` `怎么弄` `如何解决` `咋办` `为啥` `怎么回事`
- 业务词：`商品` `类目` `复制` `导入` `上货` `搬家` `裂变` `克隆`
- 平台词：`抖音` `淘宝` `天猫` `京东` `拼多多` `小红书` `微信`
- 数据词：`ID` `宝贝` `订单` `活动` `sku` `库存` `价格`

**通用聊天模式** (调用 OpenClaw Agent) - 不包含上述关键词的消息，例如：
- "你好"
- "今天天气怎么样"
- "帮我写个函数"
- "讲讲你的爱好"

### 支持的消息类型
- ✅ 文本消息
- ✅ 富文本消息（含图片）
- ✅ 图片消息

---

## 🔧 使用方式

### 1. 与钉钉机器人聊天

在钉钉群聊或私聊中：

```
@逛逛助手 抖音
ID：小抖即时速达
从小时达授权复制商品到抖音，提示：获取商品信息失败:未知错误:110210112:商品类目不符合平台规则
```

### 2. 使用 OpenClaw 深度分析

```
#openclaw 帮我分析这个问题：[问题描述]
```

这会触发 `invokeOpenClawAgent` 调用本机 OpenClaw Agent 进行深度分析。

### 3. 启动钉钉流式机器人

```bash
cd /Users/yanghuangmei/.cursor/quality-hub
source ~/.nvm/nvm.sh && nvm use 22
node scripts/dingtalk-stream.js
```

或后台运行：
```bash
bash scripts/run-dingtalk-stream.sh
```

---

## ⚠️ 注意事项

### 1. Node.js 版本
- **要求:** v22.12+
- **当前:** v22.22.0 ✅
- **切换命令:** `source ~/.nvm/nvm.sh && nvm use 22`

### 2. Gateway 服务
- **状态:** 运行中 (pid 3921)
- **端口:** 18789 (仅本地访问)
- **日志:** `/tmp/openclaw/openclaw-2026-04-20.log`

### 3. 知识库完整性
- 当前缺少"商品类目不符合平台规则"相关知识库记录
- 建议补充错误码 `110210112` 的处理方案

---

## 🧪 测试命令

### 测试 API 接口
```bash
curl -X POST http://127.0.0.1:3000/api/guangdada/analyze \
  -H "Content-Type: application/json" \
  -d '{"text": "抖音\nID：小抖即时速达\n从小时达授权复制商品到抖音，提示：商品类目不符合平台规则", "manualOwner": {"name": "沐汐", "userId": "test"}}'
```

### 测试 OpenClaw Agent
```bash
source ~/.nvm/nvm.sh && nvm use 22
npx openclaw agent --local --agent main --message "你好" --timeout 60 --json
```

### 检查 Gateway 状态
```bash
openclaw gateway status
openclaw channels status
```

---

## 📚 相关文件

| 文件 | 说明 |
|------|------|
| `lib/openclaw-agent.ts` | OpenClaw Agent 调用模块 |
| `lib/guangdada.ts` | 逛答答核心分析逻辑 |
| `lib/dingtalk-guangdada.js` | 钉钉消息处理 |
| `scripts/dingtalk-stream.js` | 钉钉流式机器人启动脚本 |
| `app/api/guangdada/analyze/route.ts` | 分析 API 接口 |

---

## ✅ 结论

**逛答答已完全具备 OpenClaw 能力**，可以：
1. ✅ 通过钉钉机器人接收消息
2. ✅ 调用知识库进行问题匹配
3. ✅ 调用代码仓库进行分析
4. ✅ 调用 LLM (qwen-plus) 生成回复
5. ✅ 可选调用 OpenClaw Agent 进行深度分析

**配置已完成，可以直接使用！**
