"""搭演示数据：Go 与 MySQL 两个技术栈 + 资料 + 章节 + 一轮完整对话（含评阅、解锁、评估）。

默认拒绝覆盖已有数据，加 --reset 才会先清空目标技术栈下的资料。
用法：
    ./.venv/bin/python scripts/seed_demo.py            # 首次运行
    ./.venv/bin/python scripts/seed_demo.py --reset    # 重置演示数据
"""

import json
import os
import sqlite3
import sys
import time
from pathlib import Path

import httpx

BASE = os.environ.get("SMOKE_BASE", "http://127.0.0.1:8000")
LLM_BASE = os.environ.get("LLM_BASE_URL", "http://127.0.0.1:8080/v1")
LLM_MODEL = os.environ.get("LLM_MODEL", "mlx-community/Qwen3-8B-4bit")
JOB_TYPE_KEY = "backend"

GO_DOC = """# Go 语言核心

## 1 变量与类型

Go 是静态类型语言，使用 var 关键字声明变量，也支持 := 短变量声明，编译期会做类型推断。未显式初始化的变量取零值：数值为 0，字符串为空串，布尔为 false，指针、切片、映射、通道和接口为 nil。

基本类型包括 bool、int、int8 到 int64、uint 系列、float32/float64、complex64/complex128、string 和 byte/rune。int 在 32 位和 64 位平台上的宽度不同，需要固定宽度时应显式写 int32 或 int64。

## 2 切片与映射

切片是对底层数组的引用，由指针、长度和容量三部分组成。append 在容量不足时会分配新的底层数组并复制元素，因此把切片传给函数后 append 不一定影响调用方。copy 按元素个数较小的那个拷贝。

映射 map 是哈希表，读取不存在的键返回零值，读取时用逗号 ok 区分"键不存在"和"值恰好是零值"。遍历 map 的顺序是随机的，不要依赖它。

## 3 函数与多返回值

函数用 func 关键字声明，支持多返回值。命名返回值在函数体开头声明，return 可以不带表达式。Go 没有异常机制，错误通过返回值传递，通常是最后一个返回值。

errors.Is 与 errors.As 用于判断错误链，fmt.Errorf 用 %w 包装错误后外层仍可用 errors.Is 判断原始错误。

## 4 defer

defer 语句把函数调用推迟到外层函数返回时执行，常用于释放资源。多个 defer 按后进先出（LIFO）顺序执行，因此最后声明的 defer 最先执行。

defer 的参数在声明时就求值，不是执行时求值。defer 与 recover 配合可以在函数返回前捕获 panic 并恢复，但 recover 只在 defer 调用的函数中直接调用时有效。

## 5 结构体与接口

结构体用 type 和 struct 声明，字段可以匿名嵌入实现组合。接口是方法签名的集合，只要类型实现了接口的全部方法就隐式满足接口，不需要显式声明 implements。

空接口 any（等价于 interface{}）可以持有任意类型的值，类型断言 x.(T) 和类型开关 switch v := x.(type) 用于还原具体类型。

## 6 goroutine

Go 的并发能力建立在 goroutine 之上。goroutine 是由 Go 运行时管理的轻量级线程，用 go 关键字启动，初始栈只有几 KB，创建成本远低于系统线程。GMP 调度器把 goroutine 分配到少量系统线程上执行，遇到阻塞时会把线程让给其他 goroutine。

runtime.GOMAXPROCS 决定同时执行 Go 代码的 CPU 核数，默认等于机器核数。goroutine 泄漏是并发编程里的常见问题，通常是 channel 无人接收或 context 没有取消导致的。

## 7 channel

channel 是 goroutine 之间通信的管道，遵循 CSP 模型，是 Go 并发编程的核心机制。无缓冲 channel 的发送会阻塞直到有接收方准备好，因此天然构成同步点；有缓冲 channel 在缓冲区满时阻塞。

close 关闭 channel 后，接收方读完剩余数据会收到零值，用逗号 ok 判断是否已关闭。向已关闭的 channel 发送会 panic，从已关闭的 channel 接收不会 panic。select 可以同时等待多个 channel 操作，并配合 time.After 做超时控制。

## 8 同步原语

并发安全还需要同步原语配合。sync.Mutex 提供互斥锁，sync.RWMutex 提供读写锁，读多写少的场景用 RWMutex 性能更好。sync.WaitGroup 用于等待一组 goroutine 完成，Add 要在启动 goroutine 之前调用。

sync.Once 保证初始化只执行一次，sync/atomic 提供原子操作。context.Context 用于传递取消信号和超时，WithCancel 与 WithTimeout 派生可取消的上下文，goroutine 应监听 ctx.Done() 及时退出。
"""

MYSQL_DOC = """# MySQL 核心

## 1 数据类型与存储

MySQL 的整数类型有 TINYINT、SMALLINT、MEDIUMINT、INT 和 BIGINT，选型时用能覆盖业务范围的类型即可，主键用 BIGINT UNSIGNED 最常见。CHAR 是定长字符串，VARCHAR 是变长字符串，只占实际长度加一到两字节的长度前缀；把 VARCHAR 改长会触发重建或页内碎片。

TEXT 和 BLOB 是大字段，内容超出一定长度后存到溢出页，行内只留指针，这会让聚簇索引更稀疏、扫描更慢。DATETIME 保存字面时间占 8 字节，TIMESTAMP 保存 UTC 时间戳占 4 字节并随时区转换，上限到 2038 年。金额等需要精确小数的字段用 DECIMAL，不要用 FLOAT 或 DOUBLE。

## 2 B+ 树索引

InnoDB 用 B+ 树组织数据。主键索引是聚簇索引，叶子节点直接存放整行数据；二级索引的叶子节点存放索引列和主键值，按二级索引查询非索引列时需要回表，再按主键查一次聚簇索引。

联合索引遵循最左前缀原则，索引 (a, b, c) 能支持 a、a+b、a+b+c 的查询，但不能跳过 a 直接按 b 查。如果查询需要的列全部在索引中，就构成覆盖索引，不需要回表。索引不是越多越好，每个索引都会增加写入和存储成本。

## 3 事务与隔离级别

事务满足 ACID：原子性由 undo log 回滚保证，持久性由 redo log 保证，隔离性由锁和多版本并发控制（MVCC）保证，一致性是最终目标。MySQL 默认隔离级别是 REPEATABLE READ，InnoDB 通过快照读加 undo 版本链实现可重复读。

READ COMMITTED 下每条语句都会生成新快照，REPEATABLE READ 下事务内第一次普通读生成快照后不再变化。SELECT ... FOR UPDATE 和 UPDATE、DELETE 属于当前读，读取最新已提交数据并加锁，不走快照。

## 4 锁与并发控制

InnoDB 的行锁加在索引记录上，更新条件没有走索引时会扫描并锁住大量记录，效果接近表锁，所以更新语句的条件列要有索引。间隙锁锁住索引记录之间的间隙，防止其他事务在间隙中插入；记录锁加间隙锁合称 next-key lock，REPEATABLE READ 下用它解决大部分幻读。

两个事务以不同顺序锁住相同的行会死锁，InnoDB 检测到死锁后回滚代价较小的事务，应用层应统一加锁顺序，并对死锁错误做重试。长事务会持有锁和旧版本，尽量缩短事务范围。

## 5 执行计划与查询优化

EXPLAIN 的 type 列反映访问方式：const、eq_ref、ref、range 较好，index 是全索引扫描，ALL 是全表扫描。key 列显示实际使用的索引，rows 是预估扫描行数，Extra 里出现 Using filesort 或 Using temporary 说明需要额外排序或临时表。

对索引列做函数运算、发生隐式类型转换（字符串列与数字比较）、使用前导模糊 LIKE '%关键字'，都会让索引失效。深分页 LIMIT 100000, 20 会先扫描大量行，可以改为延迟关联，或者记住上一页的最大主键用 where id > ? 继续翻页。开启慢查询日志并用 long_query_time 定位问题语句。

## 6 redo log、undo log 与两阶段提交

redo log 是 InnoDB 的物理日志，记录数据页的修改，采用先写日志再刷脏页的方式（WAL），崩溃后可以重放恢复。undo log 是逻辑日志，保存修改前的值，用于事务回滚和 MVCC 读取旧版本。

binlog 是 Server 层的逻辑日志，记录语句或行变更，用于主从复制和数据恢复。一次更新先写 redo log 并置为 prepare，再写 binlog，最后把 redo log 置为 commit，这就是两阶段提交，用来保证 redo log 与 binlog 一致，避免主从数据不一致。

## 7 主从复制与高可用

主库把 binlog 发给从库，从库写入 relay log 后回放。默认异步复制，主库提交后不等从库确认；半同步复制要求至少一个从库确认收到日志后才向客户端返回成功。主从延迟常见于从库回放能力不足和大事务，可以开启并行复制、拆分大事务来缓解。

读写分离把读请求发到从库，但复制延迟会导致读到旧数据，对一致性要求高的读要走主库。主库故障切换需要配合外部工具或中间件，切换后要处理旧主库的残留事务。
"""

def consume(response: httpx.Response) -> tuple[str, dict]:
    parts: list[str] = []
    final: dict = {}
    for line in response.iter_lines():
        if not line.startswith("data: "):
            continue
        event = json.loads(line[6:])
        if "delta" in event:
            parts.append(event["delta"])
        else:
            final = event
    return "".join(parts), final


def wait_material(client: httpx.Client, material_id: int, expected: set[str]) -> dict:
    for _ in range(240):
        state = client.get(f"/api/materials/{material_id}").json()
        if state["status"] in expected:
            return state
        time.sleep(0.5)
    raise RuntimeError(f"等待超时：{state}")


def upload(client: httpx.Client, stack_id: int, name: str, body: str) -> dict:
    path = Path("/tmp") / name
    path.write_text(body, encoding="utf-8")
    with path.open("rb") as handle:
        response = client.post(
            f"/api/tech-stacks/{stack_id}/materials/file",
            files={"file": (name, handle, "text/markdown")},
        )
    response.raise_for_status()
    material = response.json()
    state = wait_material(client, material["id"], {"awaiting_confirm", "failed"})
    if state["status"] == "failed":
        raise RuntimeError(f"{name} 解析失败：{state['error']}")
    return state


def index(client: httpx.Client, material: dict) -> dict:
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
    state = wait_material(client, material["id"], {"ready", "failed"})
    if state["status"] == "failed":
        raise RuntimeError(f"{material['title']} 建索引失败：{state['error']}")
    return state


def stream(client: httpx.Client, url: str, payload: dict | None = None) -> tuple[str, dict]:
    with client.stream("POST", url, json=payload) as response:
        response.raise_for_status()
        return consume(response)


def model_answer(client: httpx.Client, stack_id: int, question: dict) -> str:
    """让模型基于资料写一份完整作答，演示数据里才有"基本正确"的样本。"""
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


def compose_answer(client: httpx.Client, stack_id: int, question: dict, quality: str) -> str:
    """按题目考察点生成作答，保证作答与题目相关；quality 决定答得全不全。"""
    if quality == "full":
        return model_answer(client, stack_id, question)
    points = question["points"]
    if quality == "partial":
        return f"我只想到了这一点：{points[0]}，其他的不太确定。"
    return "这个我不太会，应该和性能优化有关吧。"


def reset_conversations(stack_ids: list[int]) -> int:
    """接口没有删除对话的能力，重置时直接清库；外键无级联，按依赖顺序删。"""
    db = Path("data/app.db")
    if not db.exists():
        return 0
    marks = ",".join("?" * len(stack_ids))
    conversations = f"select id from conversations where tech_stack_id in ({marks})"
    with sqlite3.connect(db) as con:
        before = con.execute(f"select count(*) from conversations where tech_stack_id in ({marks})", stack_ids).fetchone()[0]
        con.execute(f"delete from messages where conversation_id in ({conversations})", stack_ids)
        con.execute(
            f"delete from answers where question_id in (select id from questions where conversation_id in ({conversations}))",
            stack_ids,
        )
        con.execute(f"delete from questions where conversation_id in ({conversations})", stack_ids)
        con.execute(f"delete from evaluations where tech_stack_id in ({marks})", stack_ids)
        con.execute(f"delete from conversations where tech_stack_id in ({marks})", stack_ids)
    return before


def main() -> None:
    reset = "--reset" in sys.argv
    client = httpx.Client(base_url=BASE, timeout=300, trust_env=False)
    client.post("/api/auth/dev-login", params={"login_name": "dev"}).raise_for_status()

    job_types = client.get("/api/job-types").json()
    job_type = next((item for item in job_types if item["name"] == "后端开发"), None)
    if job_type is None:
        job_type = client.post("/api/job-types", json={"template_key": JOB_TYPE_KEY}).json()
    print(f"工种：{job_type['name']}")

    names = ["Go", "MySQL"]
    existing = {item["name"]: item for item in client.get("/api/tech-stacks").json()}
    stacks: dict[str, dict] = {}
    for name in names:
        stack = existing.get(name)
        if stack is None:
            stack = client.post("/api/job-types/{}/tech-stacks".format(job_type["id"]), json={"name": name}).json()
        else:
            client.post(f"/api/job-types/{job_type['id']}/tech-stacks", json={"name": name}).raise_for_status()
        stacks[name] = stack

    if reset:
        for name in names:
            for material in client.get(f"/api/tech-stacks/{stacks[name]['id']}/materials").json():
                client.delete(f"/api/materials/{material['id']}").raise_for_status()
        removed = reset_conversations([stacks[name]["id"] for name in names])
        print(f"已清空目标技术栈下的旧资料与 {removed} 段对话")

    occupied = [
        name
        for name in names
        if client.get(f"/api/tech-stacks/{stacks[name]['id']}/materials").json()
    ]
    if occupied:
        raise SystemExit(f"这些技术栈已有资料：{occupied}，加 --reset 重置")

    docs = {"Go": ("go-core.md", GO_DOC), "MySQL": ("mysql-core.md", MYSQL_DOC)}
    for name, (filename, body) in docs.items():
        material = upload(client, stacks[name]["id"], filename, body)
        warnings = (material.get("analysis") or {}).get("warnings", [])
        state = index(client, material)
        chapters = client.get(f"/api/materials/{material['id']}/chapters").json()
        print(
            f"\n{name}：{material['title']} → {state['status']}，{len(chapters)} 章"
            + (f"，告警 {warnings}" if warnings else "")
        )
        for chapter in chapters:
            print(f"    {chapter['order_index'] + 1}. {chapter['title']}")

    conversation = client.post(
        "/api/conversations",
        json={"tech_stack_id": stacks["Go"]["id"], "title": "Go 函数与并发"},
    ).json()
    cid = conversation["id"]
    text, _ = stream(client, f"/api/conversations/{cid}/messages", {"content": "我今天学了 Go 的函数、defer 和并发"})
    print(f"\n[范围确认]\n{text}")

    _, final = stream(client, f"/api/conversations/{cid}/scope/confirm")
    for round_index, quality in enumerate(["full", "partial", "wrong"], start=1):
        question = final["question"]
        answer_text = compose_answer(client, stacks["Go"]["id"], question, quality)
        print(f"\n[第 {round_index} 题｜{question['difficulty']}] {question['stem']}")
        print(f"  考察点：{'；'.join(question['points'])}")
        _, final = stream(client, f"/api/questions/{question['id']}/answers", {"content": answer_text})
        graded = final["answer"]
        print(f"  作答：{answer_text}")
        print(f"  结论：{graded['verdict']}｜点评：{graded['comment'][:80]}")
        print(f"  引用：{graded['citations']}")
        if quality == "wrong":
            for _ in range(2):
                _, unlocked = stream(client, f"/api/questions/{question['id']}/unlock")
                print(f"  第 {unlocked['level']} 级 {unlocked['level_name']}：{unlocked['content'][:70]}")
        if round_index < 3:
            _, final = stream(client, f"/api/conversations/{cid}/questions", {})

    _, final = stream(client, f"/api/tech-stacks/{stacks['Go']['id']}/evaluations")
    evaluation = final["evaluation"]
    print(f"\n[评估] {evaluation['total']} 分")
    for dimension in evaluation["dimensions"]:
        print(f"  {dimension['name']}（{dimension['weight']}%）{dimension['score']}：{dimension['note'][:60]}")

    progress = client.get(f"/api/tech-stacks/{stacks['Go']['id']}/progress").json()
    print(
        f"\n[进度] 共 {progress['total_chapters']} 章，已掌握 {progress['mastered']}，"
        f"学习中 {progress['learning']}，未学 {progress['unstarted']}"
    )


if __name__ == "__main__":
    main()
