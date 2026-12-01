"""Record when a ticket was checked in at the door

Revision ID: 0005
Revises: 0004
"""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("tickets", sa.Column("checked_in_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("tickets", sa.Column("checked_in_by", sa.Integer(), nullable=True))
    op.create_foreign_key(
        op.f("fk_tickets_checked_in_by_admin_users"),
        "tickets",
        "admin_users",
        ["checked_in_by"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_check_constraint(
        op.f("ck_tickets_checked_in_is_valid"),
        "tickets",
        "status = 'valid' OR checked_in_at IS NULL",
    )


def downgrade() -> None:
    # Drops the record of who has already entered: only run it on a database where that is fine.
    op.drop_constraint(op.f("ck_tickets_checked_in_is_valid"), "tickets", type_="check")
    op.drop_constraint(op.f("fk_tickets_checked_in_by_admin_users"), "tickets", type_="foreignkey")
    op.drop_column("tickets", "checked_in_by")
    op.drop_column("tickets", "checked_in_at")
