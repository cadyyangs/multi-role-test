---
name: guangdada-pingcode-actions
description: >-
  Guides 逛答答（Guangdada）PingCode Ship 提单流程：「登记问题」缺陷单与「转需求」需求单。涵盖钉钉机器人指令、
  会话沿用分析结果、*平台/应用 与欢乐逛产品模块映射、环境变量与 API。在用户提到登记问题、转需求、PingCode 工单、
  Ship、逛逛助手提单、或需排查提单失败/字段不对时使用。
---

# 逛答答：登记问题与转需求（PingCode Ship）

## 概念

| 动作 | 内部 mode | PingCode 类型（默认 env） | 典型用途 |
|------|-----------|---------------------------|----------|
| **登记问题** | `issue` | `PINGCODE_GUANGDADA_ISSUE_TYPE_ID`（缺陷） | 线上/客诉问题、缺陷 |
| **转需求** | `requirement` | `PINGCODE_GUANGDADA_REQUIREMENT_TYPE_ID`（需求） | 产品需求、能力迭代 |

工单落在 Ship 产品 **`PINGCODE_GUANGDADA_PRODUCT_ID`**（默认欢乐逛）。创建接口：`POST {PINGCODE_API_BASE}{PINGCODE_GUANGDADA_TICKET_PATH}`（默认 `/api/ship/ticket`）。

## 钉钉机器人：如何触发

实现见 `lib/dingtalk-guangdada.js`（知识库模式 `parseExecutionRequest.mode === 'knowledge'` 且已 @ 机器人时）。

### 指令关键词（不区分大小写，可带冒号/空格）

- **登记问题**：`登记问题`、`提问题`、`登记bug`、`登记缺陷`、`创建缺陷单`、`创建问题单`、`创建工单`、
- **转需求**：`转需求`、`转为需求`、`提需求`、`创建需求单`、`登记需求`、

### 解析规则摘要

1. **同一条消息内**：关键词后的文字可作为工单正文（`parsePingCodeActionRequest` → `issueText`）。
2. **仅发指令**（如单独一行「登记问题」）：视为 **沿用上一轮会话** 中的分析结果与草稿（`conversationActionState` / `resolvePingCodeTicketRawText`），正文优先来自会话快照 `rawText`。
3. **末尾一行指令**：支持先写长反馈、最后一行 `@逛逛助手 登记问题` 或单独 `转需求`；`stripTrailingPingCodeCommand` 会去掉末尾指令行再取正文。
4. **嵌套消息**：会在整包回调 JSON 的字符串字段里再扫一遍指令（`detectPingCodeActionRequestFromMessage` + `collectNestedStringCandidates`）。

### 回复里的操作提示

分析完成后，`buildPingCodeActionHint` 会提示用户可回复「登记问题」或「转需求」；系统根据 `registerMode`（见下）有默认偏向，用户仍可手动选方向。

## Web 页面

- 路径：`app/guangdada/page.tsx`
- 用户在界面分析后点击创建 PingCode，请求 **`POST /api/guangdada/pingcode`**（`app/api/guangdada/pingcode/route.ts`），body 含 `mode`、`rawText` 或 `title`+`description`、`create`、`screenshotRefs`、`submitterId`、`dingTalkSenderStaffIds`、`senderNick`。

## 服务端核心链路

1. **草稿数据**：`lib/guangdada.ts` 中 `buildKnowledgeAnalysis` 生成 **`pingcodeDrafts.issue` / `pingcodeDrafts.requirement`**（标题、描述、`suggestedAction`）。`registerMode` 由 `detectRegisterMode(text)` 从正文推断（含「转需求」「登记问题」等）。
2. **创建工单**：`lib/guangdada-pingcode.ts` 的 `createGuangdadaPingCodeTicket` 组装 `properties`，调用鉴权后 `POST` Ship ticket。
3. **平台/应用 → 欢乐逛产品模块**：解析 `*平台/应用`（`lib/guangdada.ts` `parseIssueReport` 等）→ `buildHuanleguangProductModulePropertyOverride`；优先 **`GET .../ticket/creation-template/properties`** 按选项 **text** 匹配「稿定商品-抖音」等（`lib/pingcode-ship-creation-template.ts`），失败再回退环境变量/内置 id（`lib/huanleguang-pingcode-properties.ts`）。
4. **欢乐逛用户支持人员**：模板里选项 **text** 与钉钉 **`senderNick`** 完全一致时写入对应选项 id（否则用 `PINGCODE_GUANGDADA_OWNER_USER_ID` 等兜底）。

## 环境变量（节选）

完整说明见仓库根目录 `.env.example` 中「逛答答提单」「PingCode」段。

- **必填（真正创建单）**：`PINGCODE_API_BASE`（或 Cookie）、`PINGCODE_GUANGDADA_PRODUCT_ID`、`PINGCODE_GUANGDADA_ISSUE_TYPE_ID`、`PINGCODE_GUANGDADA_REQUIREMENT_TYPE_ID`、提交人/鉴权相关；钉钉侧需 `DINGTALK_*`（若从钉钉提单）。
- **负责人映射**：`PINGCODE_GUANGDADA_DINGTALK_SUBMITTER_MAP_JSON`（staffId / 昵称 → PingCode uid）。
- **附图 URL**：钉钉下载图后的链接根地址；本地开发可仅 `QUALITY_HUB_URL`；飞牛需能访问时请设 **`QUALITY_HUB_PUBLIC_URL`**。

## 排查速查

| 现象 | 方向 |
|------|------|
| 回复「没有可用正文」 | 先完成一轮逛答答分析再发指令，或带够长的问题原文（`resolvePingCodeTicketRawText` 最小长度约束）。 |
| 模块总变成抖音 | 检查 `*平台/应用` 是否被正确解析；模板 API 是否可访问；小红书等是否配置 `PINGCODE_GUANGDADA_GAODING_稿定商品_小红书_MODULE_OPTION_ID`。 |
| 创建 401/403 | `PINGCODE_API_TOKEN` 或 Client Credentials；Cookie 是否过期。 |
| 钉钉无图 | `downloadCode` 是否下发；出口 IP 是否在钉钉白名单；`QUALITY_HUB_PUBLIC_URL` 飞牛是否可达。 |

## 代码锚点（维护时查阅）

- 钉钉指令与正文：`lib/dingtalk-guangdada.js` — `parsePingCodeActionRequest`、`detectPingCodeActionRequestFromMessage`、`resolvePingCodeTicketRawText`、`stripTrailingPingCodeCommand`
- 草稿与登记模式：`lib/guangdada.ts` — `buildPingCodeDraft`、`detectRegisterMode`、`buildGuangdadaPingCodeDraftFromRawText`
- 创建请求：`lib/guangdada-pingcode.ts` — `createGuangdadaPingCodeTicket`
- 产品模块 / 负责人属性：`lib/huanleguang-pingcode-properties.ts`、`lib/pingcode-ship-creation-template.ts`
