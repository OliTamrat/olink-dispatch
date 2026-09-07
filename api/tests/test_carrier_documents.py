"""Tests for carrier compliance document handling.

The endpoints themselves need Postgres, so what is asserted here is the part
that is easy to break silently later: the release policy. Being able to upload
a W9 must never make it something the agent can send on its own.
"""

from src.agents.info_agent import NEVER_AUTO_FIELDS, PUBLIC_FIELDS, RESTRICTED_FIELDS
from src.routes.operator_api import (
    _COMPLIANCE_DOC_TYPES,
    _COMPLIANCE_URL_TTL_SECONDS,
    _RELEASE_NOTE,
)

# --------------------------------------------------------------------------- #
# The fraud control                                                            #
# --------------------------------------------------------------------------- #

def test_w9_is_never_auto_sendable() -> None:
    """A W9 carries the carrier's EIN.

    W9 harvesting is a known freight-fraud route: a fraudster poses as a broker,
    collects the carrier's tax identity, and redirects payments. Making the file
    uploadable must not move it out of the never-auto tier — a human decides
    every time.
    """
    assert "w9_url" in NEVER_AUTO_FIELDS
    assert "w9_url" not in PUBLIC_FIELDS
    assert "w9_url" not in RESTRICTED_FIELDS


def test_insurance_certificate_stays_restricted_not_public() -> None:
    """The COI may auto-send, but only to a verified broker."""
    assert "insurance_cert_url" in RESTRICTED_FIELDS
    assert "insurance_cert_url" not in PUBLIC_FIELDS
    assert "insurance_cert_url" not in NEVER_AUTO_FIELDS


def test_every_uploadable_document_declares_how_it_may_be_released() -> None:
    """A new document type must not be added without stating its policy."""
    assert set(_RELEASE_NOTE) == set(_COMPLIANCE_DOC_TYPES)
    for doc_type, note in _RELEASE_NOTE.items():
        assert note.strip(), f"{doc_type} has no release policy"


# --------------------------------------------------------------------------- #
# Wiring                                                                       #
# --------------------------------------------------------------------------- #

def test_document_types_map_to_the_real_carrier_columns() -> None:
    from src.db.models import Carrier

    for column in _COMPLIANCE_DOC_TYPES.values():
        assert hasattr(Carrier, column), f"Carrier has no column {column}"


def test_only_the_two_documents_brokers_ask_for_are_accepted() -> None:
    assert set(_COMPLIANCE_DOC_TYPES) == {"w9", "insurance_cert"}


# --------------------------------------------------------------------------- #
# URL lifetime                                                                 #
# --------------------------------------------------------------------------- #

def test_signed_urls_outlive_the_email_they_are_pasted_into() -> None:
    """Load documents sign for an hour, which is right for a dashboard click and
    useless in a broker email — the broker opens it the next morning. Anything
    under a month would strand a link that is already sent.
    """
    assert _COMPLIANCE_URL_TTL_SECONDS >= 30 * 24 * 3600


def test_routes_are_registered() -> None:
    from src.main import app

    paths = {getattr(r, "path", "") for r in app.routes}
    assert "/operator/carrier/documents" in paths
    assert "/operator/carrier/documents/{doc_type}" in paths
