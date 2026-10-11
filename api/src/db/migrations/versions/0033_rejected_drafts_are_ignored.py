"""Rejected drafts file their thread as `ignored`, not `escalated`.

Rejecting a draft used to set the thread to `escalated`, which every screen
shows in red as "needs a person". Before the relevance gate (2026-09-06) the
agent drafted replies to newsletters, so the inbox kept dozens of rejected
newsletters in red (ADR-0020: noise is never red). The route now sets
`ignored`; this re-files the threads whose only decision was a rejection.

Data only. Threads the agent escalated itself (no rejected draft) are left
alone. Downgrade restores `escalated` for the same rows.

Revision ID: 0033
Revises: 0032
Create Date: 2026-10-11
"""

from alembic import op

revision = "0033"
down_revision = "0032"
branch_labels = None
depends_on = None

_REJECTED = """
    select aq.thread_id from approval_queue aq
    where aq.decision = 'reject'
      and not exists (
        select 1 from approval_queue other
        where other.thread_id = aq.thread_id
          and (other.decision is null or other.decision <> 'reject')
      )
"""


def upgrade() -> None:
    op.execute(
        f"update email_threads set status = 'ignored' "
        f"where status = 'escalated' and id in ({_REJECTED})"
    )


def downgrade() -> None:
    op.execute(
        f"update email_threads set status = 'escalated' "
        f"where status = 'ignored' and id in ({_REJECTED})"
    )
