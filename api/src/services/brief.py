"""The Olink brief: a short, plain-language read of the carrier's day, week or
month (ADR-0020).

How it stays honest:

1. **Facts are computed in code.** `build_facts` takes the loads summary
   (`services/load_summary.py`) and a few counts and formats every number the
   brief may mention.
2. **Points are written in code, not by the model.** Each point is one
   templated sentence with a tone (good / risk / next), so the parts people act
   on can never be invented.
3. **The model writes one headline, and only from the facts.** Its sentence is
   checked: every number in it must appear in the facts it was given. If one
   doesn't — or there is no API key, or the call fails — the brief uses a
   templated headline instead. A wrong number is worse than a plain sentence.

Pure apart from `write_headline`, which takes the model call as a parameter so
tests never touch the network.
"""

from __future__ import annotations

import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, Literal

Lang = Literal["en", "es"]
Tone = Literal["good", "risk", "next"]

_NUM = re.compile(r"\d[\d,]*(?:\.\d+)?")


@dataclass(frozen=True)
class Point:
    tone: Tone
    text: str


@dataclass
class Facts:
    period: str
    lang: Lang
    #: Formatted figures, e.g. {"gross": "$6,350", "loads": "5"}. Only these may appear in text.
    figures: dict[str, str] = field(default_factory=dict)
    points: list[Point] = field(default_factory=list)

    def numbers(self) -> set[str]:
        """Every number the brief is allowed to say, normalised."""
        found: set[str] = set()
        for v in [*self.figures.values(), *(p.text for p in self.points)]:
            found.update(_norm(n) for n in _NUM.findall(v))
        return found


def _norm(n: str) -> str:
    n = n.replace(",", "")
    if "." in n:
        n = n.rstrip("0").rstrip(".")
    return n


def _usd(x: float, cents: bool = False) -> str:
    return f"${x:,.2f}" if cents else f"${x:,.0f}"


_PERIOD = {
    "en": {"today": "today", "week": "this week", "month": "this month"},
    "es": {"today": "hoy", "week": "esta semana", "month": "este mes"},
}
_PREV = {
    "en": {
        "today": "yesterday at this time",
        "week": "the same point last week",
        "month": "the same point last month",
    },
    "es": {
        "today": "ayer a esta hora",
        "week": "la misma altura de la semana pasada",
        "month": "la misma altura del mes pasado",
    },
}


#: (one, many) sentence per point and language. {n} and the named fields are
#: filled from computed facts only.
_POINTS: dict[str, dict[str, tuple[str, str]]] = {
    "needs_driver": {
        "en": ("{n} booked load still needs a driver.", "{n} booked loads still need a driver."),
        "es": ("{n} carga reservada sin conductor.", "{n} cargas reservadas sin conductor."),
    },
    "approvals": {
        "en": (
            "{n} broker reply waiting for your approval.",
            "{n} broker replies waiting for your approval.",
        ),
        "es": (
            "{n} respuesta a un broker espera tu aprobación.",
            "{n} respuestas a brokers esperan tu aprobación.",
        ),
    },
    "best_lane": {
        "en": (
            "{lane} is your best lane at {rpm} a mile.",
            "{lane} is your best lane at {rpm} a mile.",
        ),
        "es": (
            "Tu mejor ruta es {lane}, a {rpm} por milla.",
            "Tu mejor ruta es {lane}, a {rpm} por milla.",
        ),
    },
    "idle": {
        "en": ("{n} driver is available with no load.", "{n} drivers are available with no load."),
        "es": ("{n} conductor disponible sin carga.", "{n} conductores disponibles sin carga."),
    },
    "offers": {
        "en": ("{n} load offer came in {period}.", "{n} load offers came in {period}."),
        "es": ("Llegó {n} oferta de carga {period}.", "Llegaron {n} ofertas de carga {period}."),
    },
}


def _say(lang: Lang, key: str, n: int, **fields: str) -> str:
    one, many = _POINTS[key][lang]
    return (one if n == 1 else many).format(n=n, **fields)


def build_facts(
    summary: dict[str, Any], pending_approvals: int, offers: int, idle_drivers: int, lang: Lang
) -> Facts:
    """Turn the loads summary and counts into formatted figures and points."""
    period = str(summary["period"])
    cur, change = summary["current"], summary["change"]
    f = Facts(period=period, lang=lang)
    f.figures["period"] = _PERIOD[lang][period]
    f.figures["compared_with"] = _PREV[lang][period]
    f.figures["loads"] = str(cur["loads"])
    f.figures["gross"] = _usd(cur["gross"])
    if cur["rate_per_mile"] is not None:
        f.figures["rate_per_mile"] = _usd(cur["rate_per_mile"], cents=True)
    if change["gross"] is not None and summary["previous"]["loads"]:
        f.figures["gross_change"] = ("+" if change["gross"] >= 0 else "-") + _usd(
            abs(change["gross"])
        )
    if change["rate_per_mile"] is not None:
        f.figures["rate_per_mile_change"] = ("+" if change["rate_per_mile"] >= 0 else "-") + _usd(
            abs(change["rate_per_mile"]), cents=True
        )
    f.figures["on_the_road"] = str(summary["on_the_road"])
    f.figures["needs_driver"] = str(summary["needs_driver"])
    f.figures["pending_approvals"] = str(pending_approvals)
    f.figures["broker_offers"] = str(offers)

    n = summary["needs_driver"]
    lanes = summary.get("lanes") or []
    top = lanes[0] if lanes and lanes[0].get("rate_per_mile") is not None else None
    if n:
        f.points.append(Point("risk", _say(lang, "needs_driver", n)))
    if pending_approvals:
        f.points.append(Point("next", _say(lang, "approvals", pending_approvals)))
    if top:
        rpm = _usd(top["rate_per_mile"], cents=True)
        f.points.append(Point("good", _say(lang, "best_lane", 1, lane=top["lane"], rpm=rpm)))
    if idle_drivers and not n:
        f.points.append(Point("risk", _say(lang, "idle", idle_drivers)))
    if offers and len(f.points) < 3:
        f.points.append(Point("next", _say(lang, "offers", offers, period=f.figures["period"])))
    f.points = f.points[:3]
    return f


def template_headline(f: Facts) -> str:
    """The headline when the model is unavailable or wrote a number it wasn't given."""
    g = f.figures
    es = f.lang == "es"
    if g["loads"] == "0":
        road = g["on_the_road"]
        if es:
            moving = (
                "Ninguna carga en camino." if road == "0"
                else "1 carga en camino." if road == "1"
                else f"{road} cargas en camino."
            )
            return f"Sin entregas {g['period']} todavía. {moving}"
        moving = (
            "No loads on the road." if road == "0"
            else "1 load on the road." if road == "1"
            else f"{road} loads on the road."
        )
        return f"No deliveries {g['period']} yet. {moving}"
    one = g["loads"] == "1"
    head = (
        f"{g['loads']} {'entrega' if one else 'entregas'} {g['period']}, {g['gross']} en bruto"
        if es
        else f"{g['loads']} {'delivery' if one else 'deliveries'} {g['period']}, {g['gross']} gross"
    )
    if "gross_change" in g:
        head += (
            f" ({g['gross_change']} frente a {g['compared_with']})"
            if es
            else f" ({g['gross_change']} vs {g['compared_with']})"
        )
    head += "."
    if "rate_per_mile" in g:
        head += (
            f" Promedio de {g['rate_per_mile']} por milla."
            if es
            else f" Averaging {g['rate_per_mile']} a mile."
        )
    return head


def headline_is_grounded(text: str, f: Facts) -> bool:
    """True when every number in `text` is one the facts contain."""
    allowed = f.numbers()
    return all(_norm(n) in allowed for n in _NUM.findall(text))


def prompt_for(f: Facts) -> str:
    lines = [f"- {k}: {v}" for k, v in f.figures.items()]
    lines += [f"- point: {p.text}" for p in f.points]
    lang = "Spanish (informal tú, US Spanish)" if f.lang == "es" else "English"
    return (
        f"Write a one- or two-sentence summary for a trucking dispatcher, in {lang}.\n"
        "Use ONLY these facts. Copy any number exactly as written; never compute, round "
        "or add numbers. No greeting, no advice about rates, no emojis, under 40 words.\n"
        + "\n".join(lines)
    )


Model = Callable[[str], Awaitable[str | None]]


async def write_headline(f: Facts, model: Model | None) -> tuple[str, bool]:
    """(headline, written_by_model). Falls back to the template on any doubt."""
    if model is not None:
        try:
            text = ((await model(prompt_for(f))) or "").strip().strip('"')
        except Exception:
            text = ""
        if text and len(text) < 400 and headline_is_grounded(text, f):
            return text, True
    return template_headline(f), False


def to_payload(f: Facts, headline: str, by_model: bool, generated_at: str) -> dict[str, Any]:
    return {
        "period": f.period,
        "lang": f.lang,
        "headline": headline,
        "points": [{"tone": p.tone, "text": p.text} for p in f.points],
        "figures": f.figures,
        "written_by_model": by_model,
        "generated_at": generated_at,
        "sources": ["loads", "inbox", "drivers"],
    }
