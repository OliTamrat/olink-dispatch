"""Jinja2-based reply templates for factual auto-replies.

Phase 2 trust hardening: Templated Retrieval.
Templates contain ONLY DB-sourced placeholders — the LLM fills
conversational framing/tone, but all factual tokens come from here.

Each template maps to an auto-reply intent (info_request, check_call,
document_request). The rendered output is passed to the LLM as a
"fact block" that it must incorporate verbatim.
"""

from typing import Any

from jinja2 import BaseLoader, Environment, TemplateSyntaxError, Undefined


class _EmptyUndefined(Undefined):
    """Render missing placeholders as an empty string — templates carry only facts."""

    def __str__(self) -> str:
        return ""


_env = Environment(loader=BaseLoader(), autoescape=False, undefined=_EmptyUndefined)


# ---------------------------------------------------------------------------
# Template strings
# ---------------------------------------------------------------------------

INFO_REQUEST_TEMPLATE = """\
Thank you for your inquiry regarding {{ carrier_name }}.

{% if mc_number %}Our MC Number is {{ mc_number }}.
{% endif %}\
{% if dot_number %}Our DOT Number is {{ dot_number }}.
{% endif %}\
{% if address %}Our address is {{ address }}.
{% endif %}\
{% if contact_email %}You can reach us at {{ contact_email }}.
{% endif %}\
{% if contact_phone %}Our phone number is {{ contact_phone }}.
{% endif %}\
{% if truck_count %}We currently operate {{ truck_count }} truck(s).
{% endif %}\
{% if trailer_types %}Our available trailer types include: {{ trailer_types }}.
{% endif %}\

We look forward to working with you. Please send load details for further discussion.

Best regards,
{{ carrier_name }} Dispatch\
{% if mc_number %}
MC# {{ mc_number }}\
{% endif %}\
{% if contact_phone %}
{{ contact_phone }}\
{% endif %}"""


CHECK_CALL_TEMPLATE = """\
Thank you for the check call regarding Load {{ load_number }}.

{% if status %}Current load status: {{ status }}.
{% endif %}\
{% if eta %}Estimated arrival: {{ eta }}.
{% endif %}\
{% if driver_name %}Driver: {{ driver_name }}.
{% endif %}\
{% if driver_contact %}Driver contact: {{ driver_contact }}.
{% endif %}\

We will keep you updated on any changes.

Best regards,
{{ carrier_name }} Dispatch\
{% if mc_number %}
MC# {{ mc_number }}\
{% endif %}"""


DOCUMENT_REQUEST_TEMPLATE = """\
Thank you for your document request.

{% if insurance_cert_url %}Our Certificate of Insurance is available at: {{ insurance_cert_url }}
{% endif %}\
{% if mc_number %}MC Number: {{ mc_number }}
{% endif %}\
{% if dot_number %}DOT Number: {{ dot_number }}
{% endif %}\
{% if not insurance_cert_url %}We will send the requested documents within one business day.
{% endif %}\

Thank you for your patience.

Best regards,
{{ carrier_name }} Dispatch\
{% if mc_number %}
MC# {{ mc_number }}\
{% endif %}\
{% if contact_phone %}
{{ contact_phone }}\
{% endif %}"""


# ---------------------------------------------------------------------------
# Template registry
# ---------------------------------------------------------------------------

_TEMPLATES: dict[str, str] = {
    "info_request": INFO_REQUEST_TEMPLATE,
    "check_call": CHECK_CALL_TEMPLATE,
    "document_request": DOCUMENT_REQUEST_TEMPLATE,
}


def render_template(intent: str, data: dict[str, Any]) -> str | None:
    """Render a reply template for the given intent with DB-sourced data.

    Returns the rendered string, or None if no template is defined for the intent.
    Flattens nested dicts (e.g. {"carrier": {"name": "X"}}) into top-level keys
    like "carrier_name".
    """
    template_str = _TEMPLATES.get(intent)
    if template_str is None:
        return None

    # Flatten nested data into template-friendly keys
    flat: dict[str, Any] = {}
    for key, value in data.items():
        if isinstance(value, dict):
            for sub_key, sub_value in value.items():
                flat[f"{key}_{sub_key}"] = sub_value
        elif isinstance(value, list):
            flat[key] = ", ".join(str(v) for v in value)
        else:
            flat[key] = value

    try:
        template = _env.from_string(template_str)
        rendered = template.render(**flat)
        # Clean up multiple blank lines
        lines = rendered.split("\n")
        cleaned = []
        prev_blank = False
        for line in lines:
            is_blank = line.strip() == ""
            if is_blank and prev_blank:
                continue
            cleaned.append(line)
            prev_blank = is_blank
        return "\n".join(cleaned).strip()
    except TemplateSyntaxError:
        return None


def get_db_values(intent: str, data: dict[str, Any]) -> dict[str, str]:
    """Extract all DB-sourced factual values from the data dict.

    Returns a flat dict of field_name -> value (as string) for use by the
    reply validator. Only includes non-None, non-empty values.
    """
    flat: dict[str, str] = {}
    for key, value in data.items():
        if isinstance(value, dict):
            for sub_key, sub_value in value.items():
                if sub_value is not None and str(sub_value).strip():
                    flat[f"{key}_{sub_key}"] = str(sub_value)
        elif isinstance(value, list):
            for item in value:
                if item is not None and str(item).strip():
                    flat[f"{key}_item"] = str(item)
        elif value is not None and str(value).strip():
            flat[key] = str(value)
    return flat
