from fastapi import APIRouter, Depends, File, Response, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user
from app.models import User
from app.schemas import ProfileUpdate
from app.services.avatars import (
    avatar_response,
    avatar_version,
    remove_avatar_files,
    save_avatar,
)
from app.services.usage import activity_counts, streak_from_dates, total_counts

router = APIRouter(prefix="/api/profile", tags=["profile"])

AVATAR_PATH = "/api/profile/avatar"


def _profile_payload(session: Session, user: User) -> dict:
    counts = activity_counts(session, user.id)
    totals = total_counts(session, user.id)
    return {
        "id": user.id,
        "login": user.login,
        "bio": user.bio,
        "avatar": user.avatar,
        "avatar_version": avatar_version(user.id) if user.avatar else 0,
        "joined_at": user.created_at.isoformat(),
        "stats": {
            "streak_days": streak_from_dates(set(counts)),
            "active_days": len(counts),
            "contributions": sum(counts.values()),
            **totals,
        },
        "activity": [
            {"date": day.isoformat(), "count": count}
            for day, count in sorted(counts.items())
        ],
    }


@router.get("")
def get_profile(
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> dict:
    return _profile_payload(session, user)


@router.patch("")
def update_profile(
    payload: ProfileUpdate,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> dict:
    user.bio = payload.bio.strip()
    session.commit()
    return _profile_payload(session, user)


@router.post("/avatar")
async def upload_avatar(
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> dict:
    await save_avatar(file, user.id)
    user.avatar = AVATAR_PATH
    session.commit()
    return {"avatar": user.avatar, "avatar_version": avatar_version(user.id)}


@router.delete("/avatar", status_code=204)
def clear_avatar(
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> Response:
    remove_avatar_files(user.id)
    user.avatar = None
    session.commit()
    return Response(status_code=204)


@router.get("/avatar")
def get_avatar(user: User = Depends(get_current_user)) -> FileResponse:
    return avatar_response(user.id)
