"""Add load_documents table for file attachments per load.

Revision ID: 0008_load_documents
Revises: 0007_specreq_to_text
Create Date: 2026-05-25
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "0008_load_documents"
down_revision = "0007_specreq_to_text"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "load_documents",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("carrier_id", UUID(as_uuid=True), sa.ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("load_id", UUID(as_uuid=True), sa.ForeignKey("loads.id", ondelete="CASCADE"), nullable=False),
        sa.Column("file_name", sa.Text, nullable=False),
        sa.Column("storage_path", sa.Text, nullable=False),
        sa.Column("content_type", sa.Text, nullable=True),
        sa.Column("file_size_bytes", sa.Integer, nullable=True),
        sa.Column("uploaded_by_user_id", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.TIMESTAMP(timezone=True), server_default=sa.text("now()"), nullable=False),
    )
    op.create_index("ix_load_documents_load_id", "load_documents", ["load_id"])
    op.create_index("ix_load_documents_carrier_id", "load_documents", ["carrier_id"])


def downgrade() -> None:
    op.drop_index("ix_load_documents_carrier_id", "load_documents")
    op.drop_index("ix_load_documents_load_id", "load_documents")
    op.drop_table("load_documents")
