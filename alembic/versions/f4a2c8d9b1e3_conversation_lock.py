"""conversation lock and manual title

Revision ID: f4a2c8d9b1e3
Revises: e1c9b7a4d2f6
Create Date: 2026-12-28 23:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "f4a2c8d9b1e3"
down_revision: Union[str, Sequence[str], None] = "e1c9b7a4d2f6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("conversations") as batch:
        batch.add_column(
            sa.Column("title_manual", sa.Boolean(), nullable=False, server_default=sa.false())
        )
        batch.add_column(
            sa.Column("locked", sa.Boolean(), nullable=False, server_default=sa.false())
        )


def downgrade() -> None:
    with op.batch_alter_table("conversations") as batch:
        batch.drop_column("locked")
        batch.drop_column("title_manual")
