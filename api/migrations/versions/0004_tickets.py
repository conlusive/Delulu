"""Add issued tickets and an optional capacity per ticket tier

Revision ID: 0004
Revises: 0003
"""

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("ticket_tiers", sa.Column("capacity", sa.Integer(), nullable=True))
    op.create_check_constraint(
        op.f("ck_ticket_tiers_capacity_non_negative"),
        "ticket_tiers",
        "capacity IS NULL OR capacity >= 0",
    )
    op.create_unique_constraint(
        op.f("uq_ticket_tiers_event_id_name"), "ticket_tiers", ["event_id", "name"]
    )

    op.create_table(
        "tickets",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("event_id", sa.Integer(), nullable=False),
        sa.Column("tier_name", sa.String(length=80), nullable=False),
        sa.Column("price_uah", sa.Integer(), nullable=False),
        sa.Column("email", sa.String(length=254), nullable=False),
        sa.Column("status", sa.String(length=16), server_default="valid", nullable=False),
        sa.Column("issue_key", sa.String(length=64), nullable=True),
        sa.Column("issued_by", sa.Integer(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("email = lower(email)", name=op.f("ck_tickets_email_lowercase")),
        sa.CheckConstraint(
            "status IN ('valid', 'cancelled')", name=op.f("ck_tickets_status_known")
        ),
        sa.CheckConstraint("price_uah >= 0", name=op.f("ck_tickets_price_non_negative")),
        sa.CheckConstraint(
            "(status = 'cancelled') = (cancelled_at IS NOT NULL)",
            name=op.f("ck_tickets_cancel_time"),
        ),
        sa.ForeignKeyConstraint(
            ["event_id"],
            ["events.id"],
            name=op.f("fk_tickets_event_id_events"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["issued_by"],
            ["admin_users.id"],
            name=op.f("fk_tickets_issued_by_admin_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_tickets")),
        sa.UniqueConstraint("code", name=op.f("uq_tickets_code")),
        sa.UniqueConstraint("issue_key", name=op.f("uq_tickets_issue_key")),
    )
    op.create_index("ix_tickets_email", "tickets", ["email"])
    op.create_index("ix_tickets_event_id_tier_name", "tickets", ["event_id", "tier_name"])

    # Only the backend (the table owner) reads and writes; Supabase-style API roles get nothing.
    op.execute("ALTER TABLE tickets ENABLE ROW LEVEL SECURITY")
    op.execute(
        """
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                REVOKE ALL ON TABLE tickets FROM anon;
                REVOKE ALL ON SEQUENCE tickets_id_seq FROM anon;
            END IF;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                REVOKE ALL ON TABLE tickets FROM authenticated;
                REVOKE ALL ON SEQUENCE tickets_id_seq FROM authenticated;
            END IF;
        END
        $$
        """
    )


def downgrade() -> None:
    # Drops every issued ticket: only run it on a database where that loss is acceptable.
    op.drop_index("ix_tickets_event_id_tier_name", table_name="tickets")
    op.drop_index("ix_tickets_email", table_name="tickets")
    op.drop_table("tickets")
    op.drop_constraint(op.f("uq_ticket_tiers_event_id_name"), "ticket_tiers", type_="unique")
    op.drop_constraint(op.f("ck_ticket_tiers_capacity_non_negative"), "ticket_tiers", type_="check")
    op.drop_column("ticket_tiers", "capacity")
