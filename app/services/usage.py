from datetime import UTC, date, datetime

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Conversation, Message, Question, UsageLog


def _today_start() -> datetime:
    return datetime.combine(date.today(), datetime.min.time(), tzinfo=UTC)


def today_usage(session: Session, user_id: int) -> dict:
    since = _today_start()
    questions = (
        session.query(func.count(Question.id))
        .join(Conversation, Question.conversation_id == Conversation.id)
        .filter(Conversation.user_id == user_id, Question.created_at >= since)
        .scalar()
        or 0
    )
    messages = (
        session.query(func.count(Message.id))
        .join(Conversation, Message.conversation_id == Conversation.id)
        .filter(
            Conversation.user_id == user_id,
            Message.role == "user",
            Message.created_at >= since,
        )
        .scalar()
        or 0
    )
    return {"questions": questions, "messages": messages}


def month_usage(session: Session, user_id: int) -> dict:
    since = datetime.now(UTC).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    row = (
        session.query(
            func.coalesce(func.sum(UsageLog.in_tokens), 0),
            func.coalesce(func.sum(UsageLog.out_tokens), 0),
        )
        .filter(UsageLog.user_id == user_id, UsageLog.created_at >= since)
        .one()
    )
    return {"in_tokens": int(row[0]), "out_tokens": int(row[1])}


def ensure_question_quota(session: Session, user_id: int) -> None:
    used = today_usage(session, user_id)["questions"]
    if used >= settings.daily_question_limit:
        raise HTTPException(
            status_code=429,
            detail=f"今日出题已达上限 {settings.daily_question_limit} 题，明天再来",
        )


def ensure_message_quota(session: Session, user_id: int) -> None:
    used = today_usage(session, user_id)["messages"]
    if used >= settings.daily_message_limit:
        raise HTTPException(
            status_code=429,
            detail=f"今日对话已达上限 {settings.daily_message_limit} 轮，明天再来",
        )
