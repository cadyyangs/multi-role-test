---
name: rules-knowledge-base
description: Consolidates this project's rule knowledge for repository conventions, project overview, UI usage, PRD analysis, and ecommerce test-case generation. Use when the user mentions /rules, asks about project structure or coding standards, requests code changes that must follow repository rules, or needs PRD analysis or test cases.
---

# 项目规则知识库

## 适用时机

出现以下任一情况时，优先使用本技能：

- 用户提到 `/rules`、规则、规范、知识库、项目约束。
- 用户询问项目结构、技术栈、目录职责、启动方式或项目定位。
- 用户要求修改代码、新建文件、补充注释、调整样式、使用 UI 组件。
- 用户要求分析 PRD、Confluence、MR/PR，或生成测试用例。

## 使用流程

1. 先判断请求属于哪类场景，再按下方路由命中对应规范。
2. 只提取当前任务真正需要的规则，避免一次性加载全部细节。
3. 若任务涉及代码改动，至少同时检查“编码规范”和任务对应的专项规范。
4. 若任务涉及测试用例，必须先做需求分析，再输出测试用例。

## 场景路由

### 1. 项目概览

当用户询问项目结构、模块职责、技术栈、开发命令、项目定位时：

- 先读取仓库根目录 `README.md`。
- 结合 `reference.md` 中“项目概览”章节回答。

### 2. 代码修改与新建文件

当任务涉及新增或修改代码时：

- 必须遵守 `reference.md` 中“编码规范”章节。
- 若是新文件，补充中文文件注释；复杂逻辑补充“为什么这样做”的中文注释。
- 避免无意义注释、英文注释、调试残留注释。

### 3. 样式与 UI

当任务涉及 CSS、class 命名或 UI 组件时：

- 先看 `reference.md` 中“样式与 UI 规范”章节。
- class 命名遵循 `~/.cursor/docs/USE_BEN.md`。
- 使用 HLGUI 组件前查阅 `~/.cursor/docs/UI.md`。

### 4. 需求分析

当用户提供 PRD、Confluence、设计稿、技术方案或 MR/PR 变更，希望先做需求拆解时：

- 按 `reference.md` 中“需求分析规范”章节输出结构化分析。
- 覆盖功能、异常、边界、交互、数据、非功能需求与待澄清项。

### 5. 测试用例生成

当用户要求生成稿定商品相关测试用例时：

- 必须先执行需求分析，再按 `reference.md` 中“测试用例规范”生成用例。
- 用例需覆盖正常、异常、边界、电商特有检查点、服务商场景（如适用）。
- 输出优先使用 Markdown；若用户指定 XMind，则按层级结构组织。

## 回答要求

- 优先输出当前任务直接相关的规则结论，不要整段复述全部规范。
- 若规则之间有前置关系，明确说明顺序，例如“先需求分析，再生成用例”。
- 若存在必须查阅的外部文档，先说明要查阅的文档，再继续执行。

## 参考资料

- 规则摘要与速查：[`reference.md`](reference.md)
