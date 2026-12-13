"""The invoice a carrier sends a broker (or its factoring company), as a PDF.

This is the carrier's own document, so it carries the carrier's name and
numbers and no Olink branding. Everything printed comes from the invoice row
(the amounts were copied from the load when the invoice was made) and the
carrier's billing settings. Nothing is filled in with sample text: a missing
address is left out, not invented.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal

from src.db.models import Carrier, Invoice, Load
from src.services.pdf_lite import PAGE_H, PAGE_W, Pdf, wrap

INK = (20, 20, 24)
MUTED = (96, 96, 108)
RULE = (214, 214, 222)
SHADE = (244, 244, 247)
LEFT = 48.0
RIGHT = PAGE_W - 48.0


def money(value: Decimal | float | int | None) -> str:
    if value is None:
        return ""
    d = Decimal(str(value)).quantize(Decimal("0.01"))
    sign = "-" if d < 0 else ""
    return f"{sign}${abs(d):,.2f}"


def _date(dt: datetime | None) -> str:
    return dt.strftime("%b %d, %Y").replace(" 0", " ") if dt else ""


def invoice_lines(inv: Invoice) -> list[tuple[str, Decimal, str]]:
    """(label, amount, detail) for each charge on the invoice, in print order."""
    lines: list[tuple[str, Decimal, str]] = []
    if inv.amount:
        lines.append(("Linehaul", inv.amount, ""))
    if inv.fuel_surcharge:
        lines.append(("Fuel surcharge", inv.fuel_surcharge, ""))
    if inv.detention_amount:
        lines.append(("Detention", inv.detention_amount, inv.detention_detail or ""))
    if inv.lumper_amount:
        lines.append(("Lumper (paid at the dock)", inv.lumper_amount, ""))
    if inv.tonu_amount:
        lines.append(("Truck order not used", inv.tonu_amount, ""))
    if inv.other_amount:
        lines.append((inv.other_label or "Other", inv.other_amount, ""))
    return lines


def invoice_total(inv: Invoice) -> Decimal:
    return sum((amt for _, amt, _ in invoice_lines(inv)), Decimal("0")).quantize(Decimal("0.01"))


def _block(pdf: Pdf, x: float, y: float, title: str, rows: list[str], width: float) -> float:
    """A small labelled block of lines. Returns the y after it."""
    pdf.text(x, y, title.upper(), size=7.5, bold=True, color=MUTED)
    y += 14
    for i, row in enumerate(rows):
        for part in wrap(row, 9.5 if i else 10.5, width, bold=(i == 0)):
            pdf.text(x, y, part, size=10.5 if i == 0 else 9.5, bold=(i == 0), color=INK if i == 0 else MUTED)
            y += 13 if i == 0 else 12
    return y


def render_invoice(inv: Invoice, carrier: Carrier, load: Load) -> bytes:
    number = inv.invoice_number or "Draft"
    pdf = Pdf(title=f"Invoice {number}")

    # --- Carrier and invoice heading ---------------------------------------
    y = 64.0
    pdf.text(LEFT, y, carrier.name or "", size=17, bold=True)
    pdf.text(RIGHT, y, "INVOICE", size=20, bold=True, align="right")
    y += 17
    ids = "   ".join(p for p in (
        f"MC {carrier.mc_number}" if carrier.mc_number else "",
        f"DOT {carrier.dot_number}" if carrier.dot_number else "",
    ) if p)
    carrier_rows = [r for r in (
        *(carrier.address or "").split("\n"),
        ids,
        carrier.contact_phone or "",
        carrier.contact_email or carrier.email_address or "",
    ) if r and r.strip()]
    cy = y
    for row in carrier_rows:
        pdf.text(LEFT, cy, row.strip(), size=9.5, color=MUTED)
        cy += 12.5

    facts = [
        ("Invoice", number),
        ("Date", _date(inv.submitted_at or inv.created_at)),
        ("Terms", f"Net {inv.terms_days}" if inv.terms_days else ""),
        ("Due", _date(inv.due_at)),
        ("Load", load.load_number or ""),
        ("Reference", inv.reference or ""),
    ]
    fy = y
    for label, value in facts:
        if not value:
            continue
        pdf.text(RIGHT - 120, fy, label, size=9, color=MUTED)
        pdf.text(RIGHT, fy, value, size=9.5, bold=True, align="right")
        fy += 13
    y = max(cy, fy) + 14
    pdf.line(LEFT, y, RIGHT, y, width=1.2, color=INK)
    y += 22

    # --- Bill to and shipment ---------------------------------------------
    col_w = (RIGHT - LEFT) / 2 - 12
    bill_rows = [r for r in (
        inv.bill_to_name or load.broker_name or "",
        *(inv.bill_to_address or "").split("\n"),
        inv.bill_to_email or "",
    ) if r and r.strip()]
    by = _block(pdf, LEFT, y, "Bill to", bill_rows or ["-"], col_w)

    ship_rows = [
        "Shipment",
        f"Pickup: {load.pickup_location or ''}" + (f", {_date(load.pickup_time)}" if load.pickup_time else ""),
        f"Delivery: {load.delivery_location or ''}" + (f", {_date(load.delivery_time)}" if load.delivery_time else ""),
    ]
    if load.pickup_number:
        ship_rows.append(f"Pickup number: {load.pickup_number}")
    if load.delivery_number:
        ship_rows.append(f"Delivery number: {load.delivery_number}")
    if load.commodity:
        ship_rows.append(f"Commodity: {load.commodity}")
    sy = _block(pdf, LEFT + col_w + 24, y, "Load", ship_rows, col_w)
    y = max(by, sy) + 18

    # --- Charges -----------------------------------------------------------
    pdf.box(LEFT, y, RIGHT - LEFT, 22, SHADE)
    pdf.text(LEFT + 10, y + 14.5, "Description", size=8.5, bold=True, color=MUTED)
    pdf.text(RIGHT - 10, y + 14.5, "Amount", size=8.5, bold=True, color=MUTED, align="right")
    y += 22
    for label, amount, detail in invoice_lines(inv):
        y += 17
        pdf.text(LEFT + 10, y, label, size=10.5)
        pdf.text(RIGHT - 10, y, money(amount), size=10.5, align="right")
        if detail:
            for part in wrap(detail, 8.5, RIGHT - LEFT - 140):
                y += 12
                pdf.text(LEFT + 10, y, part, size=8.5, color=MUTED)
        y += 8
        pdf.line(LEFT, y, RIGHT, y, color=RULE)
    y += 22
    pdf.text(RIGHT - 130, y, "Total due", size=11, bold=True)
    pdf.text(RIGHT - 10, y, money(inv.total_amount if inv.total_amount is not None else invoice_total(inv)),
             size=13, bold=True, align="right")
    y += 30

    # --- Where to pay -------------------------------------------------------
    if inv.factoring_company:
        remit_rows = [inv.factoring_company, *(carrier.factoring_remit_to or "").split("\n")]
        remit_rows = [r for r in remit_rows if r and r.strip()]
        y = _block(pdf, LEFT, y, "Remit payment to", remit_rows, RIGHT - LEFT)
        y += 4
        for part in wrap(
            f"This invoice has been assigned to {inv.factoring_company}. "
            f"Pay only {inv.factoring_company}; payment to anyone else does not settle it.",
            8.5, RIGHT - LEFT,
        ):
            pdf.text(LEFT, y, part, size=8.5, color=MUTED)
            y += 11
    else:
        remit = [r for r in (carrier.name or "", *(carrier.remit_to or carrier.address or "").split("\n"))
                 if r and r.strip()]
        y = _block(pdf, LEFT, y, "Remit payment to", remit, RIGHT - LEFT)
    y += 10

    if inv.notes:
        y = _block(pdf, LEFT, y, "Notes", ["", *inv.notes.split("\n")], RIGHT - LEFT)

    pdf.text(LEFT, PAGE_H - 40, f"Please include invoice {number} with your payment.", size=8.5, color=MUTED)
    return pdf.output()
