# 环境配置说明

## 标准环境名称

系统使用以下标准环境名称：

| 简称 | 全称 | 说明 | 颜色 |
|------|------|------|------|
| `dev` | development | 开发环境 | 🟢 绿色 |
| `stage` | staging | 预发环境 | 🟣 紫色 |
| `pro` | production | 生产环境 | 🔴 红色 |

## 兼容性映射

为了兼容不同的命名习惯，系统自动映射以下环境名称：

### 开发环境
- `dev` ✅
- `development` → `dev`
- `test` → `dev`

### 预发环境
- `stage` ✅
- `staging` → `stage`
- `pre` → `stage`

### 生产环境
- `pro` ✅
- `prod` → `pro`
- `production` → `pro`

## 使用示例

### 执行测试时指定环境

```bash
# 开发环境
node scripts/run-qa-regression.js -e dev

# 预发环境
node scripts/run-qa-regression.js -e stage

# 生产环境
node scripts/run-qa-regression.js -e pro
```

### API 查询时筛选环境

```bash
# 查询开发环境
curl http://localhost:3000/api/test-runs?environment=dev

# 查询预发环境
curl http://localhost:3000/api/test-runs?environment=stage

# 查询生产环境
curl http://localhost:3000/api/test-runs?environment=pro
```

## 页面筛选器

在测试执行列表页面（/test-runs），可以通过下拉框筛选环境：

- 全部
- 开发环境 (dev)
- 预发环境 (stage)
- 生产环境 (pro)

## 数据库存储

数据库中统一存储为标准名称：`dev`、`stage`、`pro`

## 迁移旧数据

如果有旧的环境名称，可以执行以下 SQL 更新：

```sql
-- 更新开发环境
UPDATE TestRun SET environment='dev' 
WHERE environment IN ('test', 'development');

-- 更新预发环境
UPDATE TestRun SET environment='stage' 
WHERE environment IN ('staging', 'pre');

-- 更新生产环境
UPDATE TestRun SET environment='pro' 
WHERE environment IN ('prod', 'production');
```

## 颜色标识

在页面中，不同环境有不同的颜色标识：

- 🟢 **开发环境** - 绿色背景，绿色文字
- 🟣 **预发环境** - 紫色背景，紫色文字
- 🔴 **生产环境** - 红色背景，红色文字
- ⚪ **其他** - 灰色背景，灰色文字

## 最佳实践

1. **开发阶段** - 使用 `dev` 环境
2. **测试阶段** - 使用 `stage` 环境
3. **正式发布** - 使用 `pro` 环境
4. **保持一致** - 团队内部统一使用标准名称

## 常见问题

### Q: 为什么我的环境显示为灰色？
A: 可能使用了非标准的环境名称，请使用 `dev`、`stage` 或 `pro`。

### Q: 可以同时测试多个环境吗？
A: 可以，分别执行不同环境的测试即可。

### Q: 如何查看某个环境的历史记录？
A: 在 /test-runs 页面使用环境筛选器。
