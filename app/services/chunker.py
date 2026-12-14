import re
from collections.abc import Callable, Iterator
from dataclasses import dataclass

from app.services.parser import TextBlock

_SENTENCE_BOUNDARY = re.compile(r"(?<=[。！？.!?\n])")


@dataclass
class Chunk:
    text: str
    heading_path: tuple[str, ...]
    page: int | None
    token_count: int


def _split_long(text: str, count_tokens: Callable[[str], int], max_tokens: int) -> Iterator[str]:
    current: list[str] = []
    current_tokens = 0
    for part in _SENTENCE_BOUNDARY.split(text):
        if not part:
            continue
        part_tokens = count_tokens(part)
        if current and current_tokens + part_tokens > max_tokens:
            yield "".join(current)
            current, current_tokens = [], 0
        current.append(part)
        current_tokens += part_tokens
    if current:
        yield "".join(current)


def chunk_blocks(
    blocks: list[TextBlock],
    count_tokens: Callable[[str], int],
    target_tokens: int,
    max_tokens: int,
    overlap_tokens: int,
) -> list[Chunk]:
    chunks: list[Chunk] = []
    buffer: list[TextBlock] = []
    buffer_tokens = 0

    def emit() -> None:
        nonlocal buffer, buffer_tokens
        if not buffer:
            return
        text = "\n\n".join(block.text for block in buffer)
        chunks.append(
            Chunk(
                text=text,
                heading_path=buffer[0].heading_path,
                page=buffer[0].page,
                token_count=count_tokens(text),
            )
        )
        tail: list[TextBlock] = []
        tail_tokens = 0
        for block in reversed(buffer):
            block_tokens = count_tokens(block.text)
            if tail_tokens + block_tokens > overlap_tokens:
                break
            tail.insert(0, block)
            tail_tokens += block_tokens
        buffer, buffer_tokens = tail, tail_tokens

    for block in blocks:
        block_tokens = count_tokens(block.text)
        if block_tokens > max_tokens:
            emit()
            buffer, buffer_tokens = [], 0
            for piece in _split_long(block.text, count_tokens, max_tokens):
                chunks.append(
                    Chunk(
                        text=piece,
                        heading_path=block.heading_path,
                        page=block.page,
                        token_count=count_tokens(piece),
                    )
                )
            continue
        boundary_changed = bool(buffer) and (
            buffer[-1].heading_path != block.heading_path or buffer[-1].page != block.page
        )
        if buffer and (boundary_changed or buffer_tokens + block_tokens > target_tokens):
            emit()
            if boundary_changed:
                buffer, buffer_tokens = [], 0
        buffer.append(block)
        buffer_tokens += block_tokens
    emit()
    return chunks
