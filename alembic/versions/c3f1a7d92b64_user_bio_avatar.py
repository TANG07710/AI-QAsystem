"""user bio and avatar

Revision ID: c3f1a7d92b64
Revises: ddae0bb1261d
Create Date: 2026-12-17 12:10:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c3f1a7d92b64"
down_revision: Union[str, Sequence[str], None] = "ddae0bb1261d"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch:
        batch.add_column(
            sa.Column("bio", sa.String(length=160), nullable=False, server_default="")
        )
        batch.add_column(sa.Column("avatar", sa.String(length=256), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("users") as batch:
        batch.drop_column("avatar")
        batch.drop_column("bio")
