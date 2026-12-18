from pathlib import Path

from sqlalchemy.orm import Session

from app.config import settings
from app.models import Chapter, Chunk, Material, TechStack, UsageLog
from app.services.analysis import analyze_document
from app.services.chapterizer import summarize_title, whole_chapter
from app.services.chunker import chunk_blocks
from app.services.embedder import Embedder
from app.services.parser import ParsedDocument, parse_file, parse_url
from app.services.vectorstore import VectorStore


def parse_material(material: Material) -> ParsedDocument:
    if material.source_type == "url":
        return parse_url(material.url)
    return parse_file(Path(material.file_path))


def propose_chapters(
    session: Session, material: Material, embedder: Embedder, store: VectorStore
) -> list[Chapter]:
    document = parse_material(material)
    if material.source_type == "url" and document.title and material.title == material.url:
        material.title = document.title
    stack = session.get(TechStack, material.tech_stack_id)
    where = {
        "$and": [
            {"tech_stack_id": str(material.tech_stack_id)},
            {"material_id": {"$ne": material.id}},
        ]
    }
    stack_name = stack.name if stack else ""
    analysis = analyze_document(document, embedder, stack_name, store, material.user_id, where)
    material.analysis = analysis.as_dict()

    title, usage = summarize_title(document, stack_name)
    if usage is not None:
        session.add(UsageLog(user_id=material.user_id, task="chapter", **usage))
    drafts = whole_chapter(title or document.title or material.title, len(document.blocks))
    session.query(Chapter).filter(Chapter.material_id == material.id).delete()
    chapters = [
        Chapter(
            tech_stack_id=material.tech_stack_id,
            material_id=material.id,
            title=draft.title,
            order_index=order,
            block_start=draft.block_start,
            block_end=draft.block_end,
        )
        for order, draft in enumerate(drafts)
    ]
    session.add_all(chapters)
    material.status = "awaiting_confirm"
    material.error = None
    session.commit()
    return chapters


def index_material(
    session: Session, material: Material, embedder: Embedder, store: VectorStore
) -> int:
    document = parse_material(material)
    chapters = (
        session.query(Chapter)
        .filter(Chapter.material_id == material.id)
        .order_by(Chapter.order_index)
        .all()
    )
    existing = session.query(Chunk).filter(Chunk.material_id == material.id).all()
    store.delete(material.user_id, [chunk.chroma_id for chunk in existing])
    session.query(Chunk).filter(Chunk.material_id == material.id).delete()

    total = 0
    for chapter in chapters:
        blocks = document.blocks[chapter.block_start : chapter.block_end]
        chunks = chunk_blocks(
            blocks,
            embedder.count_tokens,
            settings.chunk_target_tokens,
            settings.chunk_max_tokens,
            settings.chunk_overlap_tokens,
        )
        if not chunks:
            continue
        chroma_ids = [f"m{material.id}-c{chapter.id}-{index}" for index in range(len(chunks))]
        store.upsert(
            material.user_id,
            chroma_ids,
            embedder.embed([chunk.text for chunk in chunks]),
            [chunk.text for chunk in chunks],
            [
                {
                    "tech_stack_id": str(material.tech_stack_id),
                    "chapter_id": chapter.id,
                    "material_id": material.id,
                    "heading_path": " / ".join(chunk.heading_path),
                    "page": chunk.page or 0,
                    "token_count": chunk.token_count,
                }
                for chunk in chunks
            ],
        )
        session.add_all(
            Chunk(
                material_id=material.id,
                chapter_id=chapter.id,
                chroma_id=chroma_id,
                text=chunk.text,
                heading_path=" / ".join(chunk.heading_path),
                page=chunk.page,
                token_count=chunk.token_count,
            )
            for chroma_id, chunk in zip(chroma_ids, chunks)
        )
        total += len(chunks)

    material.status = "ready"
    material.error = None
    session.commit()
    return total
