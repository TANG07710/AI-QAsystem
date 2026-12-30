from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_serializer, model_validator

# 对外只给口头结论，不展示分数；分档仍用内部总分计算。
EVALUATION_LABELS = (
    (90, "完美掌握"),
    (75, "掌握扎实"),
    (60, "基本掌握"),
    (40, "有待提高"),
    (0, "刚刚起步"),
)


def evaluation_label(total: int) -> str:
    return next(label for floor, label in EVALUATION_LABELS if total >= floor)


def utc_iso(value: datetime) -> str:
    # SQLite 读出的时间没有时区信息，统一按 UTC 补上，前端才能正确换算成本地时间。
    aware = value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)
    return aware.isoformat()


class TechStackCreate(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    icon: str | None = None


class ProfileUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=32)
    bio: str | None = Field(default=None, max_length=160)


class TechStackOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    icon: str | None


class JobTypeCreate(BaseModel):
    template_key: str | None = None
    name: str | None = Field(default=None, max_length=64)
    description: str = Field(default="", max_length=256)


class JobTypeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: str
    icon: str | None


class JobTypeCard(JobTypeOut):
    stack_count: int
    total_chapters: int
    mastered_chapters: int
    progress: float
    has_material: bool


class TemplateGroup(BaseModel):
    name: str
    stacks: list[str]


class JobTypeTemplate(BaseModel):
    key: str
    name: str
    groups: list[TemplateGroup]
    added: bool


class JobTypeDetail(BaseModel):
    job_type: JobTypeOut
    stacks: list[TechStackOut]
    template_groups: list[TemplateGroup]


class MaterialUrlCreate(BaseModel):
    url: str = Field(min_length=1, max_length=1024)
    title: str | None = None


class MaterialStatusUpdate(BaseModel):
    status: Literal["ready", "invalid"]


class MaterialOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    tech_stack_id: int
    source_type: str
    title: str
    url: str | None
    status: str
    error: str | None
    analysis: dict | None


class ChapterOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    order_index: int
    block_start: int
    block_end: int


class ChapterEdit(BaseModel):
    title: str = Field(min_length=1, max_length=256)
    block_start: int = Field(ge=0)
    block_end: int = Field(gt=0)


class ChaptersUpdate(BaseModel):
    chapters: list[ChapterEdit] = Field(min_length=1)


class BlockOut(BaseModel):
    index: int
    text: str
    page: int | None
    heading_path: list[str]


class SearchHit(BaseModel):
    chunk_id: str
    chapter_id: int | None
    text: str
    heading_path: str
    page: int | None
    score: float


class ConversationCreate(BaseModel):
    tech_stack_id: int
    title: str = ""
    style: Literal["chat", "call"] = "chat"


class ConversationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    tech_stack_id: int
    title: str
    pinned: bool = False
    locked: bool = False
    status: str
    scope_chapter_ids: list[int] | None
    preview: str = ""
    created_at: datetime

    @field_serializer("created_at")
    def _serialize_created_at(self, value: datetime) -> str:
        return utc_iso(value)


class ConversationPinRequest(BaseModel):
    pinned: bool


class ConversationLockRequest(BaseModel):
    locked: bool


class ConversationRenameRequest(BaseModel):
    title: str = Field(min_length=1, max_length=120)


class RecordDeleteRequest(BaseModel):
    conversation_ids: list[int] = Field(default_factory=list)
    evaluation_ids: list[int] = Field(default_factory=list)


class RecordDeleteOut(BaseModel):
    conversations: int
    evaluations: int


class MessageCreate(BaseModel):
    content: str = Field(min_length=1)


class QuestionCreate(BaseModel):
    difficulty: Literal["基础", "中等", "进阶"] | None = None


class MessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    role: str
    kind: str
    content: str
    question_id: int | None
    created_at: datetime

    @field_serializer("created_at")
    def _serialize_created_at(self, value: datetime) -> str:
        return utc_iso(value)


class AnswerCreate(BaseModel):
    content: str = Field(min_length=1)


class CitationSource(BaseModel):
    label: str
    material_title: str
    page: int | None
    heading_path: str
    text: str


class AnswerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    question_id: int
    content: str
    verdict: str | None
    comment: str | None
    reference_answer: str | None
    citations: list[str]
    citation_sources: list[CitationSource] = Field(default_factory=list)
    unlock_level: int


class QuestionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    chapter_id: int | None
    chapter_title: str | None = None
    stem: str
    points: list[str]
    difficulty: str
    skipped: bool
    created_at: datetime

    @field_serializer("created_at")
    def _serialize_created_at(self, value: datetime) -> str:
        return utc_iso(value)


class QuestionDetail(QuestionOut):
    answers: list[AnswerOut]


class ConversationDetail(BaseModel):
    conversation: ConversationOut
    messages: list[MessageOut]
    questions: list[QuestionDetail]


class UnlockOut(BaseModel):
    level: int
    level_name: str
    content: str


class ChapterProgressOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    order_index: int
    status: str
    answered: int
    correct: int
    threshold: int


class StackProgressOut(BaseModel):
    total_chapters: int
    mastered: int
    learning: int
    unstarted: int
    skipped: int
    progress: float
    chapters: list[ChapterProgressOut]


class EvaluationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    tech_stack_id: int
    title: str = ""
    scope: str
    chapter_id: int | None
    total: int
    label: str = ""
    dimensions: list[dict]
    evidence: list[dict]
    advice: dict
    created_at: datetime

    @field_serializer("created_at")
    def _serialize_created_at(self, value: datetime) -> str:
        return utc_iso(value)

    @model_validator(mode="after")
    def _fill_label(self) -> "EvaluationOut":
        self.label = evaluation_label(self.total)
        return self
