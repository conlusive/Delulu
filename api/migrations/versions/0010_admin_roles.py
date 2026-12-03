"""Admin roles: a scanner account that can only work the door

Revision ID: 0010
Revises: 0009
"""

import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Additive: every existing account becomes an admin, old code ignores the column.
    op.add_column(
        "admin_users",
        sa.Column("role", sa.String(16), nullable=False, server_default="admin"),
    )
    op.create_check_constraint("role_known", "admin_users", "role IN ('admin', 'scanner')")


def downgrade() -> None:
    op.drop_constraint("role_known", "admin_users", type_="check")
    op.drop_column("admin_users", "role")
