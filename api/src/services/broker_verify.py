"""Sender verification service — Phase 1 trust hardening.

Verifies inbound broker emails against:
  1. Known broker domains (domains[] array on brokers table)
  2. SPF/DKIM/DMARC results from Gmail Authentication-Results header
  3. Broker verification_status (verified / pending / blocked)
  4. Carrier-level verification_strictness (strict / standard / permissive)

Returns a BrokerVerification result that the pipeline uses to gate auto-replies.
"""

import re
import uuid
from dataclasses import dataclass
from typing import Any

import structlog
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import Broker, Carrier

log = structlog.get_logger()


@dataclass
class BrokerVerification:
    """Result of sender verification check."""

    broker_id: uuid.UUID | None
    status: str  # 'verified' | 'unverified' | 'blocked' | 'spoofed'
    domain: str
    spf_pass: bool
    dkim_pass: bool
    dmarc_pass: bool
    is_new_sender: bool
    reason: str  # human-readable explanation for audit/approval queue


def _extract_domain(email: str) -> str:
    """Extract domain from an email address, stripping any display name."""
    # Handle "Display Name <user@domain.com>" format
    match = re.search(r"<([^>]+)>", email)
    addr = match.group(1) if match else email.strip()
    parts = addr.split("@")
    return parts[-1].lower() if len(parts) == 2 else ""


def _parse_auth_results(headers: dict[str, str]) -> tuple[bool, bool, bool]:
    """Parse SPF, DKIM, DMARC results from Authentication-Results header.

    Gmail sets this header on all received messages.  Example value:
        mx.google.com;
        dkim=pass header.i=@example.com header.s=selector1;
        spf=pass (google.com: domain of user@example.com designates 1.2.3.4 as permitted sender);
        dmarc=pass (p=QUARANTINE sp=QUARANTINE dis=NONE)

    Returns (spf_pass, dkim_pass, dmarc_pass).
    """
    auth_header = headers.get("authentication-results", "")
    if not auth_header:
        return False, False, False

    # Normalise to lowercase for matching
    h = auth_header.lower()

    spf_pass = bool(re.search(r"\bspf\s*=\s*pass\b", h))
    dkim_pass = bool(re.search(r"\bdkim\s*=\s*pass\b", h))
    dmarc_pass = bool(re.search(r"\bdmarc\s*=\s*pass\b", h))

    return spf_pass, dkim_pass, dmarc_pass


async def verify_sender(
    db: AsyncSession,
    carrier_id: str,
    from_email: str,
    gmail_headers: dict[str, str],
) -> BrokerVerification:
    """Verify a sender email against the carrier's known brokers.

    Args:
        db: Async database session.
        carrier_id: UUID string of the carrier (tenant).
        from_email: The From header of the inbound email.
        gmail_headers: Dict of lowercased header-name -> value from the Gmail message.

    Returns:
        BrokerVerification with status and auth check results.
    """
    domain = _extract_domain(from_email)
    spf_pass, dkim_pass, dmarc_pass = _parse_auth_results(gmail_headers)

    if not domain:
        return BrokerVerification(
            broker_id=None,
            status="unverified",
            domain="",
            spf_pass=spf_pass,
            dkim_pass=dkim_pass,
            dmarc_pass=dmarc_pass,
            is_new_sender=True,
            reason="Could not extract domain from sender address",
        )

    # Look up broker by domain in their domains[] array
    # PostgreSQL: domain = ANY(domains)
    result = await db.execute(
        select(Broker).where(
            Broker.carrier_id == uuid.UUID(carrier_id),
            Broker.domains.any(domain),  # type: ignore[union-attr]
        )
    )
    broker = result.scalar_one_or_none()

    if broker is None:
        log.info(
            "broker_verify_new_sender",
            carrier_id=carrier_id,
            domain=domain,
        )
        return BrokerVerification(
            broker_id=None,
            status="unverified",
            domain=domain,
            spf_pass=spf_pass,
            dkim_pass=dkim_pass,
            dmarc_pass=dmarc_pass,
            is_new_sender=True,
            reason=f"New broker domain: {domain} — not in allowlist",
        )

    # Broker found — check if blocked
    if broker.is_blocked or broker.verification_status == "blocked":
        log.warning(
            "broker_verify_blocked",
            carrier_id=carrier_id,
            broker_id=str(broker.id),
            domain=domain,
        )
        return BrokerVerification(
            broker_id=broker.id,
            status="blocked",
            domain=domain,
            spf_pass=spf_pass,
            dkim_pass=dkim_pass,
            dmarc_pass=dmarc_pass,
            is_new_sender=False,
            reason=f"Blocked broker: {broker.company_name} ({broker.block_reason or 'no reason given'})",
        )

    # Broker found — check SPF/DKIM/DMARC for spoofing
    # A known broker domain with failed email authentication is suspicious
    if not (spf_pass and dkim_pass and dmarc_pass):
        # Only flag as spoofed if ALL three fail. If some pass, it might be
        # a forwarding issue or partial DMARC deployment — still suspicious but
        # we flag it for review rather than outright blocking.
        auth_failures = []
        if not spf_pass:
            auth_failures.append("SPF")
        if not dkim_pass:
            auth_failures.append("DKIM")
        if not dmarc_pass:
            auth_failures.append("DMARC")
        failure_str = ", ".join(auth_failures)

        log.warning(
            "broker_verify_auth_failure",
            carrier_id=carrier_id,
            broker_id=str(broker.id),
            domain=domain,
            failures=failure_str,
        )
        return BrokerVerification(
            broker_id=broker.id,
            status="spoofed",
            domain=domain,
            spf_pass=spf_pass,
            dkim_pass=dkim_pass,
            dmarc_pass=dmarc_pass,
            is_new_sender=False,
            reason=f"Email authentication failed ({failure_str}) for known broker {broker.company_name} — possible spoofing",
        )

    # Broker found, verified, and auth passes
    if broker.verification_status == "verified":
        return BrokerVerification(
            broker_id=broker.id,
            status="verified",
            domain=domain,
            spf_pass=spf_pass,
            dkim_pass=dkim_pass,
            dmarc_pass=dmarc_pass,
            is_new_sender=False,
            reason=f"Verified broker: {broker.company_name}",
        )

    # Broker exists but status is 'pending' — not yet verified
    return BrokerVerification(
        broker_id=broker.id,
        status="unverified",
        domain=domain,
        spf_pass=spf_pass,
        dkim_pass=dkim_pass,
        dmarc_pass=dmarc_pass,
        is_new_sender=False,
        reason=f"Known broker {broker.company_name} but verification is pending",
    )


def should_allow_auto_reply(
    verification: BrokerVerification,
    carrier: Carrier,
) -> bool:
    """Decide whether auto-reply is allowed based on verification and carrier strictness.

    Strictness levels:
      - strict:     only 'verified' brokers get auto-replies
      - standard:   'verified' brokers get auto-replies (default)
      - permissive: all non-blocked brokers get auto-replies (not recommended)

    Blocked and spoofed senders NEVER get auto-replies regardless of strictness.
    """
    strictness = carrier.verification_strictness or "standard"

    # Never auto-reply to blocked or spoofed senders
    if verification.status in ("blocked", "spoofed"):
        return False

    if strictness == "permissive":
        # Allow auto-reply to anyone not blocked/spoofed
        return True

    if strictness == "strict":
        # Only explicitly verified brokers
        return verification.status == "verified"

    # standard (default): verified brokers only
    return verification.status == "verified"
