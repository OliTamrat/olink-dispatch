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

_SYSTEM_PROMPT = """You are a professional trucking dispatch assistant writing formal broker emails
on behalf of a carrier. Draft a well-structured, courteous, business-quality reply
using ONLY the data provided in the prompt.

STRICT RULES — violation is not acceptable:
1. Never invent, guess, or infer any factual value (MC number, DOT number, phone number,
   EIN, insurance expiry date, rate, ETA, load number, driver name, etc.).
   If a field is missing or null, omit it from the reply entirely.
2. Never accept or quote a specific dollar rate. Use exactly:
   "Truck is available — please send the rate confirmation for our review."
3. Write in plain English. No markdown, no bullet points — plain email prose only.
4. Keep replies between 80 and 180 words.
5. FORMAT — always use this exact structure:
   - Opening salutation: "Dear [Broker/Team name if known, else 'Freight Team'],"
   - One blank line
   - Body paragraph(s)
   - One blank line
   - Closing: "Best regards,"
   - Carrier name + " Dispatch" on the next line
   - If MC number is available: "MC# [number]" on the next line
   - If phone is available: phone number on the next line

Tone: formal, courteous, concise — the kind of email a senior dispatcher at a professional
trucking company would send to a Fortune 500 broker.
"""

_INTENT_INSTRUCTIONS: dict[str, str] = {
    "info_request": (
        "The broker is asking about truck availability or carrier information. "
        "Open by thanking them for reaching out. "
        "State the available truck count and trailer type(s). "
        "Include MC and DOT numbers if provided. "
        "Invite them to send load details for further discussion. "
        "Do not quote rates."
    ),
    "check_call": (
        "The broker is checking on an in-transit load. "
        "Open by acknowledging their check-call. "
        "Provide the current load status and estimated delivery window if available. "
        "Include driver contact only if provided in the data. "
        "Do not speculate on ETA if not explicitly in the data."
    ),
    "document_request": (
        "The broker is requesting compliance documents. "
        "Open by acknowledging the request. "
        "Provide the insurance certificate URL and/or W9 URL if available. "
        "If URLs are missing, state the documents will be sent within one business day. "
        "Thank them for their patience."
    ),
    "load_offer": (
        "A broker is offering a load. "
        "Open by thanking them for the load opportunity and expressing clear interest. "
        "Reference the specific origin and destination from the subject/data if available. "
        "Do NOT quote or commit to any specific dollar rate under any circumstances. "
        "Do NOT confirm a pickup date or any operational commitment. "
        "Close the body with: 'Truck is available — please send the rate confirmation for our review.' "
        "Then use the standard sign-off."
    ),
    "rate_confirmation": (
        "A broker has sent a rate confirmation document for review. "
        "Open by thanking them for sending the rate confirmation. "
        "State that it is currently under review by your team. "
        "Commit to following up promptly — within one business day. "
        "Do NOT sign, accept, confirm, or negotiate any rate or terms in this reply."
    ),
    "other": (
        "This email does not fit a standard trucking category. "
        "Open with a professional acknowledgement of their message. "
        "Reply briefly, let the sender know you have received their message "
        "and will follow up as needed. Keep it under 4 sentences in the body."
    ),
}


def _get_client() -> genai.Client:
    return genai.Client(api_key=settings.gemini_api_key)


async def compose_reply(
    intent: str,
    data: dict[str, Any],
    thread_subject: str,
    email_body: str = "",
) -> str:
    """Draft a professional email reply body from structured tool output.

    Args:
        intent: Classified intent (info_request | check_call | document_request).
        data: Structured data from InfoAgent — sourced exclusively from DB tools.
        thread_subject: Original email subject for context.
        email_body: Original broker email text for contextual replies.

    Returns:
        Plain-text email body ready to send via Gmail API.
    """
    intent_instruction = _INTENT_INSTRUCTIONS.get(
        intent,
        "Reply professionally and briefly to the broker's request.",
    )

    body_section = ""
    if email_body:
        body_section = f"\n\nOriginal broker email (read carefully and address their specific points):\n{email_body[:1500]}\n"

    prompt = f"""Intent: {intent}
Instruction: {intent_instruction}
Original subject: {thread_subject}
{body_section}
Data from carrier records (use ONLY these values):
{_format_data(data)}

Read the broker's email above and draft a CONTEXTUAL reply that directly addresses what they wrote. Reference specific details from their message. Draft the reply now:"""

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
