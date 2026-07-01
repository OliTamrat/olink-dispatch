"""Post-generation reply validator — catches hallucinated factual tokens.

Phase 2 trust hardening: Templated Retrieval.
After the LLM generates a reply, this validator extracts all factual tokens
(MC numbers, DOT numbers, phone numbers, dollar amounts, dates, URLs) and
compares them against the DB values dict. If ANY token doesn't match a
known DB value, the reply is flagged as invalid.
"""

import re
from dataclasses import dataclass, field
from typing import Any

import structlog

log = structlog.get_logger()

# ---------------------------------------------------------------------------
# Token extraction patterns
# ---------------------------------------------------------------------------

# MC numbers: MC-123456, MC 123456, MC#123456, MC# 123456
_MC_PATTERN = re.compile(r"MC[\-#\s]*(\d{4,7})", re.IGNORECASE)

# DOT numbers: DOT-123456, DOT 123456, DOT#123456, USDOT 123456
_DOT_PATTERN = re.compile(r"(?:US)?DOT[\-#\s]*(\d{4,8})", re.IGNORECASE)

# Dollar amounts: $1,234.56 or $1234 or $1,234
_DOLLAR_PATTERN = re.compile(r"\$[\d,]+(?:\.\d{2})?")

# Phone numbers: (555) 123-4567, 555-123-4567, +1-555-123-4567, 5551234567
_PHONE_PATTERN = re.compile(
    r"(?:\+?1[\-\.\s]?)?"
    r"(?:\(?\d{3}\)?[\-\.\s]?)"
    r"\d{3}[\-\.\s]?\d{4}"
)

# URLs: http(s)://...
_URL_PATTERN = re.compile(r"https?://\S+", re.IGNORECASE)

# EIN: XX-XXXXXXX
_EIN_PATTERN = re.compile(r"\b\d{2}-\d{7}\b")

# Dates: MM/DD/YYYY, MM-DD-YYYY, YYYY-MM-DD
_DATE_PATTERN = re.compile(
    r"\b\d{1,2}[/\-]\d{1,2}[/\-]\d{2,4}\b"
    r"|\b\d{4}[/\-]\d{1,2}[/\-]\d{1,2}\b"
)


@dataclass
class ValidationResult:
    """Result of reply validation."""

    valid: bool
    mismatched_tokens: list[dict[str, str]] = field(default_factory=list)
    extracted_tokens: list[dict[str, str]] = field(default_factory=list)


def _normalize(value: str) -> str:
    """Normalize a value for comparison — strip punctuation and whitespace."""
    return re.sub(r"[\s\-\.\(\)\$,#]", "", value).lower()


def _extract_tokens(text: str) -> list[dict[str, str]]:
    """Extract all factual tokens from reply text."""
    tokens: list[dict[str, str]] = []

    for m in _MC_PATTERN.finditer(text):
        tokens.append({"type": "mc_number", "value": m.group(0), "number": m.group(1)})

    for m in _DOT_PATTERN.finditer(text):
        tokens.append({"type": "dot_number", "value": m.group(0), "number": m.group(1)})

    for m in _DOLLAR_PATTERN.finditer(text):
        tokens.append({"type": "dollar_amount", "value": m.group(0)})

    for m in _PHONE_PATTERN.finditer(text):
        tokens.append({"type": "phone", "value": m.group(0)})

    for m in _URL_PATTERN.finditer(text):
        tokens.append({"type": "url", "value": m.group(0)})

    for m in _EIN_PATTERN.finditer(text):
        tokens.append({"type": "ein", "value": m.group(0)})

    for m in _DATE_PATTERN.finditer(text):
        tokens.append({"type": "date", "value": m.group(0)})

    return tokens


def _token_matches_db(token: dict[str, str], db_values: dict[str, str]) -> bool:
    """Check if a single extracted token matches any value in the DB dict."""
    token_type = token["type"]
    token_value = token.get("number", token["value"])
    normalized_token = _normalize(token_value)

    for db_key, db_val in db_values.items():
        normalized_db = _normalize(str(db_val))

        # For MC/DOT numbers, compare just the numeric part
        if token_type in ("mc_number", "dot_number"):
            # Extract digits from DB value for comparison
            db_digits = re.sub(r"\D", "", str(db_val))
            token_digits = re.sub(r"\D", "", token_value)
            if db_digits and token_digits and db_digits == token_digits:
                return True

        # For phone numbers, compare digits only
        elif token_type == "phone":
            db_digits = re.sub(r"\D", "", str(db_val))
            token_digits = re.sub(r"\D", "", token["value"])
            # Strip leading 1 (country code) for comparison
            if db_digits.startswith("1") and len(db_digits) == 11:
                db_digits = db_digits[1:]
            if token_digits.startswith("1") and len(token_digits) == 11:
                token_digits = token_digits[1:]
            if db_digits and token_digits and db_digits == token_digits:
                return True

        # For URLs, check if DB value is contained in the token or vice versa
        elif token_type == "url":
            if normalized_db in normalized_token or normalized_token in normalized_db:
                return True

        # For dollar amounts, compare numeric value
        elif token_type == "dollar_amount":
            token_num = re.sub(r"[^\d.]", "", token["value"])
            db_num = re.sub(r"[^\d.]", "", str(db_val))
            if token_num and db_num:
                try:
                    if abs(float(token_num) - float(db_num)) < 0.01:
                        return True
                except ValueError:
                    pass

        # Generic normalized comparison
        elif normalized_token and normalized_db and normalized_token == normalized_db:
            return True

    return False


def validate_reply(reply_text: str, db_values: dict[str, str]) -> ValidationResult:
    """Validate that all factual tokens in a reply match DB values.

    Args:
        reply_text: The LLM-generated reply text.
        db_values: Dict of field_name -> value from the DB (all values as strings).

    Returns:
        ValidationResult with valid=True if all tokens match, or valid=False
        with the list of mismatched tokens.
    """
    if not reply_text or not db_values:
        return ValidationResult(valid=True)

    tokens = _extract_tokens(reply_text)
    mismatched: list[dict[str, str]] = []

    for token in tokens:
        if not _token_matches_db(token, db_values):
            mismatched.append(token)
            log.warning(
                "reply_validation_mismatch",
                token_type=token["type"],
                token_value=token["value"],
            )

    valid = len(mismatched) == 0

    if not valid:
        log.warning(
            "reply_validation_failed",
            mismatched_count=len(mismatched),
            total_tokens=len(tokens),
        )
    else:
        log.info(
            "reply_validation_passed",
            token_count=len(tokens),
        )

    return ValidationResult(
        valid=valid,
        mismatched_tokens=mismatched,
        extracted_tokens=tokens,
    )
