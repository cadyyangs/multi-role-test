# quality-hub（QA 工作室）

面向「AI 驱动质量保障」的质量工作台，当前已经从传统“用例管理工具”演进为一套可运行的**质量契约平台 MVP**。

它现在支持这条核心闭环：

需求文本 -> AI 生成质量契约草稿 -> QA 审核导入 -> 运行自动匹配契约 -> 输出验证报告 -> 确认 Bug -> 生成缺陷草稿 -> 准备 PingCode 创建载荷 -> 关联缺陷单号 -> 同步 PingCode 状态 -> 发版决策重算

前端为 **Next.js 14 App Router**，数据层为 **Prisma + SQLite**，自动化执行基于 **Playwright**，缺陷分析与真实状态同步已接入 **PingCode**。

## 当前能力总览

### 1. 质量契约

- 页面：`/quality-contracts`
- 能力：
  - 质量契约 CRUD
  - 状态筛选、关键词搜索
  - 契约规则、验证方案、边界提示管理
  - 从需求文本 / PRD 生成契约草稿
  - 契约状态：`草稿 / 审核中 / 已激活 / 已归档`

### 2. 契约执行与验证报告

- 页面：`/contract-reports`
- 能力：
  - 按 run 聚合契约执行结果
  - 审查失败项 / 待确认项
  - 人工动作：确认 Bug / 标记误报 / 忽略本次
  - 批量回流缺陷状态
  - 从 PingCode 同步真实缺陷状态
  - 准备 PingCode 创建载荷
  - 复制 PingCode 创建载荷
  - 直达 PingCode 工单 / 缺陷列表

### 3. 发版决策

- 页面：`/release-decisions`
- 能力：
  - 聚合契约执行结果给出 `Go / No-Go / Needs Review`
  - 按环境、关键词、最近 N 条 run 筛选
  - 发版前一键同步 PingCode 后重算决策
  - 已修复 / 已关闭缺陷不再继续等同于阻塞项

### 4. 缺陷分析

- 页面：`/defect-analysis`
- 能力：
  - 缺陷状态分布
  - 闭环趋势与平均闭环时长
  - 高频模块分布
  - 最近缺陷闭环记录
  - 闭环健康检查：
    - 未准备载荷
    - 已准备未提单
    - 已提单未同步
    - 同步过旧

### 5. 传统质量能力

- 知识库：`/rules`
- 智能排查：`/service-agent`
- 逛答答：`/guangdada`
- AI 用例：`/test-cases`
- AI-test：`/test-runs`
- 趋势分析：`/test-trends`
- 质量分析（PingCode 指标报表）：`/quality-analysis`
- 排查工具：`/troubleshoot-tools`

## 顶部导航与主要页面

| 导航名称 | 路径 | 说明 |
| --- | --- | --- |
| 首页 | `/` | 模块入口聚合、统计摘要 |
| 知识库 | `/rules` | 多平台规则沉淀 |
| 质量契约 | `/quality-contracts` | 契约管理与需求转契约 |
| 验证报告 | `/contract-reports` | 契约执行结果审查中心 |
| 发版决策 | `/release-decisions` | Go / No-Go 决策中心 |
| 我的 skill | `/my-agents` | 本机 Skill 列表 |
| AI 用例 | `/test-cases` | 用例库与生成 |
| AI-test | `/test-runs` | 测试执行任务列表 |
| 趋势分析 | `/test-trends` | 测试执行趋势 |
| 质量分析 | `/quality-analysis` | PingCode 缺陷指标报表 |
| 逛答答 | `/guangdada` | 钉钉问题解析、知识匹配、回复与知识沉淀 |
| 智能排查 | `/service-agent` | 历史入口，主能力已收敛到逛答答 |
| 排查工具 | `/troubleshoot-tools` | Schema、CSV 等辅助工具 |

### 其他关键页面

| 路径 | 说明 |
| --- | --- |
| `/test-runs/create` | 新建测试任务 |
| `/test-runs/[runId]` | 单次执行详情、契约执行详情、缺陷闭环动作 |
| `/defect-analysis` | 基于契约执行与缺陷回流的闭环分析 |
| `/test-status` | 原始执行 JSON 联调页 |
| `/confluence` | Confluence 页面读取 |
| `/efficiency/*` | 提效方向说明页面 |

## 主要 API

### 质量契约

| 路径 | 用途 |
| --- | --- |
| `GET/POST /api/quality-contracts` | 契约列表、创建 |
| `PUT/DELETE /api/quality-contracts/[id]` | 契约更新、删除 |
| `POST /api/quality-contracts/generate` | 从需求文本生成契约草稿 |

### 契约执行

| 路径 | 用途 |
| --- | --- |
| `GET/POST /api/quality-contract-executions` | 查询执行记录、批量写入执行记录 |
| `PATCH /api/quality-contract-executions/[id]` | 更新审核状态、缺陷单号、缺陷状态 |
| `POST /api/quality-contract-executions/[id]/draft-bug` | 生成缺陷草稿 |
| `POST /api/quality-contract-executions/[id]/prepare-pingcode` | 生成 PingCode 创建载荷 |
| `POST /api/quality-contract-executions/sync-defects` | 手工批量回流缺陷状态 |
| `POST /api/quality-contract-executions/sync-pingcode` | 从 PingCode 真实同步缺陷状态 |

### 执行 / 结果 / 统计

| 路径 | 用途 |
| --- | --- |
| `/api/test-runs`、`/api/test-runs/[runId]` | 运行记录查询与更新 |
| `/api/test-runs/[runId]/start` | 启动执行并自动触发契约执行 |
| `/api/test-runs/[runId]/retry` | 重试执行并自动触发契约执行 |
| `POST /api/test-results` | 批量写入测试结果 |
| `GET /api/test-stats` | 测试执行统计 |
| `GET /api/defect-analysis` | 缺陷闭环统计与健康检查 |
| `GET /api/quality-report` | PingCode 质量报表数据 |

### 规则 / SOP / 其他

| 路径 | 用途 |
| --- | --- |
| `/api/rules`、`/api/rules/[id]` | 规则 CRUD |
| `/api/guangdada/analyze` | 逛答答问题解析与知识匹配 |
| `POST /api/guangdada/pingcode` | 逛答答登记问题 / 转需求预览与创建 |
| `/api/service-agent/troubleshoot` | 智能排查 |
| `/api/confluence/[pageId]` | Confluence 文档读取 |
| `/api/upload/image`、`/api/upload/task-description` | 上传能力 |
| `/api/troubleshoot-tools/schema` | Schema 查询工具 |

## 数据模型摘要

当前最关键的模型：

- `QualityContract`
  - 契约编号、标题、模块、级别、规则
  - 验证方案：`code_review / api_test / ui_test`
  - 推荐理由、边界提示、来源、关联缺陷
  - 状态：`draft / reviewing / active / archived`

- `QualityContractExecution`
  - 执行结论：`pass / fail / uncertain / error`
  - 审核状态：`pending / bug_confirmed / false_positive / ignored`
  - 缺陷草稿：标题、正文、优先级
  - 缺陷映射：`externalDefectKey`
  - 缺陷回流状态：`open / in_progress / fixed / closed / rejected`
  - PingCode 载荷：`pingcodeDraftPayload`

## 技术栈

- **Next.js 14**（App Router）
- **React 18**
- **TypeScript**
- **Tailwind CSS**
- **Prisma**
- **SQLite**
- **Playwright**
- **Chart.js**

## 环境要求

- **Node.js >= 18.17**
- 推荐使用 **Node 18.20.x** 或 **20.x**

## 启动方式

```bash
cd quality-hub
npm install
npx prisma generate
npx prisma db push
npm run dev:local
```

推荐统一用：

```bash
npm run dev:local
```

这个命令会尽量自动切到可用的 Node 18/20，并在本机默认版本不满足要求时直接提示。  
如果 `3000` 被占用，Next.js 会自动顺延到 `3001`、`3002` 等端口。

常用脚本：

- `npm run dev:local`
- `npm run dingtalk:stream`
- `npm run build`
- `npm run db:studio`

## 环境变量

### 通用

复制 `.env.example` 或按项目实际配置到 `.env.local`。

### 契约草稿生成（LLM）

- `OPENAI_API_KEY`
- `OPENAI_API_BASE`（可选）
- `OPENAI_MODEL`（可选）

### PingCode 读取 / 同步

支持以下任一方式：

- `PINGCODE_API_TOKEN`
- `PINGCODE_CLIENT_ID` + `PINGCODE_CLIENT_SECRET`
- 或配合 `PINGCODE_COOKIE`

常见可选项：

- `PINGCODE_API_BASE`
- `PINGCODE_OPEN_API_BASE`
- `PINGCODE_FETCH_MODE`
- `PINGCODE_DEFECT_VIEW_ID`
- `PINGCODE_AGILE_PROJECT_ID`
- `PINGCODE_DEFECT_ADDON_SETTING_ID`

### 逛答答提单

`/guangdada` 现在已经支持两种提单意图：

- `登记问题`
- `转需求`

页面里会先生成提单草稿，并支持两种动作：

- 预览 PingCode 请求
- 直接创建 PingCode 单

要让“创建 PingCode 单”真正生效，除了上面的通用鉴权外，还需要补齐这些变量：

- `PINGCODE_GUANGDADA_TICKET_PATH`
- `PINGCODE_GUANGDADA_PRODUCT_ID`
- `PINGCODE_GUANGDADA_ISSUE_TYPE_ID`
- `PINGCODE_GUANGDADA_REQUIREMENT_TYPE_ID`
- `PINGCODE_GUANGDADA_SUBMITTER_ID`
- `PINGCODE_GUANGDADA_PARTICIPANT_IDS_JSON`
- `PINGCODE_GUANGDADA_TAG_IDS_JSON`
- `PINGCODE_GUANGDADA_COMMON_PROPERTIES_JSON`
- `PINGCODE_GUANGDADA_ISSUE_PROPERTIES_JSON`
- `PINGCODE_GUANGDADA_REQUIREMENT_PROPERTIES_JSON`

如果未配齐，页面仍可正常做“预览请求体”，方便先确认标题、描述和字段映射。

### 钉钉 Stream 机器人

如果你已经有钉钉机器人应用的 `AppKey / AppSecret / AgentId`，可以直接在本项目里启动 Stream 常驻连接，不需要额外公网回调域名。

需要的环境变量：

- `DINGTALK_APP_KEY`
- `DINGTALK_APP_SECRET`
- `DINGTALK_AGENT_ID`

可选项：

- `QUALITY_HUB_URL`
  - 默认为 `http://127.0.0.1:3000`
  - Stream 脚本会把收到的消息转发到 `/api/guangdada/analyze`
- `DINGTALK_BOT_NAME`
  - 默认兼容 `逛逛助手,逛答答`
  - 用于清理群消息里的 `@机器人` 文本
- `DINGTALK_STREAM_DEBUG`
  - 设为 `1` 可打开 SDK debug

启动顺序：

1. 启动 quality-hub：
   - `npm run dev:local`
2. 再启动钉钉 Stream 常驻脚本：
   - `npm run dingtalk:stream`

当前实现说明：

- 群里 `@机器人` 后，脚本会提取钉钉消息正文并调用 `/api/guangdada/analyze`
- 若消息命中逛答答知识库或代码仓库分析，会把“可直接处理结果”回发到当前群
- 回群默认使用钉钉消息体自带的 `sessionWebhook`

### 服务器部署

如果后面要部署到云机器，推荐先看：

- `docs/SERVER-DEPLOYMENT.md`
- `deploy/ecosystem.config.cjs`
- `deploy/nginx/quality-hub.conf`

这套模板按当前项目真实结构整理，包含：

- Node / Prisma / SQLite / 上传目录 / Playwright 依赖
- `pm2` 双进程启动方式
- `nginx` 反向代理示例
- 上线前检查清单

### PingCode 前端跳转链接

- `NEXT_PUBLIC_PINGCODE_WEB_BASE`
  - 默认：`https://pingcode.intra.gaoding.com`
- `NEXT_PUBLIC_PINGCODE_DEFECT_BOARD_URL`
  - 默认指向内网缺陷列表页

## Confluence（可选）

如果需要从 Confluence 拉取文档，见：

- [docs/CONFLUENCE_ENV.md](docs/CONFLUENCE_ENV.md)

推荐方式：

```bash
npm run confluence -- -i read PAGE_ID --format markdown
```

## 目录结构

- `app/`：页面与路由
- `app/api/`：REST API
- `lib/`：业务逻辑、执行器、PingCode 集成、统计计算
- `prisma/`：数据库 schema
- `scripts/`：辅助脚本
- `docs/`：专题说明文档

## 当前项目定位

这不是一个“只管理测试用例”的项目了。  
当前仓库更适合这样理解：

> 一个围绕“质量契约”组织的 QA 平台原型，已经具备契约管理、契约执行、缺陷闭环、PingCode 状态同步、缺陷分析和发版决策能力。

如果你准备继续演进，最自然的下一步通常是：

1. 接真正的 PingCode 创建缺陷接口，而不是半自动创建载荷
2. 给闭环健康检查加快捷处理入口
3. 从 SQLite 升级到 PostgreSQL，支撑多人协作
