"""Ticket batches: tickets made in advance for an event, with no holder email

Revision ID: 0011
Revises: 0010
"""

import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Additive: old code never reads batches and never sees a ticket without an email, because
    # only batch tickets may have none.
    op.create_table(
        "ticket_batches",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column(
            "event_id", sa.Integer, sa.ForeignKey("events.id", ondelete="RESTRICT"), nullable=False
        ),
        sa.Column("tier_name", sa.String(80), nullable=False),
        sa.Column("label", sa.String(80), nullable=False),
        sa.Column("quantity", sa.Integer, nullable=False),
        sa.Column("create_key", sa.String(64), nullable=False, unique=True),
        sa.Column("created_by", sa.Integer, sa.ForeignKey("admin_users.id", ondelete="SET NULL")),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "quantity BETWEEN 1 AND 500", name=op.f("ck_ticket_batches_quantity_bounded")
        ),
    )
    op.create_index("ix_ticket_batches_event_id", "ticket_batches", ["event_id"])
    op.add_column(
        "tickets",
        sa.Column("batch_id", sa.Integer, sa.ForeignKey("ticket_batches.id", ondelete="RESTRICT")),
    )
    op.create_index("ix_tickets_batch_id", "tickets", ["batch_id"])
    op.alter_column("tickets", "email", existing_type=sa.String(254), nullable=True)
    op.create_check_constraint(
        "holder_known", "tickets", "email IS NOT NULL OR batch_id IS NOT NULL"
    )


def downgrade() -> None:
    # Fails while batch tickets exist, which is the point: they cannot be kept without the column.
    op.drop_constraint("holder_known", "tickets", type_="check")
    op.alter_column("tickets", "email", existing_type=sa.String(254), nullable=False)
    op.drop_index("ix_tickets_batch_id", table_name="tickets")
    op.drop_column("tickets", "batch_id")
    op.drop_index("ix_ticket_batches_event_id", table_name="ticket_batches")
    op.drop_table("ticket_batches")
