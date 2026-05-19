"""Contract test: /healthz endpoint."""

import pytest
from httpx import AsyncClient

from tests.conftest import requires_postgres


@pytest.mark.asyncio
@requires_postgres
async def test_healthz(client: AsyncClient) -> None:
    resp = await client.get("/healthz")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["service"] == "olink-dispatch-api"
