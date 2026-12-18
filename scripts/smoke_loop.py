"""完整闭环验证：登录 → 工种/技术栈 → 上传 → 分析 → 章节编辑 → 索引 → 检索 →
链接抓取 → 对话（范围确认 / 出题 / 评阅 / 三级解锁 / 换一题 / 太难 / 跳过 / 答疑）→
进度 → 评估 → 学习记录 → 资料失效与恢复 → 删除资料。

用独立 DATA_DIR 跑，不动演示数据。需要 8080 模型服务与公网。
用法：./.venv/bin/python scripts/smoke_loop.py
"""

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
from app.services.qa import CHOICE_STEM

client = TestClient(app)

GO_DOC = """# Go 语言核心

## 1 变量与类型

Go 是静态类型语言，使用 var 关键字声明变量，也支持 := 短变量声明。未显式初始化的变量取零值：数值为 0，字符串为空串，布尔为 false，指针、切片、映射、通道和接口为 nil。

## 2 函数与 defer

函数用 func 关键字声明，支持多返回值。defer 语句把函数调用推迟到外层函数返回时执行，常用于释放资源。多个 defer 按后进先出（LIFO）顺序执行。

defer 的参数在声明时就求值，不是执行时求值。defer 与 recover 配合可以捕获 panic 并恢复，但 recover 只在 defer 调用的函数中直接调用时有效。

## 3 channel

channel 是 goroutine 之间通信的管道，遵循 CSP 模型。无缓冲 channel 的发送会阻塞直到有接收方准备好，因此天然构成同步点；有缓冲 channel 在缓冲区满时阻塞。

close 关闭 channel 后，接收方读完剩余数据会收到零值，用逗号 ok 判断是否已关闭。向已关闭的 channel 发送会 panic。

## 4 goroutine

goroutine 是由 Go 运行时管理的轻量级线程，用 go 关键字启动，初始栈只有几 KB。GMP 调度器把 goroutine 分配到少量系统线程上执行。

runtime.GOMAXPROCS 决定同时执行 Go 代码的 CPU 核数，默认等于机器核数。
"""

LINK_URL = "https://go.dev/doc/effective_go"
LEVELS = ["基础", "中等", "进阶"]

stages: list[tuple[str, bool, str]] = []


def record(stage: str, ok: bool, detail: str) -> None:
    stages.append((stage, ok, detail))
    print(f"{'✓' if ok else '✗'} {stage:<14} {detail}")


def consume(response) -> dict:
    final: dict = {}
    for line in response.iter_lines():
        if line.startswith("data: "):
            event = json.loads(line[6:])
            if "delta" not in event:
                final = event
    return final


def stream(path: str, payload: dict | None = None) -> dict:
    with client.stream("POST", path, json=payload) as response:
        response.raise_for_status()
        return consume(response)


def wait_material(material_id: int, expected: set[str]) -> dict:
    for _ in range(240):
        state = client.get(f"/api/materials/{material_id}").json()
        if state["status"] in expected:
            return state
        time.sleep(0.5)
    raise RuntimeError(f"等待超时：{state}")


def main() -> None:
    print("闭环验证\n")

    client.post("/api/auth/dev-login", params={"login_name": "dev"}).raise_for_status()
    me = client.get("/api/auth/me")
    record("登录", me.status_code == 200, f"HTTP {me.status_code}，用户 {me.json().get('login')}")

    job_type = client.post("/api/job-types", json={"template_key": "backend"}).json()
    stack = client.post(
        f"/api/job-types/{job_type['id']}/tech-stacks", json={"name": "Go"}
    ).json()
    cards = client.get("/api/job-types").json()
    member_of = client.get(f"/api/tech-stacks/{stack['id']}/job-types").json()
    record(
        "工种与技术栈",
        cards[0]["stack_count"] == 1
        and [item["id"] for item in member_of] == [job_type["id"]],
        f"{job_type['name']} → {stack['name']}，工作栏 {cards[0]['stack_count']} 个技术栈，"
        f"反向查询到 {len(member_of)} 个工种",
    )

    icon_svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8">'
        '<rect width="8" height="8" fill="#0ea5e9"/></svg>'
    )
    job_uploaded = client.post(
        f"/api/job-types/{job_type['id']}/icon",
        files={"file": ("icon.svg", icon_svg.encode(), "image/svg+xml")},
    ).json()
    job_fetched = client.get(f"/api/job-types/{job_type['id']}/icon")
    job_rejected = client.post(
        f"/api/job-types/{job_type['id']}/icon",
        files={"file": ("icon.txt", b"not an icon", "text/plain")},
    )
    job_cleared = client.delete(f"/api/job-types/{job_type['id']}/icon").json()
    record(
        "工种图标",
        job_type["icon"] == "/icons/jobs/backend.svg"
        and job_uploaded["icon"] == f"/api/job-types/{job_type['id']}/icon"
        and job_fetched.status_code == 200
        and job_fetched.text == icon_svg
        and job_rejected.status_code == 400
        and job_cleared["icon"] == "/icons/jobs/backend.svg",
        "模板自带 /icons/jobs/backend.svg；上传后指向接口、取回一致，txt 被拒，恢复默认回到模板图标",
    )

    uploaded = client.post(
        f"/api/tech-stacks/{stack['id']}/icon",
        files={"file": ("icon.svg", icon_svg.encode(), "image/svg+xml")},
    ).json()
    fetched = client.get(f"/api/tech-stacks/{stack['id']}/icon")
    rejected = client.post(
        f"/api/tech-stacks/{stack['id']}/icon",
        files={"file": ("icon.txt", b"not an icon", "text/plain")},
    )
    cleared = client.delete(f"/api/tech-stacks/{stack['id']}/icon").json()
    record(
        "自定义图标",
        uploaded["icon"] == f"/api/tech-stacks/{stack['id']}/icon"
        and fetched.status_code == 200
        and fetched.text == icon_svg
        and rejected.status_code == 400
        and cleared["icon"] is None,
        f"上传后 icon 指向接口、取回原文一致，txt 被拒 HTTP {rejected.status_code}，恢复默认后 icon 为空",
    )

    path = Path(work_dir) / "go-core.md"
    path.write_text(GO_DOC, encoding="utf-8")
    with path.open("rb") as handle:
        material = client.post(
            f"/api/tech-stacks/{stack['id']}/materials/file",
            files={"file": ("go-core.md", handle, "text/markdown")},
        ).json()
    state = wait_material(material["id"], {"awaiting_confirm", "failed"})
    analysis = state.get("analysis") or {}
    record(
        "上传与分析",
        state["status"] == "awaiting_confirm" and not analysis.get("warnings"),
        f"{analysis.get('char_count')} 字符 / {analysis.get('block_count')} 段 / "
        f"目录 {analysis.get('toc_count')} 项，告警 {len(analysis.get('warnings', []))} 条",
    )

    chapters = client.get(f"/api/materials/{material['id']}/chapters").json()
    auto_count = len(chapters)
    whole = chapters[0]
    cut = whole["block_start"] + max(1, (whole["block_end"] - whole["block_start"]) // 2)
    edits = [
        {"title": "变量与类型（已改名）", "block_start": whole["block_start"], "block_end": cut},
        {"title": whole["title"], "block_start": cut, "block_end": whole["block_end"]},
    ]
    saved = client.put(
        f"/api/materials/{material['id']}/chapters", json={"chapters": edits}
    ).json()
    record(
        "章节编辑",
        auto_count == 1 and len(saved) == 2 and saved[0]["title"].endswith("已改名）"),
        f"自动 {auto_count} 章 → 拆成 {len(saved)} 章并改名",
    )

    client.post(f"/api/materials/{material['id']}/index").raise_for_status()
    state = wait_material(material["id"], {"ready", "failed"})
    record("建立索引", state["status"] == "ready", f"状态 {state['status']}")

    hits = client.get(
        f"/api/tech-stacks/{stack['id']}/search", params={"q": "defer 的执行顺序"}
    ).json()
    record(
        "检索",
        bool(hits) and hits[0]["chapter_id"] is not None,
        f"命中 {len(hits)} 条，首条归属章节 {hits[0]['chapter_id'] if hits else '无'}",
    )

    linked = client.post(
        f"/api/tech-stacks/{stack['id']}/materials/url", json={"url": LINK_URL}
    ).json()
    link_state = wait_material(linked["id"], {"awaiting_confirm", "failed"})
    link_analysis = link_state.get("analysis") or {}
    record(
        "链接抓取",
        link_state["status"] == "awaiting_confirm" and link_analysis.get("hostname") == "go.dev",
        f"标题「{link_state['title']}」，来源 {link_analysis.get('hostname')}，"
        f"{link_analysis.get('char_count')} 字符",
    )

    other_stack = client.post(
        f"/api/job-types/{job_type['id']}/tech-stacks", json={"name": "MySQL"}
    ).json()
    conversation = client.post(
        "/api/conversations", json={"tech_stack_id": stack["id"], "title": "闭环验证"}
    ).json()
    cid = conversation["id"]
    scope_reply = ""
    with client.stream(
        "POST",
        f"/api/conversations/{cid}/messages",
        json={"content": "我今天学了 Go 的 defer 和 channel，也想问问 MySQL 的索引"},
    ) as response:
        for line in response.iter_lines():
            if line.startswith("data: "):
                event = json.loads(line[6:])
                if "delta" in event:
                    scope_reply += event["delta"]
    detail = client.get(f"/api/conversations/{cid}").json()
    scope = detail["conversation"]["scope_chapter_ids"]
    record("范围确认", bool(scope), f"推断出 {len(scope or [])} 个章节")
    record(
        "提到其他技术栈",
        other_stack["name"] in scope_reply and "新开" in scope_reply,
        f"Go 对话里提到 {other_stack['name']}，范围回复附带新开对话询问",
    )

    question = stream(f"/api/conversations/{cid}/scope/confirm")["question"]
    record(
        "出题",
        not CHOICE_STEM.search(question["stem"]),
        f"难度 {question['difficulty']}，{len(question['points'])} 个考察点，开放问答题",
    )

    graded = stream(
        f"/api/questions/{question['id']}/answers",
        {"content": "多个 defer 按后进先出顺序执行，最后声明的最先执行；defer 的参数在声明时就求值。"},
    )["answer"]
    record("评阅", graded["verdict"] in ("基本正确", "部分正确", "有误"), f"结论 {graded['verdict']}")

    sources = graded.get("citation_sources") or []
    record(
        "引用还原",
        bool(sources) and all(item["material_title"] and item["text"] for item in sources),
        "；".join(
            f"{item['material_title']}"
            + (f" 第 {item['page']} 页" if item["page"] else "")
            + (f"（{item['heading_path']}）" if item["heading_path"] else "")
            for item in sources
        )
        or "评阅未给出引用",
    )

    levels = []
    for _ in range(3):
        unlocked = stream(f"/api/questions/{question['id']}/unlock")
        levels.append(unlocked["level"])
    record("三级解锁", levels == [1, 2, 3], f"解锁到第 {levels} 级")

    replaced = stream(f"/api/conversations/{cid}/questions", {})["question"]
    record(
        "换一题",
        replaced["stem"] != question["stem"] and not CHOICE_STEM.search(replaced["stem"]),
        f"新题与上一题不同，难度 {replaced['difficulty']}",
    )

    partial = stream(
        f"/api/questions/{replaced['id']}/answers",
        {"content": f"我只想到了这一点：{replaced['points'][0]}，其他的不太确定。"},
    )["answer"]
    record("部分作答", partial["verdict"] in ("部分正确", "基本正确"), f"结论 {partial['verdict']}")

    easier = LEVELS[max(0, LEVELS.index(replaced["difficulty"]) - 1)]
    lowered = stream(f"/api/conversations/{cid}/questions", {"difficulty": easier})["question"]
    record("太难", lowered["difficulty"] == easier, f"指定 {easier}，实际 {lowered['difficulty']}")

    short_graded = stream(f"/api/questions/{lowered['id']}/answers", {"content": "不会"})["answer"]
    record("过短作答", short_graded["verdict"] == "有误", f"「不会」→ {short_graded['verdict']}")

    to_skip = stream(f"/api/conversations/{cid}/questions", {})["question"]
    client.post(f"/api/questions/{to_skip['id']}/skip").raise_for_status()
    detail = client.get(f"/api/conversations/{cid}").json()
    skipped = [item["skipped"] for item in detail["questions"]]
    record("跳过", skipped[-1] is True, f"共 {len(skipped)} 题，末题已标记跳过")

    before_qa = sum(len(item["answers"]) for item in detail["questions"])
    answer_text = ""
    with client.stream(
        "POST",
        f"/api/conversations/{cid}/messages",
        json={"content": "无缓冲 channel 有什么特点？"},
    ) as response:
        for line in response.iter_lines():
            if line.startswith("data: "):
                event = json.loads(line[6:])
                if "delta" in event:
                    answer_text += event["delta"]
    record("答疑", bool(answer_text.strip()), f"回答 {len(answer_text)} 字")

    followup = ""
    with client.stream(
        "POST",
        f"/api/conversations/{cid}/messages",
        json={"content": "那它和有缓冲的有什么区别？"},
    ) as response:
        for line in response.iter_lines():
            if line.startswith("data: "):
                event = json.loads(line[6:])
                if "delta" in event:
                    followup += event["delta"]
    record(
        "答疑带上下文",
        "无缓冲" in followup and "有缓冲" in followup,
        f"追问里的「它」被解析成上一轮的无缓冲 channel，回答 {len(followup)} 字",
    )

    uncovered = ""
    with client.stream(
        "POST",
        f"/api/conversations/{cid}/messages",
        json={"content": "Python 的 GIL 是什么？"},
    ) as response:
        for line in response.iter_lines():
            if line.startswith("data: "):
                event = json.loads(line[6:])
                if "delta" in event:
                    uncovered += event["delta"]
    record(
        "资料未覆盖标注",
        uncovered.startswith("【资料未覆盖】"),
        f"{'已标注' if uncovered.startswith('【资料未覆盖】') else '未标注，正文开头：' + uncovered[:80]}",
    )

    after_qa = sum(
        len(item["answers"])
        for item in client.get(f"/api/conversations/{cid}").json()["questions"]
    )
    record(
        "答疑不计分",
        after_qa == before_qa,
        f"3 轮答疑后作答条数仍为 {after_qa}（答疑前 {before_qa}）",
    )

    answered = sum(1 for item in detail["questions"] if item["answers"])
    progress = client.get(f"/api/tech-stacks/{stack['id']}/progress").json()
    record(
        "章节进度",
        progress["total_chapters"] == len(saved),
        f"共 {progress['total_chapters']} 章（未确认的链接资料不计入），"
        f"学习中 {progress['learning']}，未学 {progress['unstarted']}",
    )

    evaluation = stream(f"/api/tech-stacks/{stack['id']}/evaluations")["evaluation"]
    record(
        "评估",
        0 <= evaluation["total"] <= 100 and bool(evaluation.get("label")),
        f"结论「{evaluation['label']}」（内部总分 {evaluation['total']}，"
        + " / ".join(f"{item['name']} {item['score']}" for item in evaluation["dimensions"])
        + "）",
    )

    target = next(chapter for chapter in progress["chapters"] if chapter["answered"] > 0)
    chapter_evaluation = stream(
        f"/api/tech-stacks/{stack['id']}/evaluations?chapter_id={target['id']}"
    )["evaluation"]
    record(
        "章节评估",
        chapter_evaluation["scope"] == "chapter"
        and chapter_evaluation["chapter_id"] == target["id"],
        f"{target['title']}｜结论「{chapter_evaluation['label']}」｜"
        f"scope={chapter_evaluation['scope']} chapter_id={chapter_evaluation['chapter_id']}",
    )

    def coverage_of(result: dict) -> int:
        return next(item["score"] for item in result["dimensions"] if item["key"] == "coverage")

    has_idle = any(chapter["answered"] == 0 for chapter in progress["chapters"])
    record(
        "章节加权",
        coverage_of(chapter_evaluation) == 100
        and (not has_idle or coverage_of(evaluation) < 100),
        f"单章覆盖度 {coverage_of(chapter_evaluation)}，技术栈覆盖度 {coverage_of(evaluation)}"
        f"（{'存在未作答章节，按体量计入 0 分' if has_idle else '所有章节都已作答'}）",
    )

    crossed = client.post(
        f"/api/tech-stacks/{stack['id']}/evaluations", params={"chapter_id": 9999}
    )
    record(
        "跨技术栈校验",
        crossed.status_code == 404,
        f"不存在的章节 HTTP {crossed.status_code}",
    )

    idle = next((chapter for chapter in progress["chapters"] if chapter["answered"] == 0), None)
    if idle is not None:
        with client.stream(
            "POST",
            f"/api/tech-stacks/{stack['id']}/evaluations",
            params={"chapter_id": idle["id"]},
        ) as response:
            final = consume(response)
        record(
            "章节未作答提示",
            "至少需要 1" in final.get("error", ""),
            final.get("error", str(final)),
        )

    records = client.get("/api/conversations").json()
    record("学习记录", len(records) == 1, f"回看 {len(records)} 段对话、{answered} 道已作答题")

    replay = client.get(f"/api/conversations/{cid}").json()
    first_question = replay["questions"][0]
    replayed_sources = first_question["answers"][0].get("citation_sources") or []
    record(
        "回看引用",
        bool(first_question.get("chapter_title")) and bool(replayed_sources),
        f"第 1 题归属「{first_question.get('chapter_title')}」，历史作答仍能展开 {len(replayed_sources)} 处原文",
    )

    client.patch(
        f"/api/materials/{material['id']}", json={"status": "invalid"}
    ).raise_for_status()
    stale = client.get(f"/api/tech-stacks/{stack['id']}/progress").json()["total_chapters"]
    with client.stream("POST", f"/api/conversations/{cid}/questions", json={}) as response:
        blocked = consume(response)
    record(
        "资料失效标记",
        stale == 0 and "没有可用的资料片段" in blocked.get("error", ""),
        f"章节数 {progress['total_chapters']} → {stale}，进行中的对话出题被拦下："
        f"{blocked.get('error', '未拦下')}",
    )

    illegal = client.patch(f"/api/materials/{linked['id']}", json={"status": "invalid"})
    record(
        "非法状态拦截",
        illegal.status_code == 409,
        f"未确认的资料标记失效 HTTP {illegal.status_code}",
    )

    client.patch(
        f"/api/materials/{material['id']}", json={"status": "ready"}
    ).raise_for_status()
    restored = client.get(f"/api/tech-stacks/{stack['id']}/progress").json()["total_chapters"]
    record("恢复资料", restored == progress["total_chapters"], f"章节数 {stale} → {restored}")

    before = progress["total_chapters"]
    client.delete(f"/api/materials/{material['id']}").raise_for_status()
    after = client.get(f"/api/tech-stacks/{stack['id']}/progress").json()["total_chapters"]
    record("删除资料", after < before, f"章节数 {before} → {after}")

    failed = [item for item in stages if not item[1]]
    print(f"\n{len(stages) - len(failed)} / {len(stages)} 步通过")
    if failed:
        raise SystemExit("未通过：" + "、".join(item[0] for item in failed))


if __name__ == "__main__":
    main()
