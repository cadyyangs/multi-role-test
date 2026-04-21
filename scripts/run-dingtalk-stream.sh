#!/usr/bin/env bash
set -e

cd "$(dirname "$0")/.."

if [ "${DINGTALK_STREAM_USE_PROXY:-0}" != "1" ]; then
  unset http_proxy
  unset https_proxy
  unset all_proxy
  unset HTTP_PROXY
  unset HTTPS_PROXY
  unset ALL_PROXY
fi

if [ -s "$HOME/.nvm/nvm.sh" ]; then
  unset npm_config_prefix
  unset NPM_CONFIG_PREFIX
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
exec node scripts/dingtalk-stream.js
