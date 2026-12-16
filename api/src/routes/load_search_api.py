"""AI Load Finder — search load boards, score results, draft broker emails.

Endpoints:
  POST /operator/loads/search           — NL or structured search → Warp (+ Truckstop when
                                          connected) + rule-based scoring
  POST /operator/loads/search/bid       — draft broker outreach email (never sends)
  POST /operator/loads/search/{cache_id}/offer — put an offer email in the approval queue
  GET  /operator/loads/search/results   — paginated cached results
  GET  /operator/loads/search/profiles  — list saved search profiles
  POST /operator/loads/search/profiles  — create a search profile
"""

import uuid
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

import httpx
import structlog
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.deps import ActiveSubscription, CurrentUser
from src.db.models import (
    ApprovalQueue,
    AuditLog,
    Carrier,
    Driver,
    EmailThread,
    LoadBid,
    LoadBoardCache,
    LoadSearchProfile,
)
from src.db.session import get_db
from src.integrations import loadboards_truckstop as truckstop
from src.integrations.loadboards import board_statuses
from src.routes.sse_api import broadcast
from src.utils.time import utcnow

log = structlog.get_logger()

router = APIRouter()

WARP_BASE = "https://www.wearewarp.com/api/v1"

# State abbreviation → representative zip code for Warp queries
STATE_ZIPS: dict[str, str] = {
    "AL": "35203", "AK": "99501", "AZ": "85001", "AR": "72201", "CA": "90012",
    "CO": "80202", "CT": "06103", "DE": "19801", "FL": "33101", "GA": "30303",
    "HI": "96813", "ID": "83702", "IL": "60601", "IN": "46204", "IA": "50309",
    "KS": "66101", "KY": "40202", "LA": "70112", "ME": "04101", "MD": "21201",
    "MA": "02108", "MI": "48201", "MN": "55401", "MS": "39201", "MO": "63101",
    "MT": "59601", "NE": "68102", "NV": "89101", "NH": "03301", "NJ": "07102",
    "NM": "87102", "NY": "10001", "NC": "27601", "ND": "58102", "OH": "43215",
    "OK": "73102", "OR": "97201", "PA": "19102", "RI": "02903", "SC": "29201",
    "SD": "57104", "TN": "37201", "TX": "77001", "UT": "84101", "VT": "05602",
    "VA": "23219", "WA": "98101", "WV": "25301", "WI": "53202", "WY": "82001",
}


# ── Pydantic schemas ──


class SearchRequest(BaseModel):
    query: str | None = None
    origin_city: str | None = None
    origin_state: str | None = None
    destination_city: str | None = None
    destination_state: str | None = None
    equipment_type: str | None = None
    min_rpm: float | None = None


class SearchResultOut(BaseModel):
    cache_id: str
    source: str
    external_load_id: str
    origin: str
    destination: str
    pickup_date: str | None
    delivery_date: str | None
    rate: float | None
    rate_per_mile: float | None
    miles: int | None
    weight_lbs: int | None
    equipment_type: str | None
    commodity: str | None
    broker_name: str | None
    broker_email: str | None
    broker_phone: str | None
    broker_mc: str | None
    special_instructions: str | None
    deadhead_miles: int | None
    ai_score: float
    ai_verdict: str
    market_rate_avg: float | None
    driver_count: int
    status: str


class SearchResponse(BaseModel):
    query: str | None
    parsed_params: dict[str, Any]
    total: int
    sources: list[str]
    results: list[SearchResultOut]
    # Every load board Dispatch knows of and whether it is connected, so the
    # page never claims a board is searched when it is not.
    boards: list[dict[str, Any]] = []


class BidRequest(BaseModel):
    cache_id: str
    bid_rate: float | None = None
    # Kept for older clients. Nothing is ever sent from here: an offer goes to
    # the approval queue (POST /loads/search/{cache_id}/offer) and is sent only
    # when a person approves it.
    send_immediately: bool = False


class OfferRequest(BaseModel):
    bid_rate: float | None = None


class OfferResponse(BaseModel):
    approval_id: str
    bid_id: str
    draft: str


class BidResponse(BaseModel):
    bid_id: str
    email_draft: str
    email_sent: bool


class ProfileCreate(BaseModel):
    name: str
    origin_city: str | None = None
    origin_state: str | None = None
    equipment_types: list[str] | None = None
    min_rpm: float | None = None
    is_default: bool = False


class ProfileOut(BaseModel):
    id: str
    name: str
    origin_city: str | None
    origin_state: str | None
    origin_radius_miles: int
    destination_city: str | None
    destination_state: str | None
    equipment_types: list[str]
    min_rate: float | None
    min_rpm: float | None
    max_deadhead_miles: int
    is_default: bool


# ── Warp Freight API client ──


async def _warp_ftl_quote(
    client: httpx.AsyncClient, origin_zip: str, dest_zip: str, pickup: str
) -> dict[str, Any] | None:
    """Call Warp FTL quote endpoint. Returns parsed JSON or None."""
    try:
        resp = await client.post(
            f"{WARP_BASE}/ftl/quote",
            json={"origin_zip": origin_zip, "destination_zip": dest_zip, "pickup_date": pickup},
            timeout=15.0,
        )
        if resp.status_code == 200:
            return resp.json()
    except Exception as exc:
        log.warning("warp_quote_failed", origin=origin_zip, dest=dest_zip, error=str(exc))
    return None


def _parse_nl_query(query: str) -> dict[str, str | None]:
    """Extract origin/destination state abbreviations from natural language query."""
    query_upper = query.upper()
    found_states: list[str] = []
    for abbr in STATE_ZIPS:
        # Match standalone abbreviation or full-ish references
        if f" {abbr} " in f" {query_upper} " or f" {abbr}," in f" {query_upper},":
            found_states.append(abbr)

    origin = found_states[0] if len(found_states) >= 1 else None
    destination = found_states[1] if len(found_states) >= 2 else None

    # Check for "from X to Y" pattern
    import re
    m = re.search(r"from\s+([A-Z]{2})\s+to\s+([A-Z]{2})", query_upper)
    if m:
        origin = m.group(1) if m.group(1) in STATE_ZIPS else origin
        destination = m.group(2) if m.group(2) in STATE_ZIPS else destination

    return {"origin_state": origin, "destination_state": destination}


def _score_load(rate: float | None, miles: int | None, market_avg: float | None) -> tuple[float, str]:
    """Score a load 0–100 and assign a verdict."""
    if not rate or not miles or miles == 0:
        return 30.0, "skip"

    rpm = rate / miles
    score = 50.0

    # RPM scoring (major factor)
    if rpm >= 3.5:
        score += 30
    elif rpm >= 2.8:
        score += 20
    elif rpm >= 2.2:
        score += 10
    elif rpm >= 1.5:
        score += 0
    else:
        score -= 20

    # Rate scoring
    if rate >= 4000:
        score += 15
    elif rate >= 2500:
        score += 10
    elif rate >= 1500:
        score += 5

    # Market comparison
    if market_avg and market_avg > 0:
        ratio = rate / float(market_avg)
        if ratio >= 1.15:
            score += 10
        elif ratio >= 1.0:
            score += 5
        elif ratio < 0.85:
            score -= 10

    score = max(0, min(100, score))

    if score >= 80:
        verdict = "premium"
    elif score >= 60:
        verdict = "recommended"
    elif score >= 40:
        verdict = "below_market"
    else:
        verdict = "skip"

    return round(score, 1), verdict


def _boards(carrier: Carrier | None = None, **searched: Any) -> list[dict[str, Any]]:
    has_login = carrier is not None and truckstop.login_from_carrier(carrier) is not None
    return [b.as_dict() for b in board_statuses(truckstop_login=has_login, **searched)]


def _empty(
    query: str | None, parsed: dict[str, Any], carrier: Carrier | None = None
) -> "SearchResponse":
    return SearchResponse(
        query=query, parsed_params=parsed, total=0, sources=[], results=[],
        boards=_boards(carrier),
    )


async def _cache_upsert(
    db: AsyncSession, carrier_id: uuid.UUID, values: dict[str, Any]
) -> LoadBoardCache:
    """Cache one result. (carrier, source, external id) is unique, so a load
    seen before is updated in place and keeps its id; a plain insert would fail
    the whole commit and leave the page with ids that do not exist. A load
    already offered on keeps its status."""
    existing = (await db.execute(
        select(LoadBoardCache).where(
            LoadBoardCache.carrier_id == carrier_id,
            LoadBoardCache.source == values["source"],
            LoadBoardCache.external_load_id == values["external_load_id"],
        )
    )).scalar_one_or_none()
    if existing is not None:
        keep_status = existing.status not in (None, "new")
        for key, val in values.items():
            if key == "status" and keep_status:
                continue
            setattr(existing, key, val)
        return existing
    # id set here: the default only fills in at flush, after the id has
    # already gone into the response.
    entry = LoadBoardCache(id=uuid.uuid4(), **values)
    db.add(entry)
    return entry


async def _search_truckstop(
    db: AsyncSession,
    carrier: Carrier | None,
    carrier_id: uuid.UUID,
    body: "SearchRequest",
    origin_state: str,
    dest_state: str | None,
    avail_drivers: int,
) -> tuple[list["SearchResultOut"], bool, str]:
    """Truckstop results for this search, whether it was asked, and its problem.

    Asks Truckstop only when the switch is on and the carrier saved its own
    login. A Truckstop failure comes back as the board's problem; it never
    fails the whole search.
    """
    if carrier is None or not truckstop.truckstop_ready(carrier):
        return [], False, ""
    login = truckstop.login_from_carrier(carrier)
    if login is None:
        return [], False, ""
    today = date.today()
    try:
        search = truckstop.search_from_request(
            origin_state,
            origin_city=body.origin_city,
            destination_state=dest_state,
            destination_city=body.destination_city,
            equipment_type=body.equipment_type,
            pickup_dates=(today, today + timedelta(days=1)),
        )
        loads = await truckstop.search_loads(login, search)
    except truckstop.TruckstopError as exc:
        log.warning("truckstop_search_failed", carrier_id=str(carrier_id), error=str(exc))
        return [], False, str(exc)
    except ValueError as exc:
        return [], False, f"Truckstop search wasn't sent: {exc}"

    out: list[SearchResultOut] = []
    for ld in loads:
        rate, miles, rpm = ld["rate"], ld["miles"], ld["rate_per_mile"]
        if body.min_rpm and rpm and rpm < body.min_rpm:
            continue
        ai_score, ai_verdict = _score_load(rate, miles, None)
        pickup: date | None = ld["pickup_date"]
        delivery: date | None = ld["delivery_date"]
        # Only what the results show is cached (so an offer can be made on the
        # load); Truckstop's raw reply is not kept. Truckstop's terms bar using
        # its data to train AI or ML models, and nothing here does.
        values = dict(
            carrier_id=carrier_id,
            source="truckstop",
            external_load_id=ld["external_load_id"],
            origin_city=ld["origin_city"],
            origin_state=ld["origin_state"],
            destination_city=ld["destination_city"],
            destination_state=ld["destination_state"],
            pickup_date=pickup,
            delivery_date=delivery,
            rate=Decimal(str(rate)) if rate else None,
            rate_per_mile=Decimal(str(rpm)) if rpm else None,
            miles=miles,
            weight_lbs=ld["weight_lbs"],
            equipment_type=ld["equipment_type"],
            commodity=None,
            broker_name=ld["broker_name"],
            broker_email=ld["broker_email"],
            broker_phone=ld["broker_phone"],
            broker_mc=ld["broker_mc"],
            special_instructions=ld["special_instructions"],
            raw_json=None,
            ai_score=Decimal(str(ai_score)),
            ai_verdict=ai_verdict,
            status="new",
            expires_at=utcnow() + timedelta(hours=24),
        )
        entry = await _cache_upsert(db, carrier_id, values)
        out.append(SearchResultOut(
            cache_id=str(entry.id),
            source="truckstop",
            external_load_id=ld["external_load_id"],
            origin=ld["origin"],
            destination=ld["destination"],
            pickup_date=pickup.isoformat() if pickup else None,
            delivery_date=delivery.isoformat() if delivery else None,
            rate=rate,
            rate_per_mile=rpm,
            miles=miles,
            weight_lbs=ld["weight_lbs"],
            equipment_type=ld["equipment_type"],
            commodity=None,
            broker_name=ld["broker_name"],
            broker_email=ld["broker_email"],
            broker_phone=ld["broker_phone"],
            broker_mc=ld["broker_mc"],
            special_instructions=ld["special_instructions"],
            deadhead_miles=ld["deadhead_miles"],
            ai_score=ai_score,
            ai_verdict=ai_verdict,
            market_rate_avg=None,
            driver_count=avail_drivers,
            status=entry.status or "new",
        ))
    return out, True, ""


def _draft_broker_email(
    carrier_name: str,
    origin: str,
    dest: str,
    rate: float | None,
    broker_name: str | None,
    *,
    load_ref: str | None = None,
    pickup: str | None = None,
    bid_rate: float | None = None,
    mc_number: str | None = None,
) -> str:
    """A broker outreach email draft. A person reads and approves it before it goes."""
    greeting = f"Hi {broker_name}," if broker_name else "Hi,"
    ref = f" (your load {load_ref})" if load_ref else ""
    when = f", pickup {pickup}" if pickup else ""
    if bid_rate:
        ask = f"We can haul it for ${bid_rate:,.0f} all in."
    elif rate:
        ask = f"We can haul it at your posted ${rate:,.0f}."
    else:
        ask = "What rate are you paying on it?"
    mc = f"\nMC {mc_number}" if mc_number else ""
    return f"""{greeting}

We're interested in {origin} to {dest}{when}{ref}. {ask} We have a truck available for it.

If that works, please send the rate confirmation and we'll get a driver assigned.

Thanks,
{carrier_name}{mc}"""


def _lane(cached: LoadBoardCache) -> tuple[str, str]:
    origin = ", ".join(p for p in (cached.origin_city, cached.origin_state) if p) or "origin"
    dest = ", ".join(p for p in (cached.destination_city, cached.destination_state) if p) or "destination"
    return origin, dest


async def _cached_load(db: AsyncSession, carrier_id: uuid.UUID, cache_id: str) -> LoadBoardCache:
    try:
        cid = uuid.UUID(cache_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="Load not found in cache") from None
    result = await db.execute(
        select(LoadBoardCache).where(LoadBoardCache.id == cid, LoadBoardCache.carrier_id == carrier_id)
    )
    cached = result.scalar_one_or_none()
    if not cached:
        raise HTTPException(status_code=404, detail="Load not found in cache")
    return cached


# ── Routes ──


@router.post("/loads/search", response_model=SearchResponse)
async def search_loads(
    body: SearchRequest,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> SearchResponse:
    """Search Warp Freight, and Truckstop when it is connected, and score the loads."""
    user, carrier_id = current
    carrier = await db.get(Carrier, carrier_id)

    # Parse natural language query if provided
    parsed: dict[str, Any] = {}
    origin_state = body.origin_state
    dest_state = body.destination_state

    if body.query:
        nl = _parse_nl_query(body.query)
        origin_state = origin_state or nl.get("origin_state")
        dest_state = dest_state or nl.get("destination_state")
        parsed = {"origin": origin_state, "destination": dest_state, "equipment": body.equipment_type, "min_rpm": body.min_rpm}

    if not origin_state:
        return _empty(body.query, parsed, carrier)

    origin_zip = STATE_ZIPS.get(origin_state.upper(), "")
    if not origin_zip:
        return _empty(body.query, parsed, carrier)

    # Determine destination zips to query
    pickup = (date.today() + timedelta(days=1)).isoformat()
    dest_zips: list[tuple[str, str]] = []  # (state, zip)

    if dest_state and dest_state.upper() in STATE_ZIPS:
        dest_zips.append((dest_state.upper(), STATE_ZIPS[dest_state.upper()]))
    else:
        # Fan out to 10 popular states
        popular = ["OH", "TX", "GA", "PA", "NC", "TN", "IN", "FL", "IL", "VA"]
        dest_zips = [(s, STATE_ZIPS[s]) for s in popular if s != origin_state.upper()]

    # Query Warp for FTL quotes
    results: list[SearchResultOut] = []
    sources: set[str] = set()

    # Count available drivers for this carrier
    driver_count_q = await db.execute(
        select(func.count()).where(Driver.carrier_id == carrier_id, Driver.status == "available")
    )
    avail_drivers = driver_count_q.scalar() or 0

    async with httpx.AsyncClient() as client:
        for st, dz in dest_zips:
            data = await _warp_ftl_quote(client, origin_zip, dz, pickup)
            if not data:
                continue

            rate = data.get("price_usd")
            # Estimate miles from transit days (rough: 500mi/day average)
            transit = data.get("transit_days", 2)
            est_miles = transit * 500 if transit else 1000
            rpm = round(rate / est_miles, 2) if rate and est_miles else None

            # Apply min_rpm filter
            if body.min_rpm and rpm and rpm < body.min_rpm:
                continue

            ai_score, ai_verdict = _score_load(rate, est_miles, None)

            ext_id = data.get("quote_id", f"warp-{origin_zip}-{dz}")

            values = dict(
                carrier_id=carrier_id,
                source="warp",
                external_load_id=ext_id,
                origin_city=None,
                origin_state=origin_state.upper(),
                destination_city=None,
                destination_state=st,
                pickup_date=date.fromisoformat(data.get("pickup_date", pickup)),
                delivery_date=date.fromisoformat(data["delivery_date"]) if data.get("delivery_date") else None,
                rate=Decimal(str(rate)) if rate else None,
                rate_per_mile=Decimal(str(rpm)) if rpm else None,
                miles=est_miles,
                equipment_type=data.get("service", {}).get("vehicle", "53' dry van"),
                raw_json=data,
                ai_score=Decimal(str(ai_score)),
                ai_verdict=ai_verdict,
                status="new",
                expires_at=utcnow() + timedelta(hours=24),
            )
            cache_entry = await _cache_upsert(db, carrier_id, values)
            sources.add("warp")

            results.append(SearchResultOut(
                cache_id=str(cache_entry.id),
                source="warp",
                external_load_id=ext_id,
                origin=f"{origin_state.upper()} ({origin_zip})",
                destination=f"{st} ({dz})",
                pickup_date=data.get("pickup_date"),
                delivery_date=data.get("delivery_date"),
                rate=rate,
                rate_per_mile=rpm,
                miles=est_miles,
                weight_lbs=None,
                equipment_type=data.get("service", {}).get("vehicle", "53' dry van"),
                commodity=None,
                broker_name="Warp Freight",
                broker_email=None,
                broker_phone=data.get("service", {}).get("dispatch"),
                broker_mc=None,
                special_instructions=None,
                deadhead_miles=None,
                ai_score=ai_score,
                ai_verdict=ai_verdict,
                market_rate_avg=None,
                driver_count=avail_drivers,
                status=cache_entry.status or "new",
            ))

    warp_searched = True

    ts_results, ts_searched, ts_problem = await _search_truckstop(
        db, carrier, carrier_id, body, origin_state, dest_state, avail_drivers
    )
    results.extend(ts_results)
    if ts_searched:
        sources.add("truckstop")

    try:
        await db.commit()
    except Exception:
        await db.rollback()
        log.warning("load_search_cache_commit_failed")

    # Sort by score descending
    results.sort(key=lambda r: r.ai_score, reverse=True)

    return SearchResponse(
        query=body.query,
        parsed_params=parsed,
        total=len(results),
        sources=sorted(sources),
        results=results,
        boards=_boards(
            carrier,
            warp_searched=warp_searched,
            truckstop_searched=ts_searched,
            truckstop_problem=ts_problem,
        ),
    )


@router.post("/loads/search/bid", response_model=BidResponse)
async def search_bid(
    body: BidRequest,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> BidResponse:
    """Draft a broker outreach email for a cached load result. Never sends it."""
    user, carrier_id = current
    cached = await _cached_load(db, carrier_id, body.cache_id)

    carrier = await db.get(Carrier, carrier_id)
    origin, dest = _lane(cached)
    email_draft = _draft_broker_email(
        carrier_name=carrier.name if carrier and carrier.name else "Dispatch",
        origin=origin,
        dest=dest,
        rate=float(cached.rate) if cached.rate else None,
        broker_name=cached.broker_name,
        load_ref=cached.external_load_id,
        pickup=cached.pickup_date.isoformat() if cached.pickup_date else None,
        bid_rate=body.bid_rate,
        mc_number=getattr(carrier, "mc_number", None) if carrier else None,
    )

    bid = LoadBid(
        carrier_id=carrier_id,
        cache_id=cached.id,
        # Only the broker's real address. Empty until the board gives one.
        broker_email=cached.broker_email or "",
        bid_rate=Decimal(str(body.bid_rate)) if body.bid_rate else cached.rate,
        email_draft=email_draft,
        email_sent=False,
        sent_at=None,
    )
    db.add(bid)
    await db.commit()
    await db.refresh(bid)

    return BidResponse(bid_id=str(bid.id), email_draft=email_draft, email_sent=False)


@router.post("/loads/search/{cache_id}/offer", response_model=OfferResponse)
async def offer_load(
    cache_id: str,
    body: OfferRequest,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> OfferResponse:
    """Put an offer on a load-board load into the approval queue.

    Nothing is sent here. The offer waits in Approvals like any broker reply;
    it goes out from the carrier's own mailbox only when a person approves it
    (README rule: Dispatch never commits to a rate without explicit approval).
    """
    user, carrier_id = current
    cached = await _cached_load(db, carrier_id, cache_id)
    if not cached.broker_email:
        phone = f" Call {cached.broker_phone} instead." if cached.broker_phone else ""
        raise HTTPException(
            status_code=422,
            detail=f"This load has no broker email, so there is nothing to send.{phone}",
        )
    if body.bid_rate is not None and body.bid_rate <= 0:
        raise HTTPException(status_code=422, detail="The offer must be more than $0.")

    carrier = await db.get(Carrier, carrier_id)
    origin, dest = _lane(cached)
    pickup = cached.pickup_date.isoformat() if cached.pickup_date else None
    posted = float(cached.rate) if cached.rate else None
    draft = _draft_broker_email(
        carrier_name=carrier.name if carrier and carrier.name else "Dispatch",
        origin=origin,
        dest=dest,
        rate=posted,
        broker_name=cached.broker_name,
        load_ref=cached.external_load_id,
        pickup=pickup,
        bid_rate=body.bid_rate,
        mc_number=getattr(carrier, "mc_number", None) if carrier else None,
    )
    subject = f"Load {cached.external_load_id}: {origin} to {dest}"
    if pickup:
        subject += f", pickup {pickup}"
    offer = body.bid_rate or posted
    broker = cached.broker_name or cached.broker_email
    summary = (
        f"Offer ${offer:,.0f} to {broker} for {origin} to {dest}" if offer
        else f"Ask {broker} for a rate on {origin} to {dest}"
    )

    thread = EmailThread(
        id=uuid.uuid4(),
        carrier_id=carrier_id,
        provider_thread_id=f"outbound:{uuid.uuid4()}",
        broker_email=cached.broker_email,
        subject=subject,
        intent="load_offer",
        status="awaiting_approval",
        last_message_at=utcnow(),
    )
    db.add(thread)
    bid = LoadBid(
        id=uuid.uuid4(),
        carrier_id=carrier_id,
        cache_id=cached.id,
        broker_email=cached.broker_email,
        bid_rate=Decimal(str(body.bid_rate)) if body.bid_rate else cached.rate,
        email_draft=draft,
        email_sent=False,
    )
    db.add(bid)
    await db.flush()
    aq = ApprovalQueue(
        id=uuid.uuid4(),
        thread_id=thread.id,
        draft_reply=draft,
        action_summary=summary,
        context_json={
            "kind": "load_board_offer",
            "intent": "load_offer",
            "subject": subject,
            "source": cached.source,
            "cache_id": str(cached.id),
            "bid_id": str(bid.id),
            "bid_rate": body.bid_rate,
            "posted_rate": posted,
            "external_load_id": cached.external_load_id,
            # Older screens read load_data; keep it filled in their shape.
            "load_data": {
                "load_number": cached.external_load_id,
                "origin_city": origin,
                "destination_city": dest,
                "pickup_date": pickup,
                "delivery_date": cached.delivery_date.isoformat() if cached.delivery_date else None,
                "rate_usd": offer,
                "commodity": cached.commodity,
                "weight_lbs": cached.weight_lbs,
                "trailer_type": cached.equipment_type,
                "miles": cached.miles,
            },
        },
    )
    db.add(aq)
    cached.status = "awaiting_approval"
    db.add(AuditLog(
        carrier_id=carrier_id,
        actor=str(getattr(user, "id", "") or ""),
        action="load_offer_queued",
        entity_type="approval_queue",
        entity_id=str(aq.id),
        log_metadata={"cache_id": str(cached.id), "source": cached.source, "bid_rate": body.bid_rate},
    ))
    await db.commit()
    await broadcast(
        carrier_id,
        "approval_new",
        {"thread_id": str(thread.id), "intent": "load_offer", "subject": subject},
    )
    log.info(
        "load_offer_queued",
        carrier_id=str(carrier_id),
        approval_id=str(aq.id),
        source=cached.source,
    )
    return OfferResponse(approval_id=str(aq.id), bid_id=str(bid.id), draft=draft)


@router.get("/loads/search/results", response_model=list[SearchResultOut])
async def search_results(
    current: CurrentUser,
    status: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
) -> list[SearchResultOut]:
    """Return cached search results for this carrier."""
    user, carrier_id = current

    q = select(LoadBoardCache).where(
        LoadBoardCache.carrier_id == carrier_id,
    ).order_by(LoadBoardCache.ai_score.desc().nullslast())

    if status:
        q = q.where(LoadBoardCache.status == status)

    # Only show results from last 24h
    q = q.where(LoadBoardCache.fetched_at >= utcnow() - timedelta(hours=24))
    q = q.limit(50)

    result = await db.execute(q)
    rows = result.scalars().all()

    # Count available drivers
    dc = await db.execute(
        select(func.count()).where(Driver.carrier_id == carrier_id, Driver.status == "available")
    )
    avail = dc.scalar() or 0

    return [
        SearchResultOut(
            cache_id=str(r.id),
            source=r.source,
            external_load_id=r.external_load_id,
            origin=f"{r.origin_state or ''} ({r.origin_city or ''})" if r.origin_city else (r.origin_state or ""),
            destination=f"{r.destination_state or ''} ({r.destination_city or ''})" if r.destination_city else (r.destination_state or ""),
            pickup_date=r.pickup_date.isoformat() if r.pickup_date else None,
            delivery_date=r.delivery_date.isoformat() if r.delivery_date else None,
            rate=float(r.rate) if r.rate else None,
            rate_per_mile=float(r.rate_per_mile) if r.rate_per_mile else None,
            miles=r.miles,
            weight_lbs=r.weight_lbs,
            equipment_type=r.equipment_type,
            commodity=r.commodity,
            broker_name=r.broker_name,
            broker_email=r.broker_email,
            broker_phone=r.broker_phone,
            broker_mc=r.broker_mc,
            special_instructions=r.special_instructions,
            deadhead_miles=None,
            ai_score=float(r.ai_score) if r.ai_score else 0,
            ai_verdict=r.ai_verdict or "skip",
            market_rate_avg=float(r.market_rate_avg) if r.market_rate_avg else None,
            driver_count=avail,
            status=r.status,
        )
        for r in rows
    ]


@router.get("/loads/search/profiles", response_model=list[ProfileOut])
async def list_profiles(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> list[ProfileOut]:
    """List saved search profiles for this carrier."""
    user, carrier_id = current
    result = await db.execute(
        select(LoadSearchProfile)
        .where(LoadSearchProfile.carrier_id == carrier_id)
        .order_by(LoadSearchProfile.is_default.desc(), LoadSearchProfile.created_at.desc())
    )
    rows = result.scalars().all()
    return [
        ProfileOut(
            id=str(p.id),
            name=p.name,
            origin_city=p.origin_city,
            origin_state=p.origin_state,
            origin_radius_miles=p.origin_radius_miles,
            destination_city=p.destination_city,
            destination_state=p.destination_state,
            equipment_types=p.equipment_types or [],
            min_rate=float(p.min_rate) if p.min_rate else None,
            min_rpm=float(p.min_rpm) if p.min_rpm else None,
            max_deadhead_miles=p.max_deadhead_miles,
            is_default=p.is_default,
        )
        for p in rows
    ]


@router.post("/loads/search/profiles", response_model=ProfileOut)
async def create_profile(
    body: ProfileCreate,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> ProfileOut:
    """Create a new search profile."""
    user, carrier_id = current

    # If setting as default, unset other defaults
    if body.is_default:
        from sqlalchemy import update
        await db.execute(
            update(LoadSearchProfile)
            .where(LoadSearchProfile.carrier_id == carrier_id)
            .values(is_default=False)
        )

    profile = LoadSearchProfile(
        carrier_id=carrier_id,
        name=body.name,
        origin_city=body.origin_city,
        origin_state=body.origin_state,
        equipment_types=body.equipment_types or [],
        min_rpm=Decimal(str(body.min_rpm)) if body.min_rpm else None,
        is_default=body.is_default,
    )
    db.add(profile)
    await db.commit()
    await db.refresh(profile)

    return ProfileOut(
        id=str(profile.id),
        name=profile.name,
        origin_city=profile.origin_city,
        origin_state=profile.origin_state,
        origin_radius_miles=profile.origin_radius_miles,
        destination_city=profile.destination_city,
        destination_state=profile.destination_state,
        equipment_types=profile.equipment_types or [],
        min_rate=float(profile.min_rate) if profile.min_rate else None,
        min_rpm=float(profile.min_rpm) if profile.min_rpm else None,
        max_deadhead_miles=profile.max_deadhead_miles,
        is_default=profile.is_default,
    )
