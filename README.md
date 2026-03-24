# 质量资料管理（quality-hub）

基于 OKR「AI 驱动的质量体系建设」的质量资料管理网站，统一管理**规则知识库**与**问题场景与 SOP**。不接 LLM，无测试用例模块。

## 功能模块

- **规则知识库**：覆盖 6 大平台（淘宝/天猫、京东、拼多多、抖音、快手、微信小店）核心规则，支持按平台筛选、导入导出
- **问题场景与 SOP**：梳理客服 Top 10 高频问题，形成标准化排查 SOP，支持频率排序与 SOP 编辑
- **智能生成测试用例**：调用 LLM 生成（输入 Confluence 链接 / 图片 / 描述，一键生成并导入）

## 技术栈

- Next.js 14、React 18、TypeScript
- Tailwind CSS、Prisma、SQLite

## 环境要求

- **Node.js 18+**（推荐 18.17 或 20.x）

## 启动

```bash
cd quality-hub
npm install
npx prisma generate
npx prisma db push
npm run dev
```

访问 http://localhost:3000。局域网访问：已配置 `--hostname 0.0.0.0`，可通过本机 IP 访问。

## Confluence 读取（可选）

若需从 Confluence 读取文档（如配合 `/read-confluence` 或后续同步功能），需配置认证。详见 [CONFLUENCE_ENV.md](docs/CONFLUENCE_ENV.md)。

**推荐**（密码不落盘）：仅配置 `.env.local` 中的 `CONFLUENCE_DOMAIN`，运行时加 `-i` 交互输入密码：

```bash
cd quality-hub
npm run confluence -- -i read PAGE_ID --format markdown
```

也可将用户名/密码写入 `.env.local`（不推荐，涉及隐私与过期问题）。详见 [CONFLUENCE_ENV.md](docs/CONFLUENCE_ENV.md)。

## 目录结构

- `app/rules/` — 规则知识库 CRUD
- `app/problem-scenarios/` — 问题场景与 SOP CRUD
- `app/api/rules/` — 规则 API
- `app/api/problem-scenarios/` — 问题场景 API
