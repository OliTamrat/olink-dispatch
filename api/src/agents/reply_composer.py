"""ReplyComposerAgent — drafts a professional email reply from structured tool data.

CRITICAL RULES (enforced in system prompt):
1. Only use field values returned by tool calls. Never invent MC numbers, phone numbers,
   rates, ETAs, or any other factual data.
2. Never commit to a specific dollar rate. If rate is mentioned use:
   "Truck available — please send rate confirmation for review."
3. Keep replies concise, professional, English only (broker-facing).
4. Always sign with the carrier name from tool output.
"""

import logging
from typing import Any

from google import genai
from google.genai import types

from src.config import settings

logger = logging.getLogger(__name__)

_SYSTEM_PROMPT = """You are a professional trucking dispatch assistant writing broker emails
on behalf of a carrier. Draft a concise, professional reply using ONLY the data provided.

STRICT RULES — violation is not acceptable:
1. Never invent, guess, or infer any factual value (MC number, DOT number, phone number,
   EIN, insurance expiry date, rate, ETA, load number, driver name, etc.).
   If a field is missing or null, omit it from the reply entirely.
2. Never accept or quote a specific dollar rate. If rate commitment is implied, use exactly:
   "Truck available — please send rate confirmation for review."
3. Write in plain English. No markdown, no bullet points — plain email prose.
4. Keep replies under 150 words.
5. Sign off with: "[Carrier Name] Dispatch"

Tone: professional, responsive, brief.
"""

_INTENT_INSTRUCTIONS: dict[str, str] = {
    "info_request": (
        "The broker is asking about truck availability or carrier information. "
        "Provide the available truck count and trailer type(s). "
        "Include MC and DOT numbers. Do not quote rates."
    ),
    "check_call": (
        "The broker is checking on an in-transit load. "
        "Provide the current load status and estimated delivery if available. "
        "Include driver contact if provided. Do not speculate on ETA if not in data."
    ),
    "document_request": (
        "The broker is requesting compliance documents. "
        "Provide the insurance certificate URL and/or W9 URL if available. "
        "If URLs are missing, say the documents will be sent shortly."
    ),
}


def _get_client() -> genai.Client:
    return genai.Client(api_key=settings.gemini_api_key)


async def compose_reply(
    intent: str,
    data: dict[str, Any],
    thread_subject: str,
) -> str:
    """Draft a professional email reply body from structured tool output.

    Args:
        intent: Classified intent (info_request | check_call | document_request).
        data: Structured data from InfoAgent — sourced exclusively from DB tools.
        thread_subject: Original email subject for context.

    Returns:
        Plain-text email body ready to send via Gmail API.
    """
    intent_instruction = _INTENT_INSTRUCTIONS.get(
        intent,
        "Reply professionally and briefly to the broker's request.",
    )

    prompt = f"""Intent: {intent}
Instruction: {intent_instruction}
Original subject: {thread_subject}

Data from carrier records (use ONLY these values):
{_format_data(data)}

Draft the reply now:"""

    client = _get_client()
    response = client.models.generate_content(
        model="gemini-2.5-pro",
        contents=prompt,
        config=types.GenerateContentConfig(
            system_instruction=_SYSTEM_PROMPT,
            temperature=0.3,
        ),
    )
    reply_body = response.text.strip()

    logger.info(
        "reply_composed",
        extra={
            "intent": intent,
            "reply_length": len(reply_body),
        },
    )
    return reply_body


def _format_data(data: dict[str, Any], indent: int = 0) -> str:
    """Format nested dict as readable key: value lines for the prompt."""
    lines = []
    prefix = "  " * indent
    for key, value in data.items():
        if isinstance(value, dict):
            lines.append(f"{prefix}{key}:")
            lines.append(_format_data(value, indent + 1))
        elif isinstance(value, list):
            lines.append(f"{prefix}{key}: {value}")
        elif value is not None:
            lines.append(f"{prefix}{key}: {value}")
    return "\n".join(lines)
