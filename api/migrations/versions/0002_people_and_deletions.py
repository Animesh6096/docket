"""people and deletions"""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"


def upgrade() -> None:
    # Everyone could do everything until now, so the accounts that exist stay able to.
    op.add_column("users", sa.Column("role", sa.Text(), nullable=False, server_default="admin"))
    op.alter_column("users", "role", server_default=None)
    op.execute("UPDATE users SET email = lower(email)")
    op.create_table(
        "deletions",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("document_name", sa.Text(), nullable=False),
        sa.Column("invoices", sa.Integer(), nullable=False),
        sa.Column("actor", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )


def downgrade() -> None:
    op.drop_table("deletions")
    op.drop_column("users", "role")
