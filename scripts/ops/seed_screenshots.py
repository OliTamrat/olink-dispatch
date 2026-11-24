"""Made-up screenshot demo data on top of seed_dev + seed_weekly_loads (local DB only)."""

import asyncio
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "api"))

from sqlalchemy import select  # noqa: E402
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from src.config import settings
from src.db.models import (
    ApprovalQueue,
    Carrier,
    Driver,
    DriverCurrentLocation,
    DriverSettlement,
    EmailMessage,
    EmailThread,
    Load,
    Truck,
)

NOW = datetime.now(timezone.utc).replace(microsecond=0, tzinfo=None)

# Driver positions along I-85 / I-95 / I-40 (lat, lng, heading, mph, load_status)
POSITIONS = [
    (34.8526, -82.3940, 45, 63, "loaded"),     # Greenville, SC
    (35.2271, -80.8431, 70, 58, "loaded"),     # Charlotte, NC
    (33.7490, -84.3880, 0, 0, "at_pickup"),    # Atlanta, GA
    (36.0726, -79.7920, 90, 66, "empty"),      # Greensboro, NC
    (37.5407, -77.4360, 0, 0, "empty"),        # Richmond, VA
]

ACTIVE_LOADS = [
    ("ODF-24187", "Atlanta, GA", "Charlotte, NC", 1850, 245, "Dry van — paper goods", 38500, "in_transit"),
    ("ODF-24188", "Savannah, GA", "Raleigh, NC", 2400, 330, "Dry van — retail freight", 41200, "in_transit"),
    ("ODF-24191", "Atlanta, GA", "Nashville, TN", 1600, 250, "Reefer — produce", 36800, "at_pickup"),
    ("ODF-24195", "Greensboro, NC", "Baltimore, MD", 2150, 330, "Dry van — auto parts", 40100, "dispatched"),
    ("ODF-24199", "Richmond, VA", "Philadelphia, PA", 1500, 255, "Flatbed — steel coils", 44000, "offered"),
    ("ODF-24202", "Jacksonville, FL", "Columbia, SC", 1350, 295, "Dry van — beverages", 42500, "offered"),
]

THREADS = [
    {
        "broker": "dispatch@fastfreightlogistics.com",
        "subject": "Load available: Richmond, VA → Philadelphia, PA — flatbed, Thu pickup",
        "intent": "load_offer",
        "body": "Hi team,\n\nWe have a flatbed load Richmond, VA to Philadelphia, PA. Steel coils, 44,000 lbs, "
        "pickup Thursday 8:00 AM, deliver Friday by noon. Tarps required. Offering $1,500 all-in.\n\n"
        "Let me know if you have a truck.\n\nMarcus Bell\nFast Freight Logistics",
        "draft": "Hi Marcus,\n\nThanks for the flatbed offer, Richmond, VA to Philadelphia, PA. We have a truck "
        "available for a Thursday 8:00 AM pickup with tarps on board.\n\nPlease send the rate confirmation for "
        "review.\n\nThanks,\nOlink Demo Freight Dispatch",
        "summary": "Flatbed offer, Richmond → Philadelphia, $1,500 (~$5.88/mi). Lane avg $1,620. Truck 104 is empty in Richmond.",
        "approval": True,
    },
    {
        "broker": "loads@summittransport.com",
        "subject": "Jacksonville to Columbia — dry van, tomorrow",
        "intent": "load_offer",
        "body": "Good morning,\n\nDry van available Jacksonville, FL → Columbia, SC, 42,500 lbs beverages. "
        "Pickup tomorrow 6 AM, delivery same day 4 PM. Rate $1,350.\n\nThanks,\nDana Ortiz — Summit Transport",
        "draft": "Hi Dana,\n\nThanks for sending this over. We can cover Jacksonville, FL to Columbia, SC with a "
        "dry van for tomorrow's 6 AM pickup.\n\nPlease send the rate confirmation for review.\n\nBest,\nOlink Demo Freight "
        "Dispatch",
        "summary": "Dry van offer, Jacksonville → Columbia, $1,350 (~$4.58/mi), below lane avg $1,480. Consider a counter.",
        "approval": True,
    },
    {
        "broker": "carriers@crosscountrybrokerage.com",
        "subject": "Check call — load ODF-24187",
        "intent": "check_call",
        "body": "Hi, can you send an update on load ODF-24187 (Atlanta → Charlotte)? Customer is asking for ETA.\n\nPriya Shah\nCross Country Brokerage",
        "draft": "Hi Priya,\n\nLoad ODF-24187 is in transit near Greenville, SC, moving at highway speed. "
        "Current ETA to Charlotte is 3:40 PM today.\n\nThanks,\nOlink Demo Freight Dispatch",
        "summary": "Check call answered automatically from the driver's live GPS.",
        "approval": False,
    },
    {
        "broker": "freight@primeroutes.com",
        "subject": "Need W-9 and certificate of insurance",
        "intent": "document_request",
        "body": "Hello, please send your W-9 and current COI so we can set you up in our system.\n\nRoutes Team\nPrime Routes",
        "draft": "Hello,\n\nAttached are our W-9 and current certificate of insurance.\n\nThanks,\nOlink Demo Freight Dispatch",
        "summary": "Document request answered automatically with the carrier packet.",
        "approval": False,
    },
]


async def main() -> None:
    engine = create_async_engine(settings.database_url)
    Session = async_sessionmaker(engine, expire_on_commit=False)
    async with Session() as db:
        carrier = (await db.execute(select(Carrier).where(Carrier.name == "Get It Trucking LLC"))).scalar_one()
        carrier.address = carrier.address or "4100 Peachtree Industrial Blvd, Atlanta, GA 30340"
        carrier.contact_phone = carrier.contact_phone or "+14045550142"
        drivers = (await db.execute(select(Driver).where(Driver.carrier_id == carrier.id).order_by(Driver.full_name))).scalars().all()
        trucks = (await db.execute(select(Truck).where(Truck.carrier_id == carrier.id).order_by(Truck.unit_number))).scalars().all()

        for i, d in enumerate(drivers[: len(POSITIONS)]):
            lat, lng, hd, mph, ls = POSITIONS[i]
            d.status = "on_load" if ls in ("loaded", "at_pickup") else "available"
            db.add(DriverCurrentLocation(
                driver_id=d.id, carrier_id=carrier.id, lat=lat, lng=lng, heading=hd, speed_mph=mph,
                load_status=ls, source="pwa", recorded_at=NOW - timedelta(minutes=i + 1),
            ))
            if i < len(trucks):
                trucks[i].current_driver_id = d.id

        for i, (num, o, dst, rate, miles, com, wt, st) in enumerate(ACTIVE_LOADS):
            drv = drivers[i] if st != "offered" and i < len(drivers) else None
            db.add(Load(
                carrier_id=carrier.id, load_number=num, pickup_location=o, delivery_location=dst,
                pickup_time=NOW + timedelta(hours=-6 + i * 5), delivery_time=NOW + timedelta(hours=4 + i * 7),
                rate=rate, miles=miles, commodity=com, weight_lbs=wt,
                equipment_type="Flatbed" if "Flatbed" in com else ("Reefer" if "Reefer" in com else "Dry Van"),
                status=st, assigned_driver_id=drv.id if drv else None,
                broker_name=["Cross Country Brokerage", "Summit Transport", "Velocity Freight", "Prime Routes",
                             "Fast Freight Logistics", "Summit Transport"][i],
            ))

        for i, t in enumerate(THREADS):
            th = EmailThread(
                carrier_id=carrier.id, provider_thread_id=f"demo-{uuid.uuid4().hex[:10]}",
                broker_email=t["broker"], subject=t["subject"], intent=t["intent"], classifier_confidence=0.96 - i * 0.02,
                status="awaiting_approval" if t["approval"] else "auto_replied",
                last_message_at=NOW - timedelta(minutes=8 + i * 23),
            )
            db.add(th)
            await db.flush()
            db.add(EmailMessage(thread_id=th.id, direction="inbound", from_addr=t["broker"],
                                to_addr="dispatch@demo.olinkgo.us", subject=t["subject"], body_text=t["body"],
                                sent_at=th.last_message_at, processing_status="done"))
            if t["approval"]:
                db.add(ApprovalQueue(thread_id=th.id, draft_reply=t["draft"], action_summary=t["summary"],
                                     created_at=th.last_message_at + timedelta(seconds=40)))
            else:
                db.add(EmailMessage(thread_id=th.id, direction="outbound", from_addr="dispatch@demo.olinkgo.us",
                                    to_addr=t["broker"], subject="Re: " + t["subject"], body_text=t["draft"],
                                    sent_at=th.last_message_at + timedelta(seconds=40), processing_status="done"))

        # One finalized settlement per driver for last week
        wk_end = (NOW - timedelta(days=NOW.weekday() + 1)).replace(hour=0, minute=0, second=0)
        wk_start = wk_end - timedelta(days=6)
        for i, d in enumerate(drivers[:4]):
            loads = [{"id": f"l{j}", "route": r, "pickDate": (wk_start + timedelta(days=j * 2)).date().isoformat(),
                      "delDate": (wk_start + timedelta(days=j * 2 + 1)).date().isoformat(), "amount": a}
                     for j, (r, a) in enumerate([("Atlanta, GA → Charlotte, NC", 1850 + i * 40),
                                                 ("Charlotte, NC → Richmond, VA", 1650 - i * 30),
                                                 ("Richmond, VA → Atlanta, GA", 2100 + i * 25)])]
            gross = sum(l["amount"] for l in loads)
            ded = [{"id": "d1", "label": "Dispatch fee (9%)", "amount": round(gross * 0.09, 2)},
                   {"id": "d2", "label": "Fuel card", "amount": 540.25 + i * 37},
                   {"id": "d3", "label": "Trailer rental", "amount": 150}]
            net = gross - sum(x["amount"] for x in ded)
            db.add(DriverSettlement(carrier_id=carrier.id, driver_id=d.id, driver_name=d.full_name, driver_phone=d.phone,
                                    truck_unit=trucks[i].unit_number if i < len(trucks) else None, carrier_name=carrier.name,
                                    period_start=wk_start, period_end=wk_end, loads=loads, deductions=ded,
                                    gross_pay=gross, net_pay=round(net, 2), status="finalized"))
        await db.commit()
    await engine.dispose()
    print("seeded screenshot demo data")


if __name__ == "__main__":
    asyncio.run(main())
