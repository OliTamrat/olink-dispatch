"""The docs are claims about the code, so the code gets to grade them.

OKM's founding principle (bank-assist ADR-0013), applied to this repo. The
claims held here are the ones a drift would make dangerous: the auto-reply
allowlist (a doc promising fewer auto-sends than the code performs is a
trust problem) and the advertised prices (a doc quoting a price plans.py no
longer charges is a sales problem).

Offline and pure — no DB, no network.
"""

import re
from pathlib import Path

from src.agents.classifier import DEFAULT_AUTO_REPLY_INTENTS
from src.services.plans import PLANS

ROOT = Path(__file__).resolve().parent.parent.parent  # repo root
CLAUDE = (ROOT / "AGENTS.md").read_text(encoding="utf-8")
DOCS = ROOT / "docs"


def test_the_allowlist_adr_names_exactly_the_codes_default_set() -> None:
    """docs/decisions/0002 lists the intents; the frozenset is the truth.

    Both directions matter: an intent in the doc but not the code overstates
    caution; one in the code but not the doc means the product auto-sends
    email the documentation never admits to.
    """
    adr = (DOCS / "decisions" / "0002-auto-reply-allowlist.md").read_text(
        encoding="utf-8"
    )
    for intent in DEFAULT_AUTO_REPLY_INTENTS:
        assert f"`{intent}`" in adr, (
            f"code auto-sends intent '{intent}' but ADR-0002 does not name it"
        )
    documented = set(re.findall(r"`(\w+)`", adr)) & {
        w for w in re.findall(r"`(\w+)`", adr) if w.endswith("_request") or w == "check_call"
    }
    unexpected = documented - DEFAULT_AUTO_REPLY_INTENTS
    assert not unexpected, (
        f"ADR-0002 names intents the code does not auto-send: {unexpected}"
    )


def test_claude_md_states_the_same_allowlist_as_the_code() -> None:
    """Workflow rule 6 in AGENTS.md names the auto-send intents inline."""
    for intent in DEFAULT_AUTO_REPLY_INTENTS:
        assert intent in CLAUDE, (
            f"code auto-sends '{intent}' but AGENTS.md's allowlist rule does "
            "not mention it — update workflow rule 6"
        )


def test_every_price_claimed_in_the_docs_is_a_price_plans_py_charges() -> None:
    """Anywhere prose writes `Starter $99/$990`-style pricing, the numbers
    must be the catalogue's. plans.py is the single source of display
    pricing (its own docstring says so); the docs quoting stale numbers is
    exactly the drift a customer would catch before we do.
    """
    real = {
        p["name"]: (p["monthly_price"], p["yearly_price"]) for p in PLANS
    }
    sources = [("AGENTS.md", CLAUDE)] + [
        (str(p.relative_to(ROOT)), p.read_text(encoding="utf-8"))
        for p in DOCS.rglob("*.md")
    ]
    pattern = re.compile(r"(Starter|Growth|Enterprise)\s+\$(\d+)/\$(\d+)")
    for name, text in sources:
        for tier, monthly, yearly in pattern.findall(text):
            assert (int(monthly), int(yearly)) == real[tier], (
                f"{name} quotes {tier} at ${monthly}/${yearly} but plans.py "
                f"charges {real[tier]} — update the prose or the catalogue, "
                "and if the catalogue, mirror the Stripe Price objects."
            )


def test_adrs_are_numbered_without_gaps_or_duplicates() -> None:
    """decisions/ is append-only and sequential — a gap means a decision was
    deleted instead of superseded."""
    numbers = sorted(
        int(p.name[:4]) for p in (DOCS / "decisions").glob("[0-9]*.md")
    )
    assert numbers, "no ADRs found"
    assert numbers == list(range(1, len(numbers) + 1)), (
        f"ADR numbering is broken: {numbers}"
    )


def test_every_adr_is_listed_in_the_decisions_index() -> None:
    index = (DOCS / "decisions" / "README.md").read_text(encoding="utf-8")
    for p in sorted((DOCS / "decisions").glob("[0-9]*.md")):
        assert f"| {p.name[:4]} |" in index, (
            f"ADR {p.name[:4]} exists but is missing from decisions/README.md"
        )
