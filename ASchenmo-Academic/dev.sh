#!/bin/bash
# ═══════════════════════════════════════════════════════════════
# ASchenmo Academic — 一键开发启动脚本
# 同时启动 Python 后端 + Tauri 前端，Ctrl+C 统一停止
# 用法: ./dev.sh
# ═══════════════════════════════════════════════════════════════

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
PYTHON_DIR="$PROJECT_DIR/backend-python"
PYTHON_LOG="/tmp/aschenmo_python.log"

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
RED='\033[0;31m'
NC='\033[0m'

PYTHON_PID=""

cleanup() {
    echo ""
    echo -e "${YELLOW}⏹  正在停止所有服务...${NC}"
    # 杀 Python 后端
    if [ -n "$PYTHON_PID" ] && kill -0 "$PYTHON_PID" 2>/dev/null; then
        kill "$PYTHON_PID" 2>/dev/null
        wait "$PYTHON_PID" 2>/dev/null
        echo -e "${GREEN}✓ Python 后端已停止${NC}"
    fi
    # 杀占用 8765 端口的残余进程
    local leftovers
    leftovers=$(lsof -ti :8765 2>/dev/null || true)
    if [ -n "$leftovers" ]; then
        kill $leftovers 2>/dev/null || true
    fi
    echo -e "${GREEN}✓ 清理完成${NC}"
}

trap cleanup SIGINT SIGTERM

echo -e "${CYAN}═══════════════════════════════════════════════════${NC}"
echo -e "${CYAN}  🚀 ASchenmo Academic — 开发环境启动${NC}"
echo -e "${CYAN}═══════════════════════════════════════════════════${NC}"

# ── 1. 杀掉旧 Python 进程 ──
EXISTING=$(lsof -ti :8765 2>/dev/null || true)
if [ -n "$EXISTING" ]; then
    echo -e "${YELLOW}⚠ 发现旧 Python 进程 (PID $EXISTING)，终止中...${NC}"
    kill $EXISTING 2>/dev/null || true
    sleep 1
fi

# ── 2. 启动 Python 后端 ──
echo -e "${GREEN}▶ [1/2] 启动 Python 后端 (端口 8765)...${NC}"

if [ ! -d "$PYTHON_DIR/.venv" ]; then
    echo -e "${RED}✗ 未找到 backend-python/.venv，请先:${NC}"
    echo "  cd backend-python && python -m venv .venv && .venv/bin/pip install -r requirements.txt"
    exit 1
fi

cd "$PYTHON_DIR"
.venv/bin/python main.py > "$PYTHON_LOG" 2>&1 &
PYTHON_PID=$!

# 等待就绪（最多 20 秒）
echo -ne "${CYAN}  等待后端就绪"
READY=0
for _ in $(seq 1 20); do
    if curl -s http://127.0.0.1:8765/health > /dev/null 2>&1; then
        READY=1
        break
    fi
    # 检查进程是否还活着
    if ! kill -0 "$PYTHON_PID" 2>/dev/null; then
        echo -e " ${RED}✗ Python 进程异常退出！${NC}"
        echo -e "${RED}  查看日志: cat $PYTHON_LOG${NC}"
        cat "$PYTHON_LOG" | tail -10
        exit 1
    fi
    echo -n "."
    sleep 1
done

if [ "$READY" -eq 1 ]; then
    echo -e " ${GREEN}✓ (PID $PYTHON_PID)${NC}"
else
    echo -e " ${RED}✗ 超时${NC}"
    echo -e "${YELLOW}  Python 后端可能还在初始化，继续启动前端...${NC}"
fi

# ── 3. 启动 Tauri 前端（前台） ──
echo -e "${GREEN}▶ [2/2] 启动 Tauri 前端...${NC}"
echo -e "${CYAN}═══════════════════════════════════════════════════${NC}"
echo -e "${CYAN}  Python 日志: tail -f $PYTHON_LOG${NC}"
echo -e "${CYAN}  按 Ctrl+C 停止所有服务${NC}"
echo -e "${CYAN}═══════════════════════════════════════════════════${NC}"
echo ""

cd "$PROJECT_DIR"
npm run tauri dev

# npm run tauri dev 退出后清理
cleanup
