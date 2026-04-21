#!/usr/bin/env bash
# 稳定的本地启动入口：尽量自动切到满足要求的 Node 版本，再启动 Next.js
set -e

cd "$(dirname "$0")/.."

if [ -s "$HOME/.nvm/nvm.sh" ]; then
  # OpenClaw CLI 需 Node 22.12+；优先 22，再回退 20 / 18。
  source "$HOME/.nvm/nvm.sh"
  nvm use 22 >/dev/null 2>&1 || nvm use 20 >/dev/null 2>&1 || nvm use 18 >/dev/null 2>&1 || true
fi

v=$(node -p "process.versions.node")
if ! node -e "const [major, minor] = process.versions.node.split('.').map(Number); process.exit(major > 18 || (major === 18 && minor >= 17) ? 0 : 1)"; then
  echo ""
  echo "需要 Node.js 18.17+，当前为 $v。"
  echo "可执行：source ~/.nvm/nvm.sh && nvm use 18"
  echo ""
  exit 1
fi

echo "Using Node.js $v"
PORT="${PORT:-3000}"
exec npx next dev --hostname 0.0.0.0 --port "$PORT"
