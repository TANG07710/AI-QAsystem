from collections import defaultdict
from datetime import UTC, date, datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Answer, Conversation, Message, Question, UsageLog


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


def _local_date(value: datetime) -> date:
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    return value.astimezone().date()


def _activity_dates(session: Session, user_id: int, since: datetime) -> set[date]:
    message_dates = (
        session.query(Message.created_at)
        .join(Conversation, Message.conversation_id == Conversation.id)
        .filter(Conversation.user_id == user_id, Message.created_at >= since)
        .all()
    )
    question_dates = (
        session.query(Question.created_at)
        .join(Conversation, Question.conversation_id == Conversation.id)
        .filter(Conversation.user_id == user_id, Question.created_at >= since)
        .all()
    )
    answer_dates = (
        session.query(Answer.created_at)
        .join(Question, Answer.question_id == Question.id)
        .join(Conversation, Question.conversation_id == Conversation.id)
        .filter(Conversation.user_id == user_id, Answer.created_at >= since)
        .all()
    )
    return {_local_date(stamp) for (stamp,) in (*message_dates, *question_dates, *answer_dates)}


def streak_from_dates(active: set[date]) -> int:
    # 今天还没开始学不算断签，从昨天往前数。
    today = datetime.now().astimezone().date()
    cursor = today if today in active else today - timedelta(days=1)
    streak = 0
    while cursor in active:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


def longest_streak(active: set[date]) -> int:
    best = current = 0
    previous: date | None = None
    for day in sorted(active):
        if previous is not None and (day - previous).days == 1:
            current += 1
        else:
            current = 1
        best = max(best, current)
        previous = day
    return best


def activity_counts(session: Session, user_id: int, days: int = 371) -> dict[date, int]:
    since = datetime.now(UTC) - timedelta(days=days)
    counts: dict[date, int] = defaultdict(int)
    messages = (
        session.query(Message.created_at)
        .join(Conversation, Message.conversation_id == Conversation.id)
        .filter(
            Conversation.user_id == user_id,
            Message.role == "user",
            Message.created_at >= since,
        )
        .all()
    )
    questions = (
        session.query(Question.created_at)
        .join(Conversation, Question.conversation_id == Conversation.id)
        .filter(Conversation.user_id == user_id, Question.created_at >= since)
        .all()
    )
    answers = (
        session.query(Answer.created_at)
        .join(Question, Answer.question_id == Question.id)
        .join(Conversation, Question.conversation_id == Conversation.id)
        .filter(Conversation.user_id == user_id, Answer.created_at >= since)
        .all()
    )
    for (stamp,) in (*messages, *questions, *answers):
        counts[_local_date(stamp)] += 1
    return dict(counts)


def total_counts(session: Session, user_id: int) -> dict:
    questions = (
        session.query(func.count(Question.id))
        .join(Conversation, Question.conversation_id == Conversation.id)
        .filter(Conversation.user_id == user_id)
        .scalar()
        or 0
    )
    answers = (
        session.query(func.count(Answer.id))
        .join(Question, Answer.question_id == Question.id)
        .join(Conversation, Question.conversation_id == Conversation.id)
        .filter(Conversation.user_id == user_id)
        .scalar()
        or 0
    )
    return {"questions": questions, "answers": answers}


def week_usage(session: Session, user_id: int) -> dict:
    today = datetime.now().astimezone().date()
    monday = today - timedelta(days=today.weekday())
    week_start = datetime.combine(monday, datetime.min.time()).astimezone(UTC)

    questions = (
        session.query(func.count(Question.id))
        .join(Conversation, Question.conversation_id == Conversation.id)
        .filter(Conversation.user_id == user_id, Question.created_at >= week_start)
        .scalar()
        or 0
    )
    answers = (
        session.query(func.count(Answer.id))
        .join(Question, Answer.question_id == Question.id)
        .join(Conversation, Question.conversation_id == Conversation.id)
        .filter(Conversation.user_id == user_id, Answer.created_at >= week_start)
        .scalar()
        or 0
    )
    conversations = (
        session.query(func.count(Conversation.id))
        .filter(Conversation.user_id == user_id, Conversation.created_at >= week_start)
        .scalar()
        or 0
    )

    since = datetime.now(UTC) - timedelta(days=120)
    active = _activity_dates(session, user_id, since)
    return {
        "streak_days": streak_from_dates(active),
        "questions": questions,
        "answers": answers,
        "conversations": conversations,
    }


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
