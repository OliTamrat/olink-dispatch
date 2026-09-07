"""Apply the relevance gate to email threads that predate it.

Before `services/relevance.py` existed, every message that landed in a watched
INBOX was classified and given a drafted reply. On a mailbox connected for
testing that produced 990 threads — Coinbase receipts, Indeed alerts, Medium
digests, USPS notices — and a 982-item approval queue no dispatcher could use.

This marks those threads `ignored` so they leave the queue.

Deliberately non-destructive:
  * nothing is deleted; `approval_queue` rows stay exactly as they are
  * threads with a DECIDED approval are never touched — those 23 rows are the
    only labelled record of what the agent got right and wrong, and they are
    the dataset for improving it
  * threads already auto-replied or escalated are never touched — a human or
    the live system already acted on them
  * re-running changes nothing new (idempotent)

Usage:
    DB_URL=... python scripts/backfill_relevance.py --dry-run
    DB_URL=... python scripts/backfill_relevance.py --apply
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
from collections import Counter

import asyncpg

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from src.services.relevance import assess  # noqa: E402

# Statuses that mean a human or the live pipeline already acted. Leave alone.
_UNTOUCHABLE = ("auto_replied", "escalated", "approved", "sent", "ignored")


async def main() -> None:
    ap = argparse.ArgumentParser()
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true")
    mode.add_argument("--apply", action="store_true")
    ap.add_argument("--carrier", help="limit to one carrier name")
    args = ap.parse_args()

    conn = await asyncpg.connect(os.environ["DB_URL"], statement_cache_size=0)
    try:
        rows = await conn.fetch(
            """
            SELECT t.id, t.subject, t.status, c.name AS carrier,
                   m.from_addr, m.subject AS msg_subject, m.body_text,
                   EXISTS (
                       SELECT 1 FROM approval_queue aq
                       WHERE aq.thread_id = t.id AND aq.decision IS NOT NULL
                   ) AS has_decision
            FROM email_threads t
            JOIN carriers c ON c.id = t.carrier_id
            LEFT JOIN LATERAL (
                SELECT em.from_addr, em.subject, em.body_text
                FROM email_messages em
                WHERE em.thread_id = t.id
                ORDER BY em.sent_at NULLS LAST
                LIMIT 1
            ) m ON TRUE
            """
        )

        to_ignore: list[str] = []
        skipped: Counter[str] = Counter()

        for r in rows:
            if args.carrier and r["carrier"] != args.carrier:
                continue
            if r["status"] in _UNTOUCHABLE:
                skipped[f"status={r['status']}"] += 1
                continue
            if r["has_decision"]:
                skipped["a human already decided it"] += 1
                continue
            verdict = assess(r["msg_subject"] or r["subject"], r["body_text"], r["from_addr"])
            if verdict.relevant:
                skipped["is freight"] += 1
                continue
            to_ignore.append(r["id"])

        print(f"threads examined : {len(rows)}")
        print(f"would mark ignored: {len(to_ignore)}")
        print("left alone:")
        for reason, n in skipped.most_common():
            print(f"   {n:5}  {reason}")

        if args.dry_run:
            print("\nDRY RUN — nothing written.")
            return

        if not to_ignore:
            print("\nnothing to do.")
            return

        updated = await conn.fetchval(
            """
            WITH upd AS (
                UPDATE email_threads SET status = 'ignored'
                WHERE id = ANY($1::uuid[])
                RETURNING 1
            )
            SELECT count(*) FROM upd
            """,
            to_ignore,
        )
        print(f"\nmarked {updated} threads ignored.")
    finally:
        await conn.close()


asyncio.run(main())
