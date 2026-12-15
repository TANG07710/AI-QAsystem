"""更早对话摘要的确定性验证：用假模型服务驱动摘要压缩，不依赖 8080。
用法：./.venv/bin/python scripts/smoke_summary.py
"""

import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

work_dir = tempfile.mkdtemp()
os.environ["DATA_DIR"] = work_dir

from app.db import Base, SessionLocal, engine
from app.models import Conversation, ConversationSummary, Message, TechStack, UsageLog, User
from app.services import llm, qa

Base.metadata.create_all(engine)

stages: list[tuple[str, bool, str]] = []
prompts: list[str] = []
calls = 0
counter = 0


def record(stage: str, ok: bool, detail: str) -> None:
    stages.append((stage, ok, detail))
    print(f"{'✓' if ok else '✗'} {stage:<12} {detail}")


def fake_stream(messages: list[dict], max_tokens: int):
    global calls
    calls += 1
    prompts.append(messages[-1]["content"])
    yield {"delta": f"摘要{calls}"}
    yield {"usage": {"model": "fake", "in_tokens": 10, "out_tokens": 5, "elapsed_ms": 1}}


def failing_stream(messages: list[dict], max_tokens: int):
    raise RuntimeError("模型挂了")
    yield  # noqa: B012


def main() -> None:
    global counter
    print("更早对话摘要验证\n")

    session = SessionLocal()
    user = User(github_id=0, login="dev")
    session.add(user)
    session.commit()
    stack = TechStack(user_id=user.id, name="Go")
    session.add(stack)
    session.commit()
    conversation = Conversation(
        user_id=user.id, tech_stack_id=stack.id, title="摘要验证", status="practicing"
    )
    session.add(conversation)
    session.commit()
    conversation_id = conversation.id

    def add_texts(count: int) -> None:
        global counter
        for _ in range(count):
            counter += 1
            session.add(
                Message(
                    conversation_id=conversation_id,
                    role="user" if counter % 2 else "assistant",
                    kind="text",
                    content=f"第 {counter} 条",
                )
            )
        session.commit()

    llm.stream_text = fake_stream
    add_texts(12)
    first = qa.ensure_summary(session, conversation)
    record(
        "未达阈值",
        first is None and calls == 0,
        f"12 条原文不压缩，返回 {first}，模型调用 {calls} 次",
    )

    add_texts(1)
    summary = qa.ensure_summary(session, conversation)
    saved = session.get(ConversationSummary, conversation_id)
    all_ids = [row.id for row in session.query(Message).order_by(Message.id)]
    record(
        "触发压缩",
        summary == "摘要1" and saved is not None and saved.covered_message_id == all_ids[6],
        f"13 条原文压缩前 7 条，摘要「{summary}」，游标 {saved.covered_message_id if saved else '无'}",
    )

    again = qa.ensure_summary(session, conversation)
    record(
        "不重复压缩",
        again == summary and calls == 1,
        f"同一批只调用 {calls} 次，返回缓存摘要「{again}」",
    )

    history = qa.recent_history(session, conversation_id)
    covered = saved.covered_message_id
    oldest_kept = session.query(Message).filter(Message.id > covered).order_by(Message.id).first()
    record(
        "原文窗口",
        len(history) == 6 and history[0]["content"] == oldest_kept.content,
        f"保留最近 {len(history)} 条，首条「{history[0]['content']}」，与游标之后第一条一致",
    )

    messages = qa.qa_messages(session, conversation, "那它和 channel 有什么区别？", user.id, None)
    raw = [item for item in messages if item["content"].startswith("第 ")]
    record(
        "注入上下文",
        "摘要1" in messages[0]["content"]
        and len(raw) == 6
        and "那它和 channel 有什么区别" in messages[-1]["content"],
        f"system 带摘要，原文 {len(raw)} 条，任务指令在最后",
    )

    add_texts(7)
    llm.stream_text = failing_stream
    fallback = qa.ensure_summary(session, conversation)
    saved = session.get(ConversationSummary, conversation_id)
    record(
        "压缩失败降级",
        fallback == summary and saved.covered_message_id == covered,
        f"模型报错后仍返回旧摘要「{fallback}」，游标停在 {saved.covered_message_id}",
    )

    llm.stream_text = fake_stream
    rolling = qa.ensure_summary(session, conversation)
    saved = session.get(ConversationSummary, conversation_id)
    record(
        "滚动更新",
        rolling == "摘要2"
        and "摘要1" in prompts[-1]
        and saved.covered_message_id > covered,
        f"新摘要「{rolling}」，游标 {covered} → {saved.covered_message_id}，"
        f"提示词带上了上一版摘要：{'摘要1' in prompts[-1]}",
    )

    tasks = session.query(UsageLog).filter(UsageLog.task == "summary").count()
    record("用量记录", tasks == calls, f"summary 用量 {tasks} 条，成功调用 {calls} 次")
    session.close()

    failed = [item for item in stages if not item[1]]
    print(f"\n{len(stages) - len(failed)} / {len(stages)} 步通过")
    if failed:
        raise SystemExit("未通过：" + "、".join(item[0] for item in failed))


if __name__ == "__main__":
    main()
