"""ClassifierAgent — reads inbound broker email, returns structured intent classification.

Intent values:
  info_request      — broker asking about truck availability, dimensions, insurance, W9
  load_offer        — broker offering a load (pickup/delivery/rate details)
  rate_confirmation — broker sending a rate con to sign
  check_call        — broker checking status of an in-transit load
  document_request  — broker requesting BOL, POD, insurance cert, W9
  other             — anything else (solicitation, OOO, unrelated)

Auto-reply allowlist: info_request, check_call, document_request
Everything else → approval_queue (human reviews before any reply is sent).
"""

import json
import logging
from typing import Literal

from google import genai
from google.genai import types
from pydantic import BaseModel, Field

from src.config import settings

logger = logging.getLogger(__name__)

Intent = Literal[
    "info_request",
    "load_offer",
    "rate_confirmation",
    "check_call",
    "document_request",
    "other",
]

# System-default auto-reply intents. Per-tenant overrides are stored in
# carriers.auto_reply_intents (TEXT[]).  Use get_auto_reply_intents(carrier)
# to resolve the effective set at runtime.
DEFAULT_AUTO_REPLY_INTENTS: frozenset[str] = frozenset(
    {"info_request", "check_call", "document_request"}
)

# Backward-compatible alias — code that does not have a carrier context
# can still use this constant.  New code should call get_auto_reply_intents().
AUTO_REPLY_INTENTS = DEFAULT_AUTO_REPLY_INTENTS


def get_auto_reply_intents(carrier: object | None = None) -> frozenset[str]:
    """Return the effective auto-reply intent set for a carrier.

    If the carrier has a per-tenant override (auto_reply_intents is not None
    and not empty), use that.  Otherwise fall back to the system default.
    """
    if carrier is not None:
        tenant_intents = getattr(carrier, "auto_reply_intents", None)
        if tenant_intents:
            return frozenset(tenant_intents)
    return DEFAULT_AUTO_REPLY_INTENTS

_SYSTEM_PROMPT = """You are a trucking dispatch classifier. Your job is to read a broker
email and return a JSON object with exactly these fields:

{
  "intent": "<one of: info_request | load_offer | rate_confirmation | check_call | document_request | other>",
  "confidence": <float 0.0–1.0>,
  "reasoning": "<one sentence explaining your choice>"
}

Definitions:
- info_request: broker asking about truck availability, dimensions, trailer type, insurance, W9, MC/DOT numbers
- load_offer: broker offering a specific load with pickup/delivery locations and/or rate
- rate_confirmation: broker sending a rate confirmation document to review and sign
- check_call: broker asking for an update on a load currently in transit
- document_request: broker requesting BOL, POD, or compliance documents for a completed load
- other: anything that does not fit the above (solicitation, out-of-office, unrelated)

Rules:
- Return ONLY valid JSON. No markdown, no explanation outside the JSON object.
- If the email could be two intents, pick the dominant one.
- Never return a rate or dollar amount in your reasoning.
"""


class ClassificationResult(BaseModel):
    intent: Intent
    confidence: float = Field(ge=0.0, le=1.0)
    reasoning: str
    auto_reply: bool = False

    def model_post_init(self, __context: object) -> None:
        self.auto_reply = self.intent in AUTO_REPLY_INTENTS


def _get_client() -> genai.Client:
    return genai.Client(api_key=settings.gemini_api_key)


async def classify_email(subject: str, body: str) -> ClassificationResult:
    """Classify a broker email by intent using Gemini 2.5 Flash.

    Args:
        subject: Email subject line.
        body: Plain-text email body (strip HTML before passing).

    Returns:
        ClassificationResult with intent, confidence, reasoning, and auto_reply flag.
    """
    prompt = f"Subject: {subject}\n\nBody:\n{body[:4000]}"

    client = _get_client()
    response = client.models.generate_content(
        model=settings.classifier_model_version,
        contents=prompt,
        config=types.GenerateContentConfig(
            system_instruction=_SYSTEM_PROMPT,
            temperature=0.1,
            response_mime_type="application/json",
        ),
    )

    try:
        data = json.loads(response.text)
        result = ClassificationResult(**data)
    except Exception as exc:
        logger.warning(
            "classifier_parse_error",
            extra={"raw": response.text, "error": str(exc)},
        )
        result = ClassificationResult(
            intent="other",
            confidence=0.0,
            reasoning=f"Parse error — defaulting to 'other'. Raw: {response.text[:200]}",
        )

    logger.info(
        "email_classified",
        extra={
            "intent": result.intent,
            "confidence": result.confidence,
            "auto_reply": result.auto_reply,
        },
    )
    return result
