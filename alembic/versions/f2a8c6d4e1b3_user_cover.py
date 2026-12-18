"""user cover image

Revision ID: f2a8c6d4e1b3
Revises: d9b4e2c7a5f1
Create Date: 2026-12-18 10:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "f2a8c6d4e1b3"
down_revision: Union[str, Sequence[str], None] = "d9b4e2c7a5f1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch:
        batch.add_column(sa.Column("cover", sa.String(length=256), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("users") as batch:
        batch.drop_column("cover")
