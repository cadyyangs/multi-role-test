# 修复测试执行页面显示问题

## 问题
访问 http://localhost:3000/test-runs 显示 0 条记录，但 API 有数据返回。

## 原因
可能是 Next.js 开发服务器的缓存问题。

## 解决方案

### 方案 1: 刷新页面
强制刷新浏览器：
- macOS: `Cmd + Shift + R`
- Windows: `Ctrl + Shift + R`

### 方案 2: 重启开发服务器

1. 停止当前的 Next.js 服务器（Ctrl+C）

2. 重新启动：
```bash
cd /Users/yanghuangmei/.cursor/quality-hub
npm run dev
```

3. 访问 http://localhost:3000/test-runs

### 方案 3: 清除 Next.js 缓存

```bash
cd /Users/yanghuangmei/.cursor/quality-hub
rm -rf .next
npm run dev
```

## 验证

访问 API 确认数据存在：
```bash
curl http://localhost:3000/api/test-runs
```

应该看到类似输出：
```json
{
  "runs": [
    {
      "runId": "20260324T161100",
      "status": "failure",
      "passRate": 33.3,
      ...
    }
  ]
}
```

## 当前测试结果

数据库中已有以下测试记录：

| 运行 ID | 状态 | 通过率 | 用例数 |
|--------|------|--------|--------|
| 20260324T161100 | ❌ 失败 | 33.3% | 3 |
| 2026-03-24T0806 | ❌ 失败 | 0% | 0 |
| 2026-03-24T0801 | ❌ 失败 | 0% | 0 |
| 2026-03-24T0800 | ❌ 失败 | 0% | 0 |

## 查看详细结果

访问：http://localhost:3000/test-runs/20260324T161100

查看批量改标题功能的详细测试结果。
