# 手动迁移 OpenClaw 到服务器

**服务器信息:**
- 地址：`172.16.2.210`
- SMB: `smb://172.16.2.210` (账号：hlg, 密码：gaoding123)
- SSH: `hlg@172.16.2.210` (密码：gaoding123)

---

## 🚀 快速迁移 (3 步)

### 第 1 步：在本机打包配置

```bash
cd ~
tar -czf openclaw-config.tar.gz \
    .openclaw/openclaw.json \
    .openclaw/credentials \
    .openclaw/agents \
    .openclaw/feishu
```

### 第 2 步：上传到服务器

**方式 A: 使用 scp (推荐)**

先安装 sshpass:
```bash
# macOS
brew install hudochenkov/sshpass/sshpass

# 或使用 Homebrew 备用方案
brew install sshpass
```

然后上传:
```bash
sshpass -p 'gaoding123' scp openclaw-config.tar.gz hlg@172.16.2.210:~/
```

**方式 B: 使用 Finder (macOS)**

1. Finder → 前往 → 连接服务器
2. 输入：`smb://172.16.2.210`
3. 账号：`hlg`, 密码：`gaoding123`
4. 将 `openclaw-config.tar.gz` 拖到家目录

**方式 C: 使用 Cyberduck/Transmit**

1. 连接 `smb://172.16.2.210`
2. 上传文件

### 第 3 步：在服务器上解压并启动

通过 SSH 登录服务器执行：

```bash
# SSH 登录
ssh hlg@172.16.2.210
# 密码：gaoding123

# 1. 解压配置
cd ~
tar -xzf openclaw-config.tar.gz

# 2. 设置权限
chmod 600 .openclaw/openclaw.json
chmod -R 700 .openclaw/credentials

# 3. 检查 Node.js 版本
node -v
# 如果低于 v22，执行:
# nvm install 22
# nvm use 22

# 4. 检查 OpenClaw 是否已安装
openclaw --version
# 如果未安装，执行:
# npm install -g openclaw

# 5. 安装并启动 Gateway
openclaw gateway install
openclaw gateway start

# 6. 验证状态
openclaw gateway status
openclaw channels status
```

---

## 🔧 配置质量中心 (quality-hub)

### 修改 `.env.local`

```bash
cd /Users/yanghuangmei/.cursor/quality-hub
nano .env.local
```

修改以下配置:

```bash
# 原配置 (本地)
# QUALITY_HUB_URL=http://127.0.0.1:3000

# 新配置 (服务器)
QUALITY_HUB_URL=http://172.16.2.210:5666
```

### 修改钉钉机器人配置

编辑 `lib/dingtalk-guangdada.js`:

```javascript
// 如果硬编码了 URL，需要修改
const DEFAULT_QUALITY_HUB_URL = 'http://172.16.2.210:5666';
```

### 重启钉钉机器人

```bash
pkill -f dingtalk-stream
cd /Users/yanghuangmei/.cursor/quality-hub
source ~/.nvm/nvm.sh && nvm use 22
node scripts/dingtalk-stream.js
```

---

## 🧪 验证迁移

### 1. 测试 Gateway

```bash
curl http://172.16.2.210:5666/health
```

应该返回:
```json
{"status":"ok","gateway":"running"}
```

### 2. 测试 API

```bash
curl -X POST http://172.16.2.210:5666/api/guangdada/analyze \
  -H "Content-Type: application/json" \
  -d '{"text": "你好", "manualOwner": {"name": "Test", "userId": "test"}}'
```

### 3. 测试钉钉机器人

在钉钉发送：
```
@逛逛助手 你好
```

应该收到友好回复，而不是问题分析。

---

## ⚠️ 常见问题

### 1. SSH 连接失败

**错误:** `Permission denied (publickey,password)`

**解决:**
- 确认密码正确：`gaoding123`
- 确认账号正确：`hlg`
- 检查服务器 SSH 服务是否运行

### 2. Node.js 版本过低

**错误:** `openclaw: Node.js v22.12+ is required`

**解决:**
```bash
# 安装 nvm
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.0/install.sh | bash
source ~/.bashrc

# 安装 Node.js 22
nvm install 22
nvm use 22
nvm alias default 22
```

### 3. 端口被占用

**错误:** `Port 5666 is already in use`

**解决:**
```bash
# 查找占用端口的进程
lsof -i :5666

# 杀死进程
kill -9 <PID>

# 或修改端口
nano ~/.openclaw/openclaw.json
# 修改 "gateway": { "port": 5667 }
```

### 4. 防火墙阻止访问

**测试:**
```bash
# 在本机测试
curl http://172.16.2.210:5666/health
```

**如果无法访问，在服务器上:**
```bash
# Ubuntu/Debian
sudo ufw allow 5666/tcp

# CentOS/RHEL
sudo firewall-cmd --add-port=5666/tcp --permanent
sudo firewall-cmd --reload

# 检查云服务器安全组 (阿里云/腾讯云)
# 在控制台添加规则：TCP 5666
```

---

## 📞 需要帮助？

如果遇到问题，提供以下信息：

1. **错误日志:**
   ```bash
   cat ~/.openclaw/logs/gateway.log
   ```

2. **系统信息:**
   ```bash
   uname -a
   node -v
   npm -v
   openclaw --version
   ```

3. **网络状态:**
   ```bash
   netstat -tlnp | grep 5666
   ```

---

## 🔄 回滚方案

如果需要回滚到本地:

```bash
# 1. 修改 .env.local
QUALITY_HUB_URL=http://127.0.0.1:3000

# 2. 重启钉钉机器人
pkill -f dingtalk-stream
node scripts/dingtalk-stream.js
```

本地配置保持不变，可以随时切换回来。
