import re
from dataclasses import dataclass

from app.services import llm
from app.services.parser import ParsedDocument
from app.services.prompts import CHAPTER_TITLE_SYSTEM, CHAPTER_TITLE_TASK

TITLE_MAX_CHARS = 24
EXCERPT_BLOCKS = 8
EXCERPT_BLOCK_CHARS = 200
_TITLE_TRIM = "《》「」『』\"'“”‘’。．.：:，,；;、 \t\n"
_LEADING_INDEX = re.compile(r"^(第?\s*\d+\s*[章节.、)）:：]\s*)+")


@dataclass
class ChapterDraft:
    title: str
    block_start: int
    block_end: int


def whole_chapter(title: str, block_count: int) -> list[ChapterDraft]:
    """一份资料对应一个知识点章节，不再按网页目录拆成多章。"""
    if block_count <= 0:
        return []
    return [ChapterDraft(title or "未命名章节", 0, block_count)]


def _clean_title(raw: str) -> str:
    title = " ".join(raw.strip().splitlines()).strip()
    title = _LEADING_INDEX.sub("", title).strip(_TITLE_TRIM)
    return " ".join(title.split())[:TITLE_MAX_CHARS]


def _excerpt(document: ParsedDocument) -> str:
    blocks = document.blocks
    if not blocks:
        return ""
    step = max(1, len(blocks) // EXCERPT_BLOCKS)
    picked = blocks[::step][:EXCERPT_BLOCKS]
    lines = []
    if document.title:
        lines.append(f"网页标题：{document.title}")
    lines.append("正文节选：")
    lines.extend(block.text[:EXCERPT_BLOCK_CHARS] for block in picked)
    return "\n".join(lines)


def summarize_title(
    document: ParsedDocument, stack_name: str
) -> tuple[str | None, dict | None]:
    excerpt = _excerpt(document)
    if not excerpt:
        return None, None
    intro = f"所属技术栈：{stack_name}\n" if stack_name else ""
    messages = [
        {"role": "system", "content": CHAPTER_TITLE_SYSTEM},
        {
            "role": "user",
            "content": f"<document>\n{intro}{excerpt}\n</document>\n\n{CHAPTER_TITLE_TASK}",
        },
    ]
    data, usage = None, None
    try:
        for event in llm.stream_json(
            messages, max_tokens=200, retries=1, required=("title",), temperature=0.2
        ):
            if "data" in event:
                data, usage = event["data"], event["usage"]
    except (llm.ModelFormatError, llm.ModelUnavailableError):
        return None, None
    value = data.get("title") if data else None
    if not isinstance(value, str):
        return None, usage
    title = _clean_title(value)
    return (title or None), usage
