#!/usr/bin/env bash
# 本地一键启动：后端(8000) → 前端(5173)。文本与语音走云端，embedding 在后端进程内加载。
# 已在运行的端口会自动跳过；日志写到 logs/，进程号写到 .run/。
# 用法：./scripts/start.sh [all|model|backend|frontend]（model 仅用于手动启动本地兜底模型 8080）
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

RUN_DIR=".run"
LOG_DIR="logs"
mkdir -p "$RUN_DIR" "$LOG_DIR"

target="${1:-all}"

if [ ! -x .venv/bin/python ]; then
  echo "缺少 .venv，请先按文档创建虚拟环境并安装依赖。" >&2
  exit 1
fi

if [ ! -f .env ]; then
  # 首次启动生成配置：随机 JWT 密钥，并打开免 OAuth 的演示登录。
  .venv/bin/python - <<'EOF'
import pathlib
import secrets

text = pathlib.Path(".env.example").read_text(encoding="utf-8")
text = text.replace("JWT_SECRET=\n", f"JWT_SECRET={secrets.token_hex(32)}\n", 1)
text = text.replace("DEV_LOGIN=false", "DEV_LOGIN=true", 1)
pathlib.Path(".env").write_text(text, encoding="utf-8")
EOF
  echo "已生成 .env：随机 JWT_SECRET，DEV_LOGIN=true（演示用，局域网外部署请关掉）"
fi

port_open() {
  nc -z -w 1 127.0.0.1 "$1" >/dev/null 2>&1
}

start_one() {
  local name="$1" port="$2"
  shift 2
  if port_open "$port"; then
    echo "· ${name} 已在运行（端口 ${port}），跳过"
    return 0
  fi
  echo "· 启动 ${name}（端口 ${port}），日志 logs/${name}.log"
  nohup "$@" >"$LOG_DIR/$name.log" 2>&1 &
  echo "$!" >"$RUN_DIR/$name.pid"
  for _ in $(seq 1 120); do
    if port_open "$port"; then
      return 0
    fi
    sleep 1
  done
  echo "! ${name} 120 秒内没有监听端口 ${port}，请查看 logs/${name}.log" >&2
  exit 1
}

if [ "$target" = "model" ]; then
  # 本地兜底模型，默认不随 all 启动；首次运行会从镜像下载模型，HF_ENDPOINT 已设置时沿用。
  start_one model 8080 \
    env "HF_ENDPOINT=${HF_ENDPOINT:-https://hf-mirror.com}" \
    .venv/bin/mlx_lm.server \
    --model mlx-community/Qwen3-8B-4bit --port 8080 \
    --chat-template-args '{"enable_thinking":false}'
fi

if [ "$target" = "all" ] || [ "$target" = "backend" ]; then
  # 监听所有网卡：GitHub OAuth 回调需要局域网设备直连 8000；白名单与登录仍是唯一入口。
  start_one backend 8000 \
    .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
fi

if [ "$target" = "all" ] || [ "$target" = "frontend" ]; then
  start_one frontend 5173 \
    bash -c 'cd web && exec ./node_modules/.bin/vite'
fi

lan_ip="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
echo
echo "本机访问   http://127.0.0.1:5173"
if [ -n "$lan_ip" ]; then
  echo "局域网访问 http://${lan_ip}:5173"
else
  echo "局域网访问 未找到网卡 IP，可用「ipconfig getifaddr en0」查看"
fi
