from sqlalchemy.orm import Session

from app.models import Answer, Chapter, Chunk, Material, Question

STATUS_UNSTARTED = "未学习"
STATUS_LEARNING = "学习中"
STATUS_MASTERED = "已学习"


def confirmed_chapters(session: Session, tech_stack_id: int) -> list[Chapter]:
    """只统计已建索引的资料的章节；未确认的草稿章节不该计入进度与评估的分母。"""
    return (
        session.query(Chapter)
        .join(Material, Chapter.material_id == Material.id)
        .filter(Chapter.tech_stack_id == tech_stack_id, Material.status == "ready")
        .order_by(Material.id, Chapter.order_index, Chapter.id)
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


def chapter_chunk_map(session: Session, chapter_ids: list[int]) -> dict[int, set[str]]:
    if not chapter_ids:
        return {}
    rows = (
        session.query(Chunk.chapter_id, Chunk.chroma_id)
        .filter(Chunk.chapter_id.in_(chapter_ids))
        .all()
    )
    result: dict[int, set[str]] = {}
    for chapter_id, chroma_id in rows:
        result.setdefault(chapter_id, set()).add(chroma_id)
    return result


def derive_status(shown: set[str], chunk_ids: set[str]) -> str:
    if not chunk_ids:
        return STATUS_UNSTARTED
    covered = shown & chunk_ids
    if not covered:
        return STATUS_UNSTARTED
    if len(covered) >= len(chunk_ids):
        return STATUS_MASTERED
    return STATUS_LEARNING


def chapter_statuses(session: Session, chapters: list[Chapter]) -> dict[int, str]:
    chunk_map = chapter_chunk_map(session, [chapter.id for chapter in chapters])
    return {
        chapter.id: derive_status(
            set(chapter.shown_chunk_ids or []), chunk_map.get(chapter.id, set())
        )
        for chapter in chapters
    }


def record_shown_chunks(session: Session, chunks) -> None:
    """记录本轮交给 AI 的片段，章节按覆盖率自动从 未学习 → 学习中 → 已学习。"""
    by_chapter: dict[int, set[str]] = {}
    for chunk in chunks:
        if chunk.chapter_id is None:
            continue
        by_chapter.setdefault(chunk.chapter_id, set()).add(chunk.chunk_id)
    if not by_chapter:
        return
    chapters = session.query(Chapter).filter(Chapter.id.in_(by_chapter)).all()
    for chapter in chapters:
        current = set(chapter.shown_chunk_ids or [])
        updated = current | by_chapter[chapter.id]
        if updated != current:
            chapter.shown_chunk_ids = sorted(updated)


def open_chapter_ids(session: Session, chapter_ids: list[int] | None) -> list[int]:
    if not chapter_ids:
        return []
    # 标记失效的资料要同时退出出题与答疑，否则进行中的对话还会引用过期内容。
    chapters = (
        session.query(Chapter.id)
        .join(Material, Chapter.material_id == Material.id)
        .filter(Chapter.id.in_(chapter_ids), Material.status == "ready")
        .all()
    )
    return [chapter_id for (chapter_id,) in chapters]


def stack_progress(session: Session, tech_stack_id: int) -> dict:
    chapters = confirmed_chapters(session, tech_stack_id)
    statuses = chapter_statuses(session, chapters)
    counts = {STATUS_UNSTARTED: 0, STATUS_LEARNING: 0, STATUS_MASTERED: 0}
    for chapter in chapters:
        status = statuses[chapter.id]
        counts[status] = counts.get(status, 0) + 1
    total = len(chapters)
    return {
        "total_chapters": total,
        "mastered": counts[STATUS_MASTERED],
        "learning": counts[STATUS_LEARNING],
        "unstarted": counts[STATUS_UNSTARTED],
        "skipped": 0,
        "progress": round(counts[STATUS_MASTERED] / total, 4) if total else 0.0,
    }
