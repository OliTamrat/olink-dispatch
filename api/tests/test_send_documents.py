"""Tests for emailing load documents to a broker.

The endpoint needs Postgres and a live mail provider, so what is locked in here
are the decisions that are easy to erode later: the tenant scoping on the
document lookup, the size ceiling, and the fact that attachments — not links —
are what gets sent.
"""

import inspect

from src.integrations.email.base import EmailProvider
from src.integrations.email.gmail import GmailProvider
from src.routes import operator_api


def _source() -> str:
    return inspect.getsource(operator_api.send_load_documents)


# --------------------------------------------------------------------------- #
# Tenant scoping — the part that would leak another carrier's paperwork        #
# --------------------------------------------------------------------------- #

def test_documents_are_looked_up_scoped_to_load_and_carrier() -> None:
    """A document id from another load must not be sendable.

    The ids arrive from the client, so filtering on id alone would let anyone
    who knows a UUID exfiltrate another carrier's POD by naming it here.
    """
    src = _source()
    assert "LoadDocument.load_id == load_uuid" in src
    assert "LoadDocument.carrier_id == carrier_uuid" in src


def test_a_document_that_does_not_belong_is_a_404_not_a_silent_skip() -> None:
    """Silently dropping an unknown id would send fewer documents than the
    dispatcher believed they sent — and they would find out during a dispute.
    """
    src = _source()
    assert "len(docs) != len(set(wanted))" in src
    assert "status_code=404" in src


def test_the_load_itself_is_carrier_scoped() -> None:
    src = _source()
    assert "Load.carrier_id == carrier_uuid" in src


# --------------------------------------------------------------------------- #
# Delivery decisions                                                           #
# --------------------------------------------------------------------------- #

def test_attachments_not_links() -> None:
    """Brokers file the POD into their own system and dispute invoices weeks
    later; a signed URL would have expired by then.
    """
    src = _source()
    assert "send_with_attachments" in src
    assert "download_object" in src


def test_total_attachment_size_stays_under_the_gmail_limit() -> None:
    """Gmail rejects over 25 MB, and base64 inflates the payload by a third."""
    assert operator_api._MAX_ATTACHMENT_TOTAL_BYTES <= 18 * 1024 * 1024


def test_default_message_says_nothing_about_money() -> None:
    """This text goes to a broker. Rates are never discussed by our automation
    — the same rule the reply composer follows.
    """
    src = _source()
    for token in ("$", "rate per", "we accept", "agreed rate"):
        assert token not in src.split("body.message or")[1].split(")")[0]


# --------------------------------------------------------------------------- #
# Provider capability                                                          #
# --------------------------------------------------------------------------- #

def test_gmail_implements_attachment_sending() -> None:
    assert GmailProvider.send_with_attachments is not EmailProvider.send_with_attachments


def test_providers_without_attachment_support_fail_loudly() -> None:
    """Outlook and IMAP inherit the base, which must raise rather than silently
    send a message with the files missing.
    """
    src = inspect.getsource(EmailProvider.send_with_attachments)
    assert "NotImplementedError" in src


def test_unsupported_provider_surfaces_as_501_not_a_500() -> None:
    src = _source()
    assert "except NotImplementedError" in src
    assert "status_code=501" in src


def test_every_send_is_audited() -> None:
    """Proof that the POD was sent is what settles a dispute."""
    src = _source()
    assert "load_documents_sent" in src
    assert "AuditLog" in src
