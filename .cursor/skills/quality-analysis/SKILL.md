---
name: quality-analysis
description: Produces online quality analysis reports for Quality Hub using PingCode defect data, /quality-analysis, /api/quality-report, and LLM summaries. Use when the user mentions /quality-analysis, 线上质量分析, 质量报表, PingCode 质量指标, 线上缺陷复盘, 修复率, 新引入问题, 资损, 回滚, or P1/P0 缺陷分析.
---

# 线上质量分析

## 适用时机

出现以下任一情况时，优先使用本技能：

- 用户提到 `/quality-analysis`、线上质量分析、质量报表、缺陷复盘、季度 / 半年度 / 年度质量总结。
- 用户要求分析 PingCode 缺陷数据、Insight 指标、线上问题修复率、新引入问题、P1/P0、资损、紧急回滚。
- 用户反馈质量分析页面数据异常，如全为 0、指标不准、口径不一致、LLM 总结为空。
- 用户希望把线上问题整理为管理层可读的结论、风险、改进建议或行动计划。

## 技能边界

- 本技能负责“数据核验、指标口径确认、质量趋势分析、归因与改进建议、页面/API 排查”。
- 不负责创建 PingCode 工单；如用户要登记问题或转需求，转交给 `guangdada-pingcode-actions`。
- 不要把演示数据当成真实结论。若 `source` 为 `demo` 或 `mixed`，必须明确标注数据来源风险。

## 仓库锚点

- 页面入口：`app/quality-analysis/page.tsx`
- 客户端图表：`app/quality-analysis/QualityAnalysisClient.tsx`
- 报表 API：`app/api/quality-report/route.ts`
- 数据结构：`lib/quality-report-types.ts`
- 指标说明：`lib/quality-indicators.ts`
- PingCode 工作项：`lib/pingcode-workitems.ts`
- LLM 总结：`lib/llm-quality-summary.ts`
- 新引入原因：`lib/llm-new-intro-reason.ts`
- 防范措施：`lib/llm-prevention-measure.ts`

## 核心指标口径

默认按仓库 `QUALITY_INDICATORS` 的 7 个指标解释：

| 指标 | 口径 |
| --- | --- |
| 有效反馈问题数 | 线上问题数，排除已拒绝、不解决、已取消等不计入项 |
| 线上代码缺陷问题数 | 问题类型包含代码缺陷，且标题或归类符合线上代码缺陷 |
| 线上问题修复率 | 已关闭 / 已修复线上问题数 ÷ 线上问题总数 |
| 线上新引入问题数（占比） | 新引入问题数及其占线上问题总数比例 |
| 线上 P1 问题数 | 优先级为 P0 或 P1 的线上问题 |
| 线上紧急回滚数 | 标签或字段命中紧急回滚 |
| 线上资损数 | 标签或字段命中资损 |

分析前先确认统计周期、对比周期、过滤条件和数据来源。不要只看总数；必须结合趋势、平台分布、问题分类、缺陷类别、P1/P0 明细、新引入明细、资损/回滚明细。

## 使用流程

### 1. 明确分析目标

先判断用户要的是哪类输出：

- 质量复盘：输出结论、风险、原因、改进建议。
- 页面/API 排查：定位数据是否来自 PingCode、缓存、演示数据、字段映射或 LLM。
- 指标口径确认：对照 `lib/quality-indicators.ts` 与 `app/api/quality-report/route.ts`。
- 汇报材料：压缩为管理层可读的摘要和行动计划。

如果缺少统计周期、产品范围或数据来源，先说明默认假设，并列出待确认项。

### 2. 获取或核验数据

优先使用已有 API 返回结构：

```text
GET /api/quality-report?period=<period>&compare=true
GET /api/quality-report?period=<period>&compare=true&refresh=true
```

重点核验字段：

- `source`：`pingcode` 才能作为真实分析基础；`demo` / `mixed` 需标注。
- `periodLabel`、`compareLabel`：确认周期和对比周期。
- `indicators`：指标当前值、对比值、状态。
- `charts`：修复率、新引入占比、优先级、平台分布、月度趋势、问题分类、缺陷类别。
- `p1PlusBugs`、`newIntroBugs`、`rollbacks`、`financialLosses`：用于风险和行动项。
- `llmSummary`：可作为草稿，但必须用指标和明细校验。

### 3. 分析顺序

按以下顺序组织判断：

1. 数据可信度：来源、周期、样本量、是否强刷、是否命中缓存。
2. 总体质量：有效反馈、修复率、P1/P0、资损、回滚是否越线。
3. 变化趋势：与上周期相比，哪些指标改善、恶化或持平。
4. 结构分布：平台、优先级、问题分类、缺陷类别是否集中。
5. 高风险明细：P1/P0、资损、回滚、新引入问题逐条归因。
6. 根因聚类：需求理解、校验规则、接口稳定性、状态同步、发布验证、平台适配、数据迁移等。
7. 改进动作：给出可执行、可验收、可追踪的行动计划。

### 4. 页面/API 排查

当用户反馈数据异常时，优先排查：

- PingCode 配置：API base、token、产品/项目、类型、字段 ID、权限是否有效。
- 周期解析：`period` 是否被正确解析，开始/结束时间是否符合预期。
- 缓存影响：报告缓存 10 分钟、原始数据缓存 30 分钟；必要时使用 `refresh=true`。
- 字段映射：状态、优先级、问题类型、标签、反馈来源、问题分类、缺陷类别是否被归一化。
- 过滤条件：是否被已拒绝、不解决、已取消、反馈来源等条件排除。
- LLM 配置：`OPENAI_API_KEY`、`OPENAI_API_BASE`、`OPENAI_MODEL` 是否可用；LLM 失败不应影响基础指标。

## 输出模板

默认使用以下结构，保持结论先行：

```markdown
## 结论
[1-2 句说明本周期质量状态、主要风险和是否需要专项治理]

## 关键指标
- 有效反馈问题数：[当前]，[环比/同比变化]
- 修复率：[当前]，[是否达标]
- P1/P0：[数量]，[主要集中点]
- 新引入：[数量/占比]，[主要引入原因]
- 资损/回滚：[数量]，[是否触发高风险]

## 主要发现
- [发现 1：数据 + 影响 + 可能原因]
- [发现 2：数据 + 影响 + 可能原因]
- [发现 3：数据 + 影响 + 可能原因]

## 风险与行动
- P0：[必须立即处理的动作、负责人或协作方、验收标准]
- P1：[近期治理动作、预期收益、验证方式]
- P2：[持续优化动作]

## 待确认
- [影响结论准确性的缺失数据或口径问题]
```

## 回答要求

- 先给结论，再给数据依据；避免把 API 字段原样堆给用户。
- 数据不足时明确说明“当前只能做初步判断”，不要编造趋势或原因。
- 对高风险问题必须点名：P1/P0、资损、紧急回滚、新引入高占比、修复率低。
- 建议必须可执行，尽量包含负责人角色、验证方式和下周期观察指标。
- 面向商家或外部用户时，不暴露内部字段 ID、token、接口路径等敏感实现细节。
