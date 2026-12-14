import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pymupdf

from app.config import settings
from app.services.chunker import chunk_blocks
from app.services.embedder import Embedder
from app.services.parser import check_url_allowed, parse_file
from app.services.retriever import Retriever
from app.services.vectorstore import VectorStore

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

PDF_PAGES = [
    """HTTP 协议基础

1 状态码

状态码由三位数字组成，第一位表示类别。1xx 表示信息响应，2xx 表示成功，3xx 表示重定向，4xx 表示客户端错误，5xx 表示服务端错误。

2 常见状态码

200 表示请求成功。301 表示永久重定向，302 表示临时重定向。404 表示请求的资源不存在。500 表示服务器内部错误。502 表示网关或代理服务器收到了上游的无效响应。""",
    """3 请求方法

GET 用于获取资源，应当是幂等的。POST 用于提交数据，通常不幂等。PUT 用于整体替换资源，DELETE 用于删除资源。

4 首部字段

Content-Type 描述请求或响应体的媒体类型。Authorization 用于携带认证凭据。Cache-Control 控制缓存行为。""",
]


def build_pdf(path: Path) -> None:
    document = pymupdf.open()
    for text in PDF_PAGES:
        page = document.new_page()
        written = page.insert_textbox(
            pymupdf.Rect(40, 40, 555, 790), text, fontsize=9, fontname="china-s"
        )
        if written < 0:
            raise RuntimeError("测试 PDF 文本未能写入该页")
    document.save(path)
    document.close()


def ingest(path: Path, stack: str, embedder: Embedder, store: VectorStore, user_id: int) -> None:
    started = time.time()
    document = parse_file(path)
    chunks = chunk_blocks(
        document.blocks,
        embedder.count_tokens,
        settings.chunk_target_tokens,
        settings.chunk_max_tokens,
        settings.chunk_overlap_tokens,
    )
    embeddings = embedder.embed([chunk.text for chunk in chunks])
    store.upsert(
        user_id,
        [f"{stack}-{index}" for index in range(len(chunks))],
        embeddings,
        [chunk.text for chunk in chunks],
        [
            {
                "tech_stack_id": stack,
                "heading_path": " / ".join(chunk.heading_path),
                "page": chunk.page or 0,
                "token_count": chunk.token_count,
            }
            for chunk in chunks
        ],
    )
    tokens = [chunk.token_count for chunk in chunks]
    print(
        f"[{path.name}] {len(document.blocks)} 段 → {len(chunks)} 块 | "
        f"token 均值 {sum(tokens) / len(tokens):.0f} / 最大 {max(tokens)} | "
        f"目录项 {len(document.toc)} | 耗时 {time.time() - started:.2f}s"
    )


def main() -> None:
    with tempfile.TemporaryDirectory() as tmp_dir:
        tmp = Path(tmp_dir)
        markdown_path = tmp / "go.md"
        markdown_path.write_text(MARKDOWN, encoding="utf-8")
        pdf_path = tmp / "http.pdf"
        build_pdf(pdf_path)

        embedder = Embedder(
            settings.embed_model, settings.embed_max_length, settings.embed_batch_size
        )
        store = VectorStore(tmp / "chroma")
        retriever = Retriever(embedder, store, settings.retrieve_top_k)

        ingest(markdown_path, "go", embedder, store, 1)
        ingest(pdf_path, "http", embedder, store, 1)

        queries = [
            ("go", "多个 defer 语句的执行顺序是什么？"),
            ("go", "无缓冲 channel 在什么时候会阻塞？"),
            ("go", "未初始化的切片和指针是什么值？"),
            ("http", "状态码 502 表示什么？"),
            ("http", "哪个首部字段用来携带认证凭据？"),
        ]
        for stack, query in queries:
            started = time.time()
            hits = retriever.search(1, stack, query, top_k=3)
            print(f"\n查询（{stack}）：{query}  [{time.time() - started:.2f}s]")
            for rank, hit in enumerate(hits, start=1):
                parts = [hit.heading_path, f"第 {hit.page} 页" if hit.page else ""]
                location = " · ".join(part for part in parts if part)
                print(f"  {rank}. {hit.score:.4f} [{location}] {hit.text[:44]}…")

        print("\n抓取白名单检查：")
        for url in [
            "http://127.0.0.1:8080/v1/models",
            "http://localhost/admin",
            "http://169.254.169.254/latest/meta-data/",
            "file:///etc/passwd",
            "https://pypi.org/simple/",
        ]:
            allowed, reason = check_url_allowed(url)
            print(f"  {'允许' if allowed else '拒绝'}  {url}" + (f"（{reason}）" if reason else ""))


if __name__ == "__main__":
    main()
