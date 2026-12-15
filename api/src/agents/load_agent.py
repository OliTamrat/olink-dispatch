"""LoadAgent — handles load_offer and rate_confirmation intents.

RULES (enforced in prompt and code):
  - NEVER draft a reply that accepts a specific dollar rate.
  - NEVER commit to a pickup date/time without operator confirmation.
  - All drafts go to approval_queue — LoadAgent never auto-sends.
  - Default phrasing: "Truck available, please send rate confirmation for review."

Flow:
  1. Receive email thread body
  2. Gemini extracts structured load details (origin, dest, commodity, rate, dates)
  3. Gemini drafts a professional reply using the standard template
  4. Both extracted data and draft are stored in approval_queue.context_json
"""

import asyncio
import json
import logging
import uuid
from datetime import datetime
from typing import Any

from google import genai
from google.genai import types
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.db.models import ApprovalQueue, AuditLog, Carrier, Driver, EmailThread, Load

logger = logging.getLogger(__name__)

_EXTRACT_SYSTEM = """You are a trucking dispatch assistant. Extract structured load details
from the broker email below. Return ONLY valid JSON with these fields (use null if not found):

{
  "origin_city": "<city, state>",
  "destination_city": "<city, state>",
  "pickup_date": "<YYYY-MM-DD or null>",
  "delivery_date": "<YYYY-MM-DD or null>",
  "commodity": "<cargo type or null>",
  "weight_lbs": <number or null>,
  "trailer_type": "<dry_van | reefer | flatbed | other | null>",
  "rate_usd": <number or null>,
  "rate_per_mile": <number or null>,
  "load_number": "<broker load # or null>",
  "miles": <estimated miles or null>,
  "special_instructions": "<any pickup/delivery notes or null>"
}

Rules:
- Return ONLY valid JSON. No markdown fences, no explanation.
- For rate_usd: extract the flat rate if offered. For rate_per_mile: extract $/mile if offered.
- If the email is a rate confirmation (PDF link or attached doc), extract load_number from it.
- Never invent values. If a field is not in the email, set it to null.
"""

_DRAFT_SYSTEM = """You are a senior dispatcher at a professional US trucking company. You write formal,
business-quality broker emails — the kind a Fortune 500 logistics team would respect.

VOICE AND TONE:
- Formal, confident, and courteous — never casual, never salesy.
- Write like a real dispatcher who handles loads daily — direct and knowledgeable.
- Address the broker by name if it appears in the email. Otherwise use "Dear Freight Team,".

STRUCTURE (follow this exactly):
1. Opening: "Dear [Name/Team]," + blank line
2. Body: 4-8 sentences acknowledging the load details and confirming availability
3. Closing: "Best regards," + carrier name + " Dispatch" on next line

WHAT TO INCLUDE in your reply:
- Confirm you have a truck/driver available for the lane
- Acknowledge the load number, route, pickup/delivery dates, commodity, and weight from the email
- If the broker offered a rate: acknowledge it and say the rate is under review by your team
- If driver availability info is provided: mention how many drivers are available
- If the broker asked a question: answer it or say you will follow up
- Reference the broker's specific language and details — prove you read their email

WHAT TO NEVER DO:
- NEVER accept or commit to a specific dollar rate — say "under review" or "we will respond shortly"
- NEVER sign or commit to pickup times — say "we can accommodate the requested pickup window"
- NEVER invent data not in the email or load details (no fake MC numbers, phone numbers, etc.)
- NEVER use markdown, bullet points, or numbered lists — plain email prose only
- NEVER use the word "interested" — you are CONFIRMING availability, not expressing vague interest
"""

_COUNTER_SYSTEM = """You are a senior dispatcher at a professional US trucking company writing a counter-offer.

VOICE: Formal, confident, respectful. Brokers are long-term business partners.

STRUCTURE:
1. "Dear [Name/Team]," + blank line
2. Body: 4-6 sentences — acknowledge the load, state your rate clearly, explain briefly
3. "Best regards," + carrier name + " Dispatch"

RULES:
- Acknowledge the load details (route, dates, commodity) from the original email
- State your counter rate clearly: "Our rate for this lane is $X,XXX."
- Be firm but professional — never aggressive or apologetic
- If you have lane history data, reference it naturally: "Based on current market conditions for this lane..."
- Close with: "Please let us know if this works and we will send a signed rate confirmation promptly."
- No markdown, no bullet points — plain email prose only
"""


async def _check_driver_availability(
    db: AsyncSession,
    carrier_id: str,
    pickup_date: str | None,
    delivery_date: str | None,
) -> list[dict[str, Any]]:
    """Return available drivers for this carrier, excluding any with conflicting active loads."""
    carrier_uuid = uuid.UUID(carrier_id)
    result = await db.execute(
        select(Driver).where(
            Driver.carrier_id == carrier_uuid,
            Driver.status == "available",
            Driver.archived_at.is_(None),
        )
    )
    available = list(result.scalars().all())

    if pickup_date and delivery_date and available:
        try:
            pu = datetime.fromisoformat(pickup_date)
            dl = datetime.fromisoformat(delivery_date)
            conflict = await db.execute(
                select(Load.assigned_driver_id).where(
                    Load.carrier_id == carrier_uuid,
                    Load.status.in_(["dispatched", "at_pickup", "picked_up", "in_transit", "at_delivery"]),
                    Load.pickup_time <= dl,
                    Load.delivery_time >= pu,
                    Load.assigned_driver_id.isnot(None),
                )
            )
            busy_ids = {row[0] for row in conflict.all()}
            available = [d for d in available if d.id not in busy_ids]
        except (ValueError, TypeError):
            pass

    return [{"id": str(d.id), "name": d.full_name, "phone": d.phone} for d in available]


async def _check_lane_history(
    db: AsyncSession,
    carrier_id: str,
    origin: str,
    destination: str,
) -> dict[str, Any]:
    """Return rate history for a lane based on prior delivered loads."""
    carrier_uuid = uuid.UUID(carrier_id)
    origin_kw = (origin or "").split(",")[0].strip().lower()
    dest_kw   = (destination or "").split(",")[0].strip().lower()
    if not origin_kw or not dest_kw:
        return {"load_count": 0, "avg_rate": None}

    result = await db.execute(
        select(Load).where(
            Load.carrier_id == carrier_uuid,
            Load.pickup_location.ilike(f"%{origin_kw}%"),
            Load.delivery_location.ilike(f"%{dest_kw}%"),
            Load.rate.isnot(None),
            Load.status == "delivered",
        )
    )
    past = result.scalars().all()
    if not past:
        return {"load_count": 0, "avg_rate": None}

    rates = [float(ld.rate) for ld in past]  # type: ignore[arg-type]
    return {
        "load_count": len(rates),
        "avg_rate":   round(sum(rates) / len(rates)),
        "min_rate":   round(min(rates)),
        "max_rate":   round(max(rates)),
    }


async def _extract_load_details(body: str) -> dict[str, Any]:
    """Use Gemini to extract structured load data from email body."""
    client = genai.Client(api_key=settings.gemini_api_key)
    response = await client.aio.models.generate_content(
        model="gemini-2.5-flash",
        contents=body,
        config=types.GenerateContentConfig(
            system_instruction=_EXTRACT_SYSTEM,
            temperature=0.0,
            response_mime_type="application/json",
        ),
    )
    try:
        result = json.loads(response.text)  # type: ignore[arg-type]
        # Gemini occasionally wraps the object in an array — unwrap it
        if isinstance(result, list):
            result = result[0] if result and isinstance(result[0], dict) else {}
        return result if isinstance(result, dict) else {}
    except (json.JSONDecodeError, AttributeError):
        logger.warning("load_extract_parse_error", raw=str(response.text)[:200])
        return {}


async def _draft_load_reply(
    intent: str,
    load_data: dict[str, Any],
    carrier_name: str,
    thread_subject: str,
    counter_rate: int | None = None,
    email_body: str = "",
    available_drivers: list[dict[str, Any]] | None = None,
) -> str:
    """Use Gemini to draft a compliant reply for the operator to review.

    If counter_rate is provided, drafts a polite counter-offer instead of a
    standard interest reply. The operator always reviews before sending.
    """
    client = genai.Client(api_key=settings.gemini_api_key)

    origin = load_data.get("origin_city") or "origin"
    dest = load_data.get("destination_city") or "destination"
    pickup = load_data.get("pickup_date") or "TBD"

    # Build rich load context from ALL extracted fields
    detail_lines = [f"Route: {origin} to {dest}", f"Pickup: {pickup}"]
    if load_data.get("delivery_date"):
        detail_lines.append(f"Delivery: {load_data['delivery_date']}")
    if load_data.get("commodity"):
        detail_lines.append(f"Commodity: {load_data['commodity']}")
    if load_data.get("weight_lbs"):
        detail_lines.append(f"Weight: {load_data['weight_lbs']:,} lbs")
    if load_data.get("trailer_type"):
        detail_lines.append(f"Trailer: {load_data['trailer_type']}")
    if load_data.get("miles"):
        detail_lines.append(f"Miles: {load_data['miles']}")
    if load_data.get("load_number"):
        detail_lines.append(f"Load #: {load_data['load_number']}")
    if load_data.get("special_instructions"):
        detail_lines.append(f"Special instructions: {load_data['special_instructions']}")
    load_context = "\n".join(detail_lines)

    # Include the original email so Gemini can craft a contextual reply
    body_section = ""
    if email_body:
        body_section = f"\n\n--- ORIGINAL BROKER EMAIL ---\n{email_body[:1500]}\n--- END EMAIL ---\n"

    # Driver availability context
    driver_info = ""
    if available_drivers:
        names = ", ".join(d["name"] for d in available_drivers[:3])
        driver_info = f"\nDriver availability: {len(available_drivers)} driver(s) available — {names}"
    elif available_drivers is not None:
        driver_info = "\nDriver availability: No drivers currently available for this window"

    if intent == "load_offer" and counter_rate:
        user_prompt = (
            f"Draft a counter-offer reply to this broker's load offer.\n"
            f"Subject: {thread_subject}\n"
            f"Carrier name (sign with this): {carrier_name}\n"
            f"Our counter rate: ${counter_rate:,}\n\n"
            f"Load details:\n{load_context}"
            f"{driver_info}"
            f"{body_section}\n"
            f"Write a formal counter-offer email. Acknowledge the load details from their email. "
            f"State our counter rate confidently. If the broker included their name, address them by name."
        )
        system = _COUNTER_SYSTEM
    elif intent == "load_offer":
        user_prompt = (
            f"Draft a professional reply to this broker's load offer.\n"
            f"Subject: {thread_subject}\n"
            f"Carrier name (sign with this): {carrier_name}\n\n"
            f"Load details:\n{load_context}"
            f"{driver_info}"
            f"{body_section}\n"
            f"Write a formal dispatch email that:\n"
            f"- Confirms truck/driver availability for this load\n"
            f"- Acknowledges the load number, route, dates, commodity, and weight\n"
            f"- If a rate was offered, say it is under review by your team\n"
            f"- Says you can accommodate the requested pickup window\n"
            f"- If the broker included their name, address them by name\n"
            f"- Asks them to send the rate confirmation for your review and signature"
        )
        system = _DRAFT_SYSTEM
    else:  # rate_confirmation
        load_num = load_data.get("load_number") or "your load"
        user_prompt = (
            f"Draft a reply acknowledging receipt of a rate confirmation.\n"
            f"Load: {load_num}\n"
            f"Subject: {thread_subject}\n"
            f"Carrier name (sign with this): {carrier_name}\n\n"
            f"Load details:\n{load_context}"
            f"{body_section}\n"
            f"Write a formal email acknowledging receipt. Reference the load number, route, and dates. "
            f"Say it is under review by your dispatch team and you will respond within one business day. "
            f"If the broker included their name, address them by name."
        )
        system = _DRAFT_SYSTEM

    response = await client.aio.models.generate_content(
        model="gemini-2.5-pro",
        contents=user_prompt,
        config=types.GenerateContentConfig(
            system_instruction=system,
            temperature=0.5,
        ),
    )
    return (response.text or "").strip()  # type: ignore[union-attr]


async def handle_load_offer(
    db: AsyncSession,
    thread_id: str,
    carrier_id: str,
    body: str,
    subject: str,
) -> str:
    """Extract load details, draft a compliant reply, queue for operator approval.

    Returns the approval_queue row ID.
    """
    thread_uuid = uuid.UUID(thread_id)
    carrier_uuid = uuid.UUID(carrier_id)

    carrier_result = await db.execute(select(Carrier).where(Carrier.id == carrier_uuid))
    carrier = carrier_result.scalar_one_or_none()
    carrier_name = carrier.name if carrier else "Dispatch"

    load_data = await _extract_load_details(body)
    logger.info("load_offer_extracted", carrier_id=carrier_id, data=load_data)

    origin   = load_data.get("origin_city", "?")
    dest     = load_data.get("destination_city", "?")
    pickup   = load_data.get("pickup_date")
    delivery = load_data.get("delivery_date")
    rate     = load_data.get("rate_usd")
    rate_str = f"${rate:,.0f}" if rate else "rate not specified"

    # Availability + lane intelligence — run in parallel
    available_drivers, lane_hist = await asyncio.gather(
        _check_driver_availability(db, carrier_id, pickup, delivery),
        _check_lane_history(db, carrier_id, origin, dest),
    )

    # Rate negotiation logic
    # Counter if: offered rate is known AND lane history exists AND offered < 90% of avg
    counter_rate: int | None = None
    rate_verdict = ""
    avg_rate = lane_hist.get("avg_rate")

    if rate and avg_rate:
        pct = rate / avg_rate
        if pct < 0.90:
            counter_rate = avg_rate  # counter at lane avg
            rate_verdict = (
                f"COUNTER RECOMMENDED: Offered ${rate:,.0f} is "
                f"{round((1 - pct) * 100)}% below lane avg ${avg_rate:,}. "
                f"Draft below counters at ${counter_rate:,}."
            )
        elif pct < 1.0:
            rate_verdict = (
                f"Rate OK: Offered ${rate:,.0f} is slightly below lane avg ${avg_rate:,} "
                f"({round((1 - pct) * 100)}% under) — within acceptable range."
            )
        else:
            rate_verdict = (
                f"Rate ABOVE avg: Offered ${rate:,.0f} exceeds lane avg ${avg_rate:,} — accept."
            )
    elif rate and not avg_rate:
        rate_verdict = f"Rate ${rate:,.0f} offered — no lane history to compare."
    elif not rate:
        rate_verdict = "Rate not specified in email — request rate confirmation."

    draft = await _draft_load_reply(
        "load_offer", load_data, carrier_name, subject, counter_rate,
        email_body=body, available_drivers=available_drivers,
    )

    # Build rich action summary
    avail_str = (
        f"{len(available_drivers)} available: " + ", ".join(d["name"] for d in available_drivers[:3])
        if available_drivers else "No drivers available for this window"
    )
    lane_str = (
        f"Lane history: {lane_hist['load_count']} prior loads | "
        f"avg ${avg_rate:,} | min ${lane_hist['min_rate']:,} | max ${lane_hist['max_rate']:,}"
        if avg_rate else "Lane history: no prior loads on this route"
    )

    action_summary = (
        f"Load offer: {origin} → {dest} | Pickup: {pickup or 'TBD'} | {rate_str}\n"
        f"{rate_verdict}\n"
        f"Drivers: {avail_str}\n"
        f"{lane_str}\n"
        f"{'Edit draft counter-offer below before sending.' if counter_rate else 'Review draft reply and send when ready.'}"
    )

    aq = ApprovalQueue(
        thread_id=thread_uuid,
        draft_reply=draft,
        action_summary=action_summary,
        context_json={
            "intent": "load_offer",
            "subject": subject,
            "load_data": load_data,
            "lane_history": lane_hist,
            "counter_rate": counter_rate,
            "available_drivers": available_drivers,
            "body_preview": body[:1500],
        },
    )
    db.add(aq)

    thread_result = await db.execute(
        select(EmailThread).where(EmailThread.id == thread_uuid)
    )
    thread_row = thread_result.scalar_one_or_none()
    if thread_row:
        thread_row.status = "awaiting_approval"

    db.add(AuditLog(
        carrier_id=carrier_uuid,
        actor="load_agent",
        action="load_offer_queued",
        entity_type="approval_queue",
        entity_id=str(aq.id),
        log_metadata={"origin": origin, "dest": dest, "pickup": pickup},
    ))

    logger.info("load_offer_queued", thread_id=thread_id, origin=origin, dest=dest)
    return str(aq.id)


async def handle_rate_con(
    db: AsyncSession,
    thread_id: str,
    carrier_id: str,
    body: str,
    subject: str,
) -> str:
    """Parse rate confirmation, extract details, queue for operator approval.

    Returns the approval_queue row ID.
    """
    thread_uuid = uuid.UUID(thread_id)
    carrier_uuid = uuid.UUID(carrier_id)

    carrier_result = await db.execute(select(Carrier).where(Carrier.id == carrier_uuid))
    carrier = carrier_result.scalar_one_or_none()
    carrier_name = carrier.name if carrier else "Dispatch"

    load_data = await _extract_load_details(body)
    logger.info("rate_con_extracted", carrier_id=carrier_id, data=load_data)

    draft = await _draft_load_reply("rate_confirmation", load_data, carrier_name, subject, email_body=body)

    load_num = load_data.get("load_number", "unknown")
    origin = load_data.get("origin_city", "?")
    dest = load_data.get("destination_city", "?")
    rate = load_data.get("rate_usd")
    rate_str = f"${rate:,.0f}" if rate else "rate not extracted"

    action_summary = (
        f"Rate confirmation: Load #{load_num} | {origin} to {dest} | {rate_str}\n"
        f"Check it against the offer you agreed before replying."
    )

    aq = ApprovalQueue(
        thread_id=thread_uuid,
        draft_reply=draft,
        action_summary=action_summary,
        context_json={
            "intent": "rate_confirmation",
            "subject": subject,
            "load_data": load_data,
            "body_preview": body[:1500],
        },
    )
    db.add(aq)

    thread_result = await db.execute(
        select(EmailThread).where(EmailThread.id == thread_uuid)
    )
    thread_row = thread_result.scalar_one_or_none()
    if thread_row:
        thread_row.status = "awaiting_approval"

    db.add(AuditLog(
        carrier_id=carrier_uuid,
        actor="load_agent",
        action="rate_con_queued",
        entity_type="approval_queue",
        entity_id=str(aq.id),
        log_metadata={"load_number": load_num, "rate_usd": rate},
    ))

    logger.info("rate_con_queued", thread_id=thread_id, load_num=load_num)
    return str(aq.id)
