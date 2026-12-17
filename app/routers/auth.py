import logging
import secrets
from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode

import httpx
import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import allowed_logins, settings
from app.db import get_db
from app.deps import get_current_user
from app.models import User, Whitelist
from app.services.avatars import (
    AVATAR_PATH,
    MAX_AVATAR_BYTES,
    avatar_version,
    save_avatar_bytes,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/auth", tags=["auth"])

COOKIE_NAME = "yaya_session"
COOKIE_MAX_AGE = 7 * 24 * 3600
AUTHORIZE_URL = "https://github.com/login/oauth/authorize"
TOKEN_URL = "https://github.com/login/oauth/access_token"
USER_URL = "https://api.github.com/user"

AVATAR_CONTENT_SUFFIXES = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
}


def _clean_name(raw: object, login_name: str) -> str:
    name = raw.strip() if isinstance(raw, str) else ""
    return (name or login_name)[:64]


def issue_token(user: User) -> str:
    payload = {
        "sub": str(user.id),
        "login": user.login,
        "exp": datetime.now(UTC) + timedelta(seconds=COOKIE_MAX_AGE),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def set_session_cookie(response: Response, user: User) -> None:
    response.set_cookie(
        COOKIE_NAME,
        issue_token(user),
        max_age=COOKIE_MAX_AGE,
        httponly=True,
        samesite="lax",
    )


def _import_github_avatar(session: Session, user: User, url: object) -> None:
    if not isinstance(url, str) or not url:
        return
    try:
        with httpx.Client(
            timeout=15,
            trust_env=False,
            proxy=settings.outbound_proxy or None,
            follow_redirects=True,
        ) as client:
            response = client.get(url)
            response.raise_for_status()
        content_type = response.headers.get("content-type", "").split(";")[0].strip()
        suffix = AVATAR_CONTENT_SUFFIXES.get(content_type)
        if suffix is None or len(response.content) > MAX_AVATAR_BYTES:
            return
        save_avatar_bytes(response.content, suffix, user.id)
        user.avatar = AVATAR_PATH
        session.commit()
    except (httpx.HTTPError, OSError):
        # 头像只是锦上添花，下载失败不能挡住登录。
        logger.warning("GitHub 头像导入失败 user=%s", user.id, exc_info=True)


def _upsert_user(session: Session, profile: dict) -> User:
    github_id = profile["id"]
    login_name = profile["login"]
    user = session.query(User).filter(User.github_id == github_id).one_or_none()
    if user is None:
        user = User(
            github_id=github_id,
            login=login_name,
            name=_clean_name(profile.get("name"), login_name),
        )
        session.add(user)
        session.commit()
        # 只在首次登录时导入，之后以用户在本地的修改为准。
        _import_github_avatar(session, user, profile.get("avatar_url"))
    else:
        user.login = login_name
        session.commit()
    return user


def _dev_user(session: Session, login_name: str) -> User:
    # 本地用户没有 github_id，只能按登录名找，否则会另建一个空账号。
    user = session.query(User).filter(User.login == login_name).one_or_none()
    if user is None:
        user = User(github_id=0, login=login_name)
        session.add(user)
        session.commit()
    return user


def _is_allowed(session: Session, login: str) -> bool:
    configured = allowed_logins()
    if configured:
        return login.casefold() in {item.casefold() for item in configured}
    exists = (
        session.query(Whitelist)
        .filter(func.lower(Whitelist.github_login) == login.casefold())
        .one_or_none()
    )
    return exists is not None


def _frontend_url(request: Request) -> str:
    # 回调直达后端 8000，登录后要送回 Vite 的 5173；按回调进来的主机名拼，局域网登录也能回对地址。
    host = request.url.hostname or "localhost"
    return f"{request.url.scheme}://{host}:5173"


@router.get("/login")
def login(session: Session = Depends(get_db)) -> RedirectResponse:
    if not settings.github_client_id:
        # 本地没配 OAuth，前端遇 401 就会跳到这里，不放行就只能看到 500。
        if settings.dev_login:
            response = RedirectResponse("/")
            set_session_cookie(response, _dev_user(session, "dev"))
            return response
        raise HTTPException(status_code=500, detail="未配置 GitHub OAuth 应用")
    query = urlencode(
        {
            "client_id": settings.github_client_id,
            "redirect_uri": settings.github_redirect_uri,
            "scope": "read:user",
            "state": secrets.token_urlsafe(16),
        }
    )
    return RedirectResponse(f"{AUTHORIZE_URL}?{query}")


@router.get("/callback")
def callback(
    code: str,
    request: Request,
    state: str | None = None,
    session: Session = Depends(get_db),
) -> RedirectResponse:
    try:
        with httpx.Client(
            timeout=15, trust_env=False, proxy=settings.outbound_proxy or None
        ) as client:
            token_response = client.post(
                TOKEN_URL,
                headers={"Accept": "application/json"},
                data={
                    "client_id": settings.github_client_id,
                    "client_secret": settings.github_client_secret,
                    "code": code,
                    "redirect_uri": settings.github_redirect_uri,
                    "state": state,
                },
            )
            token_response.raise_for_status()
            access_token = token_response.json().get("access_token")
            if not access_token:
                raise HTTPException(status_code=400, detail="GitHub 未返回访问令牌")
            profile = client.get(
                USER_URL, headers={"Authorization": f"Bearer {access_token}", "Accept": "application/json"}
            )
            profile.raise_for_status()
            data = profile.json()
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"GitHub 授权失败：{exc}") from exc

    login_name = data["login"]
    if not _is_allowed(session, login_name):
        raise HTTPException(status_code=403, detail=f"{login_name} 不在访问白名单内")
    user = _upsert_user(session, data)
    response = RedirectResponse(_frontend_url(request))
    set_session_cookie(response, user)
    return response


@router.get("/me")
def me(user: User = Depends(get_current_user)) -> dict:
    return {
        "id": user.id,
        "login": user.login,
        "name": user.name,
        "bio": user.bio,
        "avatar": user.avatar,
        "avatar_version": avatar_version(user.id) if user.avatar else 0,
    }


@router.post("/logout")
def logout() -> Response:
    response = Response(status_code=204)
    response.delete_cookie(COOKIE_NAME)
    return response


if settings.dev_login:

    @router.post("/dev-login")
    def dev_login(login_name: str, session: Session = Depends(get_db)) -> Response:
        response = Response(status_code=204)
        set_session_cookie(response, _dev_user(session, login_name))
        return response
