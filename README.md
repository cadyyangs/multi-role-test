# quality-hub（QA 工作室）

面向「AI 驱动的质量体系建设」的**质量工作台**：沉淀规则与 SOP、管理用例与自动化执行，并做趋势与质量分析。前端为 Next.js 全栈应用，测试执行基于 **Playwright**，数据层 **Prisma + SQLite**。

## 功能模块细表

### 顶部导航（`app/layout.tsx`）

与站内顶栏一致，便于对照路由。

| 导航名称 | 路径 | 说明 |
| --- | --- | --- |
| 首页 | `/` | 模块入口聚合、快捷跳转 |
| 知识库 | `/rules` | 多平台电商规则，筛选、导入导出 |
| 我的 skill | `/my-agents` | 列举本机 Skill（`*.skill` / `SKILL.md`），工作区与 Cursor 目录 |
| AI 用例 | `/test-cases` | 用例库 CRUD、生成、导入与导出 |
| AI-test | `/test-runs` | Playwright 任务列表、历史执行 |
| 趋势分析 | `/test-trends` | 按日统计、库内/内置拆分、`caseSource`、图表与最近执行汇总 |
| 质量分析 | `/quality-analysis` | PingCode 缺陷与质量指标（季度/年度等，见页面） |
| 问题 SOP | `/problem-scenarios` | 问题场景与排查 SOP 录入、编辑、排序 |
| 智能排查 | `/service-agent` | 基于 SOP 匹配 + LLM 给出排查结论 |
| 排查工具 | `/troubleshoot-tools` | Schema 查询、CSV 辅助等快捷工具 |

### 子页面与未进顶栏的入口

| 路径 | 说明 |
| --- | --- |
| `/test-runs/create` | 新建测试任务（平台、用例勾选、启动执行） |
| `/test-runs/[runId]` | 单次执行详情与结果 |
| `/defect-analysis` | 基于 `test-stats` 的缺陷/执行统计视图（与质量分析侧重点不同） |
| `/test-status` | 拉取 `/api/test-runs` 原始 JSON，便于联调 |
| `/efficiency` | 提效规划总览（痛点 → 子模块） |
| `/efficiency/automation` | 自动化回归相关说明 |
| `/efficiency/mock-contract` | Mock 与契约测试方向 |
| `/efficiency/test-data` | 造数与数据隔离 |
| `/efficiency/visual-playback` | 视觉 / 流量回放方向 |
| `/confluence` | Confluence 页面读取与展示（依赖环境变量，见下文） |

### 主要 API（`app/api/`）

| 分组 | 路径 | 用途 |
| --- | --- | --- |
| 规则 | `GET/POST /api/rules`，`/api/rules/[id]` | 规则 CRUD |
| 问题 SOP | `GET/POST /api/problem-scenarios`，`/api/problem-scenarios/[id]` | 场景与 SOP |
| 用例 | `/api/test-cases`、`/generate`、`/export`、`/batch-delete`、`/[id]` | 用例库与生成 |
| 执行 | `/api/test-runs`、`/[runId]`、`/[runId]/start`、`/[runId]/retry` | 创建任务、查询、启动、重试 |
| 结果 | `POST /api/test-results` | 批量写入测试结果 |
| 统计 | `GET /api/test-stats` | 趋势页、缺陷分析等用的汇总与日维度数据 |
| 质量报表 | `GET /api/quality-report` | 质量分析页数据 |
| 其他 | `/api/confluence/[pageId]`、`/api/upload/image`、`/api/service-agent/troubleshoot`、`/api/troubleshoot-tools/schema` | 文档、上传、智能排查、工具 |

## 技术栈

- **Next.js 14**（App Router）、**React 18**、**TypeScript**
- **Tailwind CSS**、**Prisma**、**SQLite**
- **Chart.js**（趋势与分布图）、**Playwright**（UI 自动化）

## 环境要求

- **Node.js ≥ 18.17**（推荐 18.17+ 或 20.x）

## 启动

```bash
cd quality-hub
npm install
npx prisma generate
npx prisma db push
npm run dev
```

访问 http://localhost:3000。开发服务器已绑定 `--hostname 0.0.0.0`，局域网内可通过本机 IP 访问。

常用脚本：`npm run build`、`npm run db:studio`（Prisma Studio）。

## 环境变量

自动化与多平台访问（代理、各平台鉴权等）见仓库根目录 **`.env.example`**。本地复制为 `.env.local` 再改，**勿将密钥提交到 Git**。

## Confluence 读取（可选）

若需从 Confluence 拉取文档，配置方式见 [docs/CONFLUENCE_ENV.md](docs/CONFLUENCE_ENV.md)。

推荐仅配置 `CONFLUENCE_DOMAIN`，通过交互输入密码：

```bash
cd quality-hub
npm run confluence -- -i read PAGE_ID --format markdown
```

## 目录结构（摘要）

- `app/` — 页面与路由（`page.tsx`）
- `app/api/` — REST API（规则、用例、测试运行、`test-stats` 等）
- `lib/` — 业务逻辑（如 `playwright-runner.ts`、`test-run-classify.ts`）
- `prisma/` — `schema.prisma` 与数据库
- `scripts/` — Confluence CLI、辅助脚本
- `docs/` — 环境与功能说明文档

更细的模块说明可结合仓库内 `docs/` 下专题文档阅读。
