from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import Answer, Chapter, Chunk, Material, Question

STATUS_UNSTARTED = "未学"
STATUS_LEARNING = "学习中"
STATUS_MASTERED = "已掌握"
STATUS_SKIPPED = "跳过"
CLOSED_STATUSES = {STATUS_MASTERED, STATUS_SKIPPED}


def confirmed_chapters(session: Session, tech_stack_id: int) -> list[Chapter]:
    """只统计已建索引的资料的章节；未确认的草稿章节不该计入进度与评估的分母。"""
    return (
        session.query(Chapter)
        .join(Material, Chapter.material_id == Material.id)
        .filter(Chapter.tech_stack_id == tech_stack_id, Material.status == "ready")
        .order_by(Chapter.order_index)
        .all()
    )


def mastery_threshold(chunk_count: int) -> int:
    if chunk_count <= 2:
        return 2
    if chunk_count <= 6:
        return 3
    return 4


def first_answers(session: Session, chapter_ids: list[int]) -> list[Answer]:
    """每道题只取首次已评阅的作答，重答与跳过的题目不计入掌握度。"""
    questions = (
        session.query(Question)
        .filter(Question.chapter_id.in_(chapter_ids), Question.skipped.is_(False))
        .order_by(Question.id)
        .all()
    )
    answers = []
    for question in questions:
        answer = (
            session.query(Answer)
            .filter(Answer.question_id == question.id, Answer.verdict.is_not(None))
            .order_by(Answer.id)
            .first()
        )
        if answer is not None:
            answers.append(answer)
    return answers


def refresh_chapter_status(session: Session, chapter: Chapter) -> Chapter:
    if chapter.marked_by_user:
        return chapter
    chunk_count = (
        session.query(func.count(Chunk.id)).filter(Chunk.chapter_id == chapter.id).scalar() or 0
    )
    threshold = mastery_threshold(chunk_count)
    answers = first_answers(session, [chapter.id])
    correct = sum(1 for answer in answers if answer.verdict == "基本正确")
    if not answers:
        chapter.status = STATUS_UNSTARTED
    elif correct >= threshold:
        chapter.status = STATUS_MASTERED
    else:
        chapter.status = STATUS_LEARNING
    return chapter


def open_chapter_ids(session: Session, chapter_ids: list[int] | None) -> list[int]:
    if not chapter_ids:
        return []
    # 标记失效的资料要同时退出出题与答疑，否则进行中的对话还会引用过期内容。
    chapters = (
        session.query(Chapter)
        .join(Material, Chapter.material_id == Material.id)
        .filter(Chapter.id.in_(chapter_ids), Material.status == "ready")
        .all()
    )
    return [chapter.id for chapter in chapters if chapter.status not in CLOSED_STATUSES]


def stack_progress(session: Session, tech_stack_id: int) -> dict:
    chapters = confirmed_chapters(session, tech_stack_id)
    counts = {STATUS_UNSTARTED: 0, STATUS_LEARNING: 0, STATUS_MASTERED: 0, STATUS_SKIPPED: 0}
    for chapter in chapters:
        counts[chapter.status] = counts.get(chapter.status, 0) + 1
    total = len(chapters)
    return {
        "total_chapters": total,
        "mastered": counts[STATUS_MASTERED],
        "learning": counts[STATUS_LEARNING],
        "unstarted": counts[STATUS_UNSTARTED],
        "skipped": counts[STATUS_SKIPPED],
        "progress": round(counts[STATUS_MASTERED] / total, 4) if total else 0.0,
    }
