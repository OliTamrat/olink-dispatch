"""ClassifierAgent — reads inbound email body, returns intent label.

Intent values: info_request | load_offer | rate_con | check_call | document_request | other

Week 2 implementation. Stub only for Week 1.
"""
from typing import Literal

Intent = Literal[
    "info_request", "load_offer", "rate_con", "check_call", "document_request", "other"
]


async def classify_email(subject: str, body: str) -> Intent:
    """Classify a broker email by intent using Gemini flash."""
    # TODO(week-2): call Gemini with structured output schema
    raise NotImplementedError("ClassifierAgent not yet implemented (Week 2)")
