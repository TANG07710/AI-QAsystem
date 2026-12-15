"""提到其他技术栈时的确定性验证：只看名称检测与去重，不依赖模型。
用法：./.venv/bin/python scripts/smoke_other_stack.py
"""

import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

work_dir = tempfile.mkdtemp()
os.environ["DATA_DIR"] = work_dir

from app.db import Base, SessionLocal, engine
from app.models import Conversation, Message, TechStack, User
from app.services import qa

Base.metadata.create_all(engine)

stages: list[tuple[str, bool, str]] = []


def record(stage: str, ok: bool, detail: str) -> None:
    stages.append((stage, ok, detail))
    print(f"{'✓' if ok else '✗'} {stage:<14} {detail}")


def main() -> None:
    print("其他技术栈提示验证\n")

    session = SessionLocal()
    user = User(github_id=0, login="dev")
    session.add(user)
    session.commit()
    stacks = {}
    for name in ("Go", "MySQL", "MongoDB", "数据结构"):
        stack = TechStack(user_id=user.id, name=name)
        session.add(stack)
        stacks[name] = stack
    session.commit()

    go_conversation = Conversation(
        user_id=user.id, tech_stack_id=stacks["Go"].id, title="Go", status="practicing"
    )
    mysql_conversation = Conversation(
        user_id=user.id, tech_stack_id=stacks["MySQL"].id, title="MySQL", status="practicing"
    )
    session.add_all([go_conversation, mysql_conversation])
    session.commit()

    hint = qa.other_stack_hint(session, go_conversation, "MySQL 的 B+ 树索引怎么建？")
    record(
        "提到其他技术栈",
        hint is not None and "MySQL" in hint and "新开" in hint,
        "Go 对话里提到 MySQL，提示询问是否新开对话",
    )

    record(
        "当前技术栈不算",
        qa.other_stack_hint(session, go_conversation, "Go 的 channel 怎么关闭？") is None,
        "对话绑定的 Go 不触发提示",
    )

    record(
        "拉丁词边界",
        qa.other_stack_hint(session, mysql_conversation, "goroutine 的调度原理") is None
        and qa.other_stack_hint(session, mysql_conversation, "go 的 defer 顺序") is not None,
        "goroutine 不误判成 Go，而小写 go 能匹配",
    )

    record(
        "中文名匹配",
        qa.other_stack_hint(session, go_conversation, "顺便问下数据结构里的红黑树") is not None,
        "中文技术栈名按子串匹配",
    )

    session.add(
        Message(
            conversation_id=go_conversation.id,
            role="assistant",
            kind="text",
            content="要不要在「MySQL」下新开一段对话？",
        )
    )
    session.commit()
    record(
        "同一技术栈只问一次",
        qa.other_stack_hint(session, go_conversation, "再说说 MySQL 的锁") is None,
        "已问过 MySQL 后不再重复提示",
    )

    note = qa.scope_other_stack_note(session, mysql_conversation, "我今天还看了 Go 的 defer")
    record(
        "范围确认追问",
        note.startswith("\n\n") and "Go" in note and "新开" in note,
        "范围确认回复末尾附带新开对话询问",
    )

    failed = [item for item in stages if not item[1]]
    print(f"\n{len(stages) - len(failed)} / {len(stages)} 步通过")
    if failed:
        raise SystemExit("未通过：" + "、".join(item[0] for item in failed))


if __name__ == "__main__":
    main()
