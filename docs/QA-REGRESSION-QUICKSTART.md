# 自动化回归测试 - 快速启动指南

## ✅ 已完成集成

### 1. 数据库扩展
- ✅ 添加 `TestRun` 模型（测试执行记录）
- ✅ 添加 `TestResult` 模型（测试结果详情）
- ✅ 更新 `TestCase` 模型（关联测试结果）
- ✅ 数据库已同步 (`prisma db push`)

### 2. API 接口
- ✅ `GET /api/test-runs` - 获取测试执行历史
- ✅ `POST /api/test-runs` - 创建测试执行记录
- ✅ `GET /api/test-runs/[runId]` - 获取执行详情
- ✅ `PATCH /api/test-runs/[runId]` - 更新执行结果
- ✅ `POST /api/test-results` - 批量保存测试结果

### 3. Web UI 页面
- ✅ `/test-runs` - 测试执行列表（带筛选和统计）
- ✅ `/test-runs/[runId]` - 执行详情页

### 4. 执行脚本
- ✅ `scripts/run-qa-regression.js` - 质量回归测试执行脚本

---

## 🚀 快速开始

### 1. 启动 quality-hub

```bash
cd /Users/yanghuangmei/.cursor/quality-hub
npm run dev
```

访问 http://localhost:3000/test-runs

### 2. 执行第一次测试

```bash
# 手动执行一次
node scripts/run-qa-regression.js

# 指定环境
node scripts/run-qa-regression.js -e test -t ui,api
```

### 3. 查看结果

打开浏览器访问：http://localhost:3000/test-runs

---

## 📋 使用方式

### 手动执行测试

```bash
# 基础用法
node scripts/run-qa-regression.js

# 指定测试类型
node scripts/run-qa-regression.js -t ui      # 仅 UI 测试
node scripts/run-qa-regression.js -t api     # 仅 API 测试
node scripts/run-qa-regression.js -t all     # UI + API

# 指定环境
node scripts/run-qa-regression.js -e staging

# 指定需求文档
node scripts/run-qa-regression.js -r requirements/custom.md

# 组合使用
node scripts/run-qa-regression.js -e staging -t all -r requirements/full.md
```

### 定时任务（Cron）

```bash
# 在 OpenClaw 中创建每日晨检任务
openclaw cron add \
  --name "质量回归 - 每日晨检" \
  --schedule "0 8 * * *" \
  --command "cd /Users/yanghuangmei/.cursor/quality-hub && node scripts/run-qa-regression.js -e test -t ui,api"

# 周一全量测试
openclaw cron add \
  --name "质量回归 - 周一全量" \
  --schedule "0 9 * * 1" \
  --command "cd /Users/yanghuangmei/.cursor/quality-hub && node scripts/run-qa-regression.js -e staging -t all"
```

### 触发方式

脚本支持多种触发方式：

```bash
# 手动触发（默认）
node scripts/run-qa-regression.js

# Cron 触发
node scripts/run-qa-regression.js --trigger cron

# Webhook 触发（待实现）
curl -X POST http://localhost:3000/api/test-runs/trigger
```

---

## 🔧 配置说明

### 环境变量

在 `.env.local` 中添加：

```bash
# Quality-Hub 服务地址
QUALITY_HUB_URL=http://localhost:3000

# Multi-role-test 目录（可选，默认 ~/openclaw/workspace/multi-role-test）
MULTI_ROLE_TEST_DIR=/Users/yanghuangmei/.openclaw/workspace/multi-role-test

# 飞书 Webhook（可选，用于通知）
FEISHU_WEBHOOK=https://open.feishu.cn/open-apis/bot/v2/hook/xxx
```

### 测试类型

- `ui` - UI 自动化测试（Playwright / Agent Browser）
- `api` - API 接口测试
- `all` - UI + API 联合测试

### 测试环境

- `test` - 测试环境
- `staging` - 预发环境
- `production` - 生产环境（只读测试）

---

## 📊 结果查看

### Web UI

访问：http://localhost:3000/test-runs

功能：
- 📊 执行统计（总数、成功、失败、平均通过率）
- 📋 执行历史列表
- 🔍 筛选（环境、状态）
- 📈 执行详情（包含所有测试结果）

### API 查询

```bash
# 获取最近 50 次执行
curl http://localhost:3000/api/test-runs

# 获取指定环境
curl http://localhost:3000/api/test-runs?environment=test

# 获取执行详情
curl http://localhost:3000/api/test-runs/20260324T153000
```

---

## 🔗 与 multi-role-test 集成

### 工作流程

```
quality-hub (执行脚本)
    ↓
multi-role-test (编排脚本)
    ↓
├── 需求分析师 (生成用例)
├── 自动化工程师 (生成脚本)
├── 测试执行员 (执行测试)
└── 报告专员 (生成报告)
    ↓
quality-hub (保存结果到数据库)
```

### 目录关系

```
/Users/yanghuangmei/
├── .cursor/quality-hub/           # 质量管理中心
│   ├── app/test-runs/             # 测试结果展示
│   ├── scripts/run-qa-regression.js  ← 执行入口
│   └── prisma/schema.prisma       # 数据模型
│
└── .openclaw/workspace/multi-role-test/  # 测试执行引擎
    ├── scripts/orchestrate.js     # 编排脚本
    ├── role-*.skill               # 测试角色技能
    └── results/runs/              # 测试结果文件
```

---

## ⚠️ 注意事项

### 1. 数据库迁移

如果修改了 `prisma/schema.prisma`，需要重新同步：

```bash
npx prisma db push
npx prisma generate
```

### 2. 测试用例 ID

`TestCase.caseId` 现在是唯一的，确保测试用例 ID 不重复。

### 3. 结果清理

定期清理旧的测试记录（可选）：

```bash
# 删除 30 天前的记录
node scripts/cleanup-old-runs.js --days 30
```

### 4. 性能优化

如果测试结果很多，考虑添加分页：

```typescript
// app/api/test-runs/route.ts
const skip = parseInt(searchParams.get('skip') || '0');
const take = parseInt(searchParams.get('take') || '50');

const runs = await prisma.testRun.findMany({
  skip,
  take,
  orderBy: { startTime: 'desc' },
});
```

---

## 🎯 下一步

### 已完成 ✅
- [x] 数据库 Schema 扩展
- [x] API 接口创建
- [x] Web UI 页面
- [x] 执行脚本集成
- [x] 结果保存

### 待实现 ⏳
- [ ] 飞书通知集成
- [ ] 测试用例管理 UI
- [ ] 趋势图表
- [ ] Webhook 触发
- [ ] 失败用例自动创建 Bug

---

## 📚 参考文档

- [集成方案详解](docs/AUTO-REGRESSION-INTEGRATION.md)
- [Multi-role-test 文档](~/.openclaw/workspace/multi-role-test/SKILL.md)
- [Prisma 文档](https://www.prisma.io/docs)

---

## 🆘 故障排查

### 问题：无法连接数据库

```bash
# 重新生成 Prisma Client
npx prisma generate

# 检查数据库文件
ls -la prisma/dev.db
```

### 问题：API 返回 500 错误

查看 Next.js 日志：

```bash
npm run dev 2>&1 | grep "Error"
```

### 问题：测试执行失败

检查 multi-role-test 目录：

```bash
cd ~/.openclaw/workspace/multi-role-test
node scripts/orchestrate.js -r requirements/auto-test.md -e test -t ui
```

---

**集成完成！🎉**

现在可以开始使用自动化回归测试了！
