import re
from collections import Counter
from collections.abc import Iterator

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.models import (
    Answer,
    Chapter,
    Chunk,
    Conversation,
    ConversationSummary,
    Material,
    Message,
    Question,
    TechStack,
    UsageLog,
)
from app.services import llm
from app.services.prompts import (
    CHAT_SYSTEM_PROMPT,
    CHAT_TASK,
    QA_TASK,
    QUESTION_TASK,
    QUIZ_HINT_FORCE,
    QUIZ_HINT_GRADE,
    QUIZ_HINT_NONE,
    REVIEW_TASK,
    SCOPE_CONFIRM,
    SUMMARY_TASK,
    SYSTEM_PROMPT,
    UNLOCK_TASK,
    UNLOCK_LEVEL_NAMES,
    build_messages,
    document_block,
)
from app.services.progress import STATUS_SKIPPED, open_chapter_ids, refresh_chapter_status
from app.services.retriever import Retriever, ScoredChunk

# 2026-12-11 两次实测：提示词禁止后仍会出「以下哪项描述是正确的？」这种没有选项的选择题，
# 所以在代码里硬拦截，命中就带着纠正提示重出。
CHOICE_STEM = re.compile(
    r"以下.{0,3}(哪[项个种些]?|说法|描述|选项|情形)|下列|哪一[项个种]|正确的是|错误的是"
)
CHOICE_RETRY_HINT = "\n\n上一版出成了选择题，已经作废。这次必须是开放问答题，题干不能出现「以下哪项」「下列」「正确的是」这类字样。"

SHORT_ANSWER_CHARS = 15

# 追问里的「它」「这个」只有靠上一轮原文才能消解，所以答疑要带上最近的对话。
QA_HISTORY_MESSAGES = 6
# 超出最近若干轮的原文积够一批再压成摘要，避免每轮都多花一次模型调用。
SUMMARY_BATCH = 6
SUMMARY_MAX_CHARS = 1200


def log_usage(session: Session, user_id: int, task: str, usage: dict | None) -> None:
    if usage is not None:
        session.add(UsageLog(user_id=user_id, task=task, **usage))


def fit_budget(hits: list[ScoredChunk], budget: int) -> list[ScoredChunk]:
    selected: list[ScoredChunk] = []
    total = 0
    for hit in hits:
        if selected and total + hit.token_count > budget:
            break
        selected.append(hit)
        total += hit.token_count
    return selected


def infer_scope(
    session: Session, conversation: Conversation, text: str, user_id: int, retriever: Retriever
) -> list[Chapter]:
    hits = retriever.search(user_id, str(conversation.tech_stack_id), text, top_k=12)
    counts = Counter(hit.chapter_id for hit in hits if hit.chapter_id is not None)
    chapter_ids = [chapter_id for chapter_id, _ in counts.most_common(3)]
    found = {
        chapter.id: chapter
        for chapter in session.query(Chapter)
        .join(Material, Chapter.material_id == Material.id)
        .filter(Chapter.id.in_(chapter_ids), Material.status == "ready")
    }
    return [found[chapter_id] for chapter_id in chapter_ids if chapter_id in found]


def scope_reply(chapters: list[Chapter]) -> str:
    chapter_list = "\n".join(
        f"{index}. {chapter.title}" for index, chapter in enumerate(chapters, start=1)
    )
    return SCOPE_CONFIRM.format(chapter_list=chapter_list)


def _retrieve(
    session: Session,
    conversation: Conversation,
    user_id: int,
    retriever: Retriever,
    query: str,
) -> list[ScoredChunk]:
    chapter_ids = open_chapter_ids(session, conversation.scope_chapter_ids)
    if not chapter_ids:
        return []
    hits = retriever.search(
        user_id,
        str(conversation.tech_stack_id),
        query,
        top_k=6,
        chapter_ids=chapter_ids,
    )
    return fit_budget(hits, settings.prompt_chunk_budget)


def generate_question_events(
    session: Session,
    conversation: Conversation,
    user_id: int,
    retriever: Retriever,
    difficulty: str | None = None,
    asked: list[str] | None = None,
) -> Iterator[dict]:
    chapter_ids = open_chapter_ids(session, conversation.scope_chapter_ids)
    if not chapter_ids:
        raise ValueError("所选章节下没有可用的资料片段")
    candidates = retriever.search(
        user_id,
        str(conversation.tech_stack_id),
        conversation.scope_text,
        top_k=12,
        chapter_ids=chapter_ids,
    )
    shift = len(asked or []) % len(candidates)
    rotated = candidates[shift:] + candidates[:shift]
    chunks = fit_budget(rotated, settings.prompt_chunk_budget)
    if not chunks:
        raise ValueError("所选章节下没有可用的资料片段")
    hint = f"本次难度必须填「{difficulty}」，这是硬性要求，题目深浅也要按这个来。" if difficulty else ""
    asked_hint = ""
    if asked:
        lines = "\n".join(f"  {index}. {stem}" for index, stem in enumerate(asked, start=1))
        asked_hint = f"- 已经出过的题目，不要重复，也不要考同样的考察点：\n{lines}"
    task = QUESTION_TASK.format(difficulty_hint=hint, asked_hint=asked_hint)
    data, usage = None, None
    for attempt in range(3):
        # 提示词禁不住选择题，命中就带着纠正提示重出，最多三次。
        messages = build_messages(
            document_block(chunks), task if attempt == 0 else task + CHOICE_RETRY_HINT
        )
        for event in llm.stream_json(
            messages, max_tokens=400, required=("stem", "points"), temperature=0.6
        ):
            if "data" in event:
                data, usage = event["data"], event["usage"]
            else:
                yield event
        if not CHOICE_STEM.search(str(data["stem"])):
            break
    log_usage(session, user_id, "question", usage)
    chapter_id = Counter(chunk.chapter_id for chunk in chunks).most_common(1)[0][0]
    question = Question(
        conversation_id=conversation.id,
        chapter_id=chapter_id,
        stem=data["stem"],
        points=[str(point) for point in data["points"]],
        # 模型偶尔不理会指定的难度；按钮承诺的是"降一档"，所以指定值优先于模型自评。
        difficulty=difficulty or data.get("difficulty", "中等"),
        chunk_ids=[chunk.chunk_id for chunk in chunks],
    )
    session.add(question)
    session.commit()
    yield {
        "done": True,
        "question": {
            "id": question.id,
            "chapter_id": question.chapter_id,
            "stem": question.stem,
            "points": question.points,
            "difficulty": question.difficulty,
        },
    }


def _pending_answer(session: Session, question: Question) -> Answer:
    answer = (
        session.query(Answer)
        .filter(Answer.question_id == question.id, Answer.content == "")
        .order_by(Answer.id.desc())
        .first()
    )
    if answer is None:
        answer = Answer(question_id=question.id, content="")
        session.add(answer)
        session.flush()
    return answer


def resolve_citations(session: Session, question: Question, labels: list[str]) -> list[dict]:
    """把「片段N」还原成资料名、页码、标题路径与原文，供学习者展开核对。"""
    if not labels or not question.chunk_ids:
        return []
    rows = session.query(Chunk).filter(Chunk.chroma_id.in_(question.chunk_ids)).all()
    by_id = {row.chroma_id: row for row in rows}
    titles = {
        material.id: material.title
        for material in session.query(Material).filter(
            Material.id.in_({row.material_id for row in rows} or {0})
        )
    }
    sources = []
    for label in labels:
        try:
            index = int(label.removeprefix("片段")) - 1
        except ValueError:
            continue
        if not 0 <= index < len(question.chunk_ids):
            continue
        chunk = by_id.get(question.chunk_ids[index])
        if chunk is None:
            continue
        sources.append(
            {
                "label": label,
                "material_title": titles.get(chunk.material_id, "未知资料"),
                "page": chunk.page,
                "heading_path": chunk.heading_path,
                "text": chunk.text,
            }
        )
    return sources


def grade_answer_events(
    session: Session,
    question: Question,
    content: str,
    user_id: int,
    retriever: Retriever,
) -> Iterator[dict]:
    chunks = retriever.by_ids(user_id, question.chunk_ids)
    task = REVIEW_TASK.format(
        stem=question.stem,
        count=len(question.points),
        points="\n".join(
            f"{index}. {point}" for index, point in enumerate(question.points, start=1)
        ),
        answer=content,
    )
    messages = build_messages(document_block(chunks), task)
    data, usage = None, None
    for event in llm.stream_json(
        messages, max_tokens=600, required=("points_hit", "comment", "reference_answer")
    ):
        if "data" in event:
            data, usage = event["data"], event["usage"]
        else:
            yield event
    log_usage(session, user_id, "review", usage)
    allowed = {f"片段{index}" for index in range(1, len(chunks) + 1)}
    hits = [bool(item) for item in data["points_hit"]][: len(question.points)]
    hit_count = sum(hits)
    verdict = (
        "基本正确"
        if hit_count == len(question.points)
        else "部分正确"
        if hit_count
        else "有误"
    )
    comment = data["comment"]
    # 8B 偶尔会把没答到的考察点标成命中，过短的作答一律按未作答处理，不给它判断的余地。
    if len(content.strip()) < SHORT_ANSWER_CHARS:
        verdict = "有误"
        comment = (
            f"作答只有 {len(content.strip())} 字，少于 {SHORT_ANSWER_CHARS} 字，按未作答处理。{comment}"
        )
    answer = _pending_answer(session, question)
    answer.content = content
    answer.verdict = verdict
    answer.comment = comment
    answer.reference_answer = data["reference_answer"]
    answer.citations = [item for item in data.get("citations", []) if item in allowed]
    session.commit()
    if question.chapter_id is not None:
        chapter = session.get(Chapter, question.chapter_id)
        if chapter is not None:
            refresh_chapter_status(session, chapter)
            session.commit()
    yield {
        "done": True,
        "answer": {
            "id": answer.id,
            "question_id": question.id,
            "content": answer.content,
            "verdict": answer.verdict,
            "comment": answer.comment,
            "reference_answer": answer.reference_answer,
            "citations": answer.citations,
            "citation_sources": resolve_citations(session, question, answer.citations),
            "unlock_level": answer.unlock_level,
        },
    }


def next_unlock_level(session: Session, question: Question) -> int:
    current = (
        session.query(func.max(Answer.unlock_level))
        .filter(Answer.question_id == question.id)
        .scalar()
        or 0
    )
    return current + 1


def unlock_events(
    session: Session, question: Question, user_id: int, retriever: Retriever
) -> Iterator[dict]:
    level = next_unlock_level(session, question)
    if level > 3:
        raise ValueError("已经给出完整答案")
    chunks = retriever.by_ids(user_id, question.chunk_ids)
    previous = [
        message.content
        for message in session.query(Message)
        .filter(Message.question_id == question.id, Message.kind == "unlock")
        .order_by(Message.id)
    ]
    task = UNLOCK_TASK.format(
        level=level,
        stem=question.stem,
        points="；".join(question.points),
        previous="；".join(previous) or "无",
    )
    parts: list[str] = []
    usage = None
    for event in llm.stream_text(build_messages(document_block(chunks), task), max_tokens=400):
        if "delta" in event:
            parts.append(event["delta"])
        else:
            usage = event["usage"]
        yield event
    log_usage(session, user_id, f"unlock{level}", usage)
    text = "".join(parts)
    graded = (
        session.query(Answer)
        .filter(Answer.question_id == question.id, Answer.verdict.is_not(None))
        .order_by(Answer.id)
        .first()
    )
    (graded or _pending_answer(session, question)).unlock_level = level
    session.add(
        Message(
            conversation_id=question.conversation_id,
            question_id=question.id,
            role="assistant",
            kind="unlock",
            content=text,
        )
    )
    session.commit()
    yield {"done": True, "level": level, "level_name": UNLOCK_LEVEL_NAMES[level], "content": text}


def recent_history(session: Session, conversation_id: int) -> list[dict]:
    """最近若干轮答疑原文，按时间正序。调用前不要把本轮提问写进库里。"""
    rows = (
        session.query(Message)
        .filter(Message.conversation_id == conversation_id, Message.kind == "text")
        .order_by(Message.id.desc())
        .limit(QA_HISTORY_MESSAGES)
        .all()
    )
    return [{"role": row.role, "content": row.content} for row in reversed(rows)]


def ensure_summary(session: Session, conversation: Conversation) -> str | None:
    """把滑出最近若干轮窗口的答疑原文压成一段摘要，失败时退回旧摘要，不阻塞提问。"""
    row = session.get(ConversationSummary, conversation.id)
    covered = row.covered_message_id if row is not None else 0
    pending = (
        session.query(Message)
        .filter(
            Message.conversation_id == conversation.id,
            Message.kind == "text",
            Message.id > covered,
        )
        .order_by(Message.id)
        .all()
    )
    if len(pending) <= QA_HISTORY_MESSAGES + SUMMARY_BATCH:
        # row 为 None 时不能直接 row.content，下面的三元表达式要保住这一点。
        return (row.content or None) if row is not None else None

    older = pending[:-QA_HISTORY_MESSAGES]
    transcript = "\n".join(
        f"{'学习者' if message.role == 'user' else '助手'}：{message.content}"
        for message in older
    )
    previous = row.content if row is not None and row.content else "无"
    task = SUMMARY_TASK.format(previous=previous, transcript=transcript)
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": task},
    ]
    parts: list[str] = []
    usage = None
    try:
        for event in llm.stream_text(messages, max_tokens=300):
            if "delta" in event:
                parts.append(event["delta"])
            else:
                usage = event["usage"]
    except Exception:
        # 摘要只是辅助信息，压不出来就继续用旧摘要，别让答疑整体失败。
        return (row.content or None) if row is not None else None
    content = "".join(parts).strip()[:SUMMARY_MAX_CHARS]
    if not content:
        return (row.content or None) if row is not None else None
    if row is None:
        row = ConversationSummary(conversation_id=conversation.id, content="", covered_message_id=0)
        session.add(row)
    row.content = content
    row.covered_message_id = older[-1].id
    log_usage(session, conversation.user_id, "summary", usage)
    session.commit()
    return content


def mentioned_other_stack(
    session: Session, conversation: Conversation, text: str
) -> TechStack | None:
    stacks = (
        session.query(TechStack)
        .filter(TechStack.user_id == conversation.user_id)
        .order_by(func.length(TechStack.name).desc())
        .all()
    )
    for stack in stacks:
        name = stack.name.strip()
        if not name or stack.id == conversation.tech_stack_id:
            continue
        if name.isascii():
            # 拉丁名按词边界匹配，"Go" 不该命中 goroutine、MongoDB 这类更长单词。
            pattern = rf"(?<![A-Za-z0-9+#]){re.escape(name)}(?![A-Za-z0-9+#])"
            hit = re.search(pattern, text, re.IGNORECASE)
        else:
            hit = name in text
        if hit:
            return stack
    return None


def _asked_new_conversation(
    session: Session, conversation: Conversation, stack_name: str
) -> bool:
    recent = (
        session.query(Message.content)
        .filter(Message.conversation_id == conversation.id, Message.role == "assistant")
        .order_by(Message.id.desc())
        .limit(6)
        .all()
    )
    return any("新开" in content and stack_name in content for (content,) in recent)


def other_stack_hint(
    session: Session, conversation: Conversation, text: str
) -> str | None:
    stack = mentioned_other_stack(session, conversation, text)
    if stack is None or _asked_new_conversation(session, conversation, stack.name):
        return None
    current = session.get(TechStack, conversation.tech_stack_id)
    current_name = current.name if current else "当前技术栈"
    return (
        f"补充：学习者提到了其他技术栈「{stack.name}」，而这段对话只针对「{current_name}」的资料。"
        f"回答完本轮问题后，用一句话询问学习者是否要在「{stack.name}」下新开一段对话，"
        f"不要展开「{stack.name}」的具体内容。"
    )


def scope_other_stack_note(
    session: Session, conversation: Conversation, text: str
) -> str:
    stack = mentioned_other_stack(session, conversation, text)
    if stack is None or _asked_new_conversation(session, conversation, stack.name):
        return ""
    return f"\n\n你提到了「{stack.name}」，要不要在「{stack.name}」下新开一段对话？"


def qa_messages(
    session: Session,
    conversation: Conversation,
    question_text: str,
    user_id: int,
    retriever: Retriever,
) -> list[dict]:
    chunks = _retrieve(session, conversation, user_id, retriever, question_text)
    summary = ensure_summary(session, conversation)
    history = recent_history(session, conversation.id)
    task = QA_TASK.format(question=question_text)
    hint = other_stack_hint(session, conversation, question_text)
    if hint:
        task = f"{task}\n\n{hint}"
    return build_messages(
        document_block(chunks), task, history, summary
    )


QUIZ_MARKER = "【小测】"
QUIZ_REQUEST = re.compile(r"考考我|考我一?下|出(一?道)?题|测测我|测一下|检测一下|小测|来道题|测验")
# 每隔这么多条用户消息出一次小测，避免每轮都考学习者。
QUIZ_EVERY_TURNS = 2


def chat_chapter_ids(session: Session, tech_stack_id: int) -> list[int]:
    rows = (
        session.query(Chapter.id)
        .join(Material, Chapter.material_id == Material.id)
        .filter(
            Chapter.tech_stack_id == tech_stack_id,
            Material.status == "ready",
            Chapter.status != STATUS_SKIPPED,
        )
        .all()
    )
    return [chapter_id for (chapter_id,) in rows]


def _chat_retrieve(
    session: Session,
    conversation: Conversation,
    user_id: int,
    retriever: Retriever,
    query: str,
) -> list[ScoredChunk]:
    chapter_ids = chat_chapter_ids(session, conversation.tech_stack_id)
    if not chapter_ids:
        return []
    hits = retriever.search(
        user_id,
        str(conversation.tech_stack_id),
        query,
        top_k=8,
        chapter_ids=chapter_ids,
    )
    return fit_budget(hits, settings.prompt_chunk_budget)


def chat_quiz_hint(history: list[dict], content: str) -> str:
    if QUIZ_REQUEST.search(content):
        return QUIZ_HINT_FORCE
    last_assistant = next(
        (item["content"] for item in reversed(history) if item["role"] == "assistant"), ""
    )
    # 上一轮刚出过小测，学习者这条消息就是在作答，先评讲，不急着再考。
    if QUIZ_MARKER in last_assistant:
        return QUIZ_HINT_GRADE
    last_quiz_index = -1
    for index, item in enumerate(history):
        if item["role"] == "assistant" and QUIZ_MARKER in item["content"]:
            last_quiz_index = index
    turns_since_quiz = sum(
        1 for item in history[last_quiz_index + 1 :] if item["role"] == "user"
    )
    if turns_since_quiz >= QUIZ_EVERY_TURNS:
        return QUIZ_HINT_FORCE
    return QUIZ_HINT_NONE


def chat_messages(
    session: Session,
    conversation: Conversation,
    content: str,
    user_id: int,
    retriever: Retriever,
) -> list[dict]:
    history = recent_history(session, conversation.id)
    summary = ensure_summary(session, conversation)
    context = " ".join([*(item["content"] for item in history[-2:]), content])[-400:]
    chunks = _chat_retrieve(session, conversation, user_id, retriever, context)
    task = CHAT_TASK.format(
        question=content,
        quiz_hint=chat_quiz_hint(history, content),
    )
    return build_messages(
        document_block(chunks), task, history, summary, system=CHAT_SYSTEM_PROMPT
    )
