from collections.abc import Callable
from dataclasses import dataclass

from app.services.parser import ParsedDocument

TITLE_MAX_CHARS = 24
HEADING_MAX_LEVEL = 2


@dataclass
class ChapterDraft:
    title: str
    block_start: int
    block_end: int
    level: int


def _title_from(text: str) -> str:
    first_line = text.strip().splitlines()[0].strip().lstrip("#").strip()
    return first_line[:TITLE_MAX_CHARS] or "未命名章节"


def _chapter_paths(
    toc: list[tuple[int, str, int]], max_level: int
) -> list[tuple[tuple[str, ...], str, int]]:
    stack: list[tuple[int, str]] = []
    chapters: list[tuple[tuple[str, ...], str, int]] = []
    for level, title, _page in toc:
        while stack and stack[-1][0] >= level:
            stack.pop()
        stack.append((level, title))
        if level <= max_level:
            chapters.append((tuple(item[1] for item in stack), title, level))
    return chapters


def divide_by_headings(
    document: ParsedDocument, max_level: int = HEADING_MAX_LEVEL
) -> list[ChapterDraft]:
    meta = _chapter_paths(document.toc, max_level)
    if len(meta) < 2:
        return []

    assignments: list[int | None] = []
    for block in document.blocks:
        matched, matched_length = None, 0
        for index, (path, _title, _level) in enumerate(meta):
            if len(path) > matched_length and block.heading_path[: len(path)] == path:
                matched, matched_length = index, len(path)
        assignments.append(matched)

    runs: list[tuple[int, int, int | None]] = []
    current, start = None, 0
    for position, assignment in enumerate(assignments):
        if assignment != current:
            if position > start:
                runs.append((start, position, current))
            current, start = assignment, position
    if assignments:
        runs.append((start, len(assignments), current))

    drafts = []
    for start, end, index in runs:
        if index is None:
            drafts.append(ChapterDraft("概述", start, end, 1))
        else:
            _path, title, level = meta[index]
            drafts.append(ChapterDraft(title, start, end, level))
    return drafts


def divide_by_window(
    document: ParsedDocument, count_tokens: Callable[[str], int], window_tokens: int
) -> list[ChapterDraft]:
    blocks = document.blocks
    drafts: list[ChapterDraft] = []
    start, tokens = 0, 0
    for index, block in enumerate(blocks):
        block_tokens = count_tokens(block.text)
        if tokens + block_tokens > window_tokens and index > start:
            drafts.append(ChapterDraft(_title_from(blocks[start].text), start, index, 1))
            start, tokens = index, 0
        tokens += block_tokens
    if blocks:
        drafts.append(ChapterDraft(_title_from(blocks[start].text), start, len(blocks), 1))
    return drafts


def divide_chapters(
    document: ParsedDocument,
    count_tokens: Callable[[str], int],
    window_tokens: int = 800,
    max_level: int = HEADING_MAX_LEVEL,
) -> list[ChapterDraft]:
    return divide_by_headings(document, max_level) or divide_by_window(
        document, count_tokens, window_tokens
    )
