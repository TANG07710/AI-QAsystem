import json
import os
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

work_dir = tempfile.mkdtemp()
os.environ["DATA_DIR"] = work_dir
os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")
os.environ.setdefault("DEV_LOGIN", "true")
os.environ.setdefault("JWT_SECRET", "smoke-test-secret")

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
client.post("/api/auth/dev-login", params={"login_name": "dev"}).raise_for_status()

MARKDOWN = """# Go 语言基础

## 1 变量与类型

Go 是静态类型语言，使用 var 关键字声明变量，也支持 := 短变量声明。未显式初始化的变量会取零值：数值为 0，字符串为空串，布尔为 false，指针、切片、映射、通道和接口为 nil。

## 2 函数

函数使用 func 关键字声明，支持多返回值。命名返回值在函数体开头声明，return 可以不带表达式。

### 2.1 defer

defer 语句会把函数调用推迟到外层函数返回时执行，常用于释放资源。多个 defer 按后进先出（LIFO）顺序执行，因此最后声明的 defer 最先执行。

## 3 并发

### 3.1 goroutine

goroutine 是由 Go 运行时管理的轻量级线程，使用 go 关键字启动。初始栈只有几 KB，由 GMP 调度器在多个系统线程上调度。

### 3.2 channel

channel 是 goroutine 之间通信的管道，遵循 CSP 模型。无缓冲 channel 的发送会阻塞，直到有接收方准备好；有缓冲 channel 在缓冲区满时阻塞。

### 3.3 sync

sync.Mutex 提供互斥锁，sync.RWMutex 提供读写锁，sync.WaitGroup 用于等待一组 goroutine 完成。
"""


def wait_for(material_id: int, expected: set[str]) -> dict:
    for _ in range(120):
        current = client.get(f"/api/materials/{material_id}").json()
        if current["status"] in expected:
            return current
        time.sleep(0.5)
    raise RuntimeError(f"等待超时，当前状态：{current}")


def show(label: str, chapters: list[dict]) -> None:
    print(f"\n[{label}] {len(chapters)} 章")
    for chapter in chapters:
        print(f"  {chapter['order_index'] + 1}. {chapter['title']}（段 {chapter['block_start']}–{chapter['block_end']}）")


def main() -> None:
    stack = client.post("/api/tech-stacks", json={"name": "Go"}).json()
    path = Path(work_dir) / "go.md"
    path.write_text(MARKDOWN, encoding="utf-8")
    with path.open("rb") as handle:
        material = client.post(
            f"/api/tech-stacks/{stack['id']}/materials/file",
            files={"file": ("go.md", handle, "text/markdown")},
        ).json()
    mid = material["id"]
    wait_for(mid, {"awaiting_confirm", "failed"})

    auto = client.get(f"/api/materials/{mid}/chapters").json()
    show("自动总结", auto)
    assert len(auto) == 1, f"一份资料只应生成一个知识点章节，实际 {len(auto)} 章"

    whole = {
        "title": auto[0]["title"],
        "block_start": auto[0]["block_start"],
        "block_end": auto[0]["block_end"],
    }
    cut = whole["block_start"] + max(1, (whole["block_end"] - whole["block_start"]) // 2)
    reordered = [
        {"title": "后半部分", "block_start": cut, "block_end": whole["block_end"]},
        {"title": whole["title"], "block_start": whole["block_start"], "block_end": cut},
    ]

    saved = client.put(f"/api/materials/{mid}/chapters", json={"chapters": reordered})
    saved.raise_for_status()
    show("拆成两章并调换顺序", saved.json())

    invalid = client.put(
        f"/api/materials/{mid}/chapters",
        json={"chapters": [{"title": "坏区间", "block_start": 3, "block_end": 3}]},
    )
    print(f"\n非法区间（end <= start）→ HTTP {invalid.status_code}：{invalid.json()['detail']}")

    client.post(f"/api/materials/{mid}/index").raise_for_status()
    state = wait_for(mid, {"ready", "failed"})
    print(f"建立索引 → {state['status']}")

    hits = client.get(
        f"/api/tech-stacks/{stack['id']}/search", params={"q": "defer 的执行顺序"}
    ).json()
    print(f"检索命中 {len(hits)} 条，首条所属章节 {hits[0]['chapter_id'] if hits else '无'}")
    chapter_ids = {c["id"] for c in client.get(f"/api/materials/{mid}/chapters").json()}
    print(f"命中章节都在章节表内：{all(hit['chapter_id'] in chapter_ids for hit in hits)}")

    progress = client.get(f"/api/tech-stacks/{stack['id']}/progress").json()
    print(f"进度章节数 {progress['total_chapters']}（与编辑后一致：{progress['total_chapters'] == len(reordered)}）")


if __name__ == "__main__":
    main()
