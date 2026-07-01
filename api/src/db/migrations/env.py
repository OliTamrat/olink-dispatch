"""Alembic environment — uses sync psycopg2 driver for migrations."""

import os
import sys
from logging.config import fileConfig

from alembic import context
from sqlalchemy import engine_from_config, pool

# Make src importable when running alembic from api/
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", ".."))

from src.config import settings  # noqa: E402
from src.db.models import Base  # noqa: E402

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# Use the DIRECT connection URL for migrations (not the pooler).
# Supabase transaction pooler (port 6543) does not support DDL — migrations will fail.
# Set DATABASE_DIRECT_URL in .env to the port-5432 direct connection string from
# Supabase Dashboard → Settings → Database → Connection string → URI.
# configparser uses % for interpolation — escape any % chars in the URL
config.set_main_option("sqlalchemy.url", settings.migration_database_url.replace("%", "%%"))

target_metadata = Base.metadata


def run_migrations_offline() -> None:
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    # Support running migrations through a pgBouncer transaction-mode pooler:
    # psycopg2 prepared statements are incompatible with pgBouncer, so we
    # disable them via prepare_threshold=0 in connect_args.
    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
        connect_args={"options": "-c statement_timeout=60000"},
    )
    with connectable.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
