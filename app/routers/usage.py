from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import get_current_user
from app.models import User
from app.services.usage import month_usage, today_usage, week_usage

router = APIRouter(prefix="/api/usage", tags=["usage"])


@router.get("")
def get_usage(
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> dict:
    today = today_usage(session, user.id)
    month = month_usage(session, user.id)
    week = week_usage(session, user.id)
    return {
        "today": {
            **today,
            "question_limit": settings.daily_question_limit,
            "message_limit": settings.daily_message_limit,
        },
        "week": week,
        "month": month,
    }
