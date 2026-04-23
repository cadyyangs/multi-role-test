# 逛答答工作流参考

本文件沉淀 `/guangdada` 相关的项目知识，供 `guangdada-workflow` 技能按需读取。

## 模块定位

来源：仓库根目录 `README.md`

- `/guangdada` 是逛答答页面入口。
- 主要职责是承接钉钉问题解析、知识匹配、回复生成，以及登记问题 / 转需求前的提单预处理。
- 智能排查的历史入口是 `/service-agent`，主能力已经收敛到逛答答。

## 关联能力

- 页面：`/guangdada`
- API：`/api/guangdada/analyze`
- 提单 API：`/api/guangdada/pingcode`
- 辅助排查页：`/service-agent`、`/troubleshoot-tools`

## 典型工作流

### 1. 钉钉消息进入逛答答

README 中的链路说明为：

1. 群里 `@机器人`
2. 消息转发到 `/api/guangdada/analyze`
3. 命中知识或分析逻辑后，可回发当前群
4. 需要深度排查时，可显式发送 `#openclaw` 或 `#agent`

因此在分析时要区分两类模式：

- 知识 / 规则驱动的常规分析
- 需要 OpenClaw 参与的深度分析

## 输入类型

逛答答适合处理的输入通常包括：

- 商家问题原文
- 钉钉聊天消息
- 商品 / 订单 / 活动异常描述
- 截图文字说明
- 预期与实际不一致说明

## 推荐输出结构

### 简版

- 可能原因
- 建议下一步

### 完整版

1. 问题归类
2. 已知事实
3. 初步判断
4. 证据不足点
5. 建议补充信息
6. 下一步动作
7. 如需提单，建议“登记问题”或“转需求”

## 表达要求

- 先区分“事实”和“推断”。
- 不足以定因时，只能给“初步判断”。
- 对商家的回复要避免内部术语。
- 若最终目标是提单，先收敛分析结果，再转交提单技能。

## 与其他技能的分工

### `guangdada-workflow`

- 负责问题分析、回复改写、模式分流、提单前置整理。

### `guangdada-pingcode-actions`

- 负责“登记问题”“转需求”的 PingCode 创建动作。
- 当已经有明确分析结果、标题、描述和动作方向时，再交给该技能。

## 环境与部署相关提示

README 中与逛答答直接相关的环境变量包括：

- `PINGCODE_GUANGDADA_*`
- `DINGTALK_*`
- `QUALITY_HUB_URL`
- `DINGTALK_OPENCLAW_PREFIXES`
- `GUANGDADA_OPENCLAW_CMD`
- `GUANGDADA_OPENCLAW_AGENT_ID`
- `GUANGDADA_CODEBASE_ROOTS`

这些变量主要影响：

- 钉钉消息接入
- PingCode 提单
- OpenClaw 深度分析
- 业务代码仓库检索能力

## 使用建议

- 用户只说“帮我看下这个问题”，先走分析模式。
- 用户要求“帮我写回复”，先产出对外话术。
- 用户要求“继续提单”，先确认分析结论是否足够，再切到 `guangdada-pingcode-actions`。
- 用户显式说 `#openclaw` 或要求深挖代码 / 环境问题时，再进入深度分析分流。
