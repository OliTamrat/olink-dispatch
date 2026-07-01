"""One-time script: encrypt existing plaintext OAuth/ELD tokens.

Phase 7 trust hardening — reads plaintext from email_oauth and eld_credentials
JSONB columns, encrypts them, and writes to the new *_encrypted TEXT columns.

Usage:
    ENCRYPTION_KEY=<base64-key> python -m src.scripts.encrypt_existing_tokens

Requirements:
    - ENCRYPTION_KEY env var must be set (base64-encoded 32-byte AES-256 key)
    - DATABASE_URL env var must point to the database (direct connection, not pooler)

Safety:
    - Idempotent: skips carriers that already have encrypted columns populated
    - Does NOT clear plaintext columns (do that manually after verification)
    - Dry-run mode: set DRY_RUN=1 to preview without writing
"""

import asyncio
import json
import os
import sys

from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

# Ensure the project root is on sys.path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from src.db.models import Carrier
from src.services.encryption import encrypt_json


async def main() -> None:
    database_url = os.environ.get("DATABASE_URL", "")
    if not database_url:
        print("ERROR: DATABASE_URL env var not set")
        sys.exit(1)

    encryption_key = os.environ.get("ENCRYPTION_KEY", "")
    if not encryption_key:
        print("ERROR: ENCRYPTION_KEY env var not set")
        sys.exit(1)

    dry_run = os.environ.get("DRY_RUN", "0") == "1"
    if dry_run:
        print("=== DRY RUN MODE — no writes will be made ===")

    # Use asyncpg driver
    url = database_url.replace("postgresql://", "postgresql+asyncpg://", 1)
    engine = create_async_engine(url, echo=False)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)

    async with session_factory() as db:
        result = await db.execute(select(Carrier))
        carriers = result.scalars().all()

        encrypted_count = 0
        skipped_count = 0

        for carrier in carriers:
            updated = False

            # Encrypt email_oauth if present and not yet encrypted
            if carrier.email_oauth and not carrier.email_oauth_encrypted:
                encrypted = encrypt_json(carrier.email_oauth)
                if not dry_run:
                    carrier.email_oauth_encrypted = encrypted
                print(f"  [oauth] Carrier {carrier.id} ({carrier.name}): encrypting email_oauth")
                updated = True

            # Encrypt eld_credentials if present and not yet encrypted
            if carrier.eld_credentials and not carrier.eld_credentials_encrypted:
                encrypted = encrypt_json(carrier.eld_credentials)
                if not dry_run:
                    carrier.eld_credentials_encrypted = encrypted
                print(f"  [eld]   Carrier {carrier.id} ({carrier.name}): encrypting eld_credentials")
                updated = True

            if updated:
                encrypted_count += 1
            else:
                skipped_count += 1

        if not dry_run:
            await db.commit()

        print(f"\nDone. Encrypted: {encrypted_count}, Skipped: {skipped_count}")
        if dry_run:
            print("(Dry run — no changes written)")

    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
