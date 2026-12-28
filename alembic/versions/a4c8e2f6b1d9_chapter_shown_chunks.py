"""chapter shown chunks for automatic status

Revision ID: a4c8e2f6b1d9
Revises: f2a8c6d4e1b3
Create Date: 2026-12-28 15:30:00.000000

"""

import json
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "a4c8e2f6b1d9"
down_revision: Union[str, Sequence[str], None] = "f2a8c6d4e1b3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    conn = op.get_bind()
    old_mastered = {
        row[0]
        for row in conn.execute(sa.text("SELECT id FROM chapters WHERE status = '已掌握'"))
    }
    chunk_by_chroma = {
        chroma_id: chapter_id
        for chroma_id, chapter_id in conn.execute(
            sa.text("SELECT chroma_id, chapter_id FROM chunks")
        )
    }
    chunks_by_chapter: dict[int, set[str]] = {}
    for chroma_id, chapter_id in chunk_by_chroma.items():
        chunks_by_chapter.setdefault(chapter_id, set()).add(chroma_id)
    seen: dict[int, set[str]] = {}
    for (ids_json,) in conn.execute(sa.text("SELECT chunk_ids FROM questions")):
        if not ids_json:
            continue
        try:
            chunk_ids = json.loads(ids_json)
        except ValueError:
            continue
        for chroma_id in chunk_ids:
            chapter_id = chunk_by_chroma.get(chroma_id)
            if chapter_id is not None:
                seen.setdefault(chapter_id, set()).add(chroma_id)
    for chapter_id in old_mastered:
        seen[chapter_id] = set(chunks_by_chapter.get(chapter_id, set()))

    with op.batch_alter_table("chapters") as batch:
        batch.add_column(sa.Column("shown_chunk_ids", sa.JSON(), nullable=True))
        batch.drop_column("marked_by_user")
        batch.drop_column("status")

    for chapter_id, chroma_ids in seen.items():
        conn.execute(
            sa.text("UPDATE chapters SET shown_chunk_ids = :ids WHERE id = :id"),
            {"ids": json.dumps(sorted(chroma_ids)), "id": chapter_id},
        )


def downgrade() -> None:
    with op.batch_alter_table("chapters") as batch:
        batch.add_column(
            sa.Column("status", sa.String(length=16), nullable=False, server_default="未学")
        )
        batch.add_column(
            sa.Column("marked_by_user", sa.Boolean(), nullable=False, server_default=sa.false())
        )
        batch.drop_column("shown_chunk_ids")
