"""The driver's pay week (Pay tab hero + week-over-week).

The estimate must use the same waterfall as the office's settlement — the
driver's own fee rate, fleet-card fuel only, the carrier's recurring charges —
and must never assume a fee rate the driver does not have.
"""

import uuid
from collections.abc import Iterator
from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token
from src.db.models import Carrier, Driver, FuelTransaction, Load, RecurringDeduction
from src.middleware import ratelimit
from src.services.driver_pay import PayLoad, pay_summary, summarize_week, week_bounds
from tests.conftest import requires_postgres


def _load(rate: float, status: str = "delivered", miles: int | None = 100) -> PayLoad:
    return PayLoad(
        id=str(uuid.uuid4()), load_number=None, pickup_location="A", delivery_location="B",
        pickup_time=datetime(2026, 10, 6, 8), delivery_time=None, rate=rate, miles=miles,
        status=status,
    )


def test_week_is_monday_to_sunday() -> None:
    assert week_bounds(date(2026, 10, 11)) == (date(2026, 10, 5), date(2026, 10, 11))  # Sunday
    assert week_bounds(date(2026, 10, 12)) == (date(2026, 10, 12), date(2026, 10, 18))  # Monday


def test_week_uses_the_drivers_own_rate_fuel_and_recurring_charges() -> None:
    w = summarize_week(
        loads=[
            _load(2000), _load(1000, "in_transit"), _load(900, "cancelled"), _load(500, "offered"),
        ],
        fuel_amounts=[(300.0, 80.0), (100.0, 25.0)],
        commission_rate=Decimal("10"),
        recurring=[{"label": "Trailer rent", "amount": 150.0}],
    )
    assert w["gross"] == 3000            # cancelled and offered never count
    assert w["dispatch_fee"] == 300      # 10 %, not an assumed 9 %
    assert w["fuel"] == 400
    assert w["other_deductions"] == 150
    assert w["net"] == 3000 - 300 - 400 - 150
    assert w["loads"] == 2
    assert w["delivered"] == 1
    assert w["miles"] == 200


def test_no_rate_on_file_means_no_fee_not_a_guess() -> None:
    w = summarize_week(loads=[_load(1000)], fuel_amounts=[], commission_rate=None, recurring=[])
    assert w["dispatch_fee"] == 0
    assert w["dispatch_fee_rate"] is None
    assert w["net"] == 1000


def test_summary_change_and_payday() -> None:
    this = summarize_week(loads=[_load(1500)], fuel_amounts=[], commission_rate=10, recurring=[])
    last = summarize_week(loads=[_load(1000)], fuel_amounts=[], commission_rate=10, recurring=[])
    s = pay_summary(today=date(2026, 10, 8), this_week=this, last_week=last, loads=[_load(1500)])
    assert s["week_start"] == "2026-10-05"
    assert s["week_end"] == "2026-10-11"
    assert s["pays_on"] == "2026-10-12"
    assert s["change"] == 1350 - 900
    assert s["fee_rate_missing"] is False
    assert len(s["week_loads"]) == 1


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


@pytest.mark.asyncio
@requires_postgres
async def test_pay_summary_endpoint(client: AsyncClient, db_session: AsyncSession) -> None:
    carrier = Carrier(name="Nehm Trucking", timezone="America/New_York")
    other = Carrier(name="Other")
    db_session.add_all([carrier, other])
    await db_session.flush()
    me = Driver(carrier_id=carrier.id, full_name="Ayele", phone="+14105550111",
                commission_rate=Decimal("10"))
    db_session.add(me)
    await db_session.flush()

    today = datetime.now(ZoneInfo("America/New_York")).date()
    monday = today - timedelta(days=today.weekday())
    at = lambda d: datetime(d.year, d.month, d.day, 9)  # noqa: E731
    db_session.add_all([
        Load(carrier_id=carrier.id, assigned_driver_id=me.id, status="delivered",
             pickup_time=at(monday), rate=Decimal("2000"), miles=400),
        Load(carrier_id=carrier.id, assigned_driver_id=me.id, status="cancelled",
             pickup_time=at(monday), rate=Decimal("5000")),
        Load(carrier_id=carrier.id, assigned_driver_id=me.id, status="delivered",
             pickup_time=at(monday - timedelta(days=3)), rate=Decimal("1500"), miles=300),
        # Another carrier's load with this driver id must not count.
        Load(carrier_id=other.id, assigned_driver_id=me.id, status="delivered",
             pickup_time=at(monday), rate=Decimal("9999")),
        FuelTransaction(carrier_id=carrier.id, driver_id=me.id, amount=Decimal("300"),
                        gallons=Decimal("80"), fleet_card=True, transacted_at=at(monday)),
        FuelTransaction(carrier_id=carrier.id, driver_id=me.id, amount=Decimal("120"),
                        gallons=Decimal("30"), fleet_card=False, transacted_at=at(monday)),
        RecurringDeduction(carrier_id=carrier.id, label="Trailer rent", amount=Decimal("100")),
    ])
    await db_session.commit()

    token = create_access_token(user_id=me.id, carrier_id=carrier.id, role="driver")
    r = await client.get("/driver/pay/summary", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200
    body = r.json()
    assert body["week_start"] == monday.isoformat()
    tw, lw = body["this_week"], body["last_week"]
    assert tw["gross"] == 2000
    assert tw["fuel"] == 300                       # own-card fuel excluded
    assert tw["net"] == 2000 - 200 - 300 - 100
    assert lw["net"] == 1500 - 150 - 100
    assert body["change"] == tw["net"] - lw["net"]
    assert [ld["rate"] for ld in body["week_loads"]] == [2000]
