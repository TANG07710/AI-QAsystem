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
"""

LEVELS = ["基础", "中等", "进阶"]


def shift(difficulty: str, delta: int) -> str:
    index = LEVELS.index(difficulty) if difficulty in LEVELS else 1
    return LEVELS[min(len(LEVELS) - 1, max(0, index + delta))]


def wait_for(material_id: int, expected: set[str]) -> dict:
    for _ in range(120):
        current = client.get(f"/api/materials/{material_id}").json()
        if current["status"] in expected:
            return current
        time.sleep(0.5)
    raise RuntimeError(f"等待超时，当前状态：{current}")


def ask(conversation_id: int, difficulty: str | None = None) -> dict:
    body = {"difficulty": difficulty} if difficulty else {}
    with client.stream(
        "POST", f"/api/conversations/{conversation_id}/questions", json=body
    ) as response:
        final: dict = {}
        for line in response.iter_lines():
            if line.startswith("data: "):
                event = json.loads(line[6:])
                if "delta" not in event:
                    final = event
    if "error" in final:
        raise RuntimeError(final["error"])
    return final["question"]


def prepare() -> int:
    stack = client.post("/api/tech-stacks", json={"name": "Go"}).json()
    path = Path(work_dir) / "go.md"
    path.write_text(MARKDOWN, encoding="utf-8")
    with path.open("rb") as handle:
        material = client.post(
            f"/api/tech-stacks/{stack['id']}/materials/file",
            files={"file": ("go.md", handle, "text/markdown")},
        ).json()
    wait_for(material["id"], {"awaiting_confirm", "failed"})
    chapters = client.get(f"/api/materials/{material['id']}/chapters").json()
    client.put(
        f"/api/materials/{material['id']}/chapters",
        json={
            "chapters": [
                {
                    "title": chapter["title"],
                    "block_start": chapter["block_start"],
                    "block_end": chapter["block_end"],
                }
                for chapter in chapters
            ]
        },
    ).raise_for_status()
    client.post(f"/api/materials/{material['id']}/index").raise_for_status()
    wait_for(material["id"], {"ready", "failed"})
    return stack["id"]


def main() -> None:
    stack_id = prepare()
    conversation = client.post(
        "/api/conversations", json={"tech_stack_id": stack_id, "title": "题目操作"}
    ).json()
    cid = conversation["id"]

    with client.stream(
        "POST",
        f"/api/conversations/{cid}/messages",
        json={"content": "我今天学了 Go 的函数和 defer"},
    ) as response:
        for _ in response.iter_lines():
            pass
    with client.stream("POST", f"/api/conversations/{cid}/scope/confirm") as response:
        first_question: dict = {}
        for line in response.iter_lines():
            if line.startswith("data: "):
                event = json.loads(line[6:])
                if "question" in event:
                    first_question = event["question"]
    print(f"第 1 题｜难度 {first_question['difficulty']}｜{first_question['stem'][:40]}…")

    harder = shift(first_question["difficulty"], 1)
    client.post(f"/api/questions/{first_question['id']}/skip").raise_for_status()
    second = ask(cid, harder)
    print(f"太简单 → 指定 {harder}，实际 {second['difficulty']}｜{second['stem'][:40]}…")

    easier = shift(second["difficulty"], -1)
    client.post(f"/api/questions/{second['id']}/skip").raise_for_status()
    third = ask(cid, easier)
    print(f"太难 → 指定 {easier}，实际 {third['difficulty']}｜{third['stem'][:40]}…")

    client.post(f"/api/questions/{third['id']}/skip").raise_for_status()
    detail = client.get(f"/api/conversations/{cid}").json()
    flags = [(item["id"], item["skipped"]) for item in detail["questions"]]
    print(f"\n跳过标记：{flags}")
    print(f"已跳过题数 {sum(1 for _, skipped in flags if skipped)} / 共 {len(flags)} 题")

    stems = [item["stem"] for item in detail["questions"]]
    print(f"题目互不重复：{len(set(stems)) == len(stems)}")

    fourth = ask(cid)
    print(f"\n换一题（不指定难度）→ {fourth['difficulty']}｜{fourth['stem'][:40]}…")
    print(f"与前 3 题重复：{fourth['stem'] in stems}")


if __name__ == "__main__":
    main()
