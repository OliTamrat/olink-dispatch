"""Disconnect a carrier's mailbox: stop the watch, revoke the token, clear the row.

Written to detach a personal Gmail that had been connected to a test tenant.
The relevance gate stops that mailbox's mail from being drafted on, but the
right fix is for the application to no longer hold access to a personal account
at all.

Order matters and is enforced here: the Gmail watch is stopped and the OAuth
grant revoked *before* the stored token is cleared, because both need it.

  1. users().stop()  — Google stops pushing this mailbox to Pub/Sub. Without
     this, notifications keep arriving for a carrier that can no longer be
     matched to them.
  2. POST oauth2.googleapis.com/revoke — the app's access to the account is
     withdrawn at Google, not merely forgotten locally. This is the step that
     actually protects a personal inbox.
  3. NULL out email_address / email_oauth.

Idempotent: a carrier with no token is already disconnected and is left alone.
Steps 1 and 2 are best-effort — an already-expired grant makes them fail
harmlessly, and the local clear still happens so the row cannot be used again.

Usage:
    DB_URL=... python scripts/disconnect_mailbox.py --carrier "Get It Trucking LLC" --dry-run
    DB_URL=... python scripts/disconnect_mailbox.py --carrier "Get It Trucking LLC" --apply
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys

import asyncpg
import httpx

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from src.integrations.gmail import build_service  # noqa: E402


def _stop_watch(oauth: dict) -> str:
    try:
        service = build_service(oauth)
        service.users().stop(userId="me").execute()
        return "watch stopped"
    except Exception as exc:  # noqa: BLE001 - best effort, reported not raised
        return f"watch stop failed ({type(exc).__name__}: {str(exc)[:120]})"


def _revoke(oauth: dict) -> str:
    token = oauth.get("refresh_token") or oauth.get("access_token")
    if not token:
        return "no token to revoke"
    try:
        r = httpx.post(
            "https://oauth2.googleapis.com/revoke",
            data={"token": token},
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            timeout=20.0,
        )
        # Google returns 200 on success and 400 for an already-invalid token.
        return f"revoke returned {r.status_code}"
    except Exception as exc:  # noqa: BLE001
        return f"revoke failed ({type(exc).__name__})"


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--carrier", required=True)
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true")
    mode.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    conn = await asyncpg.connect(os.environ["DB_URL"], statement_cache_size=0)
    try:
        row = await conn.fetchrow(
            "SELECT id, name, email_address, email_oauth FROM carriers WHERE name = $1",
            args.carrier,
        )
        if row is None:
            print(f"no carrier named {args.carrier!r}")
            return

        print(f"carrier : {row['name']}")
        print(f"mailbox : {row['email_address']}")
        has_token = row["email_oauth"] is not None
        print(f"token   : {'present' if has_token else 'already cleared'}")

        if not has_token:
            print("\nalready disconnected; nothing to do.")
            return

        if args.dry_run:
            print("\nDRY RUN — would stop the watch, revoke the grant, and clear the row.")
            return

        oauth = row["email_oauth"]
        if isinstance(oauth, str):
            oauth = json.loads(oauth)

        print("\n" + _stop_watch(oauth))
        print(_revoke(oauth))

        await conn.execute(
            "UPDATE carriers SET email_address = NULL, email_oauth = NULL WHERE id = $1",
            row["id"],
        )
        after = await conn.fetchrow(
            "SELECT email_address, (email_oauth IS NOT NULL) AS has_oauth "
            "FROM carriers WHERE id = $1",
            row["id"],
        )
        print(f"cleared: email_address={after['email_address']} oauth_present={after['has_oauth']}")
    finally:
        await conn.close()


asyncio.run(main())
