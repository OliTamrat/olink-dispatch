"""The Olink brief must never say a number it was not given (ADR-0020)."""

import asyncio

import pytest
from typing import Any

from src.services.brief import (
    build_facts,
    headline_is_grounded,
    template_headline,
    write_headline,
)


def summary(**over: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "period": "week",
        "current": {"gross": 6350.0, "loads": 5, "miles": 1080, "rate_per_mile": 5.88},
        "previous": {"gross": 6325.0, "loads": 5, "miles": 1040, "rate_per_mile": 6.08},
        "change": {"gross": 25.0, "loads": 0, "rate_per_mile": -0.2},
        "lanes": [
            {
                "lane": "Baltimore, MD → Columbus, OH",
                "loads": 3,
                "gross": 7500.0,
                "rate_per_mile": 2.98,
            }
        ],
        "on_the_road": 4,
        "needs_driver": 1,
    }
    base.update(over)
    return base


def test_points_are_templated_from_the_facts() -> None:
    f = build_facts(summary(), pending_approvals=3, offers=12, idle_drivers=2, lang="en")
    texts = [p.text for p in f.points]
    assert texts[0] == "1 booked load still needs a driver."
    assert texts[1] == "3 broker replies waiting for your approval."
    assert texts[2] == "Baltimore, MD → Columbus, OH is your best lane at $2.98 a mile."
    assert [p.tone for p in f.points] == ["risk", "next", "good"]


def test_spanish_points() -> None:
    f = build_facts(summary(), pending_approvals=1, offers=0, idle_drivers=0, lang="es")
    assert f.points[0].text == "1 carga reservada sin conductor."
    assert f.points[1].text == "1 respuesta a un broker espera tu aprobación."


def test_a_headline_with_an_invented_number_is_rejected() -> None:
    f = build_facts(summary(), 3, 12, 2, "en")
    assert headline_is_grounded("5 deliveries this week, $6,350 gross, up $25.", f)
    assert not headline_is_grounded("5 deliveries this week, up 8% on last week.", f)
    assert not headline_is_grounded("You earned $6,400 this week.", f)


def test_model_output_with_a_made_up_figure_falls_back_to_the_template() -> None:
    f = build_facts(summary(), 3, 12, 2, "en")

    async def liar(_: str) -> str:
        return "A great week: 7 loads and $9,999 gross."

    text, by_model = asyncio.run(write_headline(f, liar))
    assert not by_model
    assert text == template_headline(f)
    assert "$6,350" in text and "+$25" in text


def test_grounded_model_output_is_used() -> None:
    f = build_facts(summary(), 3, 12, 2, "en")

    async def honest(_: str) -> str:
        return "A steady week: 5 deliveries and $6,350 gross, averaging $5.88 a mile."

    text, by_model = asyncio.run(write_headline(f, honest))
    assert by_model and text.startswith("A steady week")


def test_no_model_or_a_failing_model_uses_the_template() -> None:
    f = build_facts(summary(), 0, 0, 0, "en")

    async def broken(_: str) -> str:
        raise RuntimeError("quota")

    assert asyncio.run(write_headline(f, None)) == (template_headline(f), False)
    assert asyncio.run(write_headline(f, broken)) == (template_headline(f), False)


def test_quiet_period_template() -> None:
    s = summary(
        current={"gross": 0.0, "loads": 0, "miles": 0, "rate_per_mile": None},
        change={"gross": None, "loads": 0, "rate_per_mile": None},
        needs_driver=0,
    )
    f = build_facts(s, 0, 0, 0, "en")
    assert template_headline(f) == "No deliveries this week yet. 4 loads on the road."
    assert headline_is_grounded(template_headline(f), f)


@pytest.mark.parametrize(
    ("road", "lang", "expected"),
    [
        (1, "en", "No deliveries this week yet. 1 load on the road."),
        (0, "en", "No deliveries this week yet. No loads on the road."),
        (1, "es", "Sin entregas esta semana todavía. 1 carga en camino."),
        (3, "es", "Sin entregas esta semana todavía. 3 cargas en camino."),
    ],
)
def test_quiet_period_counts_read_naturally(road: int, lang: str, expected: str) -> None:
    s = summary(
        current={"gross": 0.0, "loads": 0, "miles": 0, "rate_per_mile": None},
        change={"gross": None, "loads": 0, "rate_per_mile": None},
        needs_driver=0,
    )
    s["on_the_road"] = road
    f = build_facts(s, 0, 0, 0, lang)
    assert template_headline(f) == expected
    assert headline_is_grounded(template_headline(f), f)


def test_one_delivery_is_singular() -> None:
    s = summary(current={"gross": 1425.0, "loads": 1, "miles": 300, "rate_per_mile": None})
    f = build_facts(s, 0, 0, 0, "en")
    assert template_headline(f).startswith("1 delivery this week, ")
