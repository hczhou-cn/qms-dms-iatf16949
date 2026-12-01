#!/usr/bin/env bash
set -euo pipefail

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
RUN_DIR="$PROJECT_DIR/.run"

notify() {
  local title="$1"
  local msg="$2"
  osascript -e "display notification \"$msg\" with title \"$title\"" >/dev/null 2>&1 || true
}

stop_by_pidfile() {
  local name="$1"
  local file="$2"
  if [ -f "$file" ]; then
    local pid
    pid="$(cat "$file" 2>/dev/null || true)"
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      echo "[OK] 已停止 $name (PID=$pid)"
    fi
    rm -f "$file"
  fi
}

stop_by_port() {
  local name="$1"
  local port="$2"
  local pids
  pids="$(lsof -ti tcp:"$port" 2>/dev/null || true)"
  if [ -n "$pids" ]; then
    # shellcheck disable=SC2086
    kill $pids 2>/dev/null || true
    echo "[OK] 已释放 $name 端口 $port (PID=$pids)"
  fi
}

echo "正在停止 QMS-DMS 前后端服务..."
stop_by_pidfile "后端服务" "$RUN_DIR/backend.pid"
stop_by_pidfile "前端服务" "$RUN_DIR/frontend.pid"
stop_by_port "后端服务" 3000
stop_by_port "前端服务" 5173

echo "QMS-DMS 服务已全部停止。"
notify "QMS-DMS 已停止" "后端 (3000) 与前端 (5173) 服务已关闭"
