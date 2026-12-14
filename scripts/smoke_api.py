import os
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

work_dir = tempfile.mkdtemp()
os.environ["DATA_DIR"] = work_dir
os.environ["CHAPTER_WINDOW_TOKENS"] = "300"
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

PLAIN_PARAGRAPHS = [
    "defer 语句会把函数调用推迟到外层函数返回时执行，常用于释放文件句柄、连接和锁。多个 defer 按后进先出顺序执行。",
    "goroutine 由 Go 运行时管理，初始栈只有几 KB，创建成本远低于系统线程。GMP 调度器负责把 goroutine 分配到系统线程上执行。",
    "channel 是 goroutine 之间通信的管道，遵循 CSP 模型。无缓冲 channel 的发送会阻塞，直到有接收方准备好接收。",
    "sync.WaitGroup 用于等待一组 goroutine 完成，Add 增加计数，Done 减少计数，Wait 阻塞到计数归零。",
    "HTTP 状态码由三位数字组成，第一位表示类别：1xx 信息响应，2xx 成功，3xx 重定向，4xx 客户端错误，5xx 服务端错误。",
    "404 表示请求的资源不存在，通常是路径写错或资源已被删除。500 表示服务器内部错误，需要查看服务端日志定位。",
    "502 表示网关或代理服务器收到了上游的无效响应，常见原因是上游服务崩溃或连接被重置。",
    "301 表示永久重定向，浏览器和搜索引擎会缓存这个跳转；302 表示临时重定向，下次请求仍会访问原地址。",
    "MySQL 的 InnoDB 使用 B+ 树作为索引结构，非叶子节点只存键值，叶子节点存放整行数据并按顺序链接。",
    "联合索引遵循最左前缀原则，查询条件必须从索引的最左列开始连续使用，才能命中索引。",
    "覆盖索引指查询所需的列都在索引中，不需要回表读取数据行，可以显著减少随机 IO。",
    "事务的隔离级别有读未提交、读已提交、可重复读和串行化，InnoDB 默认使用可重复读。",
]


def wait_for(material_id: int, expected: set[str]) -> dict:
    for _ in range(120):
        current = client.get(f"/api/materials/{material_id}").json()
        if current["status"] in expected:
            return current
        time.sleep(0.5)
    raise RuntimeError(f"等待超时，当前状态：{current}")


def show_chapters(material_id: int) -> list[dict]:
    chapters = client.get(f"/api/materials/{material_id}/chapters").json()
    for chapter in chapters:
        print(
            f"  {chapter['order_index']}. {chapter['title']} "
            f"（块 {chapter['block_start']}–{chapter['block_end']}）"
        )
    return chapters


def upload(stack_id: int, name: str, content: str) -> dict:
    path = Path(work_dir) / name
    path.write_text(content, encoding="utf-8")
    with path.open("rb") as handle:
        response = client.post(
            f"/api/tech-stacks/{stack_id}/materials/file",
            files={"file": (name, handle, "text/plain")},
        )
    response.raise_for_status()
    return response.json()


def main() -> None:
    stack = client.post("/api/tech-stacks", json={"name": "Go"}).json()
    print(f"技术栈 #{stack['id']} {stack['name']}")

    material = upload(stack["id"], "go.md", MARKDOWN)
    state = wait_for(material["id"], {"awaiting_confirm", "failed"})
    print(f"\n[标题层级划分] 资料 #{material['id']} 状态 {state['status']} 错误 {state['error']}")
    chapters = show_chapters(material["id"])

    edited = [
        {
            "title": chapter["title"] + "（已确认）",
            "block_start": chapter["block_start"],
            "block_end": chapter["block_end"],
        }
        for chapter in chapters
    ]
    client.put(f"/api/materials/{material['id']}/chapters", json={"chapters": edited}).raise_for_status()
    client.post(f"/api/materials/{material['id']}/index").raise_for_status()
    state = wait_for(material["id"], {"ready", "failed"})
    print(f"索引后状态 {state['status']} 错误 {state['error']}")
    confirmed = client.get(f"/api/materials/{material['id']}/chapters").json()

    hits = client.get(
        f"/api/tech-stacks/{stack['id']}/search", params={"q": "多个 defer 的执行顺序？"}
    ).json()
    print("全栈检索：")
    for hit in hits[:3]:
        print(f"  {hit['score']:.4f} [章节 {hit['chapter_id']}] {hit['text'][:40]}…")

    scoped = client.get(
        f"/api/tech-stacks/{stack['id']}/search",
        params={"q": "多个 defer 的执行顺序？", "chapter_ids": [confirmed[-1]["id"]]},
    ).json()
    print(f"限定章节 {confirmed[-1]['id']}（{confirmed[-1]['title']}）检索：命中 {len(scoped)} 条")

    plain = upload(stack["id"], "plain.txt", "\n\n".join(PLAIN_PARAGRAPHS))
    state = wait_for(plain["id"], {"awaiting_confirm", "failed"})
    print(f"\n[无标题固定窗口划分] 资料 #{plain['id']} 状态 {state['status']} 错误 {state['error']}")
    show_chapters(plain["id"])

    rejected = client.post(
        f"/api/tech-stacks/{stack['id']}/materials/url",
        json={"url": "http://127.0.0.1:8080/v1/models"},
    )
    print(f"\n内网链接提交：HTTP {rejected.status_code} {rejected.json()['detail']}")

    unsupported = client.post(
        f"/api/tech-stacks/{stack['id']}/materials/file",
        files={"file": ("notes.docx", b"x", "application/octet-stream")},
    )
    print(f"不支持的类型：HTTP {unsupported.status_code} {unsupported.json()['detail']}")


if __name__ == "__main__":
    main()
