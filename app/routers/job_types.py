from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import get_current_user
from app.models import Chapter, JobType, JobTypeTechStack, Material, TechStack, User
from app.schemas import (
    JobTypeCard,
    JobTypeCreate,
    JobTypeDetail,
    JobTypeOut,
    JobTypeTemplate,
    TechStackCreate,
    TechStackOut,
)
from app.services.icons import icon_response, remove_icon_files, save_icon
from app.services.naming import clean_stack_name
from app.templates import JOB_TYPE_TEMPLATES, find_template

router = APIRouter(prefix="/api", tags=["job-types"])


def _owned_job_type(session: Session, user: User, job_type_id: int) -> JobType:
    job_type = session.get(JobType, job_type_id)
    if job_type is None or job_type.user_id != user.id:
        raise HTTPException(status_code=404, detail="工种不存在")
    return job_type


def _stack_ids(session: Session, job_type_id: int) -> list[int]:
    return [
        row.tech_stack_id
        for row in session.query(JobTypeTechStack).filter(
            JobTypeTechStack.job_type_id == job_type_id
        )
    ]


def _card(session: Session, job_type: JobType) -> JobTypeCard:
    stack_ids = _stack_ids(session, job_type.id)
    total = mastered = 0
    has_material = False
    if stack_ids:
        total = (
            session.query(func.count(Chapter.id))
            .filter(Chapter.tech_stack_id.in_(stack_ids))
            .scalar()
            or 0
        )
        mastered = (
            session.query(func.count(Chapter.id))
            .filter(Chapter.tech_stack_id.in_(stack_ids), Chapter.status == "已掌握")
            .scalar()
            or 0
        )
        has_material = (
            session.query(Material.id).filter(Material.tech_stack_id.in_(stack_ids)).first()
            is not None
        )
    return JobTypeCard(
        id=job_type.id,
        name=job_type.name,
        description=job_type.description,
        icon=job_type.icon,
        stack_count=len(stack_ids),
        total_chapters=total,
        mastered_chapters=mastered,
        progress=round(mastered / total, 4) if total else 0.0,
        has_material=has_material,
    )


@router.get("/job-type-templates", response_model=list[JobTypeTemplate])
def list_templates(
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> list[JobTypeTemplate]:
    added = {job_type.name for job_type in session.query(JobType).filter(JobType.user_id == user.id)}
    return [
        JobTypeTemplate(key=item["key"], name=item["name"], groups=item["groups"], added=item["name"] in added)
        for item in JOB_TYPE_TEMPLATES
    ]


@router.get("/job-types", response_model=list[JobTypeCard])
def list_job_types(
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> list[JobTypeCard]:
    job_types = (
        session.query(JobType)
        .filter(JobType.user_id == user.id)
        .order_by(JobType.order_index, JobType.id)
        .all()
    )
    return [_card(session, job_type) for job_type in job_types]


@router.post("/job-types", response_model=JobTypeOut, status_code=201)
def create_job_type(
    payload: JobTypeCreate,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> JobType:
    template = find_template(payload.template_key) if payload.template_key else None
    if payload.template_key and template is None:
        raise HTTPException(status_code=400, detail="预置模板不存在")
    name = template["name"] if template else (payload.name or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="工种名称不能为空")
    duplicate = (
        session.query(JobType)
        .filter(JobType.user_id == user.id, JobType.name == name)
        .one_or_none()
    )
    if duplicate is not None:
        raise HTTPException(status_code=409, detail="工种已在工作栏中")
    order_index = session.query(func.count(JobType.id)).filter(JobType.user_id == user.id).scalar() or 0
    job_type = JobType(
        user_id=user.id,
        name=name,
        description=payload.description,
        template_key=payload.template_key,
        icon=f"/icons/jobs/{template['key']}.svg" if template else None,
        order_index=order_index,
    )
    session.add(job_type)
    session.commit()
    return job_type


@router.get("/job-types/{job_type_id}", response_model=JobTypeDetail)
def get_job_type(
    job_type_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> JobTypeDetail:
    job_type = _owned_job_type(session, user, job_type_id)
    stack_ids = _stack_ids(session, job_type.id)
    stacks = (
        session.query(TechStack).filter(TechStack.id.in_(stack_ids)).order_by(TechStack.name).all()
        if stack_ids
        else []
    )
    template = find_template(job_type.template_key) if job_type.template_key else None
    return JobTypeDetail(
        job_type=JobTypeOut.model_validate(job_type),
        stacks=[TechStackOut.model_validate(stack) for stack in stacks],
        template_groups=template["groups"] if template else [],
    )


@router.delete("/job-types/{job_type_id}", status_code=204)
def remove_job_type(
    job_type_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> Response:
    job_type = _owned_job_type(session, user, job_type_id)
    session.query(JobTypeTechStack).filter(JobTypeTechStack.job_type_id == job_type.id).delete()
    remove_icon_files(_icon_key(job_type.id))
    session.delete(job_type)
    session.commit()
    return Response(status_code=204)


def _icon_key(job_type_id: int) -> str:
    return f"job-{job_type_id}"


def _template_icon(key: str | None) -> str | None:
    return f"/icons/jobs/{key}.svg" if key else None


@router.post("/job-types/{job_type_id}/icon", response_model=JobTypeOut)
async def upload_job_icon(
    job_type_id: int,
    file: UploadFile = File(),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> JobType:
    job_type = _owned_job_type(session, user, job_type_id)
    await save_icon(file, _icon_key(job_type.id))
    job_type.icon = f"/api/job-types/{job_type.id}/icon"
    session.commit()
    return job_type


@router.delete("/job-types/{job_type_id}/icon", response_model=JobTypeOut)
def clear_job_icon(
    job_type_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> JobType:
    job_type = _owned_job_type(session, user, job_type_id)
    remove_icon_files(_icon_key(job_type.id))
    job_type.icon = _template_icon(job_type.template_key)
    session.commit()
    return job_type


@router.get("/job-types/{job_type_id}/icon")
def get_job_icon(
    job_type_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
):
    job_type = _owned_job_type(session, user, job_type_id)
    return icon_response(_icon_key(job_type.id), job_type.icon)


@router.post("/job-types/{job_type_id}/tech-stacks", response_model=TechStackOut, status_code=201)
def add_tech_stack(
    job_type_id: int,
    payload: TechStackCreate,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> TechStack:
    job_type = _owned_job_type(session, user, job_type_id)
    name = clean_stack_name(payload.name)
    stack = (
        session.query(TechStack)
        .filter(TechStack.user_id == user.id, TechStack.name == name)
        .one_or_none()
    )
    if stack is None:
        owned = (
            session.query(func.count(TechStack.id)).filter(TechStack.user_id == user.id).scalar()
            or 0
        )
        if owned >= settings.max_stacks_per_user:
            raise HTTPException(
                status_code=409, detail=f"技术栈数量已达上限 {settings.max_stacks_per_user} 个"
            )
        stack = TechStack(user_id=user.id, name=name, icon=payload.icon)
        session.add(stack)
        session.flush()
    linked = (
        session.query(JobTypeTechStack)
        .filter(
            JobTypeTechStack.job_type_id == job_type.id,
            JobTypeTechStack.tech_stack_id == stack.id,
        )
        .one_or_none()
    )
    if linked is None:
        session.add(JobTypeTechStack(job_type_id=job_type.id, tech_stack_id=stack.id))
    session.commit()
    return stack


@router.delete("/job-types/{job_type_id}/tech-stacks/{stack_id}", status_code=204)
def remove_tech_stack(
    job_type_id: int,
    stack_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> Response:
    job_type = _owned_job_type(session, user, job_type_id)
    session.query(JobTypeTechStack).filter(
        JobTypeTechStack.job_type_id == job_type.id,
        JobTypeTechStack.tech_stack_id == stack_id,
    ).delete()
    session.commit()
    return Response(status_code=204)
