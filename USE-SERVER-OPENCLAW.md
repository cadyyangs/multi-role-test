# 使用服务器上的 OpenClaw

**飞牛地址：** `http://172.16.2.210:5666`  
**Control UI：** `http://172.16.2.210:5666/app/trim-openclaw/default/chat?session=main`

---

## 当前结论

quality-hub 已支持把 OpenClaw 调用切到服务器侧，但这里要区分两种远程形态：

1. **另一台 quality-hub**
   可直接用 `GUANGDADA_OPENCLAW_REMOTE_URL + GUANGDADA_OPENCLAW_REMOTE_PATH=/api/openclaw/chat`。

2. **飞牛 trim-openclaw Control UI**
   浏览器侧主通道是 **Gateway WebSocket**，不是简单的 `POST /api/agent/execute`。  
   当前仓库里保留的是「远程 HTTP 封装 + Cookie」方案，所以必须确认服务端存在可兼容的 HTTP 接口；否则直接把 Control UI 路由当作 HTTP API 会返回 `404 Not Found`。

---

## 推荐配置

`.env.local`：

```bash
# 仅走服务器 OpenClaw，禁止回退本机 npx openclaw
GUANGDADA_OPENCLAW_DISABLE_LOCAL_CLI=1
GUANGDADA_OPENCLAW_AGENT_ID=main
GUANGDADA_OPENCLAW_TIMEOUT_SEC=180

# 飞牛 trim-openclaw 的整段地址
GUANGDADA_OPENCLAW_REMOTE_CHAT_URL=http://172.16.2.210:5666/app/trim-openclaw/default/chat?session=main

# 飞牛登录后的 Cookie（勿提交到 Git）
GUANGDADA_OPENCLAW_REMOTE_COOKIE="..."

# 可选：探测 control-ui-config 时显式指定 trim 根
# GUANGDADA_OPENCLAW_FEINIU_BASE=http://172.16.2.210:5666/app/trim-openclaw/default
```

---

## 实际调用链路

### 钉钉 / 逛答答

```text
钉钉消息
  -> 本机 quality-hub /api/openclaw/chat
  -> invokeOpenClawAgent()
  -> 远程 HTTP（带 Cookie / Bearer）
```

说明：

- 若配置了 `GUANGDADA_OPENCLAW_REMOTE_CHAT_URL`，钉钉默认仍先打 **本机** `QUALITY_HUB_URL/api/openclaw/chat`，由 Next 再转发到远程。
- 这样可以避免把飞牛根地址误当作 `GUANGDADA_OPENCLAW_REMOTE_URL` 去拼 `/api/openclaw/chat` 而导致 404。

### Control UI

探测结果表明：

- `GET /app/trim-openclaw/default/__openclaw/control-ui-config.json` 可返回：
  - `basePath=/app/trim-openclaw/default`
  - `assistantAgentId=main`
- 浏览器 UI 使用的 Gateway 提示地址为：
  - `ws://172.16.2.210:5666/app/trim-openclaw/default`

这说明 **Control UI 主通道是 WebSocket Gateway**。若要程序直接模拟浏览器聊天，不能只拿 Cookie 去 `POST /chat`，通常还要 Gateway token / device token。

---

## 自检命令

### 1. 探测飞牛会话与 UI 配置

```bash
npm run probe:openclaw-feiniu
```

用于确认：

- Cookie 是否有效
- `basePath`
- `assistantAgentId`
- Gateway WebSocket 参考地址

### 2. 测试与钉钉一致的 OpenClaw 调用

```bash
npm run test:dingtalk-openclaw
```

### 3. 测试钉钉默认 HTTP 路径

需先启动本机 `npm run dev`：

```bash
npm run test:dingtalk-openclaw:http
```

---

## 常见错误

### 401 / missing_credentials

说明飞牛登录态未带上。处理方式：

1. 浏览器登录飞牛；
2. DevTools -> Network 复制整段 Cookie；
3. 写入 `GUANGDADA_OPENCLAW_REMOTE_COOKIE`；
4. 重启 `npm run dev` 和 `npm run dingtalk:stream`。

### 404 Not Found

若请求地址是：

`http://172.16.2.210:5666/app/trim-openclaw/default/chat?session=main`

这通常说明你打到的是 **Control UI 路由**，而不是兼容 HTTP POST 的聊天 API。  
此时应：

1. 在浏览器里真实发一条消息；
2. 用 DevTools Network 找到实际消息接口；
3. 再把该接口映射到 `GUANGDADA_OPENCLAW_REMOTE_CHAT_URL`，或保留本机 `/api/openclaw/chat` 转发到一个已知可用的远程 HTTP 封装。

---

## 截图对应检查点

你发的控制台截图里可以确认：

- Agent 为 `main (default)`；
- Workspace 已挂载；
- Model Selection 是 `bafang/GLM-5`；
- `assistantAgentId` 与当前 `.env.local` 的 `GUANGDADA_OPENCLAW_AGENT_ID=main` 是一致的。

若 Control UI 里修改了模型配置，记得点击 **Reload Config / Save**，并重新验证 `probe:openclaw-feiniu` 与 `test:dingtalk-openclaw`。

---

## 切回本机

如需恢复本机 OpenClaw：

```bash
# 注释或删除以下远程配置
# GUANGDADA_OPENCLAW_REMOTE_CHAT_URL=...
# GUANGDADA_OPENCLAW_REMOTE_COOKIE=...

# 关闭禁止本机 CLI
# GUANGDADA_OPENCLAW_DISABLE_LOCAL_CLI=1

# 恢复本机 CLI 相关项
# GUANGDADA_OPENCLAW_CMD=npx --yes openclaw agent --local
# GUANGDADA_OPENCLAW_WORKDIR=/Users/you/.openclaw/workspace
# GUANGDADA_NODE_BIN_DIR=/Users/you/.nvm/versions/node/v22.22.0/bin
```
