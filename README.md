# quality-hub（QA 工作室）

面向「AI 驱动质量保障」的 **QA 工作台**：围绕质量契约、AI 用例、自动化回归、PingCode 缺陷闭环、钉钉问题分析与 Hermes / OpenClaw 联动，提供一套可落地的研发质量协同工作流。

**技术栈**：Next.js 14（App Router）、React 18、TypeScript、Tailwind CSS、Prisma、SQLite、Playwright、Chart.js。

当前仓库主要聚焦三条业务主线：

- **质量契约闭环**：从需求生成契约草稿，到执行结果审查、缺陷草稿、PingCode 同步和发版决策。
- **AI-test 自动化回归**：管理 AI 用例、触发测试任务、沉淀测试结果与趋势数据，并支持多角色 / Hermes / OpenClaw 联动。
- **逛答答智能排查**：承接钉钉问题分析、知识命中、Hermes 深度排查，以及登记问题 / 转需求的 PingCode 提单预处理。

---

## 核心闭环（质量契约）

```text
需求文本 → AI 生成契约草稿 → QA 审核激活 → 测试 run 触发契约执行
  → 验证报告审查 → 确认 Bug / 误报 → 缺陷草稿与 PingCode 载荷
  → 关联缺陷单号 → 同步 PingCode 状态 → 发版决策（Go / No-Go）
```

缺陷闭环与度量见 **缺陷分析**（`/defect-analysis`）及 **质量分析**（PingCode 报表）。

---

## 功能模块

### 1. 质量契约主线

| 页面 | 路径 | 说明 |
| --- | --- | --- |
| 质量契约 | `/quality-contracts` | 契约 CRUD、筛选搜索、从需求/PRD 生成草稿；状态：草稿 / 审核中 / 已激活 / 已归档 |
| 验证报告 | `/contract-reports` | 按 run 聚合契约执行结果；确认 Bug / 误报 / 忽略；缺陷回流与 PingCode 同步；载荷准备 |
| 发版决策 | `/release-decisions` | 聚合阻塞与待确认项，输出 Go / No-Go / Needs Review；可先发同步 PingCode 再重算 |
| 缺陷分析 | `/defect-analysis` | 缺陷分布、闭环趋势、模块热度、健康检查（载荷/提单/同步） |

### 2. 知识库与规则

| 页面 | 路径 | 说明 |
| --- | --- | --- |
| 知识库 | `/rules` | 多平台业务/合规规则；支持筛选、导入（含钉钉表格） |
| 问题场景（SOP） | `/problem-scenarios` | 场景与 SOP 内容管理 |

### 3. AI 用例与自动化测试（AI-test）

| 页面 | 路径 | 说明 |
| --- | --- | --- |
| AI 用例 | `/test-cases` | 用例库、生成与导出 |
| AI-test | `/test-runs` | 任务列表；新建 `/test-runs/create`；详情 `/test-runs/[runId]`（含契约执行与闭环动作） |
| 趋势分析 | `/test-trends` | 执行趋势图表 |
| 测试状态联调 | `/test-status` | 原始执行 JSON 调试 |

**本机鉴权**：任务页可配置各平台 Playwright 用 JWT（浏览器 `localStorage`，启动/重试随请求提交；服务端仅内存使用）。服务端环境变量中的 `PLAYWRIGHT_*` 代理、京东/小红书站点等见 `.env.example`。

**多角色 / 深度分析 Agent**：逛答答与 OpenClaw 兼容入口默认优先使用 Hermes，并保留 OpenClaw 回退能力；测试类型含 `multi_role_test` 时仍可通过 `MULTI_ROLE_TEST_DIR`、`OPENCLAW_RUN_CMD` 等与既有工作区编排联动。多角色编排可直接指向 `scripts/hermes-invoke-role.js`，即使沿用 `scripts/openclaw-invoke-role.js` 也会默认委托 Hermes；设置 `GUANGDADA_DEEP_AGENT_PROVIDER=openclaw` 才强制回到旧 OpenClaw 链路（详见 `.env.example`、`lib/multi-role-orchestrator.ts` 与 `lib/openclaw-agent.ts`）。

### 4. 质量分析（PingCode）

| 页面 | 路径 | 说明 |
| --- | --- | --- |
| 质量分析 | `/quality-analysis` | 缺陷与质量指标、季度/年度等（依赖 PingCode API；未配置时可演示数据） |

### 5. 逛答答与智能排查

| 页面 | 路径 | 说明 |
| --- | --- | --- |
| 逛答答 | `/guangdada` | 钉钉问题解析、知识匹配、回复；支持切换到 Hermes / OpenClaw 深度分析模式；登记问题 / 转需求 → PingCode 预览或创建 |
| 智能排查 | `/service-agent` | 历史入口；主能力已收敛到逛答答 |
| 排查工具 | `/troubleshoot-tools` | Schema 等辅助工具 |

### 6. 其他

| 页面 | 路径 | 说明 |
| --- | --- | --- |
| 首页 | `/` | 模块入口与统计摘要 |
| 我的 skill | `/my-agents` | 本机 Cursor Subagent 列表 |
| Confluence | `/confluence` | 页面读取入口 |
| 提效说明 | `/efficiency`、`/efficiency/*` | 自动化、可视化回放、测试数据等说明页 |

---

## 顶栏导航

与 `app/layout.tsx` 中 `navItems` 一致（未在顶栏的页面见上表「其他」）：

`/`，`/my-agents`，`/quality-contracts`，`/contract-reports`，`/release-decisions`，`/test-cases`，`/test-runs`，`/test-trends`，`/quality-analysis`，`/rules`，`/guangdada`。

---

## API 一览

### 质量契约与执行

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET/POST | `/api/quality-contracts` | 列表、创建 |
| PUT/DELETE | `/api/quality-contracts/[id]` | 更新、删除 |
| POST | `/api/quality-contracts/generate` | 从需求生成契约草稿 |
| GET/POST | `/api/quality-contract-executions` | 查询、批量写入执行记录 |
| PATCH | `/api/quality-contract-executions/[id]` | 审核状态、缺陷单号、缺陷状态等 |
| POST | `/api/quality-contract-executions/[id]/draft-bug` | 生成缺陷草稿 |
| POST | `/api/quality-contract-executions/[id]/prepare-pingcode` | 生成 PingCode 创建载荷 |
| POST | `/api/quality-contract-executions/sync-defects` | 批量回流缺陷状态 |
| POST | `/api/quality-contract-executions/sync-pingcode` | 从 PingCode 同步缺陷状态 |

### 测试运行与结果

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET/POST | `/api/test-runs` | 运行列表、创建 |
| GET/PATCH | `/api/test-runs/[runId]` | 单条查询与更新 |
| POST | `/api/test-runs/[runId]/start` | 启动执行（含契约执行） |
| POST | `/api/test-runs/[runId]/retry` | 重试 |
| POST | `/api/test-results` | 批量写入测试结果 |
| GET | `/api/test-stats` | 执行统计 |

### 用例与规则

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| CRUD | `/api/test-cases`、`/api/test-cases/[id]` | 用例 |
| POST | `/api/test-cases/generate` | AI 生成用例 |
| POST | `/api/test-cases/batch-delete` | 批量删除 |
| GET | `/api/test-cases/export` | 导出 |
| CRUD | `/api/rules`、`/api/rules/[id]` | 规则 |
| GET | `/api/rules/filter-options` | 筛选项 |
| POST | `/api/rules/import` | 批量导入 |
| POST | `/api/rules/import-dingtalk` | 钉钉表格导入 |
| CRUD | `/api/problem-scenarios`、`/api/problem-scenarios/[id]` | 问题场景 |

### 度量、排查与上传

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/quality-report` | PingCode 质量报表数据 |
| GET | `/api/defect-analysis` | 缺陷闭环统计与健康检查 |
| POST | `/api/guangdada/analyze` | 逛答答解析 |
| POST | `/api/guangdada/pingcode` | 逛答答 PingCode 预览/创建 |
| POST | `/api/service-agent/troubleshoot` | 智能排查 |
| GET | `/api/confluence/[pageId]` | Confluence 内容 |
| POST | `/api/upload/image` | 图片上传 |
| POST | `/api/upload/task-description` | 任务描述上传 |
| GET | `/api/troubleshoot-tools/schema` | Schema 查询 |

---

## 数据模型（Prisma / SQLite）

客户端生成目录：`generated/prisma`（见 `prisma/schema.prisma`）。

| 模型 | 职责 |
| --- | --- |
| `Rule` | 知识库规则条目 |
| `ProblemScenario` | 问题场景与 SOP |
| `QualityContract` | 质量契约主数据 |
| `QualityContractExecution` | 单次 run 下的契约执行与缺陷/PingCode 关联 |
| `TestCase` | AI 用例 |
| `TestRun` | 自动化任务 run |
| `TestResult` | 单条用例执行结果 |

---

## 环境要求

- **Node.js ≥ 18.17**（推荐 18.20.x 或 20.x）

## 本地启动

```bash
cd quality-hub
npm install
npx prisma generate
npx prisma db push
npm run dev:local
```

推荐使用 `npm run dev:local`（经 `scripts/run-dev.sh` 校验 Node 版本）。端口默认 `3000`，被占用时会顺延。

## npm 脚本

| 命令 | 说明 |
| --- | --- |
| `npm run dev:local` | 本地开发（推荐） |
| `npm run dev` | `next dev`，主机 `0.0.0.0:3000` |
| `npm run build` | `prisma generate && next build` |
| `npm start` | 生产启动 `next start -H 0.0.0.0` |
| `npm run db:push` | `prisma db push` |
| `npm run db:studio` | Prisma Studio |
| `npm run lint` | Next.js ESLint |
| `npm run dingtalk:stream` | 钉钉 Stream 机器人常驻脚本 |
| `npm run confluence` | Confluence CLI（见 `scripts/confluence.js`） |
| `npm run confluence:prompt` | 交互式 Confluence |

## 环境变量

项目已从“写死 Cookie/Token"升级为“环境变量配置”。所有脚本（含诊断/报表脚本）**不再包含任何硬编码的敏感凭证**。

复制 `.env.example` 为 `.env.local` 并按需填写。**完整说明与示例以 `.env.example` 为准**，主要包括：

- **LLM**：`OPENAI_API_KEY`、`OPENAI_API_BASE`、`OPENAI_MODEL`（契约生成、用例生成、质量分析等）
- **PingCode**：Token / Client 凭证 / Cookie；缺陷视图、Insight；逛答答提单专用 `PINGCODE_GUANGDADA_*`
- **钉钉 Stream**：`DINGTALK_APP_KEY`、`DINGTALK_APP_SECRET`、`DINGTALK_AGENT_ID`；可选 `QUALITY_HUB_URL`、`DINGTALK_OPENCLAW_PREFIXES`（转发到 `/api/guangdada/analyze`）
- **Playwright**：`PLAYWRIGHT_PROXY`、`PLAYWRIGHT_HEADED`、各平台站点与 `PLAYWRIGHT_AUTH_TOKEN*` 等
- **Hermes / OpenClaw / 逛答答深度分析**：`GUANGDADA_DEEP_AGENT_PROVIDER`、`GUANGDADA_HERMES_CMD`、`GUANGDADA_OPENCLAW_CMD`、`GUANGDADA_OPENCLAW_AGENT_ID`、`OPENCLAW_RUN_CMD`、`GUANGDADA_CODEBASE_ROOTS` 等
- **前端跳转**：`NEXT_PUBLIC_PINGCODE_WEB_BASE`、`NEXT_PUBLIC_PINGCODE_DEFECT_BOARD_URL`

## 运行诊断与报表脚本（独立运行）

仓库 `scripts/` 目录下包含多个用于调试 PingCode 和 Insight 的独立脚本（如 `test-with-cookie.js`、`fetch-insight-metrics.js` 等）。

由于这些脚本现在依赖环境变量运行，请按以下步骤执行：

```bash
# 1. 确保 .env.local 已配置好 PINGCODE_COOKIE 或 PINGCODE_TOKEN
# 2. 使用 Node.js 的 --env-file 参数加载配置
node --env-file=.env.local scripts/test-with-cookie.js
node --env-file=.env.local scripts/fetch-insight-metrics.js
node --env-file=.env.local scripts/diagnose-pingcode-detailed.js
```

> **注意**：如果未在 `.env.local` 中配置对应的 Cookie/Token，脚本将因缺失凭证而报错退出，**不再使用默认的硬编码值**，以确保凭证安全。

## 钉钉 Stream 与逛答答

1. 启动应用：`npm run dev:local`
2. 另开终端：`npm run dingtalk:stream`
3. 群内 `@机器人` → 消息转发至 `/api/guangdada/analyze` → 命中知识或分析逻辑时可回发到当前群（`sessionWebhook`）
4. 若要显式走 OpenClaw Agent，可发送 `@机器人 #openclaw 你的问题` 或 `@机器人 #agent 你的问题`
5. 若希望问题分析继续检索业务代码仓库，请在部署环境配置 `GUANGDADA_CODEBASE_ROOTS`，指向实际业务仓库根目录

## 服务器部署

- 文档：[docs/SERVER-DEPLOYMENT.md](docs/SERVER-DEPLOYMENT.md)
- 示例：`deploy/ecosystem.config.cjs`、`deploy/nginx/quality-hub.conf`（Node、SQLite、上传目录、Playwright、`pm2`、反向代理）

## Confluence（可选）

- 环境说明：[docs/CONFLUENCE_ENV.md](docs/CONFLUENCE_ENV.md)
- 示例：`npm run confluence -- -i read PAGE_ID --format markdown`

## 其他文档（`docs/`）

| 文档 | 内容方向 |
| --- | --- |
| [SERVER-DEPLOYMENT.md](docs/SERVER-DEPLOYMENT.md) | 生产部署 |
| [CONFLUENCE_ENV.md](docs/CONFLUENCE_ENV.md) | Confluence 配置 |
| [LLM_ENV.md](docs/LLM_ENV.md) | LLM 相关 |
| [QA-REGRESSION-QUICKSTART.md](docs/QA-REGRESSION-QUICKSTART.md)、[AUTO-REGRESSION-INTEGRATION.md](docs/AUTO-REGRESSION-INTEGRATION.md) | 自动化回归 |
| [MY-SKILLS-LIST.md](docs/MY-SKILLS-LIST.md) | Skill 列表说明 |
| 其余 `ENVIRONMENT-CONFIG.md`、`TEST-TRENDS-FEATURE.md` 等 | 历史专题说明 |

## 仓库目录

### 应用层

- `app/`：Next.js App Router 页面入口，包含首页、质量契约、验证报告、发版决策、AI 用例、AI-test、质量分析、知识库、逛答答等业务页面。
- `app/api/`：后端 Route Handlers，按能力大致分为几类：
  - `quality-contracts`、`quality-contract-executions`：质量契约与执行闭环。
  - `test-runs`、`test-results`、`test-stats`、`test-cases`：AI-test 任务、结果和用例能力。
  - `guangdada`、`openclaw`、`pingcode`：逛答答分析、OpenClaw 转发/调用、PingCode 集成。
  - `rules`、`problem-scenarios`、`confluence`、`upload`：知识库、场景管理、Confluence 读取与附件上传。
- `components/`：通用 UI 组件与页面复用模块，包含测试运行、鉴权录入等前端能力。

### 领域与集成层

- `lib/`：核心业务实现，集中放置质量契约执行器、测试运行编排、PingCode 封装、钉钉机器人处理、逛答答分析逻辑、OpenClaw CLI / 远端调用适配等。
- `prisma/`：Prisma Schema 与本地 SQLite 数据文件。
- `generated/prisma`：Prisma Client 生成结果，勿手改。

### 运行与运维层

- `scripts/`：本地开发、钉钉 Stream、Confluence、PingCode / OpenClaw 探测与联调脚本。
- `deploy/`：服务部署参考，包括 `pm2`、Nginx 等配置示例。
- `docs/`：部署、环境变量、自动化回归等专题文档。
- `tools_result/`：本地产出的用例、报告和分析结果。

## 定位与后续方向

当前仓库是**以质量契约为组织的 QA 平台原型**：已具备契约管理、执行与报告、缺陷闭环、PingCode 同步、缺陷分析与发版决策等能力。

常见演进方向：对接正式 PingCode 创建缺陷接口、闭环健康检查快捷入口、数据层由 SQLite 升级 PostgreSQL 以支撑多人协作。
