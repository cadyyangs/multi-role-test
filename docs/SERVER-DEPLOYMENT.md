# quality-hub 服务器部署说明

这份说明按当前项目真实结构整理，目标是把 `quality-hub` 部署到一台云机器上，并同时运行：

- Web/API 服务：Next.js
- 钉钉 Stream 常驻进程：接收 `@逛逛助手` 消息并转给逛答答分析

## 1. 当前部署形态

`quality-hub` 不是单进程应用，至少包含两段：

- Web 服务
  - 提供页面和 API
  - 启动命令：`npm run start`
- 钉钉 Stream 进程
  - 常驻连接钉钉 Stream
  - 启动命令：`npm run dingtalk:stream`

如果只启动 Web 服务，不启动 Stream，钉钉机器人不会收到群消息。

## 2. 服务器建议配置

最小建议：

- CPU：2 核
- 内存：4 GB
- 磁盘：40 GB
- 系统：Ubuntu 22.04 LTS

如果后续要长期运行 Playwright 自动化，建议提升到：

- CPU：4 核
- 内存：8 GB

## 3. 运行环境依赖

必需：

- Node.js 18.17+
- npm
- Prisma CLI

推荐直接使用：

- Node.js 18.20.x LTS

如果需要跑 Playwright 自动化，还需要：

- Chromium 及其 Linux 依赖
- 可选代理配置

## 4. 当前项目里的关键依赖

- Next.js 14
- React 18
- Prisma + SQLite
- dingtalk-stream
- playwright
- xlsx

## 5. 数据与落盘目录

当前项目不是纯无状态服务，以下目录和文件需要考虑持久化：

- 数据库文件：
  - `prisma/dev.db`
- 上传文件：
  - `public/uploads`
  - `public/uploads/task-description`
- 自动化截图：
  - `screenshots`

如果服务器会重建或换盘，这些内容需要备份或挂载持久磁盘。

## 6. 数据库说明

当前 Prisma 使用的是 SQLite：

- `provider = "sqlite"`
- `url = "file:./dev.db"`

这意味着：

- 适合单机部署
- 不适合多实例同时写入
- 不适合后续做水平扩容

如果只是先把逛答答跑起来，SQLite 可以先用。
如果后面要长期线上使用，建议迁移到 PostgreSQL。

## 7. 需要的环境变量

至少需要：

- `NODE_ENV=production`
- `PORT=3000`
- `QUALITY_HUB_URL=http://127.0.0.1:3000`
- `OPENAI_API_KEY`
- `OPENAI_API_BASE`
- `DINGTALK_APP_KEY`
- `DINGTALK_APP_SECRET`
- `DINGTALK_AGENT_ID`

常用可选项：

- `DINGTALK_BOT_NAME=逛逛助手,逛答答`
- `DINGTALK_STREAM_DEBUG=0`
- `DINGTALK_STREAM_TOPIC=/v1.0/im/bot/messages/get`
- `DINGTALK_STREAM_USE_PROXY=0`

如果要启用这些功能，再补对应变量：

- PingCode 提单
- Confluence
- Playwright 自动化

建议在服务器上使用：

- `.env.production`

不要把生产密钥写进 `.env.example`。

## 8. 服务器首次部署步骤

### 8.1 安装 Node.js

推荐：

```bash
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v
npm -v
```

### 8.2 拉代码

```bash
cd /srv
git clone <你的仓库地址> quality-hub
cd quality-hub
```

### 8.3 安装依赖

```bash
npm ci
```

### 8.4 准备环境变量

```bash
cp .env.example .env.production
```

然后按实际情况填写：

- 大模型
- 钉钉机器人
- 可选的 PingCode / Confluence / Playwright

### 8.5 初始化数据库

```bash
npx prisma generate
npx prisma db push
```

### 8.6 构建

```bash
npm run build
```

## 9. 生产启动方式

### 9.1 Web 服务

```bash
NODE_ENV=production PORT=3000 npm run start
```

### 9.2 钉钉 Stream 进程

```bash
NODE_ENV=production npm run dingtalk:stream
```

推荐使用 `pm2` 或 `systemd` 管理这两个进程，不要手工开两个终端。

## 10. PM2 推荐方式

仓库里已经附了一份模板：

- `deploy/ecosystem.config.cjs`

使用方式：

```bash
npm install -g pm2
pm2 start deploy/ecosystem.config.cjs
pm2 save
pm2 startup
```

## 11. Nginx 反向代理

仓库里附了一份模板：

- `deploy/nginx/quality-hub.conf`

常见做法：

- 对外暴露 `80/443`
- Nginx 反代到 `127.0.0.1:3000`
- 设置 `client_max_body_size 20m`

因为当前上传接口最大文件 15MB，20MB 比较稳妥。

## 12. 如果要启用 Playwright 自动化

部署机上额外执行：

```bash
npx playwright install --with-deps chromium
```

如果是 Ubuntu，也可以提前装系统依赖。

注意：

- Playwright 会访问外部站点
- 某些环境需要配置代理
- 会产生截图文件

## 13. 服务器需要放行的网络

至少需要出网访问：

- `api.dingtalk.com`
- `oapi.dingtalk.com`
- 你的大模型服务地址
  - 例如 `dashscope.aliyuncs.com`
  - 或 OpenAI 兼容网关

如果启用其他能力，还要放行：

- PingCode
- Confluence
- 各业务站点与 Playwright 目标站点

## 14. 上线前检查清单

- Node.js 版本 >= 18.17
- `npm ci` 成功
- `npx prisma generate` 成功
- `npx prisma db push` 成功
- `npm run build` 成功
- `NODE_ENV=production npm run start` 成功
- `NODE_ENV=production npm run dingtalk:stream` 成功
- Web 服务固定在 `3000`
- `QUALITY_HUB_URL=http://127.0.0.1:3000`
- Nginx 可正常转发
- 上传目录具备写权限
- 数据库文件具备写权限
- 云机能访问钉钉外网接口

## 15. 当前风险提醒

当前钉钉 Stream 接入代码已经落在项目里，但最近联调时，钉钉网关曾返回过 `400 systemError`。

这说明：

- 本地代码已经具备接入能力
- 但正式上云前，仍建议先在服务器上单独验证一次 Stream 能否稳定建立连接

建议先在服务器上跑：

```bash
NODE_ENV=production DINGTALK_STREAM_DEBUG=1 npm run dingtalk:stream
```

确认出现：

- `钉钉 Stream 已连接，等待 @机器人 消息`

再把机器人拉进正式测试群。
