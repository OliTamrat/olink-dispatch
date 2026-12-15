"""Rate confirmations read from the inbox.

A broker's rate confirmation usually arrives as a PDF in reply to the
dispatcher's "please send the rate con". The reader keeps each one it finds:
the file, what it says, how it differs from the offer the carrier agreed to,
and the approval item it raised.

* `agreed_rate` becomes nullable: a PDF the reader could not read a total from
  is still kept and shown, so nobody accepts it without looking.
* New columns tie the row to its email, file and approval item, and hold what
  was read (`extracted`) and what differs (`differences`).
* One row per file per email, so a repeated push never queues it twice.

The table already has row-level security (0021).

Also fixes the email_threads intent check: since 0001 it allowed 'rate_con',
but the classifier names the intent 'rate_confirmation', so saving that intent
on a thread broke the check and the email went to the dead-letter table
instead of the approval queue. Both names are allowed now.

Additive except the nullability change and the widened check.

Revision ID: 0040
Revises: 0039
Create Date: 2026-12-15
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision = "0040"
down_revision = "0039"
branch_labels = None
depends_on = None


_INTENTS_OLD = "'info_request','load_offer','rate_con','check_call','document_request','other'"
_INTENTS_NEW = (
    "'info_request','load_offer','rate_con','rate_confirmation','check_call',"
    "'document_request','other'"
)


def _intent_check(values: str) -> None:
    # 0001 made the check inline, so Postgres named it email_threads_intent_check;
    # a database built from the models has it as ck_thread_intent.
    op.execute("ALTER TABLE email_threads DROP CONSTRAINT IF EXISTS email_threads_intent_check")
    op.execute("ALTER TABLE email_threads DROP CONSTRAINT IF EXISTS ck_thread_intent")
    op.execute(f"ALTER TABLE email_threads ADD CONSTRAINT ck_thread_intent CHECK (intent IN ({values}))")


def upgrade() -> None:
    _intent_check(_INTENTS_NEW)
    op.alter_column("rate_confirmations", "agreed_rate", existing_type=sa.Numeric(10, 2), nullable=True)
    op.add_column(
        "rate_confirmations",
        sa.Column(
            "email_thread_id",
            UUID(as_uuid=True),
            sa.ForeignKey("email_threads.id", ondelete="SET NULL"),
        ),
    )
    op.add_column("rate_confirmations", sa.Column("source_message_id", sa.Text()))
    op.add_column("rate_confirmations", sa.Column("file_name", sa.Text()))
    op.add_column("rate_confirmations", sa.Column("storage_path", sa.Text()))
    op.add_column("rate_confirmations", sa.Column("file_sha256", sa.Text()))
    op.add_column("rate_confirmations", sa.Column("load_number", sa.Text()))
    op.add_column("rate_confirmations", sa.Column("extracted", JSONB()))
    op.add_column("rate_confirmations", sa.Column("differences", JSONB()))
    op.add_column(
        "rate_confirmations",
        sa.Column(
            "approval_id",
            UUID(as_uuid=True),
            sa.ForeignKey("approval_queue.id", ondelete="SET NULL"),
        ),
    )
    op.add_column("rate_confirmations", sa.Column("dispute_reason", sa.Text()))
    op.create_index(
        "uq_rate_cons_source_file",
        "rate_confirmations",
        ["carrier_id", "source_message_id", "file_name"],
        unique=True,
        postgresql_where=sa.text("source_message_id IS NOT NULL"),
    )
    op.create_index("idx_rate_cons_thread", "rate_confirmations", ["email_thread_id"])


def downgrade() -> None:
    op.drop_index("idx_rate_cons_thread", table_name="rate_confirmations")
    op.drop_index("uq_rate_cons_source_file", table_name="rate_confirmations")
    for col in (
        "dispute_reason",
        "approval_id",
        "differences",
        "extracted",
        "load_number",
        "file_sha256",
        "storage_path",
        "file_name",
        "source_message_id",
        "email_thread_id",
    ):
        op.drop_column("rate_confirmations", col)
    # Rows the reader kept without a readable total cannot satisfy NOT NULL.
    op.execute("DELETE FROM rate_confirmations WHERE agreed_rate IS NULL")
    op.alter_column("rate_confirmations", "agreed_rate", existing_type=sa.Numeric(10, 2), nullable=False)
    op.execute("UPDATE email_threads SET intent = 'rate_con' WHERE intent = 'rate_confirmation'")
    _intent_check(_INTENTS_OLD)
