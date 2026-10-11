"""Unit tests for the driver's next stop (offline, pure).

The distance and time on Home's peek must come from a real route. These pin
which stop is "next", the polyline decoding, and the cache that keeps a
polling app from spending a Maps call per minute — including that a failed
lookup yields no route rather than a made-up one.
"""

from typing import Any

import pytest

from src.routes.driver_api import doc_type_from_path
from src.services.next_stop import (
    RouteCache,
    decode_polyline,
    is_at_stop,
    next_stop_kind,
    thin,
)


@pytest.mark.parametrize(
    ("status", "kind", "at"),
    [
        ("dispatched", "pickup", False),
        ("at_pickup", "pickup", True),
        ("picked_up", "delivery", False),
        ("in_transit", "delivery", False),
        ("at_delivery", "delivery", True),
    ],
)
def test_next_stop_follows_the_pipeline(status: str, kind: str, at: bool) -> None:
    assert next_stop_kind(status) == kind
    assert is_at_stop(status) is at


def test_decodes_googles_reference_polyline() -> None:
    # Example from Google's polyline algorithm documentation.
    pts = decode_polyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")
    assert pts == [(38.5, -120.2), (40.7, -120.95), (43.252, -126.453)]


def test_thin_keeps_both_ends_and_caps_length() -> None:
    pts = [(float(i), 0.0) for i in range(1000)]
    out = thin(pts, 50)
    assert len(out) == 50
    assert out[0] == pts[0]
    assert out[-1] == pts[-1]
    assert thin(pts[:10], 50) == pts[:10]


def _fake(calls: list[str], fail: bool = False) -> Any:
    async def fetch(origin: tuple[float, float], address: str) -> dict[str, Any]:
        calls.append(address)
        if fail:
            raise ValueError("no route")
        return {
            "distance_miles": 42.3,
            "duration_minutes": 51,
            "polyline": "_p~iF~ps|U_ulLnnqC_mqNvxq`@",
            "dest": (43.252, -126.453),
        }

    return fetch


@pytest.mark.asyncio
async def test_cache_reuses_a_route_within_a_cell_and_ttl() -> None:
    cache = RouteCache(ttl_s=300)
    calls: list[str] = []
    fetch = _fake(calls)
    a = await cache.get("L1", "pickup", (39.2701, -76.6001), "Baltimore, MD", fetch, now=0)
    b = await cache.get("L1", "pickup", (39.2712, -76.6012), "Baltimore, MD", fetch, now=100)
    assert a == b
    assert a is not None
    assert a["distance_miles"] == 42.3
    assert a["duration_min"] == 51
    assert a["dest"] == [43.252, -126.453]
    assert len(calls) == 1
    # Expired → fetched again.
    await cache.get("L1", "pickup", (39.2701, -76.6001), "Baltimore, MD", fetch, now=400)
    assert len(calls) == 2
    # Another stop on the same load is its own entry.
    await cache.get("L1", "delivery", (39.2701, -76.6001), "Columbus, OH", fetch, now=400)
    assert len(calls) == 3


@pytest.mark.asyncio
async def test_failed_lookup_is_no_route_and_is_not_retried_every_poll() -> None:
    cache = RouteCache(ttl_s=300)
    calls: list[str] = []
    fetch = _fake(calls, fail=True)
    assert await cache.get("L1", "pickup", (39.27, -76.6), "Nowhere", fetch, now=0) is None
    assert await cache.get("L1", "pickup", (39.27, -76.6), "Nowhere", fetch, now=60) is None
    assert len(calls) == 1


@pytest.mark.asyncio
async def test_cache_is_bounded() -> None:
    cache = RouteCache(ttl_s=300, max_size=3)
    fetch = _fake([])
    for i in range(10):
        await cache.get(f"L{i}", "pickup", (39.27, -76.6), "x", fetch, now=0)
    assert len(cache._d) == 3


@pytest.mark.parametrize(
    ("path", "kind"),
    [
        ("c/loads/l/pod-20261011T101010.jpg", "pod"),
        ("c/loads/l/bol-20261011T101010.pdf", "bol"),
        ("c/loads/l/lumper-1.jpg", "lumper"),
        ("c/loads/l/rate_confirmation.pdf", "other"),
        ("c/loads/l/unknown-1.jpg", "other"),
    ],
)
def test_doc_type_from_storage_path(path: str, kind: str) -> None:
    assert doc_type_from_path(path) == kind
