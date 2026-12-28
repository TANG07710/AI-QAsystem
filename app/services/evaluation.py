import json
from collections.abc import Iterator

from sqlalchemy.orm import Session

from app.models import Chapter, Conversation, Evaluation, Question
from app.schemas import evaluation_label
from app.services import llm
from app.services.progress import chapter_statuses, confirmed_chapters, first_answers
from app.services.prompts import EVALUATION_TASK, build_messages
from app.services.qa import log_usage, sync_conversation_quizzes

MAX_WEAK_QUESTIONS = 5
TITLE_MAX_CHARS = 30
UNLOCK_DEPTH = {0: 1.0, 1: 0.75, 2: 0.5, 3: 0.25}
CHAT_DEPTH = {"基本正确": 1.0, "部分正确": 0.5, "有误": 0.25}
VERDICT_ORDER = {"有误": 0, "部分正确": 1}


def _clean_title(raw: str | None, stats: dict) -> str:
    title = " ".join(str(raw or "").split()).strip("\"'“”‘’「」《》")
    if title:
        return title[:TITLE_MAX_CHARS]
    if stats["scope"] == "chapter" and stats["chapters"]:
        return f"{stats['chapters'][0]['title']}评估"[:TITLE_MAX_CHARS]
    return "学习评估"


def collect_stats(session: Session, tech_stack_id: int, chapter_id: int | None = None) -> dict:
    chapters = confirmed_chapters(session, tech_stack_id)
    if chapter_id is not None:
        chapters = [chapter for chapter in chapters if chapter.id == chapter_id]
    chapter_ids = [chapter.id for chapter in chapters]
    answers = first_answers(session, chapter_ids) if chapter_ids else []
    questions = (
        {
            question.id: question
            for question in session.query(Question).filter(Question.chapter_id.in_(chapter_ids))
        }
        if chapter_ids
        else {}
    )

    def answer_depth(answer, question) -> float:
        # 聊天小测没有提示解锁层级，按作答结论估算理解深度。
        if question.difficulty == "小测":
            return CHAT_DEPTH.get(answer.verdict, 0.5)
        return UNLOCK_DEPTH.get(answer.unlock_level, 0.25)

    statuses = chapter_statuses(session, chapters)
    per_chapter = []
    for chapter in chapters:
        chapter_answers = [
            answer for answer in answers if questions[answer.question_id].chapter_id == chapter.id
        ]
        chapter_answered = len(chapter_answers)
        chapter_correct = sum(1 for item in chapter_answers if item.verdict == "基本正确")
        chapter_partial = sum(1 for item in chapter_answers if item.verdict == "部分正确")
        per_chapter.append(
            {
                "id": chapter.id,
                "title": chapter.title,
                "status": statuses[chapter.id],
                # 技术栈分按章节加权，体量大的章节占的比重大；一章都没有作答时计 0。
                "weight": max(1, chapter.block_end - chapter.block_start),
                "answered": chapter_answered,
                "correct": chapter_correct,
                "partial": chapter_partial,
                "wrong": sum(1 for item in chapter_answers if item.verdict == "有误"),
                "cover": 1.0 if chapter_answered else 0.0,
                "accuracy": (chapter_correct + 0.5 * chapter_partial) / chapter_answered
                if chapter_answered
                else 0.0,
                "depth": sum(
                    answer_depth(item, questions[item.question_id]) for item in chapter_answers
                )
                / chapter_answered
                if chapter_answered
                else 0.0,
            }
        )

    answered = len(answers)
    correct = sum(1 for answer in answers if answer.verdict == "基本正确")
    partial = sum(1 for answer in answers if answer.verdict == "部分正确")
    wrong = sum(1 for answer in answers if answer.verdict == "有误")
    touched = sum(1 for item in per_chapter if item["answered"] > 0)

    total_weight = sum(item["weight"] for item in per_chapter)

    def weighted(field: str) -> float:
        if not total_weight:
            return 0.0
        return sum(item["weight"] * item[field] for item in per_chapter) / total_weight

    weak = []
    for answer in answers:
        if answer.verdict == "基本正确":
            continue
        question = questions[answer.question_id]
        weak.append(
            {
                "question_id": question.id,
                "chapter_id": question.chapter_id,
                "stem": question.stem,
                "answer": answer.content,
                "verdict": answer.verdict,
                "comment": answer.comment or "",
            }
        )
    weak.sort(key=lambda item: VERDICT_ORDER.get(item["verdict"], 2))

    structured_answers = [
        answer for answer in answers if questions[answer.question_id].difficulty != "小测"
    ]
    return {
        "scope": "chapter" if chapter_id is not None else "tech_stack",
        "answered": answered,
        "structured": len(structured_answers),
        "correct": correct,
        "partial": partial,
        "wrong": wrong,
        "touched_chapters": touched,
        "total_chapters": len(chapters),
        "coverage": round(weighted("cover"), 4),
        "accuracy": round(weighted("accuracy"), 4),
        "depth": round(weighted("depth"), 4),
        "avg_unlock": round(
            sum(a.unlock_level for a in structured_answers) / len(structured_answers), 2
        )
        if structured_answers
        else 0.0,
        "chapters": per_chapter,
        "weak": weak[:MAX_WEAK_QUESTIONS],
    }


def _evidence_document(stats: dict) -> str:
    summary = {
        key: stats[key]
        for key in ("answered", "correct", "partial", "wrong", "coverage", "accuracy", "depth")
    }
    chapter_lines = "\n".join(
        f"{item['id']}. {item['title']}（{item['status']}，作答 {item['answered']} 题，"
        f"基本正确 {item['correct']} / 部分正确 {item['partial']} / 有误 {item['wrong']}）"
        for item in stats["chapters"]
    )
    weak_lines = "\n".join(
        f"{index}. 题目：{item['stem']}\n   结论：{item['verdict']}\n"
        f"   学习者作答：{item['answer']}\n   点评：{item['comment']}"
        for index, item in enumerate(stats["weak"], start=1)
    )
    return (
        "<document>\n"
        f"[作答统计]\n{json.dumps(summary, ensure_ascii=False)}\n\n"
        f"[章节]\n{chapter_lines or '无'}\n\n"
        f"[典型错题]\n{weak_lines or '无'}\n"
        "</document>"
    )


def build_dimensions(stats: dict, expression: dict | None) -> list[dict]:
    expression_score = int(expression.get("score", 0)) if expression else 0
    expression_note = expression.get("note", "") if expression else ""
    if not stats["answered"]:
        depth_note = "还没有作答记录"
    elif not stats["structured"]:
        depth_note = f"根据 {stats['answered']} 题作答正确度估算"
    elif stats["structured"] == stats["answered"]:
        depth_note = f"平均解锁到第 {stats['avg_unlock']} 级，未解锁计满分"
    else:
        depth_note = "结合提示解锁与作答正确度"
    return [
        {
            "key": "coverage",
            "name": "知识覆盖度",
            "weight": 30,
            "score": round(stats["coverage"] * 100),
            "note": f"已作答 {stats['touched_chapters']} / {stats['total_chapters']} 章，按章节体量加权",
        },
        {
            "key": "depth",
            "name": "理解深度",
            "weight": 30,
            "score": round(stats["depth"] * 100),
            "note": depth_note,
        },
        {
            "key": "accuracy",
            "name": "回答准确性",
            "weight": 30,
            "score": round(stats["accuracy"] * 100),
            "note": f"基本正确 {stats['correct']} 题、部分正确 {stats['partial']} 题、有误 {stats['wrong']} 题",
        },
        {
            "key": "expression",
            "name": "表达清晰度",
            "weight": 10,
            "score": expression_score,
            "note": expression_note,
        },
    ]


def sync_stack_quizzes(session: Session, user_id: int, tech_stack_id: int) -> None:
    conversations = (
        session.query(Conversation)
        .filter(Conversation.user_id == user_id, Conversation.tech_stack_id == tech_stack_id)
        .all()
    )
    for conversation in conversations:
        sync_conversation_quizzes(session, conversation)
    session.commit()


def evaluate_events(
    session: Session, user_id: int, tech_stack_id: int, chapter_id: int | None = None
) -> Iterator[dict]:
    sync_stack_quizzes(session, user_id, tech_stack_id)
    stats = collect_stats(session, tech_stack_id, chapter_id)
    messages = build_messages(_evidence_document(stats), EVALUATION_TASK)
    data, usage = None, None
    for event in llm.stream_json(messages, max_tokens=600, required=("title", "expression", "advice")):
        if "data" in event:
            data, usage = event["data"], event["usage"]
        else:
            yield event

    dimensions = build_dimensions(stats, data["expression"])
    total = round(sum(item["weight"] / 100 * item["score"] for item in dimensions))
    evaluation = Evaluation(
        user_id=user_id,
        tech_stack_id=tech_stack_id,
        title=_clean_title(data.get("title"), stats),
        scope=stats["scope"],
        chapter_id=chapter_id,
        total=total,
        dimensions=dimensions,
        evidence=stats["weak"],
        advice=data["advice"],
        stats={key: stats[key] for key in ("answered", "correct", "partial", "wrong", "coverage", "accuracy", "depth")},
    )
    session.add(evaluation)
    log_usage(session, user_id, "evaluation", usage)
    session.commit()
    yield {
        "done": True,
        "evaluation": {
            "id": evaluation.id,
            "tech_stack_id": evaluation.tech_stack_id,
            "title": evaluation.title,
            "scope": evaluation.scope,
            "chapter_id": evaluation.chapter_id,
            "total": evaluation.total,
            "label": evaluation_label(evaluation.total),
            "dimensions": evaluation.dimensions,
            "evidence": evaluation.evidence,
            "advice": evaluation.advice,
        },
    }
