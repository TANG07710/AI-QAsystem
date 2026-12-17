"""user display name

Revision ID: d9b4e2c7a5f1
Revises: c3f1a7d92b64
Create Date: 2026-12-17 18:20:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "d9b4e2c7a5f1"
down_revision: Union[str, Sequence[str], None] = "c3f1a7d92b64"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch:
        batch.add_column(
            sa.Column("name", sa.String(length=64), nullable=False, server_default="")
        )


def downgrade() -> None:
    with op.batch_alter_table("users") as batch:
        batch.drop_column("name")
