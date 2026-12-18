"""The invoice a carrier sends a broker (or its factoring company), as a PDF.

This is the carrier's own document, so it carries the carrier's name, numbers,
logo and brand colour (src/services/branding.py) and no Olink branding. Everything printed comes from the invoice row
(the amounts were copied from the load when the invoice was made) and the
carrier's billing settings. Nothing is filled in with sample text: a missing
address is left out, not invented.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal

from src.db.models import Broker, Carrier, Invoice, Load, LoadStop
from src.services.branding import color_tuple
from src.services.pdf_lite import PAGE_H, PAGE_W, Pdf, PdfImage

# Olink's printed-document look: the same colours, type and layout as the pay
# statement template (operator-dashboard/src/lib/payStatement.ts, ADR-0016), so
# an invoice and a settlement from the same carrier read as one set.
VIOLET = (109, 40, 217)       # --violet   #6d28d9: the carrier's name, unless it set its own colour
VIOLET_SOFT = (124, 58, 237)  # --violet-soft #7c3aed: the invoice number
TINT = (239, 234, 255)        # --tint     #efeaff: the amount panel, the due chip
INK = (17, 17, 20)            # --ink      #111114
BODY = (58, 58, 68)           # --body     #3a3a44
MUTED = (107, 107, 118)       # --muted    #6b6b76
RULE = (217, 214, 227)        # --line     #d9d6e3
OK, OK_BG = (4, 120, 87), (209, 250, 229)      # paid chip
WARN, WARN_BG = (180, 83, 9), (254, 243, 199)  # void chip
LEFT = 44.0
RIGHT = PAGE_W - 44.0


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


def invoice_email(inv: Invoice, carrier: Carrier, load: Load, has_docs: bool, opening: str | None = None) -> str:
    """The email that carries the invoice PDF, in the same words as the PDF.

    `opening` is the office's own message, when it wrote one; it takes the place of
    the first sentence, and the invoice facts and the carrier's sign-off follow it."""
    number = inv.invoice_number or "Draft"
    ref = load.load_number or number
    route = " to ".join(p for p in (load.pickup_location, load.delivery_location) if p)
    first = opening.strip() if opening and opening.strip() else (
        f"Please find attached invoice {number} for load {ref}"
        + (f" ({route})" if route else "")
        + (", with its documents." if has_docs else ".")
    )
    total = inv.total_amount if inv.total_amount is not None else invoice_total(inv)
    facts = [f"Amount due: {money(total)}"]
    if inv.due_at:
        facts.append(f"Due: {_date(inv.due_at)}" + (f" (Net {inv.terms_days})" if inv.terms_days else ""))
    if inv.reference:
        facts.append(f"Reference: {inv.reference}")
    if inv.factoring_company:
        facts.append(
            f"Pay to: {inv.factoring_company}. This invoice has been assigned to {inv.factoring_company}; "
            "payment to anyone else does not settle it."
        )
    ids = " · ".join(p for p in (
        f"MC {carrier.mc_number}" if carrier.mc_number else "",
        f"DOT {carrier.dot_number}" if carrier.dot_number else "",
    ) if p)
    sign = [r for r in (carrier.name or "", ids, carrier.contact_phone or "") if r]
    own = bool(opening and opening.strip())
    parts = [
        *([] if own else ["Hello,"]),  # the office's own message has its own greeting
        first,
        "\n".join(facts),
        f"Please include invoice {number} with your payment.",
        "Thank you,\n" + "\n".join(sign) if sign else "Thank you.",
    ]
    return "\n\n".join(parts)


def _chip(pdf: Pdf, right: float, baseline: float, label: str,
          fg: tuple[int, int, int], bg: tuple[int, int, int]) -> None:
    """A pill-shaped status label whose right edge is at `right`."""
    w = pdf.width(label, 8.5, bold=True) + 20
    pdf.round_box(right - w, baseline - 12.5, w, 18, 9, bg)
    pdf.text(right - 10, baseline, label, size=8.5, bold=True, color=fg, align="right")


def _section_head(pdf: Pdf, x: float, right: float, y: float, title: str, total: str = "") -> float:
    """A 15 pt heading with an optional figure on the right and a rule under it. Returns the y after."""
    pdf.text(x, y, title, size=15, bold=True, color=INK)
    if total:
        pdf.text(right, y, total, size=15, bold=True, color=INK, align="right")
    y += 7
    pdf.line(x, y, right, y, width=1.5, color=INK)
    return y


def _status_chip(
    inv: Invoice, accent: tuple[int, int, int] = VIOLET
) -> tuple[str, tuple[int, int, int], tuple[int, int, int]] | None:
    if inv.status == "paid":
        return (f"Paid {_date(inv.paid_at)}".strip(), OK, OK_BG)
    if inv.status == "void":
        return ("Void", WARN, WARN_BG)
    if inv.due_at:
        return (f"Due {_date(inv.due_at)}", accent, TINT if accent == VIOLET else _tint(accent))
    return None


def _tint(color: tuple[int, int, int]) -> tuple[int, int, int]:
    """A pale wash of the carrier's colour (12% on white), for the due chip."""
    r, g, b = color
    return (round(255 - (255 - r) * 0.12), round(255 - (255 - g) * 0.12), round(255 - (255 - b) * 0.12))


# The logo sits in a box this size at the top left, scaled to fit, never stretched.
LOGO_BOX_W, LOGO_BOX_H = 170.0, 48.0


def logo_fit(img: PdfImage) -> tuple[float, float]:
    """Width and height in points for the logo inside LOGO_BOX_W x LOGO_BOX_H."""
    scale = min(LOGO_BOX_W / img.width, LOGO_BOX_H / img.height)
    return img.width * scale, img.height * scale


EQUIPMENT = {
    "dry_van": "Dry van", "reefer": "Reefer", "flatbed": "Flatbed", "step_deck": "Step deck",
    "power_only": "Power only", "other": "Other",
}
MAX_STOPS = 6


def _rows(*values: str | None) -> list[str]:
    """Non-empty lines, with multi-line values (addresses) split into their lines."""
    out: list[str] = []
    for v in values:
        for r in (v or "").split("\n"):
            if r.strip():
                out.append(r.strip())
    return out


def sender_rows(carrier: Carrier) -> list[str]:
    """The carrier's own details under its name, in print order."""
    ids = " · ".join(p for p in (
        f"MC {carrier.mc_number}" if carrier.mc_number else "",
        f"USDOT {carrier.dot_number}" if carrier.dot_number else "",
    ) if p)
    return _rows(carrier.address, ids, carrier.contact_phone, carrier.contact_email or carrier.email_address)


def recipient_rows(inv: Invoice, broker: Broker | None) -> list[str]:
    """The broker's details under its name, in print order. The invoice's own
    bill-to fields win; the saved broker fills what they leave out."""
    address = inv.bill_to_address or (broker.billing_address if broker else None)
    mc = f"MC {broker.mc_number}" if broker and broker.mc_number else ""
    attn = f"Attn: {broker.contact_name}" if broker and broker.contact_name else ""
    phone = broker.phone if broker and broker.phone else ""
    email = inv.bill_to_email or (broker.billing_email or broker.email if broker else None)
    return _rows(address, mc, attn, phone, email)


def _stop_rows(load: Load, stops: list[LoadStop] | None) -> list[tuple[str, str, str, str]]:
    """(kind, place, date, reference) for each stop. A load saved before stops
    existed prints its pickup and delivery."""
    out: list[tuple[str, str, str, str]] = []
    if stops:
        pickups = sum(1 for s in stops if s.kind == "pickup")
        drops = sum(1 for s in stops if s.kind != "pickup")
        p = d = 0
        for s in stops:
            if s.kind == "pickup":
                p += 1
                kind = "Pickup" + (f" {p}" if pickups > 1 else "")
                when = s.departed_at or s.arrived_at or s.appt_start
            else:
                d += 1
                kind = "Delivery" + (f" {d}" if drops > 1 else "")
                when = s.arrived_at or s.departed_at or s.appt_start
            out.append((kind, s.location or "", _date(when), s.reference or ""))
        return out
    if load.pickup_location:
        out.append(("Pickup", load.pickup_location, _date(load.pickup_time), load.pickup_number or ""))
    if load.delivery_location:
        out.append(("Delivery", load.delivery_location, _date(load.delivery_time), load.delivery_number or ""))
    return out


def invoice_details(inv: Invoice, load: Load, rate_con_number: str | None = None) -> list[tuple[str, str]]:
    """(label, value) for the invoice facts row, in print order."""
    issued = inv.submitted_at or inv.created_at
    rows = [
        ("Invoice date", _date(issued)),
        ("Due date", _date(inv.due_at)),
        ("Terms", f"Net {inv.terms_days}" if inv.terms_days else ""),
        ("Load", load.load_number or ""),
    ]
    if inv.reference and inv.reference != load.load_number:
        rows.append(("Broker ref / PO", inv.reference))
    if rate_con_number and rate_con_number not in (load.load_number, inv.reference):
        rows.append(("Rate con", rate_con_number))
    return [(k, v) for k, v in rows if v]


def print_gaps(inv: Invoice, carrier: Carrier, broker: Broker | None) -> list[str]:
    """What a broker expects on an invoice that this one will print without.
    Keys, in the order the office should fix them."""
    gaps: list[str] = []
    if not (carrier.address or "").strip():
        gaps.append("company_address")
    if not (carrier.mc_number or carrier.dot_number):
        gaps.append("company_mc_dot")
    if not (carrier.contact_phone or "").strip():
        gaps.append("company_phone")
    if not (carrier.contact_email or carrier.email_address or "").strip():
        gaps.append("company_email")
    if not (inv.bill_to_address or (broker.billing_address if broker else None) or "").strip():
        gaps.append("broker_address")
    return gaps


def _party(pdf: Pdf, x: float, width: float, y: float, label: str, name: str, rows: list[str]) -> float:
    """A labelled block: small caps label, the name in bold, then its rows. Returns the y after."""
    pdf.text(x, y, label, size=7.5, bold=True, color=MUTED)
    y += 18
    for part in pdf.wrap(name or "-", 14, width, bold=True):
        pdf.text(x, y, part, size=14, bold=True, color=INK)
        y += 16
    y += 1
    for row in rows:
        for part in pdf.wrap(row, 9.5, width):
            pdf.text(x, y, part, size=9.5, color=BODY)
            y += 12.5
    return y


def render_invoice(
    inv: Invoice,
    carrier: Carrier,
    load: Load,
    broker: Broker | None = None,
    stops: list[LoadStop] | None = None,
    rate_con_number: str | None = None,
    logo: PdfImage | None = None,
) -> bytes:
    number = inv.invoice_number or "Draft"
    pdf = Pdf(title=f"Invoice {number}", family="plex")
    total = inv.total_amount if inv.total_amount is not None else invoice_total(inv)
    accent = color_tuple(getattr(carrier, "brand_color", None))

    # --- Top: whose document it is on the left, what it is on the right ------
    y = 50.0
    ty = y + 2
    if logo is not None:
        # The logo, then the name under it a size smaller: the logo leads.
        lw, lh = logo_fit(logo)
        pdf.image(LEFT, y - 12, lw, lh, logo)
        ty = y - 12 + lh + 16
        for part in pdf.wrap(carrier.name or "", 13, 300, bold=True):
            pdf.text(LEFT, ty, part, size=13, bold=True, color=accent)
            ty += 15
    else:
        for part in pdf.wrap(carrier.name or "", 18, 300, bold=True):
            pdf.text(LEFT, ty, part, size=18, bold=True, color=accent)
            ty += 20
    pdf.text(RIGHT, y + 2, "INVOICE", size=18, bold=True, color=INK, align="right")
    pdf.text(
        RIGHT, y + 20, number, size=12, bold=True,
        color=VIOLET_SOFT if accent == VIOLET else accent, align="right",
    )
    chip = _status_chip(inv, accent)
    if chip:
        _chip(pdf, RIGHT, y + 42, *chip)
    y = max(ty, y + 48) + 10

    # --- From and Bill to ------------------------------------------------------
    mid = (LEFT + RIGHT) / 2
    col = mid - 22 - LEFT
    ly = _party(pdf, LEFT, col, y, "FROM", carrier.name or "", sender_rows(carrier))
    bill_name = inv.bill_to_name or (broker.company_name if broker else None) or load.broker_name or "-"
    ry = _party(pdf, mid + 22, RIGHT - mid - 22, y, "BILL TO", bill_name, recipient_rows(inv, broker))
    y = max(ly, ry) + 10

    # --- Invoice details, in a row of label over value --------------------------
    details = invoice_details(inv, load, rate_con_number)
    if details:
        pdf.line(LEFT, y, RIGHT, y, width=1, color=RULE)
        y += 18
        per = (RIGHT - LEFT) / max(len(details), 4)
        for i, (label, value) in enumerate(details):
            x = LEFT + i * per
            pdf.text(x, y, label.upper(), size=7, bold=True, color=MUTED)
            pdf.text(x, y + 14, pdf.wrap(value, 10.5, per - 8, bold=True)[0], size=10.5, bold=True, color=INK)
        y += 26
        pdf.line(LEFT, y, RIGHT, y, width=1, color=RULE)
    y += 14

    # --- The panel: amount due, the shipment, the charges ----------------------
    panel_top = y
    under = pdf.mark()
    px, pr = LEFT + 26, RIGHT - 26
    y += 16 + 22
    pdf.text(px, y, "Paid" if inv.status == "paid" else "Amount due", size=13, bold=True, color=BODY)
    pdf.text(pr, y, money(total), size=24, bold=True, color=INK, align="right")
    y += 12
    pdf.line(px, y, pr, y, width=1.5, color=INK)

    # Shipment: each stop on its own row, then the load's facts.
    y += 24
    y = _section_head(pdf, px, pr, y, "Shipment")
    rows = _stop_rows(load, stops)
    shown = rows[:MAX_STOPS]
    kx, dx, rx = px, px + 82, pr
    for kind, place, when, ref in shown:
        y += 17
        pdf.text(kx, y, kind, size=9.5, bold=True, color=INK)
        right_bits = " · ".join(p for p in (when, f"Ref {ref}" if ref else "") if p)
        rw = pdf.width(right_bits, 9.5) if right_bits else 0
        lines = pdf.wrap(place, 10, rx - dx - rw - 16) or [""]
        pdf.text(dx, y, lines[0], size=10, color=BODY)
        if right_bits:
            pdf.text(rx, y, right_bits, size=9.5, color=BODY, align="right")
        for extra in lines[1:]:
            y += 12.5
            pdf.text(dx, y, extra, size=10, color=BODY)
    if len(rows) > MAX_STOPS:
        y += 15
        pdf.text(dx, y, f"and {len(rows) - MAX_STOPS} more stops", size=9, color=MUTED)
    facts = [(label, value) for label, value in (
        ("Equipment", EQUIPMENT.get(load.equipment_type or "", (load.equipment_type or "").replace("_", " ").capitalize())),
        ("Weight", f"{load.weight_lbs:,} lb" if load.weight_lbs else ""),
        ("Miles", f"{load.miles:,}" if load.miles else ""),
        ("Commodity", load.commodity or ""),
    ) if value]
    if facts:
        y += 24
        per = (pr - px) / 4
        for i, (label, value) in enumerate(facts):
            x = px + i * per
            pdf.text(x, y, pdf.wrap(value, 10.5, per - 8, bold=True)[0], size=10.5, bold=True, color=INK)
            pdf.text(x, y + 13, label, size=9, color=BODY)
        y += 13

    # Charges.
    y += 26
    y = _section_head(pdf, px, pr, y, "Charges", money(total))
    for label, amount, detail in invoice_lines(inv):
        y += 18
        pdf.text(px, y, label, size=11, color=INK)
        pdf.text(pr, y, money(amount), size=11, bold=True, color=INK, align="right")
        if detail:
            for part in pdf.wrap(detail, 8.5, pr - px - 120):
                y += 11.5
                pdf.text(px, y, part, size=8.5, color=MUTED)
    y += 14
    pdf.round_box(LEFT, panel_top, RIGHT - LEFT, y - panel_top, 6, TINT if accent == VIOLET else _tint(accent), at=under)

    # --- Where to pay, and the sum ------------------------------------------
    # Keep the remit-to, the total and the notes together, on a new page if
    # the shipment ran long.
    remit_lines = 1 + len(_rows(carrier.factoring_remit_to if inv.factoring_company else (carrier.remit_to or carrier.address)))
    note_lines = len(pdf.wrap(f"Notes: {inv.notes}", 9.5, RIGHT - LEFT)) if inv.notes else 0
    need = 24 + 22 + max(14 * remit_lines + (30 if inv.factoring_company else 0), 80) + 26 + 12.5 * note_lines
    if y + need > PAGE_H - 52:
        pdf.add_page()
        y = 30.0
    y += 24
    top = y
    ly = _section_head(pdf, LEFT, mid - 22, y, "Remit to")
    if inv.factoring_company:
        remit = [inv.factoring_company, *(carrier.factoring_remit_to or "").split("\n")]
    else:
        remit = [carrier.name or "", *(carrier.remit_to or carrier.address or "").split("\n")]
    remit = [r.strip() for r in remit if r and r.strip()]
    ly += 4
    for i, row in enumerate(remit):
        for part in pdf.wrap(row, 10.5, mid - 22 - LEFT, bold=(i == 0)):
            ly += 14
            pdf.text(LEFT, ly, part, size=10.5, bold=(i == 0), color=INK if i == 0 else BODY)
    if inv.factoring_company:
        ly += 8
        for part in (
            f"This invoice has been assigned to {inv.factoring_company}.",
            f"Pay only {inv.factoring_company}; payment to anyone else does not settle it.",
        ):
            for piece in pdf.wrap(part, 8.5, mid - 22 - LEFT):
                ly += 11
                pdf.text(LEFT, ly, piece, size=8.5, color=MUTED)

    rx = mid + 22
    ry = _section_head(pdf, rx, RIGHT, y, "Summary")
    summary = [(label, value) for label, value in (
        ("Invoice", number),
        ("Due", _date(inv.due_at)),
    ) if value]
    for label, value in summary:
        ry += 19
        pdf.text(rx, ry, label, size=10.5, color=BODY)
        pdf.text(RIGHT, ry, value, size=10.5, color=BODY, align="right")
    ry += 12
    pdf.line(rx, ry, RIGHT, ry, width=1.5, color=INK)
    ry += 18
    pdf.text(rx, ry, "Paid" if inv.status == "paid" else "Total due", size=13, bold=True, color=INK)
    pdf.text(RIGHT, ry, money(total), size=13, bold=True, color=INK, align="right")
    pdf.line(mid, top - 12, mid, max(ly, ry) + 4, width=1, color=RULE)
    y = max(ly, ry) + 26

    # --- Notes ----------------------------------------------------------------
    if inv.notes:
        lines = pdf.wrap(f"Notes: {inv.notes}", 9.5, RIGHT - LEFT)
        for i, part in enumerate(lines):
            if y > PAGE_H - 90:
                pdf.add_page()
                y = 56.0
            if i == 0 and part.startswith("Notes:"):
                pdf.text(LEFT, y, "Notes:", size=9.5, bold=True, color=BODY)
                pdf.text(LEFT + pdf.width("Notes: ", 9.5, bold=True), y, part[len("Notes:"):].lstrip(),
                         size=9.5, color=BODY)
            else:
                pdf.text(LEFT, y, part, size=9.5, color=BODY)
            y += 12.5

    # --- Foot -------------------------------------------------------------------
    fy = PAGE_H - 46
    pdf.line(LEFT, fy, RIGHT, fy, width=1, color=RULE)
    fy += 14
    thanks = f"Please include invoice {number} with your payment. Thank you for your business."
    pdf.text(LEFT, fy, thanks, size=8.5, color=MUTED)
    return pdf.output()
