from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user
from app.models import User
from app.schemas import ProfileUpdate
from app.services.avatars import (
    AVATAR_PATH,
    avatar_response,
    avatar_version,
    save_avatar,
)
from app.services.covers import (
    COVER_PATH,
    cover_response,
    cover_version,
    remove_cover_files,
    save_cover,
)
from app.services.achievements import build_achievements
from app.services.usage import (
    activity_counts,
    longest_streak,
    streak_from_dates,
    total_counts,
)

router = APIRouter(prefix="/api/profile", tags=["profile"])


def _profile_payload(session: Session, user: User) -> dict:
    counts = activity_counts(session, user.id)
    totals = total_counts(session, user.id)
    active_dates = set(counts)
    stats = {
        "streak_days": streak_from_dates(active_dates),
        "active_days": len(counts),
        "contributions": sum(counts.values()),
        **totals,
    }
    return {
        "id": user.id,
        "login": user.login,
        "name": user.name,
        "bio": user.bio,
        "avatar": user.avatar,
        "avatar_version": avatar_version(user.id) if user.avatar else 0,
        "cover": user.cover,
        "cover_version": cover_version(user.id) if user.cover else 0,
        "joined_at": user.created_at.isoformat(),
        "stats": stats,
        "achievements": build_achievements(
            session, user.id, stats["answers"], longest_streak(active_dates)
        ),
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
    if payload.name is not None:
        user.name = payload.name.strip()
    if payload.bio is not None:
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


@router.get("/avatar")
def get_avatar(user: User = Depends(get_current_user)) -> FileResponse:
    return avatar_response(user.id)


@router.post("/cover")
async def upload_cover(
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> dict:
    await save_cover(file, user.id)
    user.cover = COVER_PATH
    session.commit()
    return {"cover": user.cover, "cover_version": cover_version(user.id)}


@router.delete("/cover")
def delete_cover(
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> dict:
    remove_cover_files(user.id)
    user.cover = None
    session.commit()
    return {"cover": None, "cover_version": 0}


@router.get("/cover")
def get_cover(user: User = Depends(get_current_user)) -> FileResponse:
    return cover_response(user.id)
