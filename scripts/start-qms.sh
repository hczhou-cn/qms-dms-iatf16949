#!/usr/bin/env bash
set -euo pipefail

# 自动补全 macOS Homebrew / nvm / 系统 PATH，保证图形化双击也能找到 node 与 pnpm
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"
if [ -s "$HOME/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1090
  source "$HOME/.nvm/nvm.sh" >/dev/null 2>&1 || true
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
BACKEND_DIR="$PROJECT_DIR/backend"
FRONTEND_DIR="$PROJECT_DIR/frontend"
RUN_DIR="$PROJECT_DIR/.run"
mkdir -p "$RUN_DIR"

BACKEND_URL="http://localhost:3000/api/health"
FRONTEND_URL="http://localhost:5173"
OPEN_URL="http://localhost:5173/"

check_http() {
  curl -sf --noproxy '*' "$1" >/dev/null 2>&1
}

notify() {
  local title="$1"
  local msg="$2"
  osascript -e "display notification \"$msg\" with title \"$title\"" >/dev/null 2>&1 || true
}

echo "=================================================="
echo "  QMS-DMS 质量体系文件文控系统 · 一键快速启动"
echo "=================================================="

if ! command -v node >/dev/null 2>&1; then
  notify "QMS-DMS 启动失败" "未检测到 Node.js，请先安装 Node 20+。"
  echo "[ERROR] 未检测到 Node.js，请检查环境。"
  exit 1
fi

if ! command -v pnpm >/dev/null 2>&1; then
  notify "QMS-DMS 启动失败" "未检测到 pnpm，请先安装 pnpm。"
  echo "[ERROR] 未检测到 pnpm，请检查环境。"
  exit 1
fi

# 1. 启动后端服务 (Port 3000)
if check_http "$BACKEND_URL"; then
  echo "[OK] 后端服务已在运行 (http://localhost:3000/api)"
else
  echo "[1/2] 正在启动后端服务..."
  if [ ! -f "$BACKEND_DIR/dist/main.js" ]; then
    echo "      首次启动检测到尚未构建，正在编译后端..."
    (cd "$BACKEND_DIR" && pnpm build) >>"$RUN_DIR/backend.log" 2>&1
  fi
  (
    cd "$BACKEND_DIR"
    nohup node dist/main.js >>"$RUN_DIR/backend.log" 2>&1 &
    echo $! >"$RUN_DIR/backend.pid"
  )
  READY_B=0
  for _ in $(seq 1 30); do
    if check_http "$BACKEND_URL"; then
      READY_B=1
      break
    fi
    sleep 1
  done
  if [ "$READY_B" -ne 1 ]; then
    notify "QMS-DMS 后端启动超时" "请查看 qms-dms/.run/backend.log 排查原因"
    echo "[ERROR] 后端启动超时，日志位置：$RUN_DIR/backend.log"
    exit 1
  fi
  echo "[OK] 后端服务已就绪 (http://localhost:3000/api)"
fi

# 2. 启动前端服务 (Port 5173)
if check_http "$FRONTEND_URL"; then
  echo "[OK] 前端界面已在运行 (http://localhost:5173/)"
else
  echo "[2/2] 正在启动前端界面..."
  (
    cd "$FRONTEND_DIR"
    nohup pnpm dev -- --host 0.0.0.0 --port 5173 >>"$RUN_DIR/frontend.log" 2>&1 &
    echo $! >"$RUN_DIR/frontend.pid"
  )
  READY_F=0
  for _ in $(seq 1 30); do
    if check_http "$FRONTEND_URL"; then
      READY_F=1
      break
    fi
    sleep 1
  done
  if [ "$READY_F" -ne 1 ]; then
    notify "QMS-DMS 前端启动超时" "请查看 qms-dms/.run/frontend.log 排查原因"
    echo "[ERROR] 前端启动超时，日志位置：$RUN_DIR/frontend.log"
    exit 1
  fi
  echo "[OK] 前端界面已就绪 (http://localhost:5173/)"
fi

echo ""
echo "全部服务已启动完成，正在自动打开浏览器：$OPEN_URL"
echo "日志目录：$RUN_DIR"
echo "默认管理员账号：admin / Qms@2026"
echo "=================================================="

notify "QMS-DMS 已启动就绪" "正在打开 http://localhost:5173/"
open "$OPEN_URL"
