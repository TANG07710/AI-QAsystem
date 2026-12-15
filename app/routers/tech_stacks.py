from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import get_current_user
from app.models import TechStack, User
from app.schemas import SearchHit, TechStackCreate, TechStackOut
from app.services.embedder import get_embedder
from app.services.retriever import Retriever
from app.services.vectorstore import get_vector_store

router = APIRouter(prefix="/api/tech-stacks", tags=["tech-stacks"])

ICON_SUFFIXES = {
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}
MAX_ICON_BYTES = 200 * 1024


def _icon_files(stack_id: int) -> list[Path]:
    folder = settings.data_dir / "icons"
    return [path for suffix in ICON_SUFFIXES if (path := folder / f"{stack_id}{suffix}").exists()]


def _remove_icon_files(stack_id: int) -> None:
    for path in _icon_files(stack_id):
        path.unlink(missing_ok=True)


def _owned_stack(session: Session, user: User, stack_id: int) -> TechStack:
    stack = session.get(TechStack, stack_id)
    if stack is None or stack.user_id != user.id:
        raise HTTPException(status_code=404, detail="技术栈不存在")
    return stack


@router.post("", response_model=TechStackOut, status_code=201)
def create_stack(
    payload: TechStackCreate,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> TechStack:
    duplicate = (
        session.query(TechStack)
        .filter(TechStack.user_id == user.id, TechStack.name == payload.name)
        .one_or_none()
    )
    if duplicate is not None:
        raise HTTPException(status_code=409, detail="技术栈已存在")
    owned = session.query(func.count(TechStack.id)).filter(TechStack.user_id == user.id).scalar() or 0
    if owned >= settings.max_stacks_per_user:
        raise HTTPException(
            status_code=409, detail=f"技术栈数量已达上限 {settings.max_stacks_per_user} 个"
        )
    stack = TechStack(user_id=user.id, name=payload.name, icon=payload.icon)
    session.add(stack)
    session.commit()
    return stack


@router.get("", response_model=list[TechStackOut])
def list_stacks(
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> list[TechStack]:
    return session.query(TechStack).filter(TechStack.user_id == user.id).all()


@router.post("/{stack_id}/icon", response_model=TechStackOut)
async def upload_icon(
    stack_id: int,
    file: UploadFile = File(),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> TechStack:
    stack = _owned_stack(session, user, stack_id)
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in ICON_SUFFIXES:
        raise HTTPException(status_code=400, detail="图标只支持 SVG / PNG / JPG / WebP")
    content = await file.read(MAX_ICON_BYTES + 1)
    if len(content) > MAX_ICON_BYTES:
        raise HTTPException(status_code=413, detail="图标不能超过 200KB")
    if suffix == ".svg" and b"<svg" not in content[:4096].lower():
        raise HTTPException(status_code=400, detail="不是有效的 SVG 文件")
    folder = settings.data_dir / "icons"
    folder.mkdir(parents=True, exist_ok=True)
    _remove_icon_files(stack.id)
    (folder / f"{stack.id}{suffix}").write_bytes(content)
    stack.icon = f"/api/tech-stacks/{stack.id}/icon"
    session.commit()
    return stack


@router.delete("/{stack_id}/icon", response_model=TechStackOut)
def clear_icon(
    stack_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> TechStack:
    stack = _owned_stack(session, user, stack_id)
    _remove_icon_files(stack.id)
    stack.icon = None
    session.commit()
    return stack


@router.get("/{stack_id}/icon")
def get_icon(
    stack_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> FileResponse:
    stack = _owned_stack(session, user, stack_id)
    files = _icon_files(stack.id) if stack.icon else []
    if not files:
        raise HTTPException(status_code=404, detail="没有自定义图标")
    suffix = files[0].suffix
    return FileResponse(
        files[0], media_type=ICON_SUFFIXES[suffix], headers={"Cache-Control": "private, max-age=0"}
    )


@router.get("/{stack_id}/search", response_model=list[SearchHit])
def search_stack(
    stack_id: int,
    q: str = Query(min_length=1),
    chapter_ids: list[int] | None = Query(default=None),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> list[SearchHit]:
    _owned_stack(session, user, stack_id)
    retriever = Retriever(get_embedder(), get_vector_store())
    hits = retriever.search(user.id, str(stack_id), q, chapter_ids=chapter_ids)
    return [
        SearchHit(
            chunk_id=hit.chunk_id,
            chapter_id=hit.chapter_id,
            text=hit.text,
            heading_path=hit.heading_path,
            page=hit.page,
            score=hit.score,
        )
        for hit in hits
    ]
