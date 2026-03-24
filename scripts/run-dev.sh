#!/usr/bin/env bash
# 优先使用 Node 18 启动 dev，避免默认 Node 14 导致 Next.js 报错
cd "$(dirname "$0")/.."
if [ -s "$HOME/.nvm/nvm.sh" ]; then
    source "$HOME/.nvm/nvm.sh"
    nvm use 18 2>/dev/null || true
fi
v=$(node -p "process.versions.node")
major=$(node -p "process.versions.node.split('.')[0]")
if [ "$major" -lt 18 ] 2>/dev/null; then
    echo ""
    echo "需要 Node.js 18.17+，当前为 $v。请先执行: nvm use 18"
    echo ""
    exit 1
fi
exec npx next dev --hostname 0.0.0.0
