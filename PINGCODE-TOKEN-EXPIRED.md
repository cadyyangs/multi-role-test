# PingCode Token 过期问题

## 问题诊断

### 现象
- 质量分析页面所有指标显示为 0
- API 返回 `itemCounts: { current: 0, previous: 0 }`
- PingCode API 返回 401 错误：`access_token decode fail`

### 根本原因
**PingCode API Token 已过期**

- ❌ Token 过期时间：`2026-03-21T06:35:24.000Z`
- ✅ 当前时间：`2026-03-25T11:22:23.150Z`
- ⏰ 已过期 **4 天**

### Token 解码信息
```json
{
  "access_token": "eyJ0eXAiOiJqd3QiLCJhbGciOiJIUzI1NiJ9...",
  "access_token_expires_at": "2026-03-21T06:35:24.000Z",
  "access_token_life_time": 86400,
  "refresh_token": "aP0QH2NTBi_IgHjUwgwqHQ",
  "refresh_token_expires_at": "2026-04-19T06:35:24.738Z",
  "timestamp": "2026-03-20T06:35:24.975Z"
}
```

## 解决方案

### 方案 1：从浏览器获取新 Token（推荐）

1. **打开 PingCode**
   ```
   https://pingcode.intra.gaoding.com
   ```

2. **登录账号**

3. **打开开发者工具**
   - Chrome/Edge: 按 `F12` 或 `Cmd+Option+I` (Mac) / `Ctrl+Shift+I` (Windows)

4. **查看 Cookie**
   - 进入 `Application` (或 `存储`) 标签
   - 展开 `Cookies`
   - 选择 `https://pingcode.intra.gaoding.com`

5. **复制 Token**
   - 找到 `token.prod` 字段
   - 复制其值（一个很长的字符串，以 `eyJ` 开头）

6. **更新配置**
   ```bash
   # 编辑 .env.local
   vi /Users/yanghuangmei/.cursor/quality-hub/.env.local
   
   # 更新或添加这一行
   PINGCODE_API_TOKEN=复制的 token 值
   ```

7. **重启服务**
   ```bash
   # 停止当前服务（Ctrl+C）
   # 然后重新启动
   cd /Users/yanghuangmei/.cursor/quality-hub
   npm run dev
   ```

### 方案 2：使用 OAuth Client Credentials（需要管理员权限）

如果 Client ID/Secret 有权限，可以修改代码使用 OAuth 方式：

```typescript
// 修改 lib/pingcode-auth.ts
// 使用 OAuth 2.0 Client Credentials 流程
```

但这需要 PingCode 管理员配置正确的权限。

### 方案 3：临时使用演示数据

在获取到新 token 之前，可以查看演示数据：

```bash
# 当前配置在 .env.local 中
# 注释掉过期的 token
# PINGCODE_API_TOKEN=eyJ...

# 页面会显示"演示数据"
```

## 验证方法

### 1. 测试 Token 是否有效
```bash
cd /Users/yanghuangmei/.cursor/quality-hub
node scripts/diagnose-pingcode-detailed.js
```

如果看到：
```
✅ 获取到 X 条数据
```
说明 Token 有效。

### 2. 测试 API
```bash
curl "http://localhost:3001/api/quality-report?period=2025" | python3 -m json.tool
```

检查 `meta.itemCounts` 是否大于 0。

### 3. 查看页面
访问 http://localhost:3001/quality-analysis

检查指标是否显示非零值。

## 预防措施

### 1. Token 有效期
- Access Token: **24 小时** (86400 秒)
- Refresh Token: **30 天**

### 2. 定期检查
建议每月检查一次 token 是否即将过期。

### 3. 自动刷新（需要开发）
可以实现 token 自动刷新机制：
```typescript
// 检测 token 即将过期时，使用 refresh_token 刷新
```

## 联系信息

如果需要帮助获取 Token，请联系：
- 系统管理员
- PingCode 技术支持

## 相关文件

- `/Users/yanghuangmei/.cursor/quality-hub/.env.local` - 配置文件
- `/Users/yanghuangmei/.cursor/quality-hub/lib/pingcode-auth.ts` - Token 认证逻辑
- `/Users/yanghuangmei/.cursor/quality-hub/scripts/diagnose-pingcode-detailed.js` - 诊断脚本

---

*问题发现时间：2026-03-25 11:22*
*状态：等待更新 Token*
