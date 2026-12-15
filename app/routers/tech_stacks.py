from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import get_current_user
from app.models import TechStack, User
from app.schemas import SearchHit, TechStackCreate, TechStackOut
from app.services.embedder import get_embedder
from app.services.icons import icon_response, remove_icon_files, save_icon
from app.services.retriever import Retriever
from app.services.vectorstore import get_vector_store

router = APIRouter(prefix="/api/tech-stacks", tags=["tech-stacks"])


def _icon_key(stack_id: int) -> str:
    return str(stack_id)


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
    await save_icon(file, _icon_key(stack.id))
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
    remove_icon_files(_icon_key(stack.id))
    stack.icon = None
    session.commit()
    return stack


@router.get("/{stack_id}/icon")
def get_icon(
    stack_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
):
    stack = _owned_stack(session, user, stack_id)
    return icon_response(_icon_key(stack.id), stack.icon)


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
