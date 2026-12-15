from collections import defaultdict
from pathlib import Path
from time import monotonic
from uuid import uuid4

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Response, UploadFile
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import get_current_user
from app.models import Chapter, Chunk, JobType, JobTypeTechStack, Material, TechStack, User
from app.schemas import (
    BlockOut,
    ChapterOut,
    ChaptersUpdate,
    JobTypeOut,
    MaterialOut,
    MaterialStatusUpdate,
    MaterialUrlCreate,
)
from app.services.ingest import parse_material
from app.services.parser import check_url_allowed
from app.services.vectorstore import get_vector_store
from app.tasks import run_ingest

router = APIRouter(prefix="/api", tags=["materials"])

ALLOWED_SUFFIXES = {".pdf", ".md", ".markdown", ".txt"}
MAX_UPLOAD_BYTES = 20 * 1024 * 1024
MATERIAL_TRANSITIONS = {"ready": "invalid", "invalid": "ready"}

# 单进程部署，内存计数足够；多进程部署要换成共享存储。
_url_fetches: dict[int, list[float]] = defaultdict(list)


def _ensure_fetch_rate(user_id: int) -> None:
    now = monotonic()
    recent = [stamp for stamp in _url_fetches[user_id] if now - stamp < 60]
    if len(recent) >= settings.url_fetch_per_minute:
        raise HTTPException(
            status_code=429,
            detail=f"抓取太频繁，每分钟最多 {settings.url_fetch_per_minute} 个链接",
        )
    _url_fetches[user_id] = [*recent, now]


def _owned_material(session: Session, user: User, material_id: int) -> Material:
    material = session.get(Material, material_id)
    if material is None or material.user_id != user.id:
        raise HTTPException(status_code=404, detail="资料不存在")
    return material


def _owned_stack(session: Session, user: User, stack_id: int) -> TechStack:
    stack = session.get(TechStack, stack_id)
    if stack is None or stack.user_id != user.id:
        raise HTTPException(status_code=404, detail="技术栈不存在")
    return stack


def _used_bytes(session: Session, user_id: int) -> int:
    total = 0
    materials = (
        session.query(Material)
        .filter(Material.user_id == user_id, Material.file_path.is_not(None))
        .all()
    )
    for material in materials:
        path = Path(material.file_path)
        if path.exists():
            total += path.stat().st_size
    return total


@router.post(
    "/tech-stacks/{stack_id}/materials/file", response_model=MaterialOut, status_code=201
)
async def upload_file(
    stack_id: int,
    background: BackgroundTasks,
    file: UploadFile = File(),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> Material:
    stack = _owned_stack(session, user, stack_id)
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in ALLOWED_SUFFIXES:
        raise HTTPException(status_code=400, detail=f"不支持的文件类型：{suffix or '未知'}")
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="文件超过 20MB")
    if _used_bytes(session, user.id) + len(content) > settings.max_material_bytes_per_user:
        raise HTTPException(status_code=413, detail="资料总量已达 500MB 上限")

    target_dir = settings.data_dir / "uploads" / str(user.id)
    target_dir.mkdir(parents=True, exist_ok=True)
    target = target_dir / f"{uuid4().hex}{suffix}"
    target.write_bytes(content)

    material = Material(
        user_id=user.id,
        tech_stack_id=stack.id,
        source_type="file",
        title=Path(file.filename or target.name).stem,
        file_path=str(target),
    )
    session.add(material)
    session.commit()
    background.add_task(run_ingest, material.id, "propose")
    return material


@router.post("/tech-stacks/{stack_id}/materials/url", response_model=MaterialOut, status_code=201)
def add_url(
    stack_id: int,
    payload: MaterialUrlCreate,
    background: BackgroundTasks,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> Material:
    stack = _owned_stack(session, user, stack_id)
    _ensure_fetch_rate(user.id)
    allowed, reason = check_url_allowed(payload.url)
    if not allowed:
        raise HTTPException(status_code=400, detail=f"链接不可用：{reason}")
    material = Material(
        user_id=user.id,
        tech_stack_id=stack.id,
        source_type="url",
        title=payload.title or payload.url,
        url=payload.url,
    )
    session.add(material)
    session.commit()
    background.add_task(run_ingest, material.id, "propose")
    return material


@router.get("/tech-stacks/{stack_id}/job-types", response_model=list[JobTypeOut])
def list_stack_job_types(
    stack_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> list[JobType]:
    stack = _owned_stack(session, user, stack_id)
    return (
        session.query(JobType)
        .join(JobTypeTechStack, JobTypeTechStack.job_type_id == JobType.id)
        .filter(JobTypeTechStack.tech_stack_id == stack.id, JobType.user_id == user.id)
        .order_by(JobType.id)
        .all()
    )


@router.get("/tech-stacks/{stack_id}/materials", response_model=list[MaterialOut])
def list_materials(
    stack_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> list[Material]:
    stack = _owned_stack(session, user, stack_id)
    return (
        session.query(Material)
        .filter(Material.tech_stack_id == stack.id)
        .order_by(Material.id.desc())
        .all()
    )


@router.get("/materials/{material_id}", response_model=MaterialOut)
def get_material(
    material_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> Material:
    return _owned_material(session, user, material_id)


@router.get("/materials/{material_id}/chapters", response_model=list[ChapterOut])
def list_chapters(
    material_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> list[Chapter]:
    material = _owned_material(session, user, material_id)
    return (
        session.query(Chapter)
        .filter(Chapter.material_id == material.id)
        .order_by(Chapter.order_index)
        .all()
    )


@router.get("/materials/{material_id}/blocks", response_model=list[BlockOut])
def list_blocks(
    material_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> list[BlockOut]:
    material = _owned_material(session, user, material_id)
    try:
        document = parse_material(material)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"解析失败：{exc}") from exc
    return [
        BlockOut(
            index=index,
            text=block.text,
            page=block.page,
            heading_path=list(block.heading_path),
        )
        for index, block in enumerate(document.blocks)
    ]


@router.put("/materials/{material_id}/chapters", response_model=list[ChapterOut])
def update_chapters(
    material_id: int,
    payload: ChaptersUpdate,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> list[Chapter]:
    material = _owned_material(session, user, material_id)
    for edit in payload.chapters:
        if edit.block_end <= edit.block_start:
            raise HTTPException(status_code=400, detail=f"章节「{edit.title}」的范围无效")
    session.query(Chapter).filter(Chapter.material_id == material.id).delete()
    chapters = [
        Chapter(
            tech_stack_id=material.tech_stack_id,
            material_id=material.id,
            title=edit.title,
            order_index=order,
            block_start=edit.block_start,
            block_end=edit.block_end,
        )
        for order, edit in enumerate(payload.chapters)
    ]
    session.add_all(chapters)
    session.commit()
    return chapters


@router.patch("/materials/{material_id}", response_model=MaterialOut)
def set_material_status(
    material_id: int,
    payload: MaterialStatusUpdate,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> Material:
    material = _owned_material(session, user, material_id)
    if MATERIAL_TRANSITIONS.get(material.status) != payload.status:
        raise HTTPException(
            status_code=409,
            detail=f"当前状态不可改为「{payload.status}」：{material.status}",
        )
    material.status = payload.status
    session.commit()
    return material


@router.delete("/materials/{material_id}", status_code=204)
def delete_material(
    material_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> Response:
    material = _owned_material(session, user, material_id)
    chunk_ids = [
        chunk.chroma_id for chunk in session.query(Chunk).filter(Chunk.material_id == material.id)
    ]
    get_vector_store().delete(material.user_id, chunk_ids)
    session.query(Chunk).filter(Chunk.material_id == material.id).delete()
    session.query(Chapter).filter(Chapter.material_id == material.id).delete()
    if material.file_path:
        Path(material.file_path).unlink(missing_ok=True)
    session.delete(material)
    session.commit()
    return Response(status_code=204)


@router.post("/materials/{material_id}/index", response_model=MaterialOut)
def start_index(
    material_id: int,
    background: BackgroundTasks,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> Material:
    material = _owned_material(session, user, material_id)
    if material.status not in ("awaiting_confirm", "ready", "failed"):
        raise HTTPException(status_code=409, detail=f"当前状态不可建立索引：{material.status}")
    analysis = material.analysis or {}
    if analysis.get("block_count") == 0:
        raise HTTPException(status_code=409, detail="这份资料没有解析出正文，无法建立索引")
    material.status = "indexing"
    session.commit()
    background.add_task(run_ingest, material.id, "index")
    return material
