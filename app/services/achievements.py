from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import Evaluation, TechStack
from app.services.progress import STATUS_MASTERED, chapter_statuses, confirmed_chapters


def _item(key: str, name: str, requirement: str, progress: int, target: int) -> dict:
    value = min(max(progress, 0), target)
    return {
        "key": key,
        "name": name,
        "requirement": requirement,
        "unlocked": value >= target,
        "progress": value,
        "target": target,
    }


def build_achievements(
    session: Session, user_id: int, answers: int, longest_streak: int
) -> list[dict]:
    evaluation_count, best_total = (
        session.query(func.count(Evaluation.id), func.max(Evaluation.total))
        .filter(Evaluation.user_id == user_id)
        .one()
    )

    mastered_chapters = 0
    completed_stacks = 0
    stacks = session.query(TechStack).filter(TechStack.user_id == user_id).all()
    for stack in stacks:
        chapters = confirmed_chapters(session, stack.id)
        if not chapters:
            continue
        statuses = chapter_statuses(session, chapters)
        mastered = sum(1 for status in statuses.values() if status == STATUS_MASTERED)
        mastered_chapters += mastered
        if mastered == len(chapters):
            completed_stacks += 1

    return [
        _item("first_answer", "初出茅庐", "完成第一次作答", answers, 1),
        _item("answers_10", "对答如流", "累计作答 10 题", answers, 10),
        _item("answers_50", "百炼成钢", "累计作答 50 题", answers, 50),
        _item("first_chapter", "开卷有益", "学完 1 个章节", mastered_chapters, 1),
        _item(
            "complete_stack",
            "融会贯通",
            "学完 1 个技术栈的全部章节",
            completed_stacks,
            1,
        ),
        _item(
            "first_evaluation",
            "评估新星",
            "完成第一次学习评估",
            int(evaluation_count or 0),
            1,
        ),
        _item(
            "solid_mastery",
            "掌握扎实",
            "评估达到「掌握扎实」或更高",
            1 if (best_total or 0) >= 75 else 0,
            1,
        ),
        _item("streak_3", "持之以恒", "连续学习 3 天", longest_streak, 3),
    ]
