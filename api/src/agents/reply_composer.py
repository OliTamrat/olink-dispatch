"""ReplyComposerAgent — drafts a professional email reply from structured tool data.

CRITICAL RULES (enforced in system prompt):
1. Only use field values returned by tool calls. Never invent MC numbers, phone numbers,
   rates, ETAs, or any other factual data.
2. Never commit to a specific dollar rate. If rate is mentioned use:
   "Truck available — please send rate confirmation for review."
3. Keep replies concise, professional, English only (broker-facing).
4. Always sign with the carrier name from tool output.

Phase 2: Post-generation validation catches hallucinated factual tokens.
"""

import logging
from dataclasses import dataclass
from typing import Any

from google import genai
from google.genai import types

from src.agents.reply_templates import get_db_values, render_template
from src.agents.reply_validator import ValidationResult, validate_reply
from src.agents.signature import build_signature, strip_model_signature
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
   - STOP THERE.
6. Do NOT write a sign-off, closing, carrier name, MC number, DOT number or
   phone number. The signature is appended automatically from carrier records.
   Asked to render it, the model wrote the same MC number three different ways
   across five emails, including "MC# MC-1219813".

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


@dataclass
class ComposeResult:
    """Result from compose_reply with validation metadata."""

    reply_text: str
    validation: ValidationResult | None = None
    template_used: bool = False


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
    result = await compose_reply_with_validation(
        intent=intent, data=data, thread_subject=thread_subject, email_body=email_body,
    )
    return result.reply_text


async def compose_reply_with_validation(
    intent: str,
    data: dict[str, Any],
    thread_subject: str,
    email_body: str = "",
) -> ComposeResult:
    """Draft a reply and validate it against DB values.

    Returns a ComposeResult with the reply text and validation result.
    If validation fails, the caller should route to approval queue.
    """
    intent_instruction = _INTENT_INSTRUCTIONS.get(
        intent,
        "Reply professionally and briefly to the broker's request.",
    )

    # Render the template for factual grounding
    template_text = render_template(intent, data)
    template_section = ""
    if template_text:
        template_section = (
            f"\n\nFact block (incorporate these facts VERBATIM — do not change any "
            f"numbers, names, or URLs):\n{template_text}\n"
        )

    body_section = ""
    if email_body:
        body_section = f"\n\nOriginal broker email (read carefully and address their specific points):\n{email_body[:1500]}\n"

    prompt = f"""Intent: {intent}
Instruction: {intent_instruction}
Original subject: {thread_subject}
{body_section}{template_section}
Data from carrier records (use ONLY these values):
{_format_data(data)}

Read the broker's email above and draft a CONTEXTUAL reply that directly addresses what they wrote. Reference specific details from their message. Draft the reply now:"""

    client = _get_client()
    response = client.models.generate_content(
        model=settings.composer_model_version,
        contents=prompt,
        config=types.GenerateContentConfig(
            system_instruction=_SYSTEM_PROMPT,
            temperature=0.3,
        ),
    )
    reply_body = response.text.strip()

    # The signature is carrier data, not prose. Drop anything the model signed
    # and append the canonical block, so MC#, DOT# and the phone number are
    # formatted identically on every email the carrier ever sends.
    carrier = data.get("carrier") or {}
    if carrier.get("name"):
        reply_body = strip_model_signature(reply_body) + (chr(10) * 2) + build_signature(
            carrier_name=str(carrier.get("name")),
            mc_number=carrier.get("mc_number"),
            dot_number=carrier.get("dot_number"),
            phone=carrier.get("phone") or carrier.get("contact_phone"),
        )

    # Post-generation validation
    db_values = get_db_values(intent, data)
    validation = validate_reply(reply_body, db_values)

    logger.info(
        "reply_composed",
        extra={
            "intent": intent,
            "reply_length": len(reply_body),
            "validation_passed": validation.valid,
            "mismatched_tokens": len(validation.mismatched_tokens),
        },
    )

    return ComposeResult(
        reply_text=reply_body,
        validation=validation,
        template_used=template_text is not None,
    )


def _format_data(data: dict[str, Any], indent: int = 0) -> str:
    """Format nested dict as readable key: value lines for the prompt."""
    lines = []
    prefix = "  " * indent
    for key, value in data.items():
        if isinstance(value, dict):
            lines.append(f"{prefix}{key}:")
            lines.append(_format_data(value, indent + 1))
        elif isinstance(value, list) or value is not None:
            lines.append(f"{prefix}{key}: {value}")
    return "\n".join(lines)
