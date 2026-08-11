# Supabase (Postgres + Storage)

## pgBouncer, transaction mode — the gotcha family

- asyncpg needs `statement_cache_size=0` in connect args.
- **Alembic must use the direct port 5432** — migrations through pgBouncer
  break.
- `begin_nested()` SAVEPOINTs are unreliable — use per-operation
  try/commit/except/rollback, and `await db.refresh(obj)` after rollback
  (rollback expires ORM objects).
- **UUID → TEXT**: with the statement cache off, asyncpg cannot infer TEXT
  from a UUID object — always pass `str(uuid_obj)` (AuditLog.entity_id is
  the recurring victim).

## Storage

Bucket `load-documents` is **private**; access is signed URLs only. Rate
confirmations and BOLs carry broker and pricing data — never make the
bucket public, never store long-lived public links.
