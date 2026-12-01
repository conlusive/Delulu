"""Add online orders and link tickets to them

Revision ID: 0006
Revises: 0005
"""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "orders",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("reference", sa.String(length=32), nullable=False),
        sa.Column("request_key", sa.String(length=64), nullable=True),
        sa.Column("event_id", sa.Integer(), nullable=False),
        sa.Column("tier_name", sa.String(length=80), nullable=False),
        sa.Column("price_uah", sa.Integer(), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("amount_uah", sa.Integer(), nullable=False),
        sa.Column("email", sa.String(length=254), nullable=False),
        sa.Column("status", sa.String(length=16), server_default="pending", nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("refunded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("provider_status", sa.String(length=32), nullable=True),
        sa.CheckConstraint("email = lower(email)", name=op.f("ck_orders_email_lowercase")),
        sa.CheckConstraint(
            "status IN ('pending', 'paid', 'expired', 'declined', 'refund_needed', 'refunded')",
            name=op.f("ck_orders_status_known"),
        ),
        sa.CheckConstraint("quantity BETWEEN 1 AND 6", name=op.f("ck_orders_quantity_range")),
        sa.CheckConstraint("price_uah > 0", name=op.f("ck_orders_price_positive")),
        sa.CheckConstraint(
            "amount_uah = price_uah * quantity", name=op.f("ck_orders_amount_matches")
        ),
        sa.CheckConstraint(
            "(status = 'refunded') = (refunded_at IS NOT NULL)",
            name=op.f("ck_orders_refund_time"),
        ),
        sa.ForeignKeyConstraint(
            ["event_id"], ["events.id"], name=op.f("fk_orders_event_id_events"), ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_orders")),
        sa.UniqueConstraint("reference", name=op.f("uq_orders_reference")),
        sa.UniqueConstraint("request_key", name=op.f("uq_orders_request_key")),
    )
    op.create_index("ix_orders_email_status", "orders", ["email", "status"])
    op.create_index(
        "ix_orders_event_id_tier_name_status", "orders", ["event_id", "tier_name", "status"]
    )

    op.add_column("tickets", sa.Column("order_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        op.f("fk_tickets_order_id_orders"),
        "tickets",
        "orders",
        ["order_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index("ix_tickets_order_id", "tickets", ["order_id"])


def downgrade() -> None:
    # Drops every order and the link from tickets: only run it on a database where that is fine.
    op.drop_index("ix_tickets_order_id", table_name="tickets")
    op.drop_constraint(op.f("fk_tickets_order_id_orders"), "tickets", type_="foreignkey")
    op.drop_column("tickets", "order_id")
    op.drop_index("ix_orders_event_id_tier_name_status", table_name="orders")
    op.drop_index("ix_orders_email_status", table_name="orders")
    op.drop_table("orders")
