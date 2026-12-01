"""Add optional guest passwords and their failed-attempt log

Revision ID: 0007
Revises: 0006
"""

import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Nullable: guests who signed in by email code keep working without a password.
    op.add_column("users", sa.Column("password_hash", sa.String(length=255), nullable=True))
    op.create_table(
        "guest_login_failures",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("email", sa.String(length=254), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_guest_login_failures")),
    )
    op.create_index(
        "ix_guest_login_failures_email_created_at",
        "guest_login_failures",
        ["email", "created_at"],
    )
    op.execute("ALTER TABLE guest_login_failures ENABLE ROW LEVEL SECURITY")
    op.execute(
        """
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                REVOKE ALL ON TABLE guest_login_failures FROM anon;
            END IF;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                REVOKE ALL ON TABLE guest_login_failures FROM authenticated;
            END IF;
        END
        $$
        """
    )


def downgrade() -> None:
    # Dropping the column deletes every guest password; guests can set a new one by email code.
    op.drop_index("ix_guest_login_failures_email_created_at", table_name="guest_login_failures")
    op.drop_table("guest_login_failures")
    op.drop_column("users", "password_hash")
