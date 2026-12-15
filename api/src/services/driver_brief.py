"""The driver's day and week brief (ADR-0020, driver redesign step 6).

Same rules as the Olink brief for dispatchers (services/brief.py):

1. **Facts are computed in code.** The day brief reads the driver's loads, the
   next stop, the HOS clocks and National Weather Service alerts; the week
   brief reads the pay summary (services/driver_pay.py). Every figure is
   formatted here, once.
2. **Points are templated, not generated.** Each is one sentence with a tone,
   so what a driver acts on can never be invented.
3. **The model only phrases the headline**, from those facts, and its sentence
   is thrown away if it holds any number the facts do not. No key, a failed
   call or a doubtful sentence → the templated headline.

Pure: the model call is passed in, so tests never touch the network.
"""

from __future__ import annotations

import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any, Literal

Lang = Literal["en", "es"]
Period = Literal["day", "week"]
# good = green, risk = amber, next = lilac (do this), info = plain.
Tone = Literal["good", "risk", "next", "info"]

_NUM = re.compile(r"\d[\d,]*(?:\.\d+)?")


@dataclass(frozen=True)
class Point:
    tone: Tone
    text: str


@dataclass
class Facts:
    period: Period
    lang: Lang
    #: Formatted values the brief may say, e.g. {"next_time": "8:00 AM"}.
    figures: dict[str, str] = field(default_factory=dict)
    points: list[Point] = field(default_factory=list)
    sources: list[str] = field(default_factory=list)

    def numbers(self) -> set[str]:
        found: set[str] = set()
        for v in [*self.figures.values(), *(p.text for p in self.points)]:
            found.update(_norm(n) for n in _NUM.findall(v))
        return found


def _norm(n: str) -> str:
    n = n.replace(",", "")
    if "." in n:
        n = n.rstrip("0").rstrip(".")
    return n


def is_grounded(text: str, f: Facts) -> bool:
    """True when every number in `text` appears in the facts."""
    allowed = f.numbers()
    return all(_norm(n) in allowed for n in _NUM.findall(text))


# ── Formatting (both languages, no locale database needed) ──────────────────

_WEEKDAYS = {
    "en": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
    "es": ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"],
}
_MONTHS = {
    "en": ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    "es": ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"],
}


def clock(t: datetime, lang: Lang) -> str:
    """'8:00 AM' / '8:00 a.m.'"""
    h = t.hour % 12 or 12
    am = t.hour < 12
    suffix = ("AM" if am else "PM") if lang == "en" else ("a.m." if am else "p.m.")
    return f"{h}:{t.minute:02d} {suffix}"


def day_label(d: date, lang: Lang) -> str:
    """'Monday, Oct 12' / 'lunes, 12 de oct'"""
    wd, mo = _WEEKDAYS[lang][d.weekday()], _MONTHS[lang][d.month - 1]
    return f"{wd}, {mo} {d.day}" if lang == "en" else f"{wd}, {d.day} de {mo}"


def sentence(body: str) -> str:
    """Close a sentence with one full stop, even when it ends in "a.m."."""
    return body if body.endswith(".") else body + "."


def usd(x: float) -> str:
    return f"${x:,.0f}"


def hm(mins: int) -> str:
    return f"{mins // 60}h {mins % 60:02d}m" if mins >= 60 else f"{mins}m"


def city(address: str | None) -> str | None:
    """'Baltimore, MD' from '123 Main St, Baltimore, MD 21230' (zip dropped)."""
    if not address:
        return None
    parts = [p.strip() for p in address.split(",") if p.strip()]
    if len(parts) < 2:
        return parts[0] if parts else None
    state = re.sub(r"\s*\d{5}(-\d{4})?$", "", parts[-1]).strip()
    return f"{parts[-2]}, {state}" if state else parts[-2]


# ── Day ─────────────────────────────────────────────────────────────────────


@dataclass
class DayInputs:
    first_name: str | None
    #: Local hour, for the greeting only.
    hour: int
    #: The next stop, when the driver has a live load.
    next_kind: Literal["pickup", "delivery"] | None = None
    next_city: str | None = None
    next_time: datetime | None = None
    #: The appointment is today (local), so the time reads without a weekday.
    next_is_today: bool = True
    at_stop: bool = False
    #: Road miles to the next stop (Directions), when known.
    route_miles: float | None = None
    #: The load's own miles and destination, for "then 420 mi to Columbus".
    load_miles: int | None = None
    dest_city: str | None = None
    #: Pickups scheduled today (local) across the driver's loads.
    pickups_today: int = 0
    #: Assigned loads not started yet, after the current one.
    queued: int = 0
    hos_source: str | None = None
    drive_left_min: int | None = None
    drive_limit_min: int | None = None
    alerts: list[tuple[str, str]] = field(default_factory=list)  # (event, area)


_GREETING = {
    "en": ("Good morning", "Good afternoon", "Good evening"),
    "es": ("Buenos días", "Buenas tardes", "Buenas noches"),
}


def _greeting(i: DayInputs, lang: Lang) -> str:
    g = _GREETING[lang][0 if i.hour < 12 else 1 if i.hour < 18 else 2]
    return f"{g}, {i.first_name}." if i.first_name else f"{g}."


def build_day_facts(i: DayInputs, lang: Lang) -> Facts:
    es = lang == "es"
    f = Facts(period="day", lang=lang, sources=["loads"])
    g = f.figures
    g["greeting"] = _greeting(i, lang)
    g["pickups_today"] = str(i.pickups_today)
    g["queued_loads"] = str(i.queued)

    if i.next_kind and i.next_city:
        g["next_stop"] = i.next_city
        g["next_kind"] = (
            ("recogida" if i.next_kind == "pickup" else "entrega") if es else i.next_kind
        )
        if i.next_time:
            t = clock(i.next_time, lang)
            g["next_time"] = t if i.next_is_today else f"{day_label(i.next_time.date(), lang)}, {t}"
        if i.route_miles is not None and not i.at_stop:
            g["miles_to_next"] = f"{round(i.route_miles):,} mi"
            f.sources.append("gps")
        if i.load_miles and i.dest_city and i.next_kind == "pickup":
            g["load_miles"] = f"{i.load_miles:,} mi"
            g["destination"] = i.dest_city

        # 1. The next stop. Built without its full stop, so a time ending in
        # "a.m." never gets a second one.
        if i.at_stop:
            body = (
                f"Estás en la {g['next_kind']} en {i.next_city}"
                if es
                else f"You are at the {g['next_kind']} in {i.next_city}"
            )
        elif "next_time" in g:
            body = (
                f"{g['next_kind'].capitalize()} en {i.next_city} a las {g['next_time']}"
                if es
                else f"{g['next_kind'].capitalize()} in {i.next_city} at {g['next_time']}"
            )
        else:
            body = (
                f"Siguiente: {g['next_kind']} en {i.next_city}"
                if es
                else f"Next: {g['next_kind']} in {i.next_city}"
            )
        if "miles_to_next" in g:
            body += f", a {g['miles_to_next']}" if es else f", {g['miles_to_next']} away"
        text = sentence(body)
        f.points.append(Point("next", text))

    # 2. Weather on the route (NWS) — the event and area only, never a forecast figure.
    if i.alerts:
        event, area = i.alerts[0]
        where = f" ({area})" if area else ""
        f.points.append(Point(
            "risk",
            f"Alerta del clima en tu ruta: {event}{where}."
            if es
            else f"Weather alert on your route: {event}{where}.",
        ))
        g["weather_alert"] = event
        f.sources.append("weather")

    # 3. Hours of service, only from an ELD reading.
    if i.hos_source == "eld" and i.drive_left_min is not None:
        f.sources.append("eld")
        if i.drive_limit_min and i.drive_left_min >= i.drive_limit_min:
            g["drive_clock"] = "full" if not es else "completo"
            f.points.append(Point(
                "good",
                "Tu reloj de conducción está completo." if es else "Your drive clock is full.",
            ))
        else:
            g["drive_left"] = hm(i.drive_left_min)
            low = i.drive_left_min < 120
            f.points.append(Point(
                "risk" if low else "info",
                f"Reloj de conducción: quedan {g['drive_left']}."
                if es
                else f"Drive clock: {g['drive_left']} left.",
            ))

    # 4. The leg after the pickup.
    if "load_miles" in g and len(f.points) < 3:
        f.points.append(Point(
            "info",
            f"Luego {g['load_miles']} hasta {g['destination']}."
            if es
            else f"Then {g['load_miles']} to {g['destination']}.",
        ))
    f.points = f.points[:3]
    return f


def template_day_headline(f: Facts, i: DayInputs) -> str:
    g, es = f.figures, f.lang == "es"
    head = g["greeting"]
    if "next_stop" not in g:
        return head + (
            " Aún no tienes carga asignada; despacho te enviará un mensaje."
            if es
            else " No load assigned yet; dispatch will text you."
        )
    # Only an upcoming pickup reads as "pickup today"; a driver already
    # rolling to the delivery hears about the delivery.
    n = i.pickups_today if i.next_kind == "pickup" else 0
    if n == 1:
        if es:
            when = f" a las {g['next_time']}" if "next_time" in g else ""
            return head + sentence(f" Una recogida hoy: {g['next_stop']}{when}")
        when = f" at {g['next_time']}" if "next_time" in g else ""
        return head + sentence(f" One pickup today: {g['next_stop']}{when}")
    if n > 1:
        return head + (
            f" {n} recogidas hoy; la siguiente en {g['next_stop']}."
            if es
            else f" {n} pickups today; the next is {g['next_stop']}."
        )
    return head + (
        f" Siguiente {g['next_kind']}: {g['next_stop']}."
        if es
        else f" Next {g['next_kind']}: {g['next_stop']}."
    )


# ── Week ────────────────────────────────────────────────────────────────────


def build_week_facts(summary: dict[str, Any], lang: Lang) -> Facts:
    """From the pay summary (services/driver_pay.py)."""
    es = lang == "es"
    w, last = summary["this_week"], summary["last_week"]
    f = Facts(period="week", lang=lang, sources=["loads", "pay"])
    g = f.figures
    g["loads"] = str(w["loads"])
    g["delivered"] = str(w["delivered"])
    g["miles"] = f"{w['miles']:,}"
    g["estimated_pay"] = usd(w["net"])
    g["payday"] = day_label(date.fromisoformat(summary["pays_on"]), lang)
    if w["loads"]:
        f.points.append(Point(
            "good",
            f"Pago estimado {g['estimated_pay']}, se paga el {g['payday']}."
            if es
            else f"Estimated pay {g['estimated_pay']}, paid {g['payday']}.",
        ))
    if last["loads"] or w["loads"]:
        change = float(summary["change"])
        g["change"] = ("+" if change >= 0 else "-") + usd(abs(change))
        if change > 0:
            f.points.append(Point(
                "good",
                f"{usd(change)} más que la semana pasada."
                if es
                else f"{usd(change)} more than last week.",
            ))
        elif change < 0:
            f.points.append(Point(
                "info",
                f"{usd(-change)} menos que la semana pasada."
                if es
                else f"{usd(-change)} less than last week.",
            ))
    if summary.get("fee_rate_missing") and w["gross"]:
        f.points.append(Point(
            "info",
            "Tu tarifa de despacho aún no está configurada."
            if es
            else "Your dispatch fee rate is not set yet.",
        ))
    if summary.get("pay_rate_missing") and w["loads"]:
        f.points.append(Point(
            "info",
            "Tu tarifa de pago aún no está configurada, así que tu pago estimado es $0."
            if es
            else "Your pay rate is not set yet, so your estimated pay is $0.",
        ))
    f.points = f.points[:3]
    return f


def template_week_headline(f: Facts) -> str:
    g, es = f.figures, f.lang == "es"
    if g["loads"] == "0":
        return "Aún no hay cargas esta semana." if es else "No loads this week yet."
    loads = "carga" if g["loads"] == "1" else "cargas"
    word = "load" if g["loads"] == "1" else "loads"
    return (
        f"Esta semana: {g['loads']} {loads}, {g['miles']} mi, pago estimado {g['estimated_pay']}."
        if es
        else f"This week: {g['loads']} {word}, {g['miles']} mi, "
        f"about {g['estimated_pay']} estimated pay."
    )


# ── Headline ────────────────────────────────────────────────────────────────


def prompt_for(f: Facts) -> str:
    lines = [f"- {k}: {v}" for k, v in f.figures.items()]
    lines += [f"- point: {p.text}" for p in f.points]
    lang = "Spanish (informal tú, US Spanish)" if f.lang == "es" else "English"
    what = "their day" if f.period == "day" else "their week"
    return (
        f"Write one or two short sentences for a truck driver about {what}, in {lang}.\n"
        "Use ONLY these facts. Copy any number or time exactly as written; never compute, "
        "round or add numbers. Start with the greeting if one is given. No advice about "
        "driving, speed or rates, no emojis, under 35 words.\n" + "\n".join(lines)
    )


Model = Callable[[str], Awaitable[str | None]]


async def write_text(f: Facts, template: str, model: Model | None) -> tuple[str, bool]:
    """(text, written_by_model). The template wins on any doubt."""
    if model is not None:
        try:
            text = ((await model(prompt_for(f))) or "").strip().strip('"')
        except Exception:
            text = ""
        if text and len(text) < 300 and is_grounded(text, f):
            return text, True
    return template, False


def to_payload(f: Facts, text: str, by_model: bool, generated_at: str) -> dict[str, Any]:
    return {
        "period": f.period,
        "lang": f.lang,
        "text": text,
        "points": [{"tone": p.tone, "text": p.text} for p in f.points],
        "figures": f.figures,
        "sources": f.sources,
        "written_by_model": by_model,
        "generated_at": generated_at,
    }
