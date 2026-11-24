"""The route preview's reason is shown to dispatchers word for word, so it
must say what happened in their terms and never leak setup details."""

import pytest

from src.routes import operator_api


@pytest.mark.asyncio
async def test_unconfigured_route_reason_is_user_facing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(operator_api, "routing_provider", lambda: None)
    body = await operator_api.truck_route("Atlanta, GA", "Charlotte, NC", current=None)  # type: ignore[arg-type]
    assert body["route"] is None
    assert body["reason"] == "Truck route preview isn't available yet."


@pytest.mark.asyncio
async def test_route_not_found_reason_names_no_vendor(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(operator_api, "routing_provider", lambda: "openrouteservice")

    async def no_route(*_args: object) -> None:
        return None

    monkeypatch.setattr(operator_api, "get_truck_route", no_route)
    body = await operator_api.truck_route("Atlanta, GA", "Charlotte, NC", current=None)  # type: ignore[arg-type]
    assert body["route"] is None
    assert "openrouteservice" not in body["reason"].lower()
