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

ANSWERS = [
    "defer 会在函数返回时执行，多个 defer 按先进先出顺序执行。",
    "goroutine 是 Go 运行时管理的轻量级线程，用 go 关键字启动，初始栈只有几 KB，由 GMP 调度器调度到系统线程上。",
    "channel 是 goroutine 之间通信的管道。无缓冲 channel 的发送会阻塞，直到有接收方准备好。",
]


def wait_for(material_id: int, expected: set[str]) -> dict:
    for _ in range(120):
        current = client.get(f"/api/materials/{material_id}").json()
        if current["status"] in expected:
            return current
        time.sleep(0.5)
    raise RuntimeError(f"等待超时，当前状态：{current}")


def consume(response) -> tuple[dict, float | None, float]:
    started = time.time()
    first_token = None
    final: dict = {}
    for line in response.iter_lines():
        if not line.startswith("data: "):
            continue
        event = json.loads(line[6:])
        if "delta" in event:
            if first_token is None:
                first_token = time.time() - started
        else:
            final = event
    return final, first_token, time.time() - started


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
    with client.stream(
        "POST",
        f"/api/conversations/{conversation['id']}/messages",
        json={"content": "我今天学了 Go 的函数、defer 和并发"},
    ) as response:
        consume(response)

    question_ids = []
    for index, answer_text in enumerate(ANSWERS):
        path = (
            f"/api/conversations/{conversation['id']}/scope/confirm"
            if index == 0
            else f"/api/conversations/{conversation['id']}/questions"
        )
        with client.stream("POST", path) as response:
            final, first, total = consume(response)
        if "error" in final:
            print(f"出题失败：{final['error']}")
            return
        question = final["question"]
        question_ids.append(question["id"])
        print(f"\n[第 {index + 1} 题] 首字 {first:.2f}s 总 {total:.2f}s｜{question['stem'][:60]}")

        with client.stream(
            "POST",
            f"/api/questions/{question['id']}/answers",
            json={"content": answer_text},
        ) as response:
            final, first, total = consume(response)
        if "error" in final:
            print(f"评阅失败：{final['error']}")
            return
        answer = final["answer"]
        print(f"  评阅 首字 {first:.2f}s 总 {total:.2f}s｜结论 {answer['verdict']}")

    progress = client.get(f"/api/tech-stacks/{stack_id}/progress").json()
    print(
        f"\n[进度] 已掌握 {progress['mastered']} / {progress['total_chapters']} 章，"
        f"进度 {progress['progress']:.0%}"
    )
    for chapter in progress["chapters"]:
        print(
            f"  {chapter['title']}：{chapter['status']}"
            f"（作答 {chapter['answered']}，答对 {chapter['correct']}，阈值 {chapter['threshold']}）"
        )

    with client.stream("POST", f"/api/conversations/{conversation['id']}/questions") as response:
        final, _first, _total = consume(response)
    skipped_id = final["question"]["id"]
    client.post(f"/api/questions/{skipped_id}/skip").raise_for_status()
    after_skip = client.get(f"/api/tech-stacks/{stack_id}/progress").json()
    print(f"\n[跳过第 {skipped_id} 题后] 作答总数仍为 {sum(c['answered'] for c in after_skip['chapters'])}")

    with client.stream("POST", f"/api/tech-stacks/{stack_id}/evaluations") as response:
        final, first, total = consume(response)
    if "error" in final:
        print(f"\n[评估失败] {final['error']}")
        return
    evaluation = final["evaluation"]
    print(f"\n[技术栈评估] 首字 {first:.2f}s 总 {total:.2f}s｜总分 {evaluation['total']}")
    for dimension in evaluation["dimensions"]:
        print(f"  {dimension['name']}（{dimension['weight']}%）{dimension['score']} 分｜{dimension['note']}")
    advice = evaluation["advice"]
    print(f"  薄弱点：{advice.get('weak_points', '')}")
    for step in advice.get("next_steps", []):
        print(f"  下一步：章节 {step.get('chapter_id')}｜{step.get('reason', '')}")
    print(f"  复习建议：{advice.get('review', '')}")
    print(f"  依据题目：{[item['question_id'] for item in evaluation['evidence']]}")

    records = client.get(f"/api/tech-stacks/{stack_id}/evaluations").json()
    print(f"\n[评估记录] {len(records)} 条，最新总分 {records[0]['total']}")

    empty_stack = client.post("/api/tech-stacks", json={"name": "空技术栈"}).json()
    with client.stream("POST", f"/api/tech-stacks/{empty_stack['id']}/evaluations") as response:
        final, _first, _total = consume(response)
    print(f"[记录过少] {final.get('error', final)}")


if __name__ == "__main__":
    main()
