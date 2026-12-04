"""replace user role with viewer

Revision ID: f3b9d6a2c4e1
Revises: e8a4c1f7b2d9
Create Date: 2026-12-04 21:00:00.000000

#61 gave every account the role "user". #70 defines admin, analyst and viewer, so
existing "user" accounts become least-privileged viewers. Promote them afterwards with
``python -m backend.scripts.manage_users set-role``.
"""

from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "f3b9d6a2c4e1"
down_revision: Union[str, Sequence[str], None] = "e8a4c1f7b2d9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("UPDATE users SET role = 'viewer' WHERE role = 'user'")


def downgrade() -> None:
    """Downgrade schema. Lossy: every non-admin account returns to the single #61 role."""
    op.execute("UPDATE users SET role = 'user' WHERE role IN ('viewer', 'analyst')")
