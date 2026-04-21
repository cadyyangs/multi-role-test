#!/usr/bin/env bash
# 将本机「逛答答」skill（guangdada-analysis）同步到服务器 OpenClaw workspace，供 Agent 读取 ~/.openclaw/workspace/skills/guangdada-analysis
#
# 用法（在已能 ssh 登录服务器的机器上执行）：
#   export GUANGDADA_OPENCLAW_SYNC_HOST=172.16.2.210
#   export GUANGDADA_OPENCLAW_SYNC_USER=hlg   # 或你的 Linux 用户名
#   npm run sync:guangdada-skills
#
# 可选：
#   GUANGDADA_SKILL_SYNC_SOURCE   默认 $HOME/.cursor/skills/guangdada-analysis
#   GUANGDADA_OPENCLAW_SKILL_REMOTE_DIR  远程父目录，默认 .openclaw/workspace/skills（其下会创建 guangdada-analysis）
#   GUANGDADA_OPENCLAW_SYNC_PASSWORD  若已配置 ssh 公钥则无需设置；否则需安装 sshpass，脚本用 sshpass -e（读 SSHPASS）非交互登录
#   GUANGDADA_OPENCLAW_SYNC_REMOTE_ABSOLUTE  若远程用户无 HOME（如 passwd 指向不存在的 /home/xxx），设为本机可写的绝对路径，例如 /tmp/hlg-openclaw/workspace/skills/guangdada-analysis

set -euo pipefail

HOST="${GUANGDADA_OPENCLAW_SYNC_HOST:-172.16.2.210}"
REMOTE_USER="${GUANGDADA_OPENCLAW_SYNC_USER:-${USER:-}}"
SRC="${GUANGDADA_SKILL_SYNC_SOURCE:-$HOME/.cursor/skills/guangdada-analysis}"
# 相对远程用户 HOME，默认 ~/.openclaw/workspace/skills/guangdada-analysis
REMOTE_SKILLS_REL="${GUANGDADA_OPENCLAW_SKILL_REMOTE_DIR:-.openclaw/workspace/skills}"
if [[ -n "${GUANGDADA_OPENCLAW_SYNC_REMOTE_ABSOLUTE:-}" ]]; then
  REMOTE_DIR="${GUANGDADA_OPENCLAW_SYNC_REMOTE_ABSOLUTE}"
  DEST="${REMOTE_USER}@${HOST}:${REMOTE_DIR}/"
else
  REMOTE_DIR="~/${REMOTE_SKILLS_REL}/guangdada-analysis"
  DEST="${REMOTE_USER}@${HOST}:${REMOTE_DIR}/"
fi

if [[ -z "$REMOTE_USER" ]]; then
  echo "请设置 GUANGDADA_OPENCLAW_SYNC_USER（或确保 USER 环境变量存在）" >&2
  exit 1
fi

if [[ ! -d "$SRC" ]]; then
  echo "未找到本地 skill 目录: $SRC" >&2
  echo "请从本机 Cursor 确认 ~/.cursor/skills/guangdada-analysis 存在，或设置 GUANGDADA_SKILL_SYNC_SOURCE" >&2
  exit 1
fi

if ! command -v rsync >/dev/null 2>&1; then
  echo "需要 rsync（macOS 自带）" >&2
  exit 1
fi

SSH_COMMON=( -o ConnectTimeout=10 -o StrictHostKeyChecking=no )
if [[ -n "${GUANGDADA_OPENCLAW_SYNC_PASSWORD:-}" ]]; then
  if ! command -v sshpass >/dev/null 2>&1; then
    echo "已设置 GUANGDADA_OPENCLAW_SYNC_PASSWORD 但未找到 sshpass。" >&2
    echo "macOS: brew install hudochenkov/sshpass/sshpass" >&2
    exit 1
  fi
  export SSHPASS="$GUANGDADA_OPENCLAW_SYNC_PASSWORD"
  run_ssh() { sshpass -e ssh "${SSH_COMMON[@]}" "$@"; }
  RSYNC_RSH="sshpass -e ssh ${SSH_COMMON[*]}"
else
  run_ssh() { ssh "${SSH_COMMON[@]}" "$@"; }
  RSYNC_RSH="ssh ${SSH_COMMON[*]}"
fi

echo "同步: $SRC -> $DEST"
if [[ -n "${GUANGDADA_OPENCLAW_SYNC_REMOTE_ABSOLUTE:-}" ]]; then
  run_ssh "${REMOTE_USER}@${HOST}" "mkdir -p '${GUANGDADA_OPENCLAW_SYNC_REMOTE_ABSOLUTE}'"
else
  run_ssh "${REMOTE_USER}@${HOST}" "mkdir -p ~/${REMOTE_SKILLS_REL}/guangdada-analysis"
fi
# shellcheck disable=SC2086
rsync -avz --delete -e "$RSYNC_RSH" "${SRC}/" "$DEST"

echo "完成。服务器上 quality-hub 可设置:"
if [[ -n "${GUANGDADA_OPENCLAW_SYNC_REMOTE_ABSOLUTE:-}" ]]; then
  echo "  GUANGDADA_ANALYSIS_SKILL_PATH=${GUANGDADA_OPENCLAW_SYNC_REMOTE_ABSOLUTE}"
  echo "（若 OpenClaw 实际读取的是其他目录，请用管理员权限复制或做软链到本路径）"
else
  echo "  GUANGDADA_ANALYSIS_SKILL_PATH=\$HOME/.openclaw/workspace/skills/guangdada-analysis"
fi
