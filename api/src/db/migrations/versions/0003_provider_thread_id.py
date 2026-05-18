"""Rename email_threads.gmail_thread_id → provider_thread_id.

The column stores a thread identifier from whichever email provider the carrier
uses (Gmail, Outlook, IMAP). Naming it gmail_thread_id was wrong — an Outlook
carrier's conversationId would be stored here too.

Revision ID: 0003
Revises: 0002
Create Date: 2026-05-18
"""

from typing import Sequence, Union

from alembic import op

revision: str = "0003"
down_revision: Union[str, None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # The UNIQUE constraint was created on the column name — drop and recreate it.
    op.execute("""
        ALTER TABLE email_threads
            DROP CONSTRAINT IF EXISTS email_threads_gmail_thread_id_key;
    """)
    op.execute("""
        ALTER TABLE email_threads
            RENAME COLUMN gmail_thread_id TO provider_thread_id;
    """)
    op.execute("""
        ALTER TABLE email_threads
            ADD CONSTRAINT email_threads_provider_thread_id_key UNIQUE (provider_thread_id);
    """)


def downgrade() -> None:
    op.execute("""
        ALTER TABLE email_threads
            DROP CONSTRAINT IF EXISTS email_threads_provider_thread_id_key;
    """)
    op.execute("""
        ALTER TABLE email_threads
            RENAME COLUMN provider_thread_id TO gmail_thread_id;
    """)
    op.execute("""
        ALTER TABLE email_threads
            ADD CONSTRAINT email_threads_gmail_thread_id_key UNIQUE (gmail_thread_id);
    """)
