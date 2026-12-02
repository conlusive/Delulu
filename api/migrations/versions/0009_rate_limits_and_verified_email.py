"""Per-client rate limits and the time an email was proven

Revision ID: 0009
Revises: 0008
"""

import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Both changes are additive: old code ignores the column and the table.
    op.add_column(
        "users", sa.Column("email_verified_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.create_table(
        "rate_hits",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("kind", sa.String(40), nullable=False),
        sa.Column("key", sa.String(80), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )
    op.create_index("ix_rate_hits_kind_key_created_at", "rate_hits", ["kind", "key", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_rate_hits_kind_key_created_at", table_name="rate_hits")
    op.drop_table("rate_hits")
    op.drop_column("users", "email_verified_at")
