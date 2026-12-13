"""Which saved broker a load belongs to.

Loads carry the broker as free text (`broker_name`, `broker_email`) because
they arrive from email, the phone or the load board before anyone has saved
the broker. A saved broker claims a load when, in this order:

  1. the load already points at it (`loads.broker_id`);
  2. the load's broker email is the broker's contact or billing email;
  3. the email's domain is one of the broker's domains;
  4. the broker name matches, ignoring case, punctuation and "Inc"/"LLC".

Free-mail domains (gmail.com and the like) are never a broker's domain: anyone
can get an address there, and the email pipeline treats a listed domain as
proof of who sent a message.
"""

import re
import uuid
from collections.abc import Iterable

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import Broker, Load

FREE_MAIL_DOMAINS = frozenset(
    {
        "gmail.com",
        "googlemail.com",
        "yahoo.com",
        "ymail.com",
        "hotmail.com",
        "outlook.com",
        "live.com",
        "msn.com",
        "aol.com",
        "icloud.com",
        "me.com",
        "mac.com",
        "protonmail.com",
        "proton.me",
        "gmx.com",
        "mail.com",
        "zoho.com",
        "yandex.com",
        "comcast.net",
        "att.net",
        "sbcglobal.net",
        "verizon.net",
        "bellsouth.net",
        "cox.net",
        "charter.net",
    }
)

_SUFFIXES = re.compile(r"\b(inc|incorporated|llc|l\.l\.c|ltd|co|corp|corporation|company)\b\.?")


def email_domain(email: str | None) -> str | None:
    if not email or "@" not in email:
        return None
    m = re.search(r"<([^>]+)>", email)
    addr = (m.group(1) if m else email).strip().lower()
    dom = addr.rsplit("@", 1)[-1].strip(" .>")
    return dom or None


def norm_name(name: str | None) -> str:
    """'ACME Logistics, Inc.' and 'Acme logistics inc' compare equal."""
    s = (name or "").lower()
    s = _SUFFIXES.sub(" ", s)
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return " ".join(s.split())


def usable_domains(domains: Iterable[str] | None) -> list[str]:
    out: list[str] = []
    for d in domains or []:
        d = (d or "").strip().lower().lstrip("@")
        if d and d not in FREE_MAIL_DOMAINS and d not in out:
            out.append(d)
    return out


def matches(broker: Broker, broker_name: str | None, broker_email: str | None) -> int:
    """How strongly a load's broker text points at this broker. 0 means not at all."""
    email = (broker_email or "").strip().lower()
    if email:
        m = re.search(r"<([^>]+)>", email)
        email = (m.group(1) if m else email).strip()
        if email in {(broker.email or "").lower(), (broker.billing_email or "").lower()} - {""}:
            return 3
        dom = email_domain(email)
        if dom and dom in usable_domains(broker.domains):
            return 2
    name = norm_name(broker_name)
    if name and name == norm_name(broker.company_name):
        return 1
    return 0


def best_broker(
    brokers: Iterable[Broker], broker_name: str | None, broker_email: str | None
) -> Broker | None:
    best, score = None, 0
    for b in brokers:
        s = matches(b, broker_name, broker_email)
        if s > score:
            best, score = b, s
    return best


async def broker_for_load(db: AsyncSession, load: Load) -> Broker | None:
    """The saved broker for this load, without changing anything."""
    if load.broker_id:
        b = (
            await db.execute(
                select(Broker).where(
                    Broker.id == load.broker_id, Broker.carrier_id == load.carrier_id
                )
            )
        ).scalar_one_or_none()
        if b is not None:
            return b
    if not (load.broker_name or load.broker_email):
        return None
    brokers = (
        (await db.execute(select(Broker).where(Broker.carrier_id == load.carrier_id)))
        .scalars()
        .all()
    )
    return best_broker(brokers, load.broker_name, load.broker_email)


async def link_load(db: AsyncSession, load: Load) -> Broker | None:
    """Point a load with no broker at the saved broker it matches, if any."""
    if load.broker_id:
        return await broker_for_load(db, load)
    b = await broker_for_load(db, load)
    if b is not None:
        load.broker_id = b.id
    return b


async def link_loads_to(db: AsyncSession, broker: Broker) -> int:
    """Claim this carrier's unlinked loads that match the broker. Returns how many."""
    rows = (
        await db.execute(
            select(Load.id, Load.broker_name, Load.broker_email).where(
                Load.carrier_id == broker.carrier_id, Load.broker_id.is_(None)
            )
        )
    ).all()
    ids: list[uuid.UUID] = [r.id for r in rows if matches(broker, r.broker_name, r.broker_email)]
    if ids:
        await db.execute(
            update(Load)
            .where(Load.carrier_id == broker.carrier_id, Load.id.in_(ids), Load.broker_id.is_(None))
            .values(broker_id=broker.id)
        )
    return len(ids)
