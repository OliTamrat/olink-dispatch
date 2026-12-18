"""A carrier's own logo and brand colour (src/services/branding.py, branding_api.py).

The pure tests run in CI. The route tests drive the real routes against
Postgres and skip unless TEST_DATABASE_URL is set; storage is faked, so no
file ever leaves the test. Every name here is made up.
"""

import base64
import struct
import uuid
import zlib
from collections.abc import Iterator
from datetime import datetime
from decimal import Decimal
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.auth.roles import WRITE_POLICY
from src.db.models import AuditLog, Carrier, Invoice, Load, User, UserRole
from src.integrations import storage
from src.middleware import ratelimit
from src.routes import branding_api
from src.services import branding
from src.services.branding import (
    DEFAULT_BRAND_COLOR,
    BrandingError,
    clean_logo,
    color_tuple,
    contrast_on_white,
    decode_clean_png,
    logo_storage_path,
    normalize_brand_color,
    pdf_image_from_logo,
)
from src.services.invoice_pdf import render_invoice
from src.services.pdf_lite import Pdf
from tests.conftest import requires_postgres

# --------------------------------------------------------------------------- #
# Test pictures                                                                #
# --------------------------------------------------------------------------- #


def _chunk(kind: bytes, body: bytes) -> bytes:
    return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))


def _png(w: int, h: int, *, alpha: bool = True, extra: bytes = b"") -> bytes:
    """An RGBA (or RGB) PNG: left half navy, right half clear, with optional extra chunks."""
    rows = bytearray()
    for _ in range(h):
        rows.append(0)  # filter: none
        for x in range(w):
            if alpha:
                rows += bytes((31, 78, 121, 255)) if x < w // 2 else bytes((0, 0, 0, 0))
            else:
                rows += bytes((31, 78, 121)) if x < w // 2 else bytes((255, 255, 255))
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6 if alpha else 2, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + extra
            + _chunk(b"IDAT", zlib.compress(bytes(rows))) + _chunk(b"IEND", b""))


# A 24x16 JPEG with an EXIF block (camera "SecretCam") and a comment ("private note").
_JPEG_WITH_EXIF = base64.b64decode(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/4QBGRXhpZgAATU0AKgAAAAgAAgEPAAIAAAAKAAAAJgExAAIAAAANAAAAMAAAAABTZWNy"
    "ZXRDYW0AVGVzdFNvZnR3YXJlAAD//gAOcHJpdmF0ZSBub3Rl/9sAQwAGBAUGBQQGBgUGBwcGCAoQCgoJCQoUDg8MEBcUGBgX"
    "FBYWGh0lHxobIxwWFiAsICMmJykqKRkfLTAtKDAlKCko/9sAQwEHBwcKCAoTCgoTKBoWGigoKCgoKCgoKCgoKCgoKCgoKCgo"
    "KCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgo/8AAEQgAEAAYAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAAB"
    "AgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYX"
    "GBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeo"
    "qaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAAB"
    "AgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDTh"
    "JfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWm"
    "p6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/aAAwDAQACEQMRAD8A+la8N/ab/wCZ"
    "b/7ef/aVe5V4b+03/wAy3/28/wDtKujCfxV/XQ58V/Cf9dTw2iiivZPIP//Z"
)


# --------------------------------------------------------------------------- #
# Logo cleaning                                                                #
# --------------------------------------------------------------------------- #


def test_png_is_rebuilt_without_its_metadata_or_trailing_bytes() -> None:
    text = _chunk(b"tEXt", b"Author\x00Someone Private") + _chunk(b"eXIf", b"MM\x00*GPS-here")
    raw = _png(40, 20, extra=text) + b"TRAILING-JUNK"
    logo = clean_logo(raw)
    assert logo.content_type == "image/png"
    assert (logo.width, logo.height) == (40, 20)
    for leak in (b"Someone Private", b"GPS-here", b"TRAILING-JUNK", b"tEXt", b"eXIf"):
        assert leak not in logo.data
    px = decode_clean_png(logo.data)
    assert px.alpha is not None
    assert px.rgb[:3] == bytes((31, 78, 121))  # left half kept its colour
    assert px.alpha[0] == 255 and px.alpha[39] == 0  # right half stayed clear


def test_rgb_png_without_transparency_keeps_no_alpha() -> None:
    px = decode_clean_png(clean_logo(_png(32, 32, alpha=False)).data)
    assert px.alpha is None


def test_big_png_is_shrunk_to_the_stored_size() -> None:
    logo = clean_logo(_png(1200, 300))
    assert (logo.width, logo.height) == (branding.LOGO_MAX_SIDE, 128)


def test_jpeg_loses_exif_and_comments_but_keeps_the_picture() -> None:
    assert b"SecretCam" in _JPEG_WITH_EXIF and b"private note" in _JPEG_WITH_EXIF
    logo = clean_logo(_JPEG_WITH_EXIF)
    assert logo.content_type == "image/jpeg"
    assert (logo.width, logo.height) == (24, 16)
    assert b"SecretCam" not in logo.data and b"Exif" not in logo.data
    assert b"private note" not in logo.data
    assert logo.data.startswith(b"\xff\xd8\xff\xe0") and logo.data.endswith(b"\xff\xd9")
    assert b"\xff\xda" in logo.data  # the scan is still there


@pytest.mark.parametrize(
    ("data", "message"),
    [
        (b"", "empty"),
        (b'<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>', "SVG"),
        (b"<svg viewBox='0 0 1 1'></svg>", "SVG"),
        (b"GIF89a" + b"\x00" * 40, "PNG or JPG"),
        (b"RIFF\x00\x00\x00\x00WEBPVP8 ", "PNG or JPG"),
        (b"%PDF-1.4", "PNG or JPG"),
    ],
)
def test_other_files_are_refused_with_a_plain_reason(data: bytes, message: str) -> None:
    with pytest.raises(BrandingError, match=message):
        clean_logo(data)


def test_size_limits() -> None:
    with pytest.raises(BrandingError, match="too small"):
        clean_logo(_png(8, 8))
    with pytest.raises(BrandingError, match="too large"):
        clean_logo(_png(2400, 20))
    with pytest.raises(BrandingError, match="5 MB"):
        clean_logo(b"\x89PNG\r\n\x1a\n" + b"\x00" * branding.LOGO_MAX_BYTES)


def test_broken_png_is_refused() -> None:
    good = _png(20, 20)
    bad = good[:40] + bytes([good[40] ^ 0xFF]) + good[41:]  # flips a byte inside a chunk
    with pytest.raises(BrandingError):
        clean_logo(bad)
    with pytest.raises(BrandingError):
        clean_logo(good[:60])  # cut short


def test_logo_path_is_under_the_carriers_own_folder() -> None:
    carrier_id = uuid.uuid4()
    logo = clean_logo(_png(20, 20))
    path = logo_storage_path(carrier_id, logo)
    assert path.startswith(f"{carrier_id}/branding/logo-") and path.endswith(".png")
    assert path == logo_storage_path(carrier_id, logo)  # same picture, same name


# --------------------------------------------------------------------------- #
# Brand colour                                                                 #
# --------------------------------------------------------------------------- #


def test_brand_colour_is_normalised_and_must_read_on_white() -> None:
    assert normalize_brand_color("1F4E79") == "#1f4e79"
    assert normalize_brand_color("#1f4e79") == "#1f4e79"
    assert normalize_brand_color("#036") == "#003366"
    assert normalize_brand_color("") is None and normalize_brand_color(None) is None
    for weak in ("#ffffff", "#ffcc00", "#9cf"):
        with pytest.raises(BrandingError, match="contrast|light"):
            normalize_brand_color(weak)
    for junk in ("red", "#12345", "#gggggg", "rgb(1,2,3)", "#1f4e79; x"):
        with pytest.raises(BrandingError):
            normalize_brand_color(junk)


def test_default_colour_passes_its_own_rule() -> None:
    assert contrast_on_white(DEFAULT_BRAND_COLOR) >= branding.MIN_CONTRAST
    assert normalize_brand_color(DEFAULT_BRAND_COLOR) == DEFAULT_BRAND_COLOR
    assert color_tuple(None) == color_tuple(DEFAULT_BRAND_COLOR)
    assert color_tuple("not a colour") == color_tuple(DEFAULT_BRAND_COLOR)


# --------------------------------------------------------------------------- #
# PDF                                                                          #
# --------------------------------------------------------------------------- #


def _objects(data: bytes) -> bytes:
    """Everything but the stream bodies, to look at the dictionaries."""
    parts = data.split(b"stream\n")
    return parts[0] + b"".join(p.split(b"\nendstream", 1)[-1] for p in parts[1:])


def test_pdf_draws_a_transparent_png_with_its_mask() -> None:
    logo = clean_logo(_png(40, 20))
    img = pdf_image_from_logo(logo.data, "x/branding/logo-a.png")
    pdf = Pdf()
    pdf.image(50, 50, 80, 40, img)
    out = pdf.output()
    dicts = _objects(out)
    assert b"/Subtype /Image" in dicts and b"/SMask" in dicts and b"/XObject" in dicts
    first = zlib.decompress(out.split(b"stream\n", 1)[1].split(b"\nendstream", 1)[0])
    assert b"/Im1 Do" in first  # page content is still the first stream


def test_pdf_draws_a_jpeg_as_is() -> None:
    logo = clean_logo(_JPEG_WITH_EXIF)
    img = pdf_image_from_logo(logo.data, "x/branding/logo-a.jpg")
    assert img.kind == "jpeg"
    pdf = Pdf()
    pdf.image(10, 10, 24, 16, img)
    dicts = _objects(pdf.output())
    assert b"/DCTDecode" in dicts and b"/SMask" not in dicts


def _invoice_parts() -> tuple[Invoice, Load]:
    inv = Invoice(id=uuid.uuid4(), carrier_id=uuid.uuid4(), load_id=uuid.uuid4(),
                  invoice_number="OL-2001", amount=Decimal("1800"), status="draft",
                  created_at=datetime(2027, 1, 17), total_amount=Decimal("1800"))
    load = Load(load_number="T-200", pickup_location="Baltimore, MD", delivery_location="Columbus, OH")
    return inv, load


def test_invoice_prints_the_carriers_logo_and_colour() -> None:
    inv, load = _invoice_parts()
    carrier = Carrier(name="Harbor Line Test", brand_color="#1f4e79")
    logo = pdf_image_from_logo(clean_logo(_png(200, 50)).data, "c/branding/logo-b.png")
    data = render_invoice(inv, carrier, load, logo=logo)
    page = zlib.decompress(data.split(b"stream\n", 1)[1].split(b"\nendstream", 1)[0])
    assert b"/Im1 Do" in page
    assert b"0.122 0.306 0.475" in page  # #1f4e79 as PDF colour
    assert b"Harbor Line Test" in page


def test_invoice_without_branding_looks_as_before() -> None:
    inv, load = _invoice_parts()
    data = render_invoice(inv, Carrier(name="Plain Test"), load)
    page = zlib.decompress(data.split(b"stream\n", 1)[1].split(b"\nendstream", 1)[0])
    assert b" Do" not in page and b"/XObject" not in _objects(data)


# --------------------------------------------------------------------------- #
# Who may change it                                                            #
# --------------------------------------------------------------------------- #


def test_only_the_owner_changes_the_branding() -> None:
    for key in (("PUT", "/operator/branding"), ("POST", "/operator/branding/logo"),
                ("DELETE", "/operator/branding/logo")):
        assert WRITE_POLICY[key] == frozenset({"owner"})


# --------------------------------------------------------------------------- #
# Routes (Postgres)                                                            #
# --------------------------------------------------------------------------- #


@pytest.fixture(autouse=True)
def _reset() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    branding_api._URL_CACHE.clear()
    yield
    ratelimit._BUCKETS.clear()
    branding_api._URL_CACHE.clear()


class _FakeBucket:
    def __init__(self) -> None:
        self.objects: dict[str, tuple[bytes, str]] = {}
        self.deleted: list[str] = []

    async def upload_object(self, path: str, data: bytes, content_type: str) -> bool:
        self.objects[path] = (data, content_type)
        return True

    async def signed_url(self, path: str, expires_in: int = 3600) -> str | None:
        return f"https://storage.example.test/sign/{path}?token=t" if path in self.objects else None

    async def delete_object(self, path: str) -> bool:
        self.deleted.append(path)
        self.objects.pop(path, None)
        return True


@pytest.fixture
def bucket(monkeypatch: pytest.MonkeyPatch) -> _FakeBucket:
    fake = _FakeBucket()
    monkeypatch.setattr(storage, "upload_object", fake.upload_object)
    monkeypatch.setattr(storage, "signed_url", fake.signed_url)
    monkeypatch.setattr(storage, "delete_object", fake.delete_object)
    return fake


async def _member(db: AsyncSession, carrier: Carrier, role: str) -> dict[str, str]:
    user = User(email=f"{role}-{uuid.uuid4().hex[:8]}@example.com", full_name="Test",
                hashed_password=hash_password("testpass1"))
    db.add(user)
    await db.flush()
    db.add(UserRole(user_id=user.id, carrier_id=carrier.id, role=role))
    await db.commit()
    token = create_access_token(user_id=user.id, carrier_id=carrier.id, role=role)
    return {"Authorization": f"Bearer {token}"}


async def _carrier(db: AsyncSession) -> Carrier:
    carrier = Carrier(name=f"Brand Test {uuid.uuid4().hex[:6]}")
    db.add(carrier)
    await db.commit()
    return carrier


def _upload(png: bytes) -> dict[str, Any]:
    return {"file": ("logo.png", png, "image/png")}


@requires_postgres
async def test_owner_sets_colour_and_logo_and_profile_shows_them(
    client: AsyncClient, db_session: AsyncSession, bucket: _FakeBucket
) -> None:
    carrier = await _carrier(db_session)
    owner = await _member(db_session, carrier, "owner")

    r = await client.get("/operator/branding", headers=owner)
    assert r.status_code == 200, r.text
    assert r.json()["logo_url"] is None and r.json()["brand_color"] is None
    assert r.json()["default_brand_color"] == DEFAULT_BRAND_COLOR

    r = await client.put("/operator/branding", json={"brand_color": "1F4E79"}, headers=owner)
    assert r.status_code == 200, r.text
    assert r.json()["brand_color"] == "#1f4e79"

    r = await client.put("/operator/branding", json={"brand_color": "#ffee00"}, headers=owner)
    assert r.status_code == 400
    assert "contrast" in r.json()["detail"] or "light" in r.json()["detail"]

    r = await client.post("/operator/branding/logo", files=_upload(_png(64, 32)), headers=owner)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["has_logo"] is True and body["logo_url"].startswith("https://storage.example.test/")
    [(path, (data, kind))] = bucket.objects.items()
    assert path.startswith(f"{carrier.id}/branding/") and kind == "image/png"
    assert data.startswith(b"\x89PNG")

    r = await client.get("/operator/carrier", headers=owner)
    assert r.status_code == 200, r.text
    assert r.json()["brand_color"] == "#1f4e79"
    assert r.json()["logo_url"] == body["logo_url"]

    actions = (await db_session.execute(
        select(AuditLog.action).where(AuditLog.carrier_id == carrier.id)
    )).scalars().all()
    assert {"brand_color_set", "logo_uploaded"} <= set(actions)

    # Back to the default colour.
    r = await client.put("/operator/branding", json={"brand_color": ""}, headers=owner)
    assert r.status_code == 200 and r.json()["brand_color"] is None


@requires_postgres
async def test_new_logo_replaces_the_old_one_and_remove_clears_it(
    client: AsyncClient, db_session: AsyncSession, bucket: _FakeBucket
) -> None:
    carrier = await _carrier(db_session)
    owner = await _member(db_session, carrier, "owner")

    r = await client.post("/operator/branding/logo", files=_upload(_png(64, 32)), headers=owner)
    first = next(iter(bucket.objects))
    r = await client.post("/operator/branding/logo", files=_upload(_png(80, 40)), headers=owner)
    assert r.status_code == 200, r.text
    assert bucket.deleted == [first] and first not in bucket.objects
    second = next(iter(bucket.objects))

    r = await client.delete("/operator/branding/logo", headers=owner)
    assert r.status_code == 200, r.text
    assert r.json()["logo_url"] is None and r.json()["has_logo"] is False
    assert bucket.deleted == [first, second] and not bucket.objects
    await db_session.refresh(carrier)
    assert carrier.logo_path is None


@requires_postgres
async def test_bad_upload_is_refused_and_nothing_is_stored(
    client: AsyncClient, db_session: AsyncSession, bucket: _FakeBucket
) -> None:
    carrier = await _carrier(db_session)
    owner = await _member(db_session, carrier, "owner")
    svg = {"file": ("logo.svg", b"<svg xmlns='http://www.w3.org/2000/svg'></svg>", "image/svg+xml")}
    r = await client.post("/operator/branding/logo", files=svg, headers=owner)
    assert r.status_code == 400 and "SVG" in r.json()["detail"]
    assert not bucket.objects


@requires_postgres
async def test_dispatcher_sees_branding_but_cannot_change_it(
    client: AsyncClient, db_session: AsyncSession, bucket: _FakeBucket
) -> None:
    carrier = await _carrier(db_session)
    dispatcher = await _member(db_session, carrier, "dispatcher")
    assert (await client.get("/operator/branding", headers=dispatcher)).status_code == 200
    r = await client.put("/operator/branding", json={"brand_color": "#1f4e79"}, headers=dispatcher)
    assert r.status_code == 403
    r = await client.post("/operator/branding/logo", files=_upload(_png(64, 32)), headers=dispatcher)
    assert r.status_code == 403
    assert (await client.delete("/operator/branding/logo", headers=dispatcher)).status_code == 403
    assert not bucket.objects


@requires_postgres
async def test_one_carriers_branding_never_touches_another(
    client: AsyncClient, db_session: AsyncSession, bucket: _FakeBucket
) -> None:
    a = await _carrier(db_session)
    b = await _carrier(db_session)
    owner_a = await _member(db_session, a, "owner")
    owner_b = await _member(db_session, b, "owner")

    await client.put("/operator/branding", json={"brand_color": "#1f4e79"}, headers=owner_a)
    await client.post("/operator/branding/logo", files=_upload(_png(64, 32)), headers=owner_a)

    r = await client.get("/operator/branding", headers=owner_b)
    assert r.json()["brand_color"] is None and r.json()["logo_url"] is None

    # B removing its (absent) logo deletes nothing of A's.
    await client.delete("/operator/branding/logo", headers=owner_b)
    assert bucket.deleted == [] and len(bucket.objects) == 1

    # A stray path on B's row that points into A's folder is never deleted.
    b.logo_path = next(iter(bucket.objects))
    await db_session.commit()
    await client.delete("/operator/branding/logo", headers=owner_b)
    assert bucket.deleted == [] and len(bucket.objects) == 1
