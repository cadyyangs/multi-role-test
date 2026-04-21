#!/bin/bash
# OpenClaw 配置迁移脚本 - 从本机迁移到服务器
# 服务器：172.16.2.210
# 账号：hlg

set -e

SERVER_HOST="172.16.2.210"
SERVER_USER="hlg"
SERVER_PASS="gaoding123"

echo "========================================="
echo "OpenClaw 配置迁移脚本"
echo "目标服务器：${SERVER_USER}@${SERVER_HOST}"
echo "========================================="
echo ""

# 检查 sshpass
if ! command -v sshpass &> /dev/null; then
    echo "❌ 未安装 sshpass，请手动执行迁移"
    echo ""
    echo "安装方法："
    echo "  macOS: brew install hudochenkov/sshpass/sshpass"
    echo "  Ubuntu: sudo apt-get install sshpass"
    echo ""
    echo "或使用手动迁移步骤（见下方）"
    exit 1
fi

# 1. 打包配置
echo "📦 正在打包本地配置..."
cd ~
tar -czf openclaw-config.tar.gz \
    .openclaw/openclaw.json \
    .openclaw/credentials \
    .openclaw/agents \
    .openclaw/gateway.json \
    .openclaw/feishu \
    .openclaw/devices 2>/dev/null || {
    echo "⚠️  部分文件不存在，继续打包..."
    tar -czf openclaw-config.tar.gz \
        .openclaw/openclaw.json \
        .openclaw/credentials \
        .openclaw/agents 2>/dev/null
}

echo "✅ 打包完成：$(ls -lh ~/openclaw-config.tar.gz | awk '{print $5}')"
echo ""

# 2. 上传到服务器
echo "📤 正在上传到服务器..."
sshpass -p "${SERVER_PASS}" scp -o StrictHostKeyChecking=no \
    ~/openclaw-config.tar.gz \
    ${SERVER_USER}@${SERVER_HOST}:~/

echo "✅ 上传完成"
echo ""

# 3. 在服务器上解压并配置
echo "🔧 正在配置服务器..."
sshpass -p "${SERVER_PASS}" ssh -o StrictHostKeyChecking=no \
    ${SERVER_USER}@${SERVER_HOST} << 'ENDSSH'
cd ~

# 解压配置
echo "  解压配置文件..."
tar -xzf openclaw-config.tar.gz

# 设置权限
echo "  设置文件权限..."
chmod 600 .openclaw/openclaw.json
chmod -R 700 .openclaw/credentials

# 检查 OpenClaw 是否已安装
if ! command -v openclaw &> /dev/null; then
    echo "  安装 OpenClaw..."
    npm install -g openclaw
fi

# 检查 Node.js 版本
NODE_VERSION=$(node -v | cut -d'v' -f2 | cut -d'.' -f1)
if [ "$NODE_VERSION" -lt 22 ]; then
    echo "  ⚠️  Node.js 版本过低 (v${NODE_VERSION})，需要 v22+"
    echo "  请手动升级 Node.js:"
    echo "    nvm install 22"
    echo "    nvm use 22"
fi

# 安装 Gateway 服务
echo "  安装 Gateway 服务..."
openclaw gateway install 2>/dev/null || echo "  Gateway 可能已安装"

# 启动服务
echo "  启动 Gateway..."
openclaw gateway stop 2>/dev/null || true
openclaw gateway start

# 检查状态
echo ""
echo "  Gateway 状态:"
openclaw gateway status | head -10

ENDSSH

echo ""
echo "========================================="
echo "✅ 迁移完成！"
echo "========================================="
echo ""
echo "📝 后续步骤："
echo ""
echo "1. 验证服务器 Gateway 状态："
echo "   ssh ${SERVER_USER}@${SERVER_HOST} 'openclaw gateway status'"
echo ""
echo "2. 更新 quality-hub 配置："
echo "   编辑 .env.local，修改："
echo "   QUALITY_HUB_URL=http://172.16.2.210:5666"
echo ""
echo "3. 重启钉钉机器人："
echo "   pkill -f dingtalk-stream"
echo "   node scripts/dingtalk-stream.js"
echo ""
echo "4. 测试 API："
echo "   curl http://172.16.2.210:5666/health"
echo ""
