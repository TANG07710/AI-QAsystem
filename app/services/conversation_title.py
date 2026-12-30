import threading

from sqlalchemy.orm import Session

from app.db import SessionLocal
from app.models import Conversation, Message, TechStack, UsageLog
from app.services import llm
from app.services.prompts import (
    CONVERSATION_TITLE_SYSTEM,
    CONVERSATION_TITLE_TASK,
    build_messages,
)

TITLE_MAX_CHARS = 30
REFRESH_EVERY_USER_MESSAGES = 3
TRANSCRIPT_MAX_MESSAGES = 16
MESSAGE_MAX_CHARS = 300
TRANSCRIPT_MAX_CHARS = 1600


def _clean_title(raw: str | None) -> str:
    title = " ".join(str(raw or "").split()).strip("\"'“”‘’「」《》")
    return title[:TITLE_MAX_CHARS]


def _generic_title(session: Session, conversation: Conversation) -> bool:
    stack = session.get(TechStack, conversation.tech_stack_id)
    title = (conversation.title or "").strip()
    if not title:
        return True
    if stack is not None and title in {f"{stack.name} 学习", f"{stack.name}学习"}:
        return True
    return title == "未命名对话"


def _should_refresh(session: Session, conversation: Conversation) -> bool:
    user_count = (
        session.query(Message)
        .filter(
            Message.conversation_id == conversation.id,
            Message.kind == "text",
            Message.role == "user",
        )
        .count()
    )
    if user_count == 0 or conversation.title_manual or conversation.locked:
        return False
    if _generic_title(session, conversation):
        return True
    return user_count % REFRESH_EVERY_USER_MESSAGES == 0


def _transcript(session: Session, conversation_id: int) -> str:
    rows = (
        session.query(Message)
        .filter(Message.conversation_id == conversation_id, Message.kind == "text")
        .order_by(Message.id)
        .all()
    )
    rows = [message for message in rows if message.content.strip()][-TRANSCRIPT_MAX_MESSAGES:]
    lines: list[str] = []
    total = 0
    for message in rows:
        speaker = "学习者" if message.role == "user" else "猫猫老师"
        text = " ".join(message.content.split())[:MESSAGE_MAX_CHARS]
        line = f"{speaker}：{text}"
        if total + len(line) > TRANSCRIPT_MAX_CHARS:
            break
        lines.append(line)
        total += len(line) + 1
    return "\n".join(lines)


def generate_title(session: Session, conversation: Conversation) -> str | None:
    transcript = _transcript(session, conversation.id)
    if not transcript:
        return None
    messages = build_messages(
        f"<conversation>\n{transcript}\n</conversation>",
        CONVERSATION_TITLE_TASK,
        system=CONVERSATION_TITLE_SYSTEM,
    )
    data = None
    usage = None
    for event in llm.stream_json(messages, max_tokens=80, required=("title",)):
        if "data" in event:
            data, usage = event["data"], event["usage"]
    title = _clean_title(data.get("title") if data else None)
    if not title:
        return None
    conversation.title = title
    if usage is not None:
        session.add(
            UsageLog(
                user_id=conversation.user_id,
                task="conversation_title",
                **usage,
            )
        )
    session.commit()
    return title


def _refresh(conversation_id: int) -> None:
    try:
        with SessionLocal() as session:
            conversation = session.get(Conversation, conversation_id)
            if conversation is None or not _should_refresh(session, conversation):
                return
            generate_title(session, conversation)
    except Exception:
        return


def schedule_conversation_title_refresh(conversation_id: int) -> None:
    threading.Thread(
        target=_refresh,
        args=(conversation_id,),
        daemon=True,
        name=f"conversation-title-{conversation_id}",
    ).start()
