import os
import time
from pathlib import Path

import httpx

BASE = os.environ.get("SMOKE_BASE", "http://127.0.0.1:8000")

DOC = """# Redis 基础

## 1 数据类型

Redis 提供字符串、哈希、列表、集合、有序集合五种基础数据类型，以及位图、HyperLogLog 等扩展类型。

## 2 持久化

RDB 是定时快照，AOF 是追加写日志。生产环境通常同时开启两种方式，RDB 保证恢复速度，AOF 保证数据完整性。
"""


def main() -> None:
    anonymous = httpx.Client(base_url=BASE, timeout=30, trust_env=False)
    print(f"未登录访问 /api/tech-stacks → HTTP {anonymous.get('/api/tech-stacks').status_code}")
    print(f"未登录访问 /api/auth/me → HTTP {anonymous.get('/api/auth/me').status_code}")

    client = httpx.Client(base_url=BASE, timeout=60, trust_env=False)
    login = client.post("/api/auth/dev-login", params={"login_name": "dev"})
    print(f"\ndev-login → HTTP {login.status_code}，cookie {list(client.cookies.keys())}")
    print(f"/api/auth/me → {client.get('/api/auth/me').json()}")

    stacks = client.get("/api/tech-stacks").json()
    print(f"技术栈库 → {len(stacks)} 个：{[item['name'] for item in stacks]}")
    stack_id = stacks[0]["id"]

    usage = client.get("/api/usage").json()
    print(f"用量 → 今日出题 {usage['today']['questions']}/{usage['today']['question_limit']}，"
          f"对话 {usage['today']['messages']}/{usage['today']['message_limit']}，"
          f"本月 token 入 {usage['month']['in_tokens']} 出 {usage['month']['out_tokens']}")

    path = Path("/tmp/redis-note.md")
    path.write_text(DOC, encoding="utf-8")
    with path.open("rb") as handle:
        material = client.post(
            f"/api/tech-stacks/{stack_id}/materials/file",
            files={"file": ("redis-note.md", handle, "text/markdown")},
        ).json()
    for _ in range(60):
        state = client.get(f"/api/materials/{material['id']}").json()
        if state["status"] in ("awaiting_confirm", "failed"):
            break
        time.sleep(0.5)
    print(f"\n上传资料 #{material['id']} → 状态 {state['status']}")
    chapters = client.get(f"/api/materials/{material['id']}/chapters").json()
    print(f"自动划分章节 {len(chapters)} 个：{[item['title'] for item in chapters]}")

    client.post(f"/api/materials/{material['id']}/index").raise_for_status()
    for _ in range(60):
        state = client.get(f"/api/materials/{material['id']}").json()
        if state["status"] in ("ready", "failed"):
            break
        time.sleep(0.5)
    print(f"建立索引 → 状态 {state['status']}")

    hits = client.get(f"/api/tech-stacks/{stack_id}/search", params={"q": "RDB 和 AOF 有什么区别"}).json()
    print(f"检索命中 {len(hits)} 条，首条：{hits[0]['text'][:40] if hits else '无'}…")

    before = client.get(f"/api/tech-stacks/{stack_id}/progress").json()
    delete = client.delete(f"/api/materials/{material['id']}")
    after = client.get(f"/api/tech-stacks/{stack_id}/progress").json()
    print(
        f"\n删除资料 → HTTP {delete.status_code}；章节数 {before['total_chapters']} → {after['total_chapters']}，"
        f"资料列表 {len(client.get(f'/api/tech-stacks/{stack_id}/materials').json())} 条"
    )
    print(f"删除后再检索 → {len(client.get(f'/api/tech-stacks/{stack_id}/search', params={'q': 'RDB'}).json())} 条")

    logout = client.post("/api/auth/logout")
    print(f"\n登出 → HTTP {logout.status_code}，再访问 /api/auth/me → HTTP {client.get('/api/auth/me').status_code}")


if __name__ == "__main__":
    main()
