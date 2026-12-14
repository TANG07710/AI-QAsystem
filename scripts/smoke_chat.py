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

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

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


def consume(response) -> tuple[str, dict, float | None, float]:
    started = time.time()
    first_token = None
    parts: list[str] = []
    final: dict = {}
    for line in response.iter_lines():
        if not line.startswith("data: "):
            continue
        event = json.loads(line[6:])
        if "delta" in event:
            if first_token is None:
                first_token = time.time() - started
            parts.append(event["delta"])
        else:
            final = event
    return "".join(parts), final, first_token, time.time() - started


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
        "/api/conversations", json={"tech_stack_id": stack_id, "title": "第一轮"}
    ).json()
    print(f"对话 #{conversation['id']} 状态 {conversation['status']}")

    with client.stream(
        "POST",
        f"/api/conversations/{conversation['id']}/messages",
        json={"content": "我今天学了 Go 的函数和 defer"},
    ) as response:
        text, _final, first, total = consume(response)
    print(f"\n[范围确认] 首字 {first:.2f}s 总 {total:.2f}s\n{text}")

    with client.stream(
        "POST", f"/api/conversations/{conversation['id']}/scope/confirm"
    ) as response:
        _text, final, first, total = consume(response)
    if "error" in final:
        print(f"\n[出题失败] {final['error']}")
        return
    question = final["question"]
    print(
        f"\n[出题] 首字 {first:.2f}s 总 {total:.2f}s｜难度 {question['difficulty']}"
        f"\n  题目：{question['stem']}"
        f"\n  考察点：{'；'.join(question['points'])}"
    )

    with client.stream(
        "POST",
        f"/api/questions/{question['id']}/answers",
        json={"content": "defer 会在函数返回时执行，多个 defer 按先进先出顺序执行。"},
    ) as response:
        _text, final, first, total = consume(response)
    if "error" in final:
        print(f"\n[评阅失败] {final['error']}")
        return
    answer = final["answer"]
    print(
        f"\n[评阅] 首字 {first:.2f}s 总 {total:.2f}s｜结论 {answer['verdict']}"
        f"\n  点评：{answer['comment']}"
        f"\n  参考答案：{answer['reference_answer']}"
        f"\n  引用：{answer['citations']}"
    )

    for _ in range(3):
        with client.stream("POST", f"/api/questions/{question['id']}/unlock") as response:
            _text, final, first, total = consume(response)
        if "error" in final:
            print(f"\n[解锁失败] {final['error']}")
            break
        print(
            f"\n[第 {final['level']} 级 {final['level_name']}] "
            f"首字 {first:.2f}s 总 {total:.2f}s\n  {final['content'][:150]}"
        )

    with client.stream(
        "POST",
        f"/api/conversations/{conversation['id']}/messages",
        json={"content": "无缓冲 channel 和有缓冲 channel 有什么区别？"},
    ) as response:
        text, _final, first, total = consume(response)
    print(f"\n[答疑] 首字 {first:.2f}s 总 {total:.2f}s\n{text[:300]}")

    detail = client.get(f"/api/conversations/{conversation['id']}").json()
    print(
        f"\n对话状态 {detail['conversation']['status']}｜"
        f"消息 {len(detail['messages'])} 条｜题目 {len(detail['questions'])} 道"
    )

    from app.db import SessionLocal
    from app.models import UsageLog

    with SessionLocal() as session:
        logs = session.query(UsageLog).order_by(UsageLog.id).all()
    print("\n用量日志：")
    for log in logs:
        print(
            f"  {log.task:<10} 输入 {log.in_tokens:>4} 输出 {log.out_tokens:>4} "
            f"耗时 {log.elapsed_ms:>6} ms"
        )


if __name__ == "__main__":
    main()
