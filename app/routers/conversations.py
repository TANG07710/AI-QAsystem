import json
from collections.abc import Callable, Iterator

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.db import SessionLocal, get_db
from app.deps import get_current_user
from app.models import (
    Answer,
    Chapter,
    Conversation,
    ConversationSummary,
    Evaluation,
    Message,
    Question,
    TechStack,
    User,
)
from app.schemas import (
    AnswerCreate,
    AnswerOut,
    ConversationCreate,
    ConversationDetail,
    ConversationLockRequest,
    ConversationOut,
    ConversationPinRequest,
    ConversationRenameRequest,
    MessageCreate,
    MessageOut,
    QuestionCreate,
    QuestionDetail,
    QuestionOut,
    RecordDeleteOut,
    RecordDeleteRequest,
)
from app.services import llm, qa
from app.services.conversation_title import schedule_conversation_title_refresh
from app.services.embedder import get_embedder
from app.services.retriever import Retriever
from app.services.usage import ensure_message_quota, ensure_question_quota
from app.services.vectorstore import get_vector_store

router = APIRouter(prefix="/api", tags=["conversations"])

ASKED_LIMIT = 5
STEM_MAX_CHARS = 60
PREVIEW_MAX_CHARS = 80


def _preview_text(content: str) -> str:
    text = " ".join(content.split())
    return text if len(text) <= PREVIEW_MAX_CHARS else f"{text[: PREVIEW_MAX_CHARS - 1]}…"


def _hit_snippet(content: str, keyword: str) -> str:
    text = " ".join(content.split())
    index = text.lower().find(keyword.lower())
    if index < 0:
        return _preview_text(text)
    start = max(0, index - 14)
    end = min(len(text), index + len(keyword) + 34)
    snippet = text[start:end]
    if start > 0:
        snippet = f"…{snippet}"
    if end < len(text):
        snippet = f"{snippet}…"
    return snippet


def _asked_stems(session: Session, conversation_id: int) -> list[str]:
    stems = (
        session.query(Question.stem)
        .filter(Question.conversation_id == conversation_id)
        .order_by(Question.id.desc())
        .limit(ASKED_LIMIT)
        .all()
    )
    return [stem[:STEM_MAX_CHARS] for (stem,) in reversed(stems)]


def _retriever() -> Retriever:
    return Retriever(get_embedder(), get_vector_store())


def _owned_conversation(session: Session, user: User, conversation_id: int) -> Conversation:
    conversation = session.get(Conversation, conversation_id)
    if conversation is None or conversation.user_id != user.id:
        raise HTTPException(status_code=404, detail="对话不存在")
    return conversation


def _owned_question(session: Session, user: User, question_id: int) -> Question:
    question = session.get(Question, question_id)
    if question is None:
        raise HTTPException(status_code=404, detail="题目不存在")
    _owned_conversation(session, user, question.conversation_id)
    return question


def _sse(source: Callable[[], Iterator[dict]]) -> StreamingResponse:
    def generate() -> Iterator[str]:
        try:
            for event in source():
                yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
        except (ValueError, llm.ModelFormatError, llm.ModelUnavailableError) as exc:
            yield f"data: {json.dumps({'error': str(exc)}, ensure_ascii=False)}\n\n"

    return StreamingResponse(generate(), media_type="text/event-stream")


@router.post("/conversations", response_model=ConversationOut, status_code=201)
def create_conversation(
    payload: ConversationCreate,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> Conversation:
    stack = session.get(TechStack, payload.tech_stack_id)
    if stack is None or stack.user_id != user.id:
        raise HTTPException(status_code=404, detail="技术栈不存在")
    conversation = Conversation(
        user_id=user.id,
        tech_stack_id=stack.id,
        title=payload.title,
        # 文字对话和会话式通话都直接进入对话式复习。
        status="practicing",
    )
    session.add(conversation)
    session.commit()
    return conversation


@router.get("/conversations", response_model=list[ConversationOut])
def list_conversations(
    tech_stack_id: int | None = None,
    q: str | None = None,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> list[ConversationOut]:
    query = session.query(Conversation).filter(Conversation.user_id == user.id)
    if tech_stack_id is not None:
        query = query.filter(Conversation.tech_stack_id == tech_stack_id)
    conversations = query.order_by(Conversation.id.desc()).all()
    keyword = (q or "").strip()
    needle = keyword.lower()
    previews: dict[int, str] = {}
    hits: dict[int, str] = {}
    if conversations:
        rows = (
            session.query(Message.conversation_id, Message.role, Message.content)
            .filter(
                Message.conversation_id.in_([conversation.id for conversation in conversations]),
                Message.kind == "text",
            )
            .order_by(Message.id)
            .all()
        )
        # 按 id 升序遍历，每个对话只取第一条用户文本，作为学习记录的标识。
        for conversation_id, role, content in rows:
            if role == "user":
                previews.setdefault(conversation_id, content)
            if needle and conversation_id not in hits and needle in content.lower():
                hits[conversation_id] = content
    items: list[ConversationOut] = []
    for conversation in conversations:
        first = previews.get(conversation.id, "")
        if needle:
            title_hit = needle in (conversation.title or "").lower()
            hit = hits.get(conversation.id)
            if not title_hit and hit is None:
                continue
            # 命中在正文中间时直接把片段当预览，让学习者知道为什么被搜出来。
            preview = _hit_snippet(hit, keyword) if hit and needle not in first.lower() else _preview_text(first)
        else:
            preview = _preview_text(first)
        items.append(
            ConversationOut.model_validate(conversation).model_copy(update={"preview": preview})
        )
    return items


@router.get("/conversations/{conversation_id}", response_model=ConversationDetail)
def get_conversation(
    conversation_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> ConversationDetail:
    conversation = _owned_conversation(session, user, conversation_id)
    messages = (
        session.query(Message)
        .filter(Message.conversation_id == conversation.id)
        .order_by(Message.id)
        .all()
    )
    questions = (
        session.query(Question)
        .filter(Question.conversation_id == conversation.id)
        .order_by(Question.id)
        .all()
    )
    chapter_titles = {
        chapter.id: chapter.title
        for chapter in session.query(Chapter).filter(
            Chapter.tech_stack_id == conversation.tech_stack_id
        )
    }

    def answer_out(question: Question, answer: Answer) -> AnswerOut:
        data = AnswerOut.model_validate(answer).model_dump()
        data["citation_sources"] = qa.resolve_citations(session, question, answer.citations)
        return AnswerOut(**data)

    return ConversationDetail(
        conversation=ConversationOut.model_validate(conversation),
        messages=[MessageOut.model_validate(message) for message in messages],
        questions=[
            QuestionDetail(
                **{
                    **QuestionOut.model_validate(question).model_dump(),
                    "chapter_title": chapter_titles.get(question.chapter_id),
                },
                answers=[
                    answer_out(question, answer)
                    for answer in session.query(Answer)
                    .filter(Answer.question_id == question.id)
                    .order_by(Answer.id)
                ],
            )
            for question in questions
        ],
    )


def _purge_conversation(session: Session, conversation: Conversation) -> None:
    question_ids = [
        question_id
        for (question_id,) in session.query(Question.id).filter(
            Question.conversation_id == conversation.id
        )
    ]
    if question_ids:
        session.query(Answer).filter(Answer.question_id.in_(question_ids)).delete(
            synchronize_session=False
        )
    session.query(Message).filter(Message.conversation_id == conversation.id).delete(
        synchronize_session=False
    )
    session.query(Question).filter(Question.conversation_id == conversation.id).delete(
        synchronize_session=False
    )
    session.query(ConversationSummary).filter(
        ConversationSummary.conversation_id == conversation.id
    ).delete(synchronize_session=False)
    session.delete(conversation)


@router.post("/conversations/{conversation_id}/pin", response_model=ConversationOut)
def set_conversation_pinned(
    conversation_id: int,
    payload: ConversationPinRequest,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> Conversation:
    conversation = _owned_conversation(session, user, conversation_id)
    conversation.pinned = payload.pinned
    session.commit()
    return conversation


@router.post("/conversations/{conversation_id}/lock", response_model=ConversationOut)
def set_conversation_locked(
    conversation_id: int,
    payload: ConversationLockRequest,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> Conversation:
    conversation = _owned_conversation(session, user, conversation_id)
    conversation.locked = payload.locked
    session.commit()
    return conversation


@router.patch("/conversations/{conversation_id}", response_model=ConversationOut)
def rename_conversation(
    conversation_id: int,
    payload: ConversationRenameRequest,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> Conversation:
    conversation = _owned_conversation(session, user, conversation_id)
    if conversation.locked:
        raise HTTPException(status_code=409, detail="对话已锁定，请先解锁")
    title = " ".join(payload.title.split()).strip()
    if not title:
        raise HTTPException(status_code=422, detail="标题不能为空")
    conversation.title = title
    conversation.title_manual = True
    session.commit()
    return conversation


@router.delete("/conversations/{conversation_id}", status_code=204)
def delete_conversation(
    conversation_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> Response:
    conversation = _owned_conversation(session, user, conversation_id)
    if conversation.locked:
        raise HTTPException(status_code=409, detail="对话已锁定，请先解锁后再删除")
    _purge_conversation(session, conversation)
    session.commit()
    return Response(status_code=204)


@router.post("/records/delete", response_model=RecordDeleteOut)
def delete_records(
    payload: RecordDeleteRequest,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> RecordDeleteOut:
    deleted_conversations = 0
    if payload.conversation_ids:
        conversations = (
            session.query(Conversation)
            .filter(
                Conversation.user_id == user.id,
                Conversation.id.in_(payload.conversation_ids),
            )
            .all()
        )
        if any(conversation.locked for conversation in conversations):
            raise HTTPException(status_code=409, detail="选中的记录中有已锁定的对话，请先解锁后再删除")
        for conversation in conversations:
            _purge_conversation(session, conversation)
            deleted_conversations += 1
    deleted_evaluations = 0
    if payload.evaluation_ids:
        deleted_evaluations = (
            session.query(Evaluation)
            .filter(
                Evaluation.user_id == user.id,
                Evaluation.id.in_(payload.evaluation_ids),
            )
            .delete(synchronize_session=False)
        )
    session.commit()
    return RecordDeleteOut(
        conversations=deleted_conversations,
        evaluations=deleted_evaluations,
    )


@router.post("/conversations/{conversation_id}/messages")
def post_message(
    conversation_id: int,
    payload: MessageCreate,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> StreamingResponse:
    conversation = _owned_conversation(session, user, conversation_id)
    ensure_message_quota(session, user.id)

    if conversation.status == "scoping":
        session.add(
            Message(
                conversation_id=conversation.id, role="user", kind="text", content=payload.content
            )
        )
        chapters = qa.infer_scope(session, conversation, payload.content, user.id, _retriever())
        if not chapters:
            session.rollback()
            raise HTTPException(status_code=422, detail="没有找到与这段描述相关的章节")
        conversation.scope_text = payload.content
        conversation.scope_chapter_ids = [chapter.id for chapter in chapters]
        reply = qa.scope_reply(chapters) + qa.scope_other_stack_note(
            session, conversation, payload.content
        )
        session.add(
            Message(conversation_id=conversation.id, role="assistant", kind="text", content=reply)
        )
        session.commit()
        return _sse(lambda: iter([{"delta": reply}, {"done": True}]))

    # 先取历史再落库本轮提问，否则本轮提问会同时出现在历史和任务指令里。
    messages = qa.qa_messages(session, conversation, payload.content, user.id, _retriever())
    session.add(
        Message(conversation_id=conversation.id, role="user", kind="text", content=payload.content)
    )
    user_id = user.id
    session.commit()

    def source() -> Iterator[dict]:
        parts: list[str] = []
        usage = None
        for event in llm.stream_text(messages, max_tokens=600):
            if "delta" in event:
                parts.append(event["delta"])
            else:
                usage = event["usage"]
            yield event
        with SessionLocal() as stream_session:
            stream_session.add(
                Message(
                    conversation_id=conversation_id,
                    role="assistant",
                    kind="text",
                    content="".join(parts),
                )
            )
            qa.log_usage(stream_session, user_id, "qa", usage)
            stream_session.commit()
        schedule_conversation_title_refresh(conversation_id)
        yield {"done": True}

    return _sse(source)


@router.post("/conversations/{conversation_id}/chat")
def chat_message(
    conversation_id: int,
    payload: MessageCreate,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> StreamingResponse:
    conversation = _owned_conversation(session, user, conversation_id)
    ensure_message_quota(session, user.id)
    # 兼容旧的「确认范围」通话：从这类对话发消息时直接切回正常对话式复习。
    if conversation.status == "scoping":
        conversation.status = "practicing"
    # 先取历史再落库本轮消息，否则本轮内容会同时出现在历史和任务指令里。
    messages, chunks = qa.chat_messages(session, conversation, payload.content, user.id, _retriever())
    session.add(
        Message(conversation_id=conversation.id, role="user", kind="text", content=payload.content)
    )
    user_id = user.id
    session.commit()

    def source() -> Iterator[dict]:
        parts: list[str] = []
        usage = None
        for event in llm.stream_text(messages, max_tokens=800):
            if "delta" in event:
                parts.append(event["delta"])
            else:
                usage = event["usage"]
            yield event
        with SessionLocal() as stream_session:
            stream_session.add(
                Message(
                    conversation_id=conversation_id,
                    role="assistant",
                    kind="text",
                    content="".join(parts),
                )
            )
            stream_session.flush()
            qa.log_usage(stream_session, user_id, "chat", usage)
            target = stream_session.get(Conversation, conversation_id)
            if target is not None:
                qa.sync_conversation_quizzes(stream_session, target, chunks)
            stream_session.commit()
        schedule_conversation_title_refresh(conversation_id)
        yield {"done": True}

    return _sse(source)


@router.post("/conversations/{conversation_id}/scope/confirm")
def confirm_scope(
    conversation_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> StreamingResponse:
    conversation = _owned_conversation(session, user, conversation_id)
    if conversation.status != "scoping" or not conversation.scope_chapter_ids:
        raise HTTPException(status_code=409, detail="当前对话没有待确认的范围")
    ensure_question_quota(session, user.id)
    user_id = user.id

    def source() -> Iterator[dict]:
        with SessionLocal() as stream_session:
            target = stream_session.get(Conversation, conversation_id)
            yield from qa.generate_question_events(
                stream_session,
                target,
                user_id,
                _retriever(),
                asked=_asked_stems(stream_session, conversation_id),
            )
            target.status = "practicing"
            stream_session.commit()

    return _sse(source)


@router.post("/conversations/{conversation_id}/questions")
def next_question(
    conversation_id: int,
    payload: QuestionCreate | None = None,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> StreamingResponse:
    conversation = _owned_conversation(session, user, conversation_id)
    if conversation.status != "practicing":
        raise HTTPException(status_code=409, detail="请先确认学习范围")
    ensure_question_quota(session, user.id)
    user_id = user.id
    difficulty = payload.difficulty if payload else None

    def source() -> Iterator[dict]:
        with SessionLocal() as stream_session:
            target = stream_session.get(Conversation, conversation_id)
            yield from qa.generate_question_events(
                stream_session,
                target,
                user_id,
                _retriever(),
                difficulty,
                _asked_stems(stream_session, conversation_id),
            )

    return _sse(source)


@router.post("/questions/{question_id}/skip", response_model=QuestionOut)
def skip_question(
    question_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> Question:
    question = _owned_question(session, user, question_id)
    question.skipped = True
    session.commit()
    return question


@router.post("/questions/{question_id}/answers")
def submit_answer(
    question_id: int,
    payload: AnswerCreate,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> StreamingResponse:
    _owned_question(session, user, question_id)
    user_id = user.id
    content = payload.content

    def source() -> Iterator[dict]:
        with SessionLocal() as stream_session:
            question = stream_session.get(Question, question_id)
            yield from qa.grade_answer_events(
                stream_session, question, content, user_id, _retriever()
            )

    return _sse(source)


@router.post("/questions/{question_id}/unlock")
def unlock_question(
    question_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_db),
) -> StreamingResponse:
    question = _owned_question(session, user, question_id)
    if qa.next_unlock_level(session, question) > 3:
        raise HTTPException(status_code=409, detail="已经给出完整答案")
    user_id = user.id

    def source() -> Iterator[dict]:
        with SessionLocal() as stream_session:
            target = stream_session.get(Question, question_id)
            yield from qa.unlock_events(stream_session, target, user_id, _retriever())

    return _sse(source)
