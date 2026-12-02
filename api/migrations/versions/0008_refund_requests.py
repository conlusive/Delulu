"""Let a guest ask for a refund: the time of the request on the order

Revision ID: 0008
Revises: 0007
"""

import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Nullable and unused by old code, so the column can ship before the code that sets it.
    op.add_column(
        "orders", sa.Column("refund_requested_at", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("orders", "refund_requested_at")
