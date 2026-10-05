"""Driver account deletion requests (App Store guideline 5.1.1(v)).

A driver can ask, from inside the app, for their account and personal data to
be deleted. The request is recorded in audit_log and emailed to the carrier and
to Olink support, who remove the driver within 30 days. Settlement and load
records the carrier must keep for tax and compliance are retained, as the
privacy policy (driver app → Legal) says.
"""

import html

import httpx
import structlog

from src.config import settings

log = structlog.get_logger()

SUPPORT_EMAIL = "support@olinkgo.us"
DELETION_WINDOW_DAYS = 30


async def send_deletion_request_email(
    *,
    carrier_email: str | None,
    carrier_name: str,
    driver_name: str,
    driver_phone: str,
    driver_id: str,
    requested_at: str,
    reason: str | None,
) -> bool:
    """Notify the carrier and Olink support. Returns True if Resend accepted it. Never raises."""
    if not settings.resend_api_key:
        log.warning("account_deletion_email_skipped", reason="RESEND_API_KEY not set")
        return False

    # Support, the operator notification list that already receives approval-queue
    # mail (so a request can't land only in an unwatched inbox), and the carrier.
    cc = [e.strip() for e in settings.operator_notify_cc.split(",") if e.strip()]
    carrier = [carrier_email] if carrier_email else []
    recipients = list(dict.fromkeys([SUPPORT_EMAIL, *cc, *carrier]))
    h_driver = html.escape(driver_name)
    h_carrier = html.escape(carrier_name)
    reason_html = (
        f'<p style="font-family:sans-serif;font-size:14px;color:#3f3f46">'
        f"Reason: {html.escape(reason)}</p>"
        if reason
        else ""
    )
    html_body = f"""
<h2 style="color:#18181b;font-family:sans-serif">Driver account deletion request</h2>
<p style="font-family:sans-serif;font-size:14px;color:#3f3f46">
  <strong>{h_driver}</strong> ({html.escape(driver_phone)}) at {h_carrier} asked, from the
  Olink Driver app, for their account and personal data to be deleted.
</p>
<p style="font-family:sans-serif;font-size:14px;color:#3f3f46">
  Requested {html.escape(requested_at)} · driver id {html.escape(driver_id)}
</p>
{reason_html}
<p style="font-family:sans-serif;font-size:13px;color:#71717a">
  Complete the deletion within {DELETION_WINDOW_DAYS} days. Settlement and load records
  required for tax and compliance are kept.
</p>
"""
    text_body = (
        f"{driver_name} ({driver_phone}) at {carrier_name} asked, from the Olink Driver app, "
        f"for their account and personal data to be deleted.\n\n"
        f"Requested {requested_at} - driver id {driver_id}\n"
        + (f"Reason: {reason}\n" if reason else "")
        + f"\nComplete the deletion within {DELETION_WINDOW_DAYS} days. Settlement and load "
        "records required for tax and compliance are kept.\n"
    )
    payload = {
        "from": f"Olink Dispatch <{settings.resend_from_email}>",
        "to": recipients,
        "subject": f"Account deletion request: {driver_name} ({carrier_name})",
        "text": text_body,
        "html": html_body,
    }
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.post(
                "https://api.resend.com/emails",
                json=payload,
                headers={"Authorization": f"Bearer {settings.resend_api_key}"},
            )
    except Exception as e:  # noqa: BLE001 — the request is already recorded in audit_log
        log.error("account_deletion_email_error", error=str(e))
        return False
    if resp.status_code not in (200, 201):
        log.error("account_deletion_email_error", status=resp.status_code, body=resp.text[:200])
        return False
    log.info("account_deletion_email_sent", recipients=len(recipients))
    return True
