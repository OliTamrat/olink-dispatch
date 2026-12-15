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
from src.services.pdf_lite import PAGE_H, PAGE_W, Pdf

# Olink's printed-document look: the same colours, type and layout as the pay
# statement template (operator-dashboard/src/lib/payStatement.ts, ADR-0016), so
# an invoice and a settlement from the same carrier read as one set.
VIOLET = (109, 40, 217)       # --violet   #6d28d9: the carrier's name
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


def _status_chip(inv: Invoice) -> tuple[str, tuple[int, int, int], tuple[int, int, int]] | None:
    if inv.status == "paid":
        return (f"Paid {_date(inv.paid_at)}".strip(), OK, OK_BG)
    if inv.status == "void":
        return ("Void", WARN, WARN_BG)
    if inv.due_at:
        return (f"Due {_date(inv.due_at)}", VIOLET, TINT)
    return None


def render_invoice(inv: Invoice, carrier: Carrier, load: Load) -> bytes:
    number = inv.invoice_number or "Draft"
    pdf = Pdf(title=f"Invoice {number}", family="plex")
    total = inv.total_amount if inv.total_amount is not None else invoice_total(inv)

    # --- Top: what this is on the left, whose it is on the right -----------
    y = 52.0
    pdf.text(LEFT, y, "Invoice", size=13, bold=True, color=INK)
    pdf.text(LEFT + pdf.width("Invoice ", 13, bold=True), y, number, size=13, bold=True, color=VIOLET_SOFT)
    issued = [p for p in (
        f"Issued {_date(inv.submitted_at or inv.created_at)}" if (inv.submitted_at or inv.created_at) else "",
        f"Net {inv.terms_days}" if inv.terms_days else "",
        f"Due {_date(inv.due_at)}" if inv.due_at else "",
    ) if p]
    if issued:
        pdf.text(LEFT, y + 16, " · ".join(issued), size=9.5, color=MUTED)

    ids = " · ".join(p for p in (
        f"MC {carrier.mc_number}" if carrier.mc_number else "",
        f"DOT {carrier.dot_number}" if carrier.dot_number else "",
    ) if p)
    by = y + 2
    for part in pdf.wrap(carrier.name or "", 16, 250, bold=True):
        pdf.text(RIGHT, by, part, size=16, bold=True, color=VIOLET, align="right")
        by += 18
    if ids:
        pdf.text(RIGHT, by - 3, ids, size=8.5, color=MUTED, align="right")
        by += 10
    y = max(y + 16, by) + 26

    # --- Who it is billed to, and where it stands --------------------------
    pdf.text(LEFT, y, "BILL TO", size=7.5, bold=True, color=MUTED)
    y += 22
    bill_name = inv.bill_to_name or load.broker_name or "-"
    for part in pdf.wrap(bill_name, 20, RIGHT - LEFT - 150, bold=True):
        pdf.text(LEFT, y, part, size=20, bold=True, color=INK)
        y += 22
    sub = [r.strip() for r in (*(inv.bill_to_address or "").split("\n"), inv.bill_to_email or "") if r and r.strip()]
    if sub:
        y -= 4
        for part in pdf.wrap(" · ".join(sub), 10, RIGHT - LEFT - 150):
            pdf.text(LEFT, y, part, size=10, color=MUTED)
            y += 13
    chip = _status_chip(inv)
    if chip:
        _chip(pdf, RIGHT, y - 13, *chip)
    y += 10

    # --- The panel: amount due, the load, the charges ----------------------
    panel_top = y
    under = pdf.mark()
    px, pr = LEFT + 26, RIGHT - 26
    y += 18 + 24
    pdf.text((LEFT + RIGHT) / 2, y, money(total), size=24, bold=True, color=INK, align="center")
    y += 17
    pdf.text((LEFT + RIGHT) / 2, y, "Paid" if inv.status == "paid" else "Amount due",
             size=10.5, color=BODY, align="center")
    y += 14
    pdf.line(px, y, pr, y, width=1.5, color=INK)

    # The load, with its facts in a two-by-two grid on the right.
    y += 26
    half = (pr - px) * 0.42
    ty = y
    pdf.text(px, ty, f"Load {load.load_number}" if load.load_number else "Load", size=15, bold=True, color=INK)
    ty += 17
    route = " to ".join(p for p in (load.pickup_location, load.delivery_location) if p)
    for part in pdf.wrap(route, 10.5, half - 10):
        pdf.text(px, ty, part, size=10.5, color=BODY)
        ty += 14
    if load.commodity:
        for part in pdf.wrap(load.commodity, 9.5, half - 10):
            pdf.text(px, ty, part, size=9.5, color=MUTED)
            ty += 12
    stats = [(v, label) for v, label in (
        (_date(load.pickup_time), "Picked up"),
        (_date(load.delivery_time), "Delivered"),
        (load.pickup_number or "", "Pickup number"),
        (load.delivery_number or "", "Delivery number"),
        (inv.reference or "", "Reference"),
    ) if v][:4]
    sx, col = px + half + 18, (pr - (px + half + 18)) / 2
    sy = y - 4
    for i, (value, label) in enumerate(stats):
        cx = sx + (i % 2) * col
        ry = sy + (i // 2) * 34
        pdf.text(cx, ry, pdf.wrap(value, 11, col - 8, bold=True)[0], size=11, bold=True, color=INK)
        pdf.text(cx, ry + 13, label, size=9.5, color=BODY)
    y = max(ty, sy + ((len(stats) + 1) // 2) * 34) + 12

    # Charges.
    y += 6
    y = _section_head(pdf, px, pr, y, "Charges", money(total))
    for label, amount, detail in invoice_lines(inv):
        y += 18
        pdf.text(px, y, label, size=11, color=INK)
        pdf.text(pr, y, money(amount), size=11, bold=True, color=INK, align="right")
        if detail:
            for part in pdf.wrap(detail, 8.5, pr - px - 120):
                y += 11.5
                pdf.text(px, y, part, size=8.5, color=MUTED)
    y += 18
    pdf.round_box(LEFT, panel_top, RIGHT - LEFT, y - panel_top, 6, TINT, at=under)

    # --- Where to pay, and the sum ------------------------------------------
    y += 28
    mid = (LEFT + RIGHT) / 2
    top = y
    ly = _section_head(pdf, LEFT, mid - 22, y, "Pay to")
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
    rows = [(label, value) for label, value in (
        ("Invoice", number),
        ("Load", load.load_number or ""),
        ("Terms", f"Net {inv.terms_days}" if inv.terms_days else ""),
        ("Due", _date(inv.due_at)),
    ) if value]
    for label, value in rows:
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
    fy = PAGE_H - 58
    pdf.line(LEFT, fy, RIGHT, fy, width=1.5, color=INK)
    contact = [p.strip() for p in (
        ", ".join(r.strip() for r in (carrier.address or "").split("\n") if r.strip()),
        carrier.contact_phone or "",
        carrier.contact_email or carrier.email_address or "",
        ids,
    ) if p and p.strip()]
    fy += 13
    name = carrier.name or ""
    if name:
        pdf.text(LEFT, fy, name, size=8, bold=True, color=BODY)
    rest = " · ".join(contact)
    if rest:
        x = LEFT + (pdf.width(name + " · ", 8, bold=True) if name else 0)
        for i, part in enumerate(pdf.wrap(rest, 8, RIGHT - x)):
            pdf.text(x if i == 0 else LEFT, fy + i * 11, part, size=8, color=MUTED)
        fy += 11 * (len(pdf.wrap(rest, 8, RIGHT - x)) - 1)
    pdf.text(LEFT, fy + 12, f"Please include invoice {number} with your payment.", size=8, color=MUTED)
    return pdf.output()
