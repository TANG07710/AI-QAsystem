#!/usr/bin/env bash
# 停止 scripts/start.sh 拉起的进程（手工启动的服务不在管理范围内）。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

shopt -s nullglob
pids=(.run/*.pid)
if [ ${#pids[@]} -eq 0 ]; then
  echo "没有记录在案的进程（.run/ 为空）。"
  exit 0
fi

for file in "${pids[@]}"; do
  name="$(basename "$file" .pid)"
  pid="$(cat "$file")"
  if kill -0 "$pid" 2>/dev/null; then
    kill "$pid"
    echo "· 已停止 $name（pid $pid）"
  else
    echo "· $name 已不在运行"
  fi
  rm -f "$file"
done
