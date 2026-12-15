"""章节加权评估的确定性验证：直接构造作答数据，校验 M8.5 的加权口径。
用法：./.venv/bin/python scripts/smoke_eval_weight.py
"""

import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

work_dir = tempfile.mkdtemp()
os.environ["DATA_DIR"] = work_dir

from app.db import Base, SessionLocal, engine
from app.models import Answer, Chapter, Conversation, Material, Question, TechStack, User
from app.services.evaluation import build_dimensions, collect_stats

Base.metadata.create_all(engine)

stages: list[tuple[str, bool, str]] = []


def record(stage: str, ok: bool, detail: str) -> None:
    stages.append((stage, ok, detail))
    print(f"{'✓' if ok else '✗'} {stage:<12} {detail}")


def main() -> None:
    print("章节加权评估验证\n")

    session = SessionLocal()
    user = User(github_id=0, login="dev")
    session.add(user)
    session.commit()
    stack = TechStack(user_id=user.id, name="Go")
    session.add(stack)
    session.commit()
    material = Material(
        user_id=user.id, tech_stack_id=stack.id, source_type="file", title="Go", status="ready"
    )
    session.add(material)
    conversation = Conversation(user_id=user.id, tech_stack_id=stack.id, title="评估验证")
    session.add(conversation)
    session.commit()

    # 章节体量 10 / 20 / 10 段：第二章最大但一条都没答，加权后应明显拖低总分。
    chapters = []
    for index, (start, end) in enumerate(((0, 10), (10, 30), (30, 40))):
        chapter = Chapter(
            tech_stack_id=stack.id,
            material_id=material.id,
            title=f"第 {index + 1} 章",
            order_index=index,
            block_start=start,
            block_end=end,
        )
        session.add(chapter)
        chapters.append(chapter)
    session.commit()

    def add_question(chapter: Chapter, verdict: str, unlock: int) -> None:
        question = Question(
            conversation_id=conversation.id, chapter_id=chapter.id, stem="题", points=[]
        )
        session.add(question)
        session.flush()
        session.add(
            Answer(
                question_id=question.id,
                content="作答内容至少十五个字，凑够长度的答案内容",
                verdict=verdict,
                unlock_level=unlock,
            )
        )
        session.commit()

    add_question(chapters[0], "基本正确", 0)
    add_question(chapters[0], "基本正确", 0)
    add_question(chapters[2], "部分正确", 3)

    stack_stats = collect_stats(session, stack.id)
    record(
        "覆盖度加权",
        stack_stats["coverage"] == 0.5,
        f"第一章(10)与第三章(10)有作答、第二章(20)没有 → {stack_stats['coverage']}",
    )
    record(
        "准确性加权",
        stack_stats["accuracy"] == 0.375,
        f"(10×1 + 10×0.5) / 40 = {stack_stats['accuracy']}",
    )
    record(
        "深度加权",
        stack_stats["depth"] == 0.3125,
        f"(10×1.0 + 10×0.25) / 40 = {stack_stats['depth']}",
    )
    record(
        "总分低于章节",
        stack_stats["coverage"] < 1.0 and stack_stats["accuracy"] < 1.0,
        f"未学的第二章按 0 分计入，不再是被平均掉的题目",
    )

    chapter_stats = collect_stats(session, stack.id, chapters[0].id)
    record(
        "章节口径不变",
        chapter_stats["coverage"] == 1.0
        and chapter_stats["accuracy"] == 1.0
        and chapter_stats["depth"] == 1.0,
        f"第一章作答两题全对且未解锁 → 覆盖 {chapter_stats['coverage']} / "
        f"准确 {chapter_stats['accuracy']} / 深度 {chapter_stats['depth']}",
    )

    dimensions = build_dimensions(stack_stats, {"score": 80, "note": "表达清楚"})
    scores = {item["key"]: item["score"] for item in dimensions}
    record(
        "维度分取整",
        scores == {"coverage": 50, "depth": 31, "accuracy": 38, "expression": 80},
        f"维度分 {scores}",
    )
    session.close()

    failed = [item for item in stages if not item[1]]
    print(f"\n{len(stages) - len(failed)} / {len(stages)} 步通过")
    if failed:
        raise SystemExit("未通过：" + "、".join(item[0] for item in failed))


if __name__ == "__main__":
    main()
