"""The approval-queue alert email quotes the sender and subject of a broker's
mail. Anyone can write those, so they must arrive as text, not as HTML.

Pure: the Resend call is caught before it leaves. Every value is made up.
"""

from types import SimpleNamespace
from typing import Any

import pytest

from src.config import settings
from src.routes import webhooks_gmail


async def test_the_alert_escapes_what_the_sender_wrote(monkeypatch: pytest.MonkeyPatch) -> None:
    sent: list[dict[str, Any]] = []

    class FakeClient:
        def __init__(self, *a: Any, **k: Any) -> None:
            pass

        async def __aenter__(self) -> "FakeClient":
            return self

        async def __aexit__(self, *a: Any) -> None:
            return None

        async def post(self, url: str, json: dict[str, Any], **k: Any) -> Any:
            sent.append(json)
            return SimpleNamespace(status_code=200, text="")

    monkeypatch.setattr(settings, "resend_api_key", "resend-key-example")
    monkeypatch.setattr(settings, "operator_notify_cc", "")
    monkeypatch.setattr(webhooks_gmail.httpx, "AsyncClient", FakeClient)
    carrier = SimpleNamespace(contact_email="office@example.com")

    subject = 'Load 4411 <a href="https://evil.example">Pay here</a>\r\nBcc: x@example.net'
    sender = '"Broker" <script>alert(1)</script>@example.com'
    await webhooks_gmail._notify_operator(carrier, "load_offer", subject, sender)  # type: ignore[arg-type]

    assert len(sent) == 1
    page = sent[0]["html"]
    assert "<a href=\"https://evil.example\">" not in page
    assert "&lt;a href=&quot;https://evil.example&quot;&gt;" in page
    assert "<script>" not in page and "&lt;script&gt;" in page
    assert "\r" not in sent[0]["subject"] and "\n" not in sent[0]["subject"]
    # Kept as text on one line (the subject line is cut at 60 characters).
    assert "Subject: Load 4411 <a href" in sent[0]["text"]
    assert "Pay here</a> Bcc: x@example.net\n" in sent[0]["text"]
