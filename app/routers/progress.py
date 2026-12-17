from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.db import SessionLocal, get_db
from app.deps import get_current_user
from app.models import Chapter, Chunk, Evaluation, Question, TechStack, User
from app.routers.conversations import _sse
from app.schemas import (
    ChapterProgressOut,
    ChapterStatusUpdate,
    EvaluationOut,
    StackProgressOut,
)
from app.services import evaluation as evaluation_service
from app.services.progress import (
    confirmed_chapters,
    first_answers,
    mastery_threshold,
    stack_progress,
)

router = APIRouter(prefix="/api", tags=["progress"])


def _owned_stack(session: Session, user: User, stack_id: int) -> TechStack:
    stack = session.get(TechStack, stack_id)
    if stack is None or stack.user_id != user.id:
        raise HTTPException(status_code=404, detail="技术栈不存在")
    return stack


def _owned_chapter(session: Session, user: User, chapter_id: int) -> Chapter:
    chapter = session.get(Chapter, chapter_id)
    if chapter is None:
        raise HTTPException(status_code=404, detail="章节不存在")
    _owned_stack(session, user, chapter.tech_stack_id)
    return chapter


def _chapter_progress(session: Session, chapter: Chapter) -> ChapterProgressOut:
    chunk_count = session.query(Chunk).filter(Chunk.chapter_id == chapter.id).count()
    answers = first_answers(session, [chapter.id])
    return ChapterProgressOut(
        id=chapter.id,
        title=chapter.title,
        order_index=chapter.order_index,
        status=chapter.status,
        answered=len(answers),
        correct=sum(1 for answer in answers if answer.verdict == "基本正确"),
        threshold=mastery_threshold(chunk_count),
    )


@router.get("/tech-stacks/{stack_id}/progress", response_model=StackProgressOut)
def get_progress(
    stack_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> StackProgressOut:
    _owned_stack(session, user, stack_id)
    chapters = confirmed_chapters(session, stack_id)
    return StackProgressOut(
        **stack_progress(session, stack_id),
        chapters=[_chapter_progress(session, chapter) for chapter in chapters],
    )


@router.patch("/chapters/{chapter_id}", response_model=ChapterProgressOut)
def mark_chapter(
    chapter_id: int,
    payload: ChapterStatusUpdate,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> ChapterProgressOut:
    chapter = _owned_chapter(session, user, chapter_id)
    chapter.status = payload.status
    chapter.marked_by_user = payload.status != "未学"
    session.commit()
    return _chapter_progress(session, chapter)


@router.post("/tech-stacks/{stack_id}/evaluations")
def create_evaluation(
    stack_id: int,
    chapter_id: int | None = Query(default=None),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> StreamingResponse:
    _owned_stack(session, user, stack_id)
    if chapter_id is not None:
        chapter = session.get(Chapter, chapter_id)
        if chapter is None or chapter.tech_stack_id != stack_id:
            raise HTTPException(status_code=404, detail="章节不存在")
    user_id = user.id

    def source():
        with SessionLocal() as stream_session:
            yield from evaluation_service.evaluate_events(
                stream_session, user_id, stack_id, chapter_id
            )

    return _sse(source)


@router.get("/tech-stacks/{stack_id}/evaluations", response_model=list[EvaluationOut])
def list_evaluations(
    stack_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> list[Evaluation]:
    _owned_stack(session, user, stack_id)
    return (
        session.query(Evaluation)
        .filter(Evaluation.tech_stack_id == stack_id, Evaluation.user_id == user.id)
        .order_by(Evaluation.id.desc())
        .all()
    )


@router.get("/evaluations/{evaluation_id}", response_model=EvaluationOut)
def get_evaluation(
    evaluation_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> Evaluation:
    evaluation = session.get(Evaluation, evaluation_id)
    if evaluation is None or evaluation.user_id != user.id:
        raise HTTPException(status_code=404, detail="评估记录不存在")
    return evaluation


@router.delete("/evaluations/{evaluation_id}", status_code=204)
def delete_evaluation(
    evaluation_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> Response:
    evaluation = session.get(Evaluation, evaluation_id)
    if evaluation is None or evaluation.user_id != user.id:
        raise HTTPException(status_code=404, detail="评估记录不存在")
    session.delete(evaluation)
    session.commit()
    return Response(status_code=204)
