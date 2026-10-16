"""Pytest fixtures for olink-dispatch API tests.

DB strategy:
- Agent unit tests (test_agents.py) mock all DB calls — no real DB needed.
- Integration tests (test_health, test_multitenancy) require PostgreSQL because
  our schema uses JSONB, UUID, and ARRAY types that SQLite cannot handle.
  Set TEST_DATABASE_URL to a real Postgres connection string to run them.
  Example: TEST_DATABASE_URL=postgresql+asyncpg://olink:olink@localhost:5432/olink_test
"""

import os

# Requests in tests must never start the API's background daily jobs.
os.environ.setdefault("RUN_DAILY_JOBS", "false")
# The API has no default JWT secret; tests sign with a throwaway one.
os.environ.setdefault("JWT_SECRET", "test-only-jwt-secret")

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from src.db.models import Base
from src.db.session import get_db
from src.main import app

# Real Postgres required — SQLite cannot handle JSONB/UUID/ARRAY columns.
TEST_DATABASE_URL = os.getenv(
    "TEST_DATABASE_URL",
    "postgresql+asyncpg://olink:olink@localhost:5432/olink_test",
)

requires_postgres = pytest.mark.skipif(
    "TEST_DATABASE_URL" not in os.environ,
    reason="Integration test requires TEST_DATABASE_URL env var (PostgreSQL)",
)


@pytest_asyncio.fixture
async def db_session():
    eng = create_async_engine(TEST_DATABASE_URL, echo=False)
    async with eng.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(eng, expire_on_commit=False)
    async with session_factory() as session:
        yield session
        await session.rollback()
    async with eng.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
    await eng.dispose()


@pytest_asyncio.fixture
async def client(db_session: AsyncSession):
    """FastAPI test client with DB dependency overridden."""

    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c
    app.dependency_overrides.clear()
