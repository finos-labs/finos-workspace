import sqlalchemy as sa

from alembic import op  # type: ignore

revision = "e532f0e10f0f"
down_revision = "823ccb50781a"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("role_mcp_access", schema=None) as batch_op:
        batch_op.add_column(sa.Column("server_name", sa.String(length=200), nullable=True))


def downgrade():
    with op.batch_alter_table("role_mcp_access", schema=None) as batch_op:
        batch_op.drop_column("server_name")
