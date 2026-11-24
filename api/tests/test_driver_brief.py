"""The driver's day and week brief must never say a number it was not given
(ADR-0020). Everything a driver reads is either a templated sentence built from
computed facts, or a model sentence that passed the grounding check."""

import asyncio
import uuid
from collections.abc import Iterator
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token
from src.db.models import Carrier, CronRun, DeviceToken, Driver, EldEvent, Load
from src.integrations import weather
from src.integrations.weather import Alert, parse_alerts
from src.middleware import ratelimit
from src.routes import driver_api
from src.services import driver_brief_push
from src.services.driver_brief import (
    _NUM,
    DayInputs,
    Facts,
    build_day_facts,
    build_week_facts,
    city,
    clock,
    day_label,
    is_grounded,
    template_day_headline,
    template_week_headline,
    write_text,
)
from tests.conftest import requires_postgres


def day_inputs(**over: Any) -> DayInputs:
    base: dict[str, Any] = {
        "first_name": "Ayele",
        "hour": 6,
        "next_kind": "pickup",
        "next_city": "Baltimore, MD",
        "next_time": datetime(2026, 10, 12, 8, 0),
        "route_miles": 42.3,
        "load_miles": 420,
        "dest_city": "Columbus, OH",
        "pickups_today": 1,
        "hos_source": "eld",
        "drive_left_min": 660,
        "drive_limit_min": 660,
        "alerts": [("Flood Watch", "Licking")],
    }
    base.update(over)
    return DayInputs(**base)


def week_summary(**over: Any) -> dict[str, Any]:
    w = {"gross": 6100.0, "net": 4608.3, "loads": 4, "delivered": 3, "miles": 1520}
    last = {"gross": 5600.0, "net": 4280.0, "loads": 3, "delivered": 3, "miles": 1390}
    base: dict[str, Any] = {
        "pays_on": "2026-10-12", "this_week": w, "last_week": last,
        "change": 328.3, "fee_rate_missing": False,
    }
    base.update(over)
    return base


def every_number_is_in_the_figures(text: str, f: Facts) -> bool:
    """Independent of is_grounded: each number in the text must appear verbatim
    in a computed figure (points are built from figures, so they count too)."""
    allowed = {n.replace(",", "") for v in f.figures.values() for n in _NUM.findall(v)}
    return all(n.replace(",", "") in allowed for n in _NUM.findall(text))


# ── Grounding ────────────────────────────────────────────────────────────────

SCENARIOS = [
    ("day", "en", {}),
    ("day", "es", {}),
    ("day", "en", {"at_stop": True, "route_miles": None}),
    ("day", "en", {"next_kind": None, "next_city": None, "pickups_today": 0}),
    ("day", "es", {"next_kind": "delivery", "next_city": "Columbus, OH", "pickups_today": 0,
                   "drive_left_min": 95, "alerts": []}),
    ("day", "en", {"pickups_today": 3, "next_is_today": False, "hos_source": "none"}),
    ("week", "en", {}),
    ("week", "es", {"change": -120.0}),
    ("week", "en", {"this_week": {"gross": 0.0, "net": 0.0, "loads": 0, "delivered": 0,
                                  "miles": 0}}),
]


@pytest.mark.parametrize(("period", "lang", "over"), SCENARIOS)
def test_templated_text_and_points_only_say_numbers_from_the_facts(
    period: str, lang: str, over: dict[str, Any]
) -> None:
    if period == "day":
        i = day_inputs(**over)
        f = build_day_facts(i, lang)  # type: ignore[arg-type]
        texts = [template_day_headline(f, i), *(p.text for p in f.points)]
    else:
        f = build_week_facts(week_summary(**over), lang)  # type: ignore[arg-type]
        texts = [template_week_headline(f), *(p.text for p in f.points)]
    for t in texts:
        assert is_grounded(t, f), t
        assert every_number_is_in_the_figures(t, f), t


def test_a_model_sentence_with_an_invented_number_is_dropped() -> None:
    i = day_inputs()
    f = build_day_facts(i, "en")

    async def liar(_: str) -> str:
        return "Good morning, Ayele. Pickup in Baltimore at 8:00 AM, about 45 minutes away."

    text, by_model = asyncio.run(write_text(f, template_day_headline(f, i), liar))
    assert not by_model
    assert text == "Good morning, Ayele. One pickup today: Baltimore, MD at 8:00 AM."


def test_a_grounded_model_sentence_is_used() -> None:
    f = build_week_facts(week_summary(), "en")

    async def honest(_: str) -> str:
        return "A good week: 4 loads and 1,520 mi, about $4,608 estimated pay."

    text, by_model = asyncio.run(write_text(f, template_week_headline(f), honest))
    assert by_model and text.startswith("A good week")


def test_no_model_or_a_failing_model_uses_the_template() -> None:
    f = build_week_facts(week_summary(), "es")

    async def broken(_: str) -> str:
        raise RuntimeError("quota")

    tpl = template_week_headline(f)
    assert asyncio.run(write_text(f, tpl, None)) == (tpl, False)
    assert asyncio.run(write_text(f, tpl, broken)) == (tpl, False)
    assert tpl == "Esta semana: 4 cargas, 1,520 mi, pago estimado $4,608."


# ── Content ──────────────────────────────────────────────────────────────────


def test_day_points_in_both_languages() -> None:
    en = build_day_facts(day_inputs(), "en")
    assert [p.text for p in en.points] == [
        "Pickup in Baltimore, MD at 8:00 AM, 42 mi away.",
        "Weather alert on your route: Flood Watch (Licking).",
        "Your drive clock is full.",
    ]
    assert [p.tone for p in en.points] == ["next", "risk", "good"]
    es = build_day_facts(day_inputs(drive_left_min=95), "es")
    assert [p.text for p in es.points] == [
        "Recogida en Baltimore, MD a las 8:00 a.m., a 42 mi.",
        "Alerta del clima en tu ruta: Flood Watch (Licking).",
        "Reloj de conducción: quedan 1h 35m.",
    ]
    assert es.points[2].tone == "risk"
    # A time ending in "a.m." never gets a second full stop.
    es_no_miles = build_day_facts(day_inputs(route_miles=None), "es")
    assert es_no_miles.points[0].text == "Recogida en Baltimore, MD a las 8:00 a.m."
    i = day_inputs()
    assert template_day_headline(build_day_facts(i, "es"), i) == (
        "Buenos días, Ayele. Una recogida hoy: Baltimore, MD a las 8:00 a.m."
    )
    for t in [p.text for p in es.points] + [template_day_headline(es, day_inputs())]:
        assert ".." not in t


def test_no_eld_means_no_clock_point() -> None:
    f = build_day_facts(day_inputs(hos_source="none", alerts=[]), "en")
    assert all("clock" not in p.text for p in f.points)
    assert f.points[-1].text == "Then 420 mi to Columbus, OH."


def test_week_points() -> None:
    f = build_week_facts(week_summary(), "en")
    assert [p.text for p in f.points] == [
        "Estimated pay $4,608, paid Monday, Oct 12.",
        "$328 more than last week.",
    ]
    down = build_week_facts(week_summary(change=-120.0), "es")
    assert down.points[1].text == "$120 menos que la semana pasada."
    assert down.points[1].tone == "info"


def test_formatting() -> None:
    assert clock(datetime(2026, 1, 1, 8, 0), "en") == "8:00 AM"
    assert clock(datetime(2026, 1, 1, 14, 5), "es") == "2:05 p.m."
    assert clock(datetime(2026, 1, 1, 0, 30), "en") == "12:30 AM"
    assert day_label(date(2026, 10, 12), "en") == "Monday, Oct 12"
    assert day_label(date(2026, 10, 14), "es") == "miércoles, 14 de oct"
    assert city("123 Main St, Baltimore, MD 21230") == "Baltimore, MD"
    assert city("Columbus, OH") == "Columbus, OH"
    assert city(None) is None


def test_nws_alerts_are_parsed_to_event_and_area() -> None:
    payload = {"features": [
        {"properties": {"id": "a1", "event": "Flood Watch", "areaDesc": "Licking; Franklin",
                        "severity": "Severe"}},
        {"properties": {"id": "a2", "event": "", "areaDesc": "x"}},
        {"nonsense": True},
    ]}
    assert parse_alerts(payload) == [Alert("a1", "Flood Watch", "Licking", "Severe")]


def test_alerts_along_dedupes_and_drops_minor(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake(lat: float, lng: float) -> list[Alert]:
        return [Alert("a1", "Flood Watch", "Licking", "Moderate"),
                Alert("a2", "Wind Advisory", "Knox", "Minor"),
                Alert("a3", "Winter Storm Warning", "Garrett", "Severe")]

    monkeypatch.setattr(weather, "alerts_at", fake)
    got = asyncio.run(weather.alerts_along([(1.0, 1.0), (2.0, 2.0)]))
    assert [a.id for a in got] == ["a3", "a1"]


# ── Endpoint and morning push (Postgres) ─────────────────────────────────────


@pytest.fixture(autouse=True)
def _reset() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    driver_api._brief_cache.clear()
    yield
    ratelimit._BUCKETS.clear()
    driver_api._brief_cache.clear()


async def _seed(db: AsyncSession, *, push: bool = True) -> tuple[Carrier, Driver]:
    carrier = Carrier(name="Nehm Trucking", timezone="America/New_York", driver_brief_push=push)
    db.add(carrier)
    await db.flush()
    phone = f"+1410{uuid.uuid4().int % 10**7:07d}"
    d = Driver(carrier_id=carrier.id, full_name="Ayele Bekele", phone=phone,
               preferred_language="es", status="available", commission_rate=Decimal("10"))
    db.add(d)
    await db.flush()
    db.add(Load(carrier_id=carrier.id, assigned_driver_id=d.id, status="dispatched",
                pickup_location="Baltimore, MD 21230", delivery_location="Columbus, OH 43215",
                pickup_time=datetime.now() + timedelta(days=1), miles=420, rate=Decimal("2150")))
    db.add(DeviceToken(token=f"ExponentPushToken[{uuid.uuid4()}]", carrier_id=carrier.id,
                       driver_id=d.id, role="driver"))
    await db.commit()
    return carrier, d


@pytest.mark.asyncio
@requires_postgres
async def test_brief_endpoint_day_and_week(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    carrier, d = await _seed(db_session)
    monkeypatch.setattr(driver_api, "gemini_model", None)

    async def no_alerts(points: list[tuple[float, float]], limit: int = 2) -> list[Alert]:
        return []

    monkeypatch.setattr(weather, "alerts_along", no_alerts)
    h = {"Authorization": "Bearer " + create_access_token(
        user_id=d.id, carrier_id=carrier.id, role="driver")}

    r = await client.get("/driver/brief", headers=h)  # language follows the driver: Spanish
    assert r.status_code == 200
    body = r.json()
    assert body["lang"] == "es" and body["period"] == "day"
    assert body["written_by_model"] is False
    assert "Ayele" in body["text"] and "Baltimore, MD" in body["text"]
    assert body["points"][0]["text"].startswith("Recogida en Baltimore, MD a las ")
    assert "loads" in body["sources"]

    w = (await client.get("/driver/brief?period=week&lang=en", headers=h)).json()
    assert w["period"] == "week" and w["lang"] == "en"
    assert (await client.get("/driver/brief?period=month", headers=h)).status_code == 422


@pytest.mark.asyncio
@requires_postgres
async def test_morning_push_once_per_day_and_only_when_on(db_session: AsyncSession) -> None:
    on, d = await _seed(db_session, push=True)
    off, _ = await _seed(db_session, push=False)
    sent: list[dict[str, Any]] = []

    async def fake_notify(db: AsyncSession, carrier_id: Any, title: str, body: str,
                          **kw: Any) -> None:
        sent.append({"carrier": carrier_id, "title": title, "body": body, **kw})

    async def no_model(_: str) -> None:
        return None

    async def no_alerts(points: list[tuple[float, float]], limit: int = 2) -> list[Alert]:
        return []

    weather_before = weather.alerts_along
    weather.alerts_along = no_alerts  # type: ignore[assignment]
    try:
        late = await driver_brief_push.run_driver_briefs(
            db_session, hour_of=lambda _: 14, notify=fake_notify, model=no_model)
        assert late == {"carriers": 0, "sent": 0}

        first = await driver_brief_push.run_driver_briefs(
            db_session, hour_of=lambda _: 5, notify=fake_notify, model=no_model)
        again = await driver_brief_push.run_driver_briefs(
            db_session, hour_of=lambda _: 6, notify=fake_notify, model=no_model)
    finally:
        weather.alerts_along = weather_before  # type: ignore[assignment]

    assert first == {"carriers": 1, "sent": 1}
    assert again == {"carriers": 0, "sent": 0}
    assert [s["carrier"] for s in sent] == [on.id]
    assert sent[0]["title"] == "Tu día"
    assert sent[0]["driver_id"] == d.id
    assert "Ayele" in sent[0]["body"]
    jobs = (await db_session.execute(select(CronRun.job))).scalars().all()
    assert f"driver_brief:{on.id}" in jobs and f"driver_brief:{off.id}" not in jobs


@pytest.mark.asyncio
@requires_postgres
async def test_brief_and_hos_work_on_timestamptz_columns(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Production's migrations made these columns TIMESTAMPTZ, so asyncpg reads
    them back timezone-aware. The test schema comes from the naive models and
    hid a 500 on the driver's Home brief and HOS whenever a pickup time or an
    ELD reading existed. Recreate production's column types here."""
    for table, column in (("loads", "pickup_time"), ("loads", "delivery_time"),
                          ("eld_events", "event_at")):
        await db_session.execute(text(
            f"ALTER TABLE {table} ALTER COLUMN {column} TYPE timestamptz"
        ))
    await db_session.commit()
    carrier, d = await _seed(db_session)
    carrier.eld_provider_name = "motive"
    db_session.add(EldEvent(carrier_id=carrier.id, driver_id=d.id, event_type="duty_status",
                            payload={}, event_at=datetime.now() - timedelta(minutes=5)))
    await db_session.commit()
    monkeypatch.setattr(driver_api, "gemini_model", None)

    async def no_alerts(points: list[tuple[float, float]], limit: int = 2) -> list[Alert]:
        return []

    monkeypatch.setattr(weather, "alerts_along", no_alerts)
    h = {"Authorization": "Bearer " + create_access_token(
        user_id=d.id, carrier_id=carrier.id, role="driver")}

    r = await client.get("/driver/brief?lang=en", headers=h)
    assert r.status_code == 200, r.text
    assert "Baltimore, MD" in r.json()["text"]
    assert (await client.get("/driver/hos", headers=h)).status_code == 200


def test_headline_names_the_delivery_once_the_pickup_is_done() -> None:
    """A driver in transit to the delivery must not be told of a pickup."""
    i = day_inputs(next_kind="delivery", next_city="Charlotte, NC", pickups_today=1)
    text = template_day_headline(build_day_facts(i, "en"), i)
    assert "pickup" not in text.lower()
    assert text == "Good morning, Ayele. Next delivery: Charlotte, NC."
