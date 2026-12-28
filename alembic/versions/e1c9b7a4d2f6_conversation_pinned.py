"""conversation pinned

Revision ID: e1c9b7a4d2f6
Revises: b7e3d1c9f2a4
Create Date: 2026-12-28 21:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "e1c9b7a4d2f6"
down_revision: Union[str, Sequence[str], None] = "b7e3d1c9f2a4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("conversations") as batch:
        batch.add_column(
            sa.Column("pinned", sa.Boolean(), nullable=False, server_default=sa.false())
        )


def downgrade() -> None:
    with op.batch_alter_table("conversations") as batch:
        batch.drop_column("pinned")
