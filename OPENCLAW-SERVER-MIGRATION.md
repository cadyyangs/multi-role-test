# OpenClaw 服务器迁移指南

**目标服务器:** `http://172.16.2.210:5666/`  
**源机器:** 本机 (沐汐的 MacBook Pro)

---

## 📋 迁移清单

### 1. 核心配置文件

| 文件路径 | 说明 | 优先级 |
|---------|------|--------|
| `~/.openclaw/openclaw.json` | 主配置文件 (模型、渠道、路由规则) | 🔴 必须 |
| `~/.openclaw/credentials/` | 凭证目录 (Feishu、钉钉等) | 🔴 必须 |
| `~/.openclaw/agents/main/` | Agent 配置 | 🔴 必须 |
| `~/.openclaw/gateway.json` | Gateway 配置 | 🟡 建议 |

### 2. 可选迁移

| 文件/目录 | 说明 | 优先级 |
|----------|------|--------|
| `~/.openclaw/workspace/` | 工作空间 (代码、文档) | 🟡 建议 (如使用 Git 可跳过) |
| `~/.openclaw/flows/` | 工作流配置 | 🟡 建议 |
| `~/.openclaw/cron/` | 定时任务 | 🟡 建议 |
| `~/.openclaw/memory/` | 记忆文件 | ⚪ 可选 |
| `~/.openclaw/lcm.db` | 对话历史数据库 | ⚪ 可选 |

---

## 🚀 迁移步骤

### 方案 A: 完整迁移 (推荐)

#### 1. 在服务器上安装 OpenClaw

```bash
# SSH 登录服务器
ssh yanghuangmei@172.16.2.210

# 安装 Node.js 22 (如果未安装)
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.0/install.sh | bash
source ~/.bashrc
nvm install 22
nvm use 22

# 安装 OpenClaw
npm install -g openclaw

# 验证安装
openclaw --version
```

#### 2. 打包本地配置

```bash
# 在本机执行
cd ~
tar -czf openclaw-config.tar.gz \
    .openclaw/openclaw.json \
    .openclaw/credentials \
    .openclaw/agents \
    .openclaw/gateway.json \
    .openclaw/feishu \
    .openclaw/devices

# 检查包大小
ls -lh openclaw-config.tar.gz
```

#### 3. 上传到服务器

```bash
# 方式 1: scp
scp openclaw-config.tar.gz yanghuangmei@172.16.2.210:~/

# 方式 2: rsync
rsync -avz openclaw-config.tar.gz yanghuangmei@172.16.2.210:~/

# 方式 3: 如果服务器可访问，直接下载
# 在服务器上执行：
# curl -O http://本机 IP:端口/openclaw-config.tar.gz
```

#### 4. 在服务器上解压

```bash
# SSH 登录服务器
ssh yanghuangmei@172.16.2.210

# 解压配置
cd ~
tar -xzf openclaw-config.tar.gz

# 设置权限
chmod 600 .openclaw/openclaw.json
chmod -R 700 .openclaw/credentials
```

#### 5. 修改服务器特定配置

编辑 `~/.openclaw/openclaw.json`，修改：

```json
{
  "gateway": {
    "bind": "0.0.0.0",  // 允许外部访问
    "port": 5666
  }
}
```

#### 6. 启动 Gateway 服务

```bash
# 方式 1: 前台运行 (测试用)
openclaw gateway start

# 方式 2: 后台服务 (生产环境)
openclaw gateway install  # 安装为系统服务
openclaw gateway start
```

#### 7. 验证服务

```bash
# 检查 Gateway 状态
openclaw gateway status

# 检查渠道状态
openclaw channels status

# 测试 API
curl http://172.16.2.210:5666/health
```

---

### 方案 B: 仅迁移配置 (Git 同步工作空间)

如果工作空间使用 Git 管理，可以只迁移配置：

```bash
# 1. 仅打包配置
cd ~
tar -czf openclaw-minimal.tar.gz \
    .openclaw/openclaw.json \
    .openclaw/credentials \
    .openclaw/agents

# 2. 上传并解压 (同上)

# 3. 在服务器上克隆工作空间
cd ~/.openclaw
git clone <你的仓库地址> workspace
```

---

## 🔧 钉钉机器人配置更新

迁移后需要更新 quality-hub 的配置：

### 修改 `.env.local`

```bash
# 原配置
QUALITY_HUB_URL=http://127.0.0.1:3000

# 新配置 (服务器地址)
QUALITY_HUB_URL=http://172.16.2.210:5666
```

### 修改 `lib/dingtalk-guangdada.js`

```javascript
// 如果 API 路径不同，需要调整
const DEFAULT_QUALITY_HUB_URL = 'http://172.16.2.210:5666';
```

### 重启钉钉机器人

```bash
pkill -f dingtalk-stream
cd /Users/yanghuangmei/.cursor/quality-hub
node scripts/dingtalk-stream.js
```

---

## ⚠️ 注意事项

### 1. 防火墙配置

确保服务器开放了 5666 端口：

```bash
# Ubuntu/Debian
sudo ufw allow 5666/tcp

# CentOS/RHEL
sudo firewall-cmd --add-port=5666/tcp --permanent
sudo firewall-cmd --reload

# 阿里云/腾讯云安全组
# 在控制台添加规则：TCP 5666
```

### 2. 凭证安全

- 凭证文件包含敏感信息，传输时使用加密连接 (scp/rsync)
- 在服务器上设置正确的文件权限 (600/700)
- 考虑使用服务器的密钥管理服务

### 3. 网络访问

- 如果 quality-hub 仍在本地，需要确保能访问服务器的 Gateway
- 如果都在服务器，需要配置反向代理 (Nginx)

### 4. 模型配置

确认服务器可以访问百炼 API：
```bash
curl https://coding.dashscope.aliyuncs.com/v1
```

---

## 🧪 验证清单

- [ ] Gateway 服务运行正常
- [ ] 渠道状态正常 (Feishu、钉钉)
- [ ] Agent 可以正常调用
- [ ] 钉钉机器人可以正常回复
- [ ] 问题分析链路工作正常
- [ ] 通用聊天功能正常

---

## 📞 需要协助？

如果迁移过程中遇到问题：

1. 检查日志：`cat ~/.openclaw/logs/gateway.log`
2. 运行诊断：`openclaw doctor`
3. 查看文档：https://docs.openclaw.ai

---

## 🔄 回滚方案

如果迁移失败，可以快速回滚：

```bash
# 1. 停止服务器 Gateway
openclaw gateway stop

# 2. 恢复本地配置
# 本地配置保持不变，继续使用本地服务

# 3. 更新钉钉机器人配置回本地
QUALITY_HUB_URL=http://127.0.0.1:3000
```
