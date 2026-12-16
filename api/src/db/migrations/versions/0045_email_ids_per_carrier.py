"""Email thread and message ids are unique per carrier, not across all carriers.

A provider's thread id (Gmail threadId, Outlook conversationId) is unique only
inside one mailbox. With a second carrier, the global UNIQUE on
`email_threads.provider_thread_id` could make one carrier's mail collide with
another's, and the global UNIQUE on `email_messages.gmail_message_id` made the
idempotent insert drop a second carrier's copy of the same message.

* email_threads: UNIQUE (provider_thread_id) becomes
  UNIQUE (carrier_id, provider_thread_id).
* email_messages: UNIQUE (gmail_message_id) becomes
  UNIQUE (thread_id, gmail_message_id). email_messages has no carrier_id; its
  thread belongs to exactly one carrier, so this is per carrier too, and a
  provider message lives in one thread.

Safe on existing data: every row already satisfies the old, stricter global
constraint, so it satisfies the new per-carrier one. Nothing is dropped but the
old constraints, which are found by their column rather than assumed by name.
The downgrade restores the global constraints and fails, changing nothing, if
two carriers have since stored the same id.

Revision ID: 0045
Revises: 0044
Create Date: 2026-12-16
"""

from alembic import op

revision = "0045"
down_revision = "0044"
branch_labels = None
depends_on = None


def _drop_single_column_unique(table: str, column: str) -> None:
    """Drop every UNIQUE constraint on exactly `table(column)`, whatever its name."""
    op.execute(f"""
        DO $$
        DECLARE c record;
        BEGIN
            FOR c IN
                SELECT con.conname
                FROM pg_constraint con
                JOIN pg_class rel ON rel.oid = con.conrelid
                JOIN pg_namespace ns ON ns.oid = rel.relnamespace
                WHERE rel.relname = '{table}'
                  AND ns.nspname = current_schema()
                  AND con.contype = 'u'
                  AND array_length(con.conkey, 1) = 1
                  AND con.conkey[1] = (
                      SELECT attnum FROM pg_attribute
                      WHERE attrelid = rel.oid AND attname = '{column}'
                  )
            LOOP
                EXECUTE format('ALTER TABLE {table} DROP CONSTRAINT %I', c.conname);
            END LOOP;
        END $$;
    """)


def upgrade() -> None:
    _drop_single_column_unique("email_threads", "provider_thread_id")
    op.create_unique_constraint(
        "uq_email_threads_carrier_thread", "email_threads", ["carrier_id", "provider_thread_id"]
    )
    _drop_single_column_unique("email_messages", "gmail_message_id")
    op.create_unique_constraint(
        "uq_email_messages_thread_msg", "email_messages", ["thread_id", "gmail_message_id"]
    )


def downgrade() -> None:
    op.drop_constraint("uq_email_messages_thread_msg", "email_messages", type_="unique")
    op.create_unique_constraint(
        "email_messages_gmail_message_id_key", "email_messages", ["gmail_message_id"]
    )
    op.drop_constraint("uq_email_threads_carrier_thread", "email_threads", type_="unique")
    op.create_unique_constraint(
        "email_threads_provider_thread_id_key", "email_threads", ["provider_thread_id"]
    )
