"""Unit tests for Week 2 agents — ClassifierAgent, InfoAgent, ReplyComposerAgent.

Gemini API calls are mocked so tests run offline without credentials.
"""

import uuid
from datetime import date
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.agents.classifier import (
    AUTO_REPLY_INTENTS,
    classify_email,
)
from src.agents.info_agent import (
    gather_check_call_data,
    gather_document_request_data,
    gather_info_request_data,
)
from src.agents.reply_composer import compose_reply

CARRIER_ID = str(uuid.uuid4())


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _mock_response(text: str) -> MagicMock:
    response = MagicMock()
    response.text = text
    return response


def _mock_client(text: str) -> MagicMock:
    client = MagicMock()
    client.models.generate_content.return_value = _mock_response(text)
    return client


def _make_db() -> AsyncMock:
    db = AsyncMock()
    result_mock = MagicMock()
    result_mock.scalar_one_or_none.return_value = None
    result_mock.scalars.return_value.all.return_value = []
    db.execute.return_value = result_mock
    return db


# ---------------------------------------------------------------------------
# ClassifierAgent
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
@patch("src.agents.classifier._get_client")
async def test_classify_info_request(mock_get_client: MagicMock) -> None:
    mock_get_client.return_value = _mock_client(
        '{"intent": "info_request", "confidence": 0.95, "reasoning": "Broker asking about truck availability."}'
    )
    result = await classify_email(
        subject="Do you have a truck available for next Monday?",
        body="Hi, we have a load from Chicago to Atlanta. Do you have a 53ft dry van?",
    )
    assert result.intent == "info_request"
    assert result.confidence == 0.95
    assert result.auto_reply is True


@pytest.mark.asyncio
@patch("src.agents.classifier._get_client")
async def test_classify_load_offer(mock_get_client: MagicMock) -> None:
    mock_get_client.return_value = _mock_client(
        '{"intent": "load_offer", "confidence": 0.92, "reasoning": "Broker offering a specific load."}'
    )
    result = await classify_email(
        subject="Load offer CHI-ATL 05/20",
        body="Pickup Chicago IL 05/20 08:00, delivery Atlanta GA 05/21 17:00. Confirm availability.",
    )
    assert result.intent == "load_offer"
    assert result.auto_reply is False  # goes to approval_queue


@pytest.mark.asyncio
@patch("src.agents.classifier._get_client")
async def test_classify_check_call(mock_get_client: MagicMock) -> None:
    mock_get_client.return_value = _mock_client(
        '{"intent": "check_call", "confidence": 0.98, "reasoning": "Broker asking for ETA on in-transit load."}'
    )
    result = await classify_email(
        subject="ETA check — Load #12345",
        body="Can you give me an update on load 12345? When do you expect to arrive?",
    )
    assert result.intent == "check_call"
    assert result.auto_reply is True


@pytest.mark.asyncio
@patch("src.agents.classifier._get_client")
async def test_classify_falls_back_on_parse_error(mock_get_client: MagicMock) -> None:
    mock_get_client.return_value = _mock_client("not valid json at all")
    result = await classify_email(subject="Test", body="Test body")
    assert result.intent == "other"
    assert result.confidence == 0.0
    assert result.auto_reply is False


def test_auto_reply_intents_set() -> None:
    assert "info_request" in AUTO_REPLY_INTENTS
    assert "check_call" in AUTO_REPLY_INTENTS
    assert "document_request" in AUTO_REPLY_INTENTS
    assert "load_offer" not in AUTO_REPLY_INTENTS
    assert "rate_confirmation" not in AUTO_REPLY_INTENTS


# ---------------------------------------------------------------------------
# InfoAgent
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
@patch("src.agents.info_agent.get_carrier_packet", return_value={
    "name": "Nehim Trucking", "mc_number": "MC123456", "dot_number": "DOT789"
})
async def test_gather_info_request_data(mock_packet: MagicMock) -> None:
    result = await gather_info_request_data(_make_db(), CARRIER_ID)
    assert result.data["intent"] == "info_request"
    assert result.data["carrier"]["name"] == "Nehim Trucking"
    assert "available_trucks" in result.data
    assert result.force_approval is False


@pytest.mark.asyncio
@patch("src.agents.info_agent.get_carrier_packet", return_value={"name": "Nehim Trucking"})
async def test_gather_check_call_data(mock_packet: MagicMock) -> None:
    result = await gather_check_call_data(_make_db(), CARRIER_ID, load_number="L-001")
    assert result.data["intent"] == "check_call"
    assert "load" in result.data


@pytest.mark.asyncio
@patch("src.agents.info_agent.get_carrier_packet", return_value={
    "name": "Nehim Trucking",
    "mc_number": "MC123456",
    "insurance_cert_url": "https://storage/cert.pdf",
    "w9_url": "https://storage/w9.pdf",
})
async def test_gather_document_request_data(mock_packet: MagicMock) -> None:
    result = await gather_document_request_data(_make_db(), CARRIER_ID)
    assert result.data["intent"] == "document_request"
    # W9 should be filtered out (never_auto) and insurance only for verified brokers
    assert "w9_url" not in result.data["carrier"]  # never_auto field excluded


@pytest.mark.asyncio
@patch("src.agents.info_agent.get_carrier_packet", return_value={
    "name": "Nehim Trucking", "mc_number": "MC123456",
    "insurance_cert_url": "https://storage/cert.pdf",
})
async def test_gather_info_request_sensitive_keyword_forces_approval(mock_packet: MagicMock) -> None:
    result = await gather_info_request_data(
        _make_db(), CARRIER_ID, email_body="Please send us your W-9 and insurance cert"
    )
    assert result.force_approval is True
    assert "W9" in result.force_approval_reason or "sensitive" in result.force_approval_reason.lower()


@pytest.mark.asyncio
@patch("src.agents.info_agent.get_carrier_packet", return_value={
    "name": "Nehim Trucking", "mc_number": "MC123456",
    "insurance_cert_url": "https://storage/cert.pdf",
})
async def test_gather_info_request_verified_tier_includes_insurance(mock_packet: MagicMock) -> None:
    result = await gather_info_request_data(
        _make_db(), CARRIER_ID, broker_tier="verified"
    )
    assert result.data["carrier"].get("insurance_cert_url") == "https://storage/cert.pdf"


@pytest.mark.asyncio
@patch("src.agents.info_agent.get_carrier_packet", return_value={
    "name": "Nehim Trucking", "mc_number": "MC123456",
    "insurance_cert_url": "https://storage/cert.pdf",
})
async def test_gather_info_request_unverified_tier_excludes_insurance(mock_packet: MagicMock) -> None:
    result = await gather_info_request_data(
        _make_db(), CARRIER_ID, broker_tier="unverified"
    )
    assert "insurance_cert_url" not in result.data["carrier"]


# ---------------------------------------------------------------------------
# ReplyComposerAgent
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
@patch("src.agents.reply_composer._get_client")
async def test_compose_info_reply(mock_get_client: MagicMock) -> None:
    mock_get_client.return_value = _mock_client(
        "Thank you for reaching out. We have 2 dry van trucks available next Monday. "
        "MC: MC123456, DOT: DOT789. Please send rate confirmation for review.\n\nNehim Trucking Dispatch"
    )
    reply = await compose_reply(
        intent="info_request",
        data={"carrier": {"name": "Nehim Trucking", "mc_number": "MC123456"}, "available_trucks": [{"trailer_type": "dry_van"}]},
        thread_subject="Do you have a truck available?",
    )
    assert len(reply) > 0
    assert "Nehim Trucking" in reply


@pytest.mark.asyncio
@patch("src.agents.reply_composer._get_client")
async def test_compose_reply_no_rate_commitment(mock_get_client: MagicMock) -> None:
    mock_get_client.return_value = _mock_client(
        "Truck available — please send rate confirmation for review.\n\nNehim Trucking Dispatch"
    )
    reply = await compose_reply(
        intent="info_request",
        data={"carrier": {"name": "Nehim Trucking"}},
        thread_subject="Can you do this load for $2.50/mile?",
    )
    assert "$" not in reply or "rate confirmation" in reply.lower()


# ---------------------------------------------------------------------------
# Insurance that has run out is never sent on its own
# ---------------------------------------------------------------------------

_LAPSED_PACKET = {
    "name": "Nehim Trucking", "mc_number": "MC123456",
    "insurance_cert_url": "https://storage/cert.pdf",
    "insurance_expiry": date(2020, 1, 31),
}


@pytest.mark.asyncio
@patch("src.agents.info_agent.get_carrier_packet", return_value=dict(_LAPSED_PACKET))
async def test_lapsed_insurance_sends_a_document_request_to_approvals(mock_packet: MagicMock) -> None:
    result = await gather_document_request_data(_make_db(), CARRIER_ID, broker_tier="verified")
    assert result.force_approval is True
    assert "January 31, 2020" in result.force_approval_reason
    assert "insurance_cert_url" not in result.data["carrier"]
    assert "insurance_expiry" not in result.data["carrier"]


@pytest.mark.asyncio
@patch("src.agents.info_agent.get_carrier_packet", return_value=dict(_LAPSED_PACKET))
async def test_lapsed_insurance_is_left_out_of_other_replies(mock_packet: MagicMock) -> None:
    result = await gather_info_request_data(_make_db(), CARRIER_ID, broker_tier="verified")
    assert result.force_approval is False
    assert "insurance_cert_url" not in result.data["carrier"]


@pytest.mark.asyncio
@patch("src.agents.info_agent.get_carrier_packet", return_value={
    **_LAPSED_PACKET, "insurance_expiry": date(2999, 1, 1),
})
async def test_current_insurance_still_goes_to_verified_brokers(mock_packet: MagicMock) -> None:
    result = await gather_document_request_data(_make_db(), CARRIER_ID, broker_tier="verified")
    assert result.force_approval is False
    assert result.data["carrier"]["insurance_cert_url"] == "https://storage/cert.pdf"
    assert "insurance_expiry" not in result.data["carrier"]
