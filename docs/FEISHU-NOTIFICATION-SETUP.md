# 飞书通知配置指南

## ✅ 已完成配置

### 1. 环境变量
已在 `.env.local` 中配置：
```bash
FEISHU_WEBHOOK=https://open.feishu.cn/open-apis/bot/v2/hook/5ee9d19f-8d64-4414-adc3-a9004870fa29
FEISHU_RECEIVERS=打工人的产物
FEISHU_ENABLED=true
```

### 2. 通知工具
- ✅ `lib/feishu-notification.ts` - TypeScript 通知工具（供 API 使用）
- ✅ `scripts/test-feishu-notification.js` - 测试脚本
- ✅ `scripts/run-qa-regression.js` - 已集成通知功能

### 3. 测试结果
```
✅ 飞书通知测试通过！
请查看飞书群消息确认收到通知。
```

---

## 通知效果

### 测试通过通知
```
✅ 测试通过

测试执行：20260324T153000
执行时间：2026-03-24 15:30:00
环境：test
耗时：45.23 秒

测试结果：总计 20 | 通过 19 | 失败 1
通过率：95.0%

🎉 所有测试通过，系统运行正常！
```

### 测试失败通知
```
❌ 测试失败

测试执行：20260324T153000
执行时间：2026-03-24 15:30:00
环境：test
耗时：32.15 秒

测试结果：总计 20 | 通过 15 | 失败 5
通过率：75.0%

⚠️ 发现失败用例，请查看详细报告
[查看详细报告] 按钮
```

---

## 使用方式

### 1. 测试飞书通知

```bash
cd /Users/yanghuangmei/.cursor/quality-hub
node scripts/test-feishu-notification.js
```

### 2. 自动通知（已集成）

执行质量回归测试时会自动发送通知：

```bash
# 手动执行
node scripts/run-qa-regression.js

# 执行后会自动发送飞书通知
```

### 3. 在代码中使用

#### TypeScript (Next.js API)
```typescript
import { sendFeishuNotification } from '@/lib/feishu-notification';

// 发送测试通知
await sendFeishuNotification({
  runId: '20260324T153000',
  environment: 'test',
  testType: 'ui,api',
  status: 'success',
  passRate: 95.5,
  totalCases: 20,
  passedCases: 19,
  failedCases: 1,
  durationMs: 45230,
  startTime: new Date().toISOString()
});
```

#### JavaScript (脚本)
```javascript
const { sendFeishuNotification } = require('./lib/feishu-notification');

await sendFeishuNotification({...});
```

---

## 配置说明

### 环境变量

| 变量名 | 说明 | 必填 | 示例 |
|--------|------|------|------|
| `FEISHU_WEBHOOK` | 飞书机器人 Webhook | ✅ | `https://open.feishu.cn/...` |
| `FEISHU_RECEIVERS` | 接收人（可选） | ❌ | `打工人的产物` |
| `FEISHU_ENABLED` | 是否启用通知 | ❌ | `true` / `false` |
| `QUALITY_HUB_URL` | Quality-Hub 地址 | ❌ | `http://localhost:3000` |

### 获取飞书 Webhook

1. 在飞书群聊中添加「自定义机器人」
2. 复制 Webhook 地址
3. 添加到 `.env.local`

---

## 通知触发场景

### 自动触发
- ✅ 测试执行完成（成功/失败）
- ✅ 测试执行失败
- ⏳ 定时任务执行完成（Cron）

### 手动触发
```javascript
await sendFeishuNotification({...});
```

---

## 通知配置选项

### 1. 仅通知失败
```bash
# 只在失败时发送通知
FEISHU_NOTIFY_ON_FAILURE=true
```

### 2. 通过率阈值
```bash
# 通过率低于 90% 时发送通知
FEISHU_FAILURE_THRESHOLD=90
```

### 3. @指定人员
```bash
# 通知时@指定人员
FEISHU_RECEIVERS=user1,user2
```

---

## 故障排查

### 问题：收不到通知

1. **检查 Webhook 是否有效**
   ```bash
   curl -X POST "YOUR_WEBHOOK" \
     -H "Content-Type: application/json" \
     -d '{"msg_type":"text","content":{"text":"测试"}}'
   ```

2. **检查环境变量**
   ```bash
   cat .env.local | grep FEISHU
   ```

3. **运行测试脚本**
   ```bash
   node scripts/test-feishu-notification.js
   ```

### 问题：通知格式错误

检查卡片格式是否符合飞书规范：
- 使用 `lark_md` 标签
- 确保 JSON 格式正确
- 避免使用不支持的标签

---

## 最佳实践

### 1. 通知频率控制
- 开发环境：每次执行都通知
- 测试环境：仅失败时通知
- 生产环境：每日汇总报告

### 2. 通知内容优化
- 包含关键信息（运行 ID、通过率、耗时）
- 添加查看详情按钮
- 失败时包含错误摘要

### 3. 接收人管理
- 开发团队：全部通知
- 管理层：仅失败通知
- 相关人员：@指定人员

---

## 扩展功能

### 1. 添加更多通知类型
```typescript
// 测试开始通知
await sendFeishuNotification({
  status: 'running',
  ...
});

// 每日汇总报告
await sendFeishuNotification({
  type: 'daily-summary',
  ...
});
```

### 2. 集成其他平台
- 企业微信
- 钉钉
- Slack
- Discord

### 3. 通知模板自定义
```typescript
const customCard = {
  msg_type: 'interactive',
  card: {
    header: { ... },
    elements: [ ... ]
  }
};
```

---

## 参考文档

- [飞书开放平台](https://open.feishu.cn/document/ukTMukTMukTM/ucTM5YjL3ETO24yNxkjN)
- [自定义机器人](https://open.feishu.cn/document/ukTMukTMukTM/ucTM5YjL3ETO24yNxkjN)
- [消息卡片](https://open.feishu.cn/document/ukTMukTMukTM/uUjNz4SN24jL1cDM)

---

## 更新日志

### 2026-03-24
- ✅ 添加飞书通知功能
- ✅ 集成到质量回归测试
- ✅ 创建测试脚本
- ✅ 编写配置指南

---

**配置完成！🎉**

现在执行质量回归测试时会自动发送飞书通知！
