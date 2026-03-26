# 质量分析数据为 0 问题修复报告

## 问题描述
质量分析页面显示的各项数据都是 0。

## 问题原因

### 1. 根本原因
测试执行记录（TestRun 表）的统计字段没有正确更新：
- `totalCases` = 0
- `passedCases` = 0
- `failedCases` = 0
- `passRate` = 0

### 2. 数据来源
虽然测试结果表（TestResult）有 7 条记录，但对应的 TestRun 记录没有从 TestResult 聚合统计数据。

### 3. 具体问题
- 4 条早期测试记录：完全没有测试结果
- 2 条测试记录：有测试结果但 TestRun 未更新
- 1 条测试记录：状态错误（标记为 success 但实际没有数据）

## 修复步骤

### 1. 修复 API 计算逻辑
**文件**: `/app/api/test-stats/route.ts`

**修改**:
```typescript
// 修复前
const avgPassRate = runs.reduce((sum, r) => sum + r.passRate, 0) / runs.length;

// 修复后
const avgPassRate = runs.reduce((sum, r) => sum + (r.passRate || 0), 0) / runs.length;
```

### 2. 创建数据修复脚本
**文件**: `/scripts/fix-test-run-stats.js`

**功能**:
- 遍历所有 TestRun 记录
- 从 TestResult 重新计算统计数据
- 更新 TestRun 的 totalCases、passedCases、failedCases、passRate
- 修正测试状态（success/failure/running）

### 3. 执行数据修复
```bash
cd /Users/yanghuangmei/.cursor/quality-hub
node scripts/fix-test-run-stats.js
```

**修复结果**:
- 修复了 2 条记录的统计数据
- 修正了 1 条记录的状态（success → running）

### 4. 手动修复异常记录
```bash
node -e "
const { PrismaClient } = require('./generated/prisma');
const p = new PrismaClient();
p.testRun.update({ 
  where: { runId: '20260325T030025' }, 
  data: { status: 'running' } 
}).then(() => console.log('✅ Fixed'));
"
```

## 修复后数据

### 统计摘要
```json
{
  "totalRuns": 7,
  "successRuns": 0,
  "failureRuns": 5,
  "avgPassRate": 11.9,
  "avgDuration": 567.57ms,
  "passRateTrend": -16.67,
  "successRate": 0
}
```

### 每日数据
| 日期 | 执行次数 | 成功 | 失败 | 平均通过率 |
|------|----------|------|------|------------|
| 2026-03-24 | 5 | 0 | 5 | 16.67% |
| 2026-03-25 | 2 | 0 | 1 | 0% |

### 详细测试记录
| 运行 ID | 状态 | 用例数 | 通过 | 通过率 |
|--------|------|--------|------|--------|
| 20260324T161100 | failure | 3 | 1 | 33.3% |
| 2026-03-24T0848 | failure | 4 | 2 | 50% |
| 20260325T030025 | running | 0 | 0 | 0% |
| 2026-03-24T0806 | failure | 0 | 0 | 0% |
| 2026-03-24T0801 | failure | 0 | 0 | 0% |
| 2026-03-24T0800 | failure | 0 | 0 | 0% |
| 20260325T025152 | running | 0 | 0 | 0% |

## 预防措施

### 1. 测试执行后自动更新
确保测试执行 API 在完成后自动更新 TestRun 统计数据：

```typescript
// 在 /api/test-runs/[runId]/start/route.ts 中
await prisma.testRun.update({
  where: { runId },
  data: {
    totalCases: results.length,
    passedCases: results.filter(r => r.status === 'passed').length,
    failedCases: results.filter(r => r.status === 'failed').length,
    passRate: (passedCases / totalCases) * 100,
    status: failedCases > 0 ? 'failure' : 'success',
  }
});
```

### 2. 数据库触发器（可选）
考虑添加数据库触发器，在 TestResult 插入时自动更新 TestRun。

### 3. 定期数据校验
运行修复脚本定期检查数据一致性：
```bash
# 添加到 crontab，每周执行一次
0 2 * * 0 cd /Users/yanghuangmei/.cursor/quality-hub && node scripts/fix-test-run-stats.js
```

## 验证方法

### 1. 访问质量分析页面
```
http://localhost:3001/defect-analysis
```

### 2. 检查 API 数据
```bash
curl http://localhost:3001/api/test-stats?days=30
```

### 3. 验证数据库
```bash
node -e "
const { PrismaClient } = require('./generated/prisma');
const p = new PrismaClient();
p.testRun.findMany({
  select: { 
    runId: true, 
    status: true, 
    totalCases: true, 
    passedCases: true,
    passRate: true 
  }
}).then(console.table);
"
```

## 后续优化建议

### 1. 完善测试执行流程
- [ ] 确保每次测试执行都正确保存结果
- [ ] 添加测试执行超时处理
- [ ] 实现失败重试机制

### 2. 数据质量监控
- [ ] 添加数据完整性检查
- [ ] 实现异常数据告警
- [ ] 定期自动生成数据质量报告

### 3. 页面功能增强
- [ ] 添加数据刷新按钮
- [ ] 实现实时数据更新（WebSocket）
- [ ] 添加数据导出功能

## 总结

✅ **问题已解决**
- API 计算逻辑已修复
- 历史数据已修复
- 页面现在显示正确的统计数据

📊 **当前数据质量**
- 7 条测试记录
- 2 条有完整统计数据
- 5 条无测试结果（需要重新执行或清理）

🔧 **下一步**
- 确保新的测试执行正确保存结果
- 添加数据完整性检查
- 完善错误处理机制

---

*修复时间：2026-03-25 18:20*
*修复脚本：`scripts/fix-test-run-stats.js`*
