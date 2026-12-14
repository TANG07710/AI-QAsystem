"""校验评阅三档判得准不准：完整作答、只答一条、离题作答各出一道题。

离题作答必须判「有误」——这是本脚本要守住的回归点，其余两档只打印不阻断。
用法：./.venv/bin/python scripts/smoke_review_verdict.py
"""

import json
import os
import sys
import tempfile
import time
from pathlib import Path

import httpx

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

LLM_BASE = os.environ.get("LLM_BASE_URL", "http://127.0.0.1:8080/v1")
LLM_MODEL = os.environ.get("LLM_MODEL", "mlx-community/Qwen3-8B-4bit")

MARKDOWN = """# Go 语言核心

## 1 defer

defer 语句把函数调用推迟到外层函数返回时执行，常用于释放资源。多个 defer 按后进先出（LIFO）顺序执行，因此最后声明的 defer 最先执行。

defer 的参数在声明时就求值，不是执行时求值。defer 与 recover 配合可以捕获 panic 并恢复，但 recover 只在 defer 调用的函数中直接调用时有效。

## 2 channel

channel 是 goroutine 之间通信的管道，遵循 CSP 模型。无缓冲 channel 的发送会阻塞直到有接收方准备好，因此天然构成同步点；有缓冲 channel 在缓冲区满时阻塞。

close 关闭 channel 后，接收方读完剩余数据会收到零值，用逗号 ok 判断是否已关闭。向已关闭的 channel 发送会 panic。

## 3 goroutine

goroutine 是由 Go 运行时管理的轻量级线程，用 go 关键字启动，初始栈只有几 KB。GMP 调度器把 goroutine 分配到少量系统线程上执行。

runtime.GOMAXPROCS 决定同时执行 Go 代码的 CPU 核数，默认等于机器核数。
"""

OFF_TOPIC = "这个我不太会，应该和性能优化有关吧。"


def wait_for(material_id: int, expected: set[str]) -> dict:
    for _ in range(120):
        current = client.get(f"/api/materials/{material_id}").json()
        if current["status"] in expected:
            return current
        time.sleep(0.5)
    raise RuntimeError(f"等待超时，当前状态：{current}")


def consume(response) -> dict:
    final: dict = {}
    for line in response.iter_lines():
        if line.startswith("data: "):
            event = json.loads(line[6:])
            if "delta" not in event:
                final = event
    return final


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


def grounded_answer(stack_id: int, question: dict) -> str:
    """基于检索到的资料写一份完整作答，避免"照抄考察点标题"这种不算解释的作答。"""
    hits = client.get(
        f"/api/tech-stacks/{stack_id}/search", params={"q": question["stem"]}
    ).json()
    material = "\n\n".join(hit["text"] for hit in hits[:3])
    response = httpx.post(
        f"{LLM_BASE}/chat/completions",
        json={
            "model": LLM_MODEL,
            "messages": [
                {
                    "role": "system",
                    "content": "根据提供的资料用中文回答问题，200 到 300 字，连贯的段落，"
                    "不要分点罗列，不要引入资料之外的内容。",
                },
                {"role": "user", "content": f"资料：\n{material}\n\n问题：{question['stem']}"},
            ],
            "max_tokens": 500,
            "temperature": 0.4,
        },
        timeout=180,
        trust_env=False,
    )
    response.raise_for_status()
    return response.json()["choices"][0]["message"]["content"].strip()


def main() -> None:
    stack_id = prepare()
    conversation = client.post(
        "/api/conversations", json={"tech_stack_id": stack_id, "title": "判档校验"}
    ).json()
    cid = conversation["id"]

    with client.stream(
        "POST",
        f"/api/conversations/{cid}/messages",
        json={"content": "我今天学了 Go 的 defer、channel 和 goroutine"},
    ) as response:
        consume(response)
    with client.stream("POST", f"/api/conversations/{cid}/scope/confirm") as response:
        question = consume(response)["question"]

    cases = [
        ("完整作答", lambda q: grounded_answer(stack_id, q), "基本正确"),
        ("只答一条", lambda q: f"我只想到了这一点：{q['points'][0]}，其他的不太确定。", "部分正确"),
        ("离题作答", lambda q: OFF_TOPIC, "有误"),
        ("过短作答", lambda q: "不会", "有误"),
    ]
    results = []
    for label, build, expected in cases:
        if results:
            with client.stream("POST", f"/api/conversations/{cid}/questions", json={}) as response:
                question = consume(response)["question"]
        answer_text = build(question)
        with client.stream(
            "POST",
            f"/api/questions/{question['id']}/answers",
            json={"content": answer_text},
        ) as response:
            graded = consume(response)["answer"]
        results.append((label, expected, graded["verdict"], question["stem"]))
        print(f"\n[{label}] 期望 {expected}，实际 {graded['verdict']}")
        print(f"  题目：{question['stem']}")
        print(f"  考察点：{'；'.join(question['points'])}")
        print(f"  作答：{answer_text}")
        print(f"  点评：{graded['comment']}")

    print("\n判档结果：")
    for label, expected, actual, _ in results:
        print(f"  {'✓' if expected == actual else '✗'} {label}：期望 {expected}，实际 {actual}")

    for label in ("离题作答", "过短作答"):
        item = next(entry for entry in results if entry[0] == label)
        if item[2] != "有误":
            raise SystemExit(f"回归失败：{label}被判「{item[2]}」，应为「有误」")


if __name__ == "__main__":
    main()
