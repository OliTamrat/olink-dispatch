"""App Review must always be able to sign in to the driver app.

Apple rejected Olink Driver 15 because its reviewer could not get in. The logs
showed the review number's send-code succeed five times and then return 429,
from one reviewer office IP. The review number sends no text message, so it is
never counted; real numbers still are, and verify stays limited for everyone.
These run without Postgres: the database is a stand-in.
"""

import uuid
from collections.abc import AsyncIterator, Iterator
from types import SimpleNamespace

import pytest
from httpx import ASGITransport, AsyncClient

from src.db.session import get_db
from src.main import app
from src.middleware import ratelimit
from src.routes import driver_api
from src.routes.driver_api import REVIEW_CODE, REVIEW_PHONE

REVIEW_DRIVER = SimpleNamespace(
    id=uuid.uuid4(), carrier_id=uuid.uuid4(), full_name="Jordan Hale", preferred_language="en"
)


class _Result:
    def __init__(self, row: object) -> None:
        self._row = row

    def scalar_one_or_none(self) -> object:
        return self._row

    def scalars(self) -> "_Result":
        return self

    def all(self) -> list[object]:
        return [self._row] if self._row is not None else []


class _FakeDb:
    """Knows one driver: the review driver."""

    async def execute(self, stmt: object) -> _Result:
        params = stmt.compile().params  # type: ignore[attr-defined]
        return _Result(REVIEW_DRIVER if REVIEW_PHONE in params.values() else None)


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


@pytest.fixture
async def api(monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[AsyncClient]:
    def no_twilio() -> None:
        raise RuntimeError("no Twilio in tests")

    monkeypatch.setattr(driver_api, "_twilio", no_twilio)

    async def fake_db() -> AsyncIterator[_FakeDb]:
        yield _FakeDb()

    app.dependency_overrides[get_db] = fake_db
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c
    app.dependency_overrides.pop(get_db, None)


SAME_OFFICE = {"x-forwarded-for": "17.0.0.1"}


async def test_review_number_send_code_is_never_rate_limited(api: AsyncClient) -> None:
    for phone in ("+15005550006", "5005550006", "(500) 555-0006", "+1 500 555 0006") * 5:
        r = await api.post("/driver/auth/send-code", json={"phone": phone}, headers=SAME_OFFICE)
        assert r.status_code == 200, (phone, r.text)
        assert r.json() == {"sent": True}


async def test_real_numbers_are_still_limited_and_do_not_block_the_review_number(
    api: AsyncClient,
) -> None:
    for _ in range(5):
        r = await api.post("/driver/auth/send-code", json={"phone": "+14105550199"},
                           headers=SAME_OFFICE)
        assert r.status_code == 200
    r = await api.post("/driver/auth/send-code", json={"phone": "+14105550199"},
                       headers=SAME_OFFICE)
    assert r.status_code == 429
    r = await api.post("/driver/auth/send-code", json={"phone": REVIEW_PHONE},
                       headers=SAME_OFFICE)
    assert r.status_code == 200


@pytest.mark.parametrize("phone", ["+15005550006", "5005550006", "(500) 555-0006",
                                   "+1 (500) 555-0006", " 1 500 555 0006 "])
@pytest.mark.parametrize("sep", ["", " ", "-"])
async def test_review_code_signs_in_however_it_is_typed(
    api: AsyncClient, phone: str, sep: str
) -> None:
    code = REVIEW_CODE[:3] + sep + REVIEW_CODE[3:]
    r = await api.post("/driver/auth/verify", json={"phone": phone, "code": code})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["full_name"] == "Jordan Hale"
    assert body["access_token"]


async def test_review_code_cannot_be_guessed(api: AsyncClient) -> None:
    wrong = "".join(str((int(c) + 1) % 10) for c in REVIEW_CODE)
    for _ in range(10):
        r = await api.post("/driver/auth/verify", json={"phone": REVIEW_PHONE, "code": wrong},
                           headers=SAME_OFFICE)
        assert r.status_code == 400
    r = await api.post("/driver/auth/verify", json={"phone": REVIEW_PHONE, "code": wrong},
                       headers=SAME_OFFICE)
    assert r.status_code == 429


async def test_wrong_code_for_review_number_is_refused(api: AsyncClient) -> None:
    wrong = "".join(str((int(c) + 1) % 10) for c in REVIEW_CODE)
    r = await api.post("/driver/auth/verify", json={"phone": REVIEW_PHONE, "code": wrong})
    assert r.status_code == 400
