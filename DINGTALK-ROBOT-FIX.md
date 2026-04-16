# 钉钉机器人（逛逛助手）连接问题排查报告

**排查时间**: 2026-04-15 18:20  
**项目**: `/Users/yanghuangmei/.cursor/quality-hub`

---

## 当前状态

### ✅ 本地服务正常

| 服务 | 状态 | 端口/PID | 说明 |
|------|------|----------|------|
| Next.js | 运行中 | 3000 / 44780 | 质量分析服务 |
| DingTalk Stream | 运行中 | - / 12872, 4389 | 钉钉长连接服务 |

### ✅ 环境变量已配置

```bash
DINGTALK_APP_KEY=dingay2mqvcacmkqsgp5
DINGTALK_APP_SECRET=UtZYSIQPYz1vQ_OVoCuWyl6VDrJeHPT93eCrPAoSAHq648EEfbAR-yAmTBZr9vO_
DINGTALK_AGENT_ID=7707002
DINGTALK_BOT_NAME=逛逛助手
DINGTALK_STREAM_TOPIC=/v1.0/im/bot/messages/get
QUALITY_HUB_URL=http://127.0.0.1:3000
```

---

## 问题原因分析

根据代码分析和钉钉官方文档，使用 **Stream 模式** 时：

### Stream 模式工作原理

```
钉钉服务器 <--WebSocket长连接--> 本地 Stream 服务 <--HTTP--> Next.js API
```

**关键点**：
- Stream 模式**不需要公网回调地址**
- 通过 WebSocket 长连接接收消息
- 需要在钉钉开发者后台**订阅事件**

### 最可能的问题

#### 1. ⚠️ 事件订阅未配置（最可能）

在钉钉开发者后台，需要订阅机器人消息事件：

- **订阅方式**: Stream 模式
- **订阅事件**: `收到机器人消息` (`/v1.0/im/bot/messages/get`)

#### 2. ⚠️ 应用权限不足

需要确认应用有以下权限：
- `机器人消息接收` (im:bot)
- `发送工作通知`

#### 3. ⚠️ 应用未发布

企业内部应用需要**发布**后才能正常使用。

#### 4. ⚠️ 机器人未正确添加到群

- 确认群里已添加"逛逛助手"机器人
- 确认机器人名称与环境变量 `DINGTALK_BOT_NAME` 匹配

---

## 修复步骤

### 步骤 1: 登录钉钉开发者后台

访问：https://open-dev.dingtalk.com/

### 步骤 2: 找到应用

1. 进入「应用开发」→「企业内部应用」
2. 找到应用（AgentId: 7707002）

### 步骤 3: 配置事件订阅

1. 进入应用详情
2. 点击「事件订阅」标签
3. 订阅方式选择：**Stream 模式**
4. 添加事件：
   - 分类：机器人
   - 事件：**收到机器人消息**
   - 事件标识：`/v1.0/im/bot/messages/get`
5. 保存配置

### 步骤 4: 配置权限管理

1. 进入「权限管理」标签
2. 添加以下权限：
   - 机器人消息接收
   - 发送工作通知
3. 保存并发布

### 步骤 5: 发布应用

1. 进入「版本管理与发布」
2. 点击「发布应用」
3. 确认发布

### 步骤 6: 重启本地服务

```bash
# 停止现有服务
killall -9 node

# 重新启动
cd /Users/yanghuangmei/.cursor/quality-hub
npm run dev:local
# 新开终端
npm run dingtalk:stream
```

### 步骤 7: 测试

1. 在钉钉群里添加"逛逛助手"机器人
2. 在群里发送：`@逛逛助手 测试`
3. 观察是否收到回复

---

## 验证命令

### 检查服务是否运行

```bash
# 检查 Next.js
lsof -i :3000

# 检查 DingTalk Stream
ps aux | grep dingtalk-stream
```

### 查看 Stream 日志

```bash
# 手动启动查看日志
cd /Users/yanghuangmei/.cursor/quality-hub
node scripts/dingtalk-stream.js
```

看到类似日志表示正常：
```
[dingtalk-stream 2026-04-15T10:20:00.000Z] 准备连接钉钉 Stream { agentId: '7707002', ... }
[dingtalk-stream 2026-04-15T10:20:01.000Z] 钉钉 Stream 已连接，等待 @机器人 消息
```

---

## 其他可能的问题

### 问题：Stream 连接失败

**原因**: 网络问题或凭证错误

**解决**:
1. 检查 AppKey/AppSecret 是否正确
2. 检查网络连接（是否需要代理）
3. 查看控制台错误日志

### 问题：@机器人无响应

**原因**: 机器人名称不匹配

**解决**:
确认环境变量 `DINGTALK_BOT_NAME` 与群里显示的机器人名称一致：
```bash
DINGTALK_BOT_NAME=逛逛助手
```

### 问题：消息处理失败

**原因**: `/api/guangdada/analyze` 接口异常

**解决**:
1. 检查 Next.js 服务是否正常
2. 查看 `logs` 目录或控制台输出
3. 测试接口：`curl -X POST http://127.0.0.1:3000/api/guangdada/analyze -H "Content-Type: application/json" -d '{"text":"测试"}'`

---

## 联系支持

如问题仍未解决，可参考：
- 钉钉官方文档：https://open.dingtalk.com/document/
- 项目 README: `/Users/yanghuangmei/.cursor/quality-hub/README.md`

---

**下一步**: 请优先检查**钉钉开发者后台的事件订阅配置**，这是最常见的问题。
