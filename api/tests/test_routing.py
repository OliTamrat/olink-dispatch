"""Unit tests for truck routing (offline, mocked provider).

The Trimble key was never issued, so OpenRouteService serves routing now. The
tests that matter most are the ones asserting what routing refuses to do:
never fall back to a car route for a 13'6" trailer, and never report a cost
the provider did not measure as $0.
"""

from typing import Any

import pytest

from src.integrations import routing


class _FakeResponse:
    def __init__(self, payload: Any, status_code: int = 200) -> None:
        self._payload = payload
        self.status_code = status_code
        self.text = str(payload)

    def json(self) -> Any:
        return self._payload


class _FakeClient:
    """Stands in for httpx.AsyncClient: geocode via GET, directions via POST."""

    def __init__(self, geocode: Any, directions: Any) -> None:
        self._geocode = geocode
        self._directions = directions
        self.posted: dict[str, Any] | None = None

    async def __aenter__(self) -> "_FakeClient":
        return self

    async def __aexit__(self, *_: Any) -> None:
        return None

    async def get(self, *_: Any, **__: Any) -> _FakeResponse:
        return _FakeResponse(self._geocode)

    async def post(self, _url: str, **kwargs: Any) -> _FakeResponse:
        self.posted = kwargs.get("json")
        return _FakeResponse(self._directions)


def _geocode_payload(lon: float, lat: float, city: str, state: str) -> dict[str, Any]:
    return {
        "features": [
            {
                "geometry": {"coordinates": [lon, lat]},
                "properties": {"locality": city, "region_a": state},
            }
        ]
    }


@pytest.fixture
def ors_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(routing.settings, "ors_api_key", "test-key")
    monkeypatch.setattr(routing.settings, "trimble_api_key", "")


@pytest.fixture
def no_provider(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(routing.settings, "ors_api_key", "")
    monkeypatch.setattr(routing.settings, "trimble_api_key", "")


def _install_client(monkeypatch: pytest.MonkeyPatch, client: _FakeClient) -> None:
    monkeypatch.setattr(routing.httpx, "AsyncClient", lambda **_: client)


@pytest.mark.asyncio
async def test_parses_distance_and_duration(
    monkeypatch: pytest.MonkeyPatch, ors_key: None
) -> None:
    client = _FakeClient(
        geocode=_geocode_payload(-76.6, 39.3, "Baltimore", "MD"),
        directions={"routes": [{"summary": {"distance": 245.7, "duration": 15300}}]},
    )
    _install_client(monkeypatch, client)

    route = await routing.get_truck_route("Baltimore, MD", "Philadelphia, PA")

    assert route is not None
    assert route["totalMiles"] == 245.7
    # 15300s = 4h 15m
    assert route["totalTimeMinutes"] == 255
    assert route["totalTime"] == "4:15"
    assert route["provider"] == "OpenRouteService"


@pytest.mark.asyncio
async def test_costs_the_provider_does_not_measure_are_none_not_zero(
    monkeypatch: pytest.MonkeyPatch, ors_key: None
) -> None:
    """A $0.00 fuel estimate reads as a measurement. It must be null."""
    client = _FakeClient(
        geocode=_geocode_payload(-76.6, 39.3, "Baltimore", "MD"),
        directions={"routes": [{"summary": {"distance": 100.0, "duration": 3600}}]},
    )
    _install_client(monkeypatch, client)

    route = await routing.get_truck_route("A", "B")

    assert route is not None
    assert route["fuelCost"] is None
    assert route["tollCost"] is None


@pytest.mark.asyncio
async def test_sends_truck_restrictions_not_a_car_route(
    monkeypatch: pytest.MonkeyPatch, ors_key: None
) -> None:
    """The whole point of the hgv profile: low bridges and weight limits."""
    client = _FakeClient(
        geocode=_geocode_payload(-76.6, 39.3, "Baltimore", "MD"),
        directions={"routes": [{"summary": {"distance": 100.0, "duration": 3600}}]},
    )
    _install_client(monkeypatch, client)

    await routing.get_truck_route("A", "B")

    assert client.posted is not None
    restrictions = client.posted["options"]["profile_params"]["restrictions"]
    assert restrictions["height"] == 4.11      # 13'6"
    assert restrictions["weight"] == 36.29     # 80,000 lb
    assert client.posted["units"] == "mi"


@pytest.mark.asyncio
async def test_rate_per_mile_only_when_a_rate_is_known(
    monkeypatch: pytest.MonkeyPatch, ors_key: None
) -> None:
    client = _FakeClient(
        geocode=_geocode_payload(-76.6, 39.3, "Baltimore", "MD"),
        directions={"routes": [{"summary": {"distance": 200.0, "duration": 3600}}]},
    )
    _install_client(monkeypatch, client)

    with_rate = await routing.get_truck_route("A", "B", load_rate=500.0)
    without = await routing.get_truck_route("A", "B")

    assert with_rate is not None and with_rate["ratePerMile"] == 2.5
    assert without is not None and without["ratePerMile"] is None


@pytest.mark.asyncio
async def test_unroutable_addresses_return_none(
    monkeypatch: pytest.MonkeyPatch, ors_key: None
) -> None:
    client = _FakeClient(geocode={"features": []}, directions={"routes": []})
    _install_client(monkeypatch, client)

    assert await routing.get_truck_route("nowhere", "nowhere") is None


@pytest.mark.asyncio
async def test_zero_distance_is_not_a_route(
    monkeypatch: pytest.MonkeyPatch, ors_key: None
) -> None:
    client = _FakeClient(
        geocode=_geocode_payload(-76.6, 39.3, "Baltimore", "MD"),
        directions={"routes": [{"summary": {"distance": 0, "duration": 0}}]},
    )
    _install_client(monkeypatch, client)

    assert await routing.get_truck_route("A", "B") is None


@pytest.mark.asyncio
async def test_no_provider_returns_none_never_a_car_route(no_provider: None) -> None:
    """With no key there is no route at all — never a car route for a truck."""
    assert routing.routing_provider() is None
    assert await routing.get_truck_route("Baltimore, MD", "Philadelphia, PA") is None


def test_provider_reports_which_service_will_serve(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(routing.settings, "ors_api_key", "k")
    assert routing.routing_provider() == "OpenRouteService"

    monkeypatch.setattr(routing.settings, "ors_api_key", "")
    monkeypatch.setattr(routing.settings, "trimble_api_key", "t")
    assert routing.routing_provider() == "Trimble PC*MILER"


@pytest.mark.asyncio
async def test_calls_the_current_ors_host(
    monkeypatch: pytest.MonkeyPatch, ors_key: None
) -> None:
    """api.openrouteservice.org was removed on 2026-11-24; every call there fails."""
    urls: list[str] = []

    class _Recording(_FakeClient):
        async def get(self, url: str, **kwargs: Any) -> _FakeResponse:
            urls.append(url)
            return await super().get(url, **kwargs)

        async def post(self, url: str, **kwargs: Any) -> _FakeResponse:
            urls.append(url)
            return await super().post(url, **kwargs)

    client = _Recording(
        geocode=_geocode_payload(-76.6, 39.3, "Baltimore", "MD"),
        directions={"routes": [{"summary": {"distance": 420.0, "duration": 25200}}]},
    )
    _install_client(monkeypatch, client)
    route = await routing.get_truck_route("Baltimore, MD", "Columbus, OH")
    assert route is not None
    assert urls == [
        "https://api.heigit.org/pelias/v1/search",
        "https://api.heigit.org/pelias/v1/search",
        "https://api.heigit.org/openrouteservice/v2/directions/driving-hgv",
    ]
    assert all("openrouteservice.org" not in u for u in urls)
