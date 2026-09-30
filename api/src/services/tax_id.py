"""Masked taxpayer IDs for pay statements.

Olink never stores a full SSN or EIN. Only the ID type and its last four
digits are kept, so a statement can print "SSN xxx-xx-1234" the way payroll
providers do without the system ever holding a number worth stealing. The
database enforces the same four-digit rule (migration 0030).
"""

from typing import Literal

from pydantic import BaseModel, Field

__all__ = ["TaxId", "TaxIdType", "masked"]

TaxIdType = Literal["ssn", "ein"]


class TaxId(BaseModel):
    """Request body for setting a masked tax ID. Both fields null clears it."""

    tax_id_type: TaxIdType | None = None
    tax_id_last4: str | None = Field(default=None, pattern=r"^\d{4}$")


def masked(tax_id_type: str | None, last4: str | None) -> str | None:
    """ "SSN xxx-xx-1234" / "EIN xx-xxx1234", or None when not on file."""
    if not tax_id_type or not last4:
        return None
    if tax_id_type == "ein":
        return f"EIN xx-xxx{last4}"
    return f"SSN xxx-xx-{last4}"
