"""Guard against timezone-aware datetimes reaching naive DB columns.

Every ORM model here declares `Mapped[datetime]` without a timezone, so
SQLAlchemy binds those columns as `timestamp`. Passing an aware datetime raises
at runtime, inside asyncpg, as a 500 the caller cannot interpret:

    asyncpg.exceptions.DataError: invalid input for query argument $N
    TypeError: can't subtract offset-naive and offset-aware datetimes

This has shipped three separate times — driver GPS pings, driver fuel saves, and
the operator's fuel-card lookup — plus latent breakage in ELD sync, IFTA filing,
load-board caching, SMS consent and the subscription expiry cron. The failure is
invisible until the exact endpoint runs against real Postgres, so it is asserted
statically here instead.
"""

import ast
import pathlib

import pytest

from src.utils.time import utcnow

SRC = pathlib.Path(__file__).resolve().parent.parent / "src"

# Aware datetimes are legitimate here: JWT expiry is compared in-process, the ELD
# vendor clients speak ISO-8601 to remote APIs, and the helper itself must build
# an aware value before stripping it.
ALLOWED = {
    SRC / "auth" / "jwt.py",
    SRC / "utils" / "time.py",
}
ALLOWED_DIRS = {SRC / "integrations" / "eld"}


def _is_allowed(path: pathlib.Path) -> bool:
    return path in ALLOWED or any(d in path.parents for d in ALLOWED_DIRS)


def _aware_now_calls(tree: ast.AST) -> list[int]:
    """Line numbers of datetime.now(<tz>) that yield an aware datetime.

    `datetime.now(tz).isoformat()` is excluded: it produces a string, and for a
    timestamp stored in JSONB or sent to a vendor API the offset is worth
    keeping. Only values that can reach a datetime column matter here.
    """
    stringified: set[int] = set()
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr == "isoformat"
        ):
            stringified.add(id(node.func.value))

    hits: list[int] = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        f = node.func
        if not (isinstance(f, ast.Attribute) and f.attr == "now"):
            continue
        owner = f.value
        if not (isinstance(owner, ast.Name) and owner.id == "datetime"):
            continue
        if not (node.args or node.keywords):   # datetime.now() with no tz is naive
            continue
        if id(node) in stringified:            # -> str, never bound to a column
            continue
        hits.append(node.lineno)
    return hits


def test_utcnow_returns_naive() -> None:
    assert utcnow().tzinfo is None


@pytest.mark.parametrize(
    "path",
    sorted(p for p in SRC.rglob("*.py") if not _is_allowed(p)),
    ids=lambda p: str(p.relative_to(SRC)),
)
def test_no_aware_datetime_now(path: pathlib.Path) -> None:
    """Application code must use utcnow(), not datetime.now(timezone.utc).

    If you genuinely need an aware value that never touches a column, add the
    file to ALLOWED above with a comment saying why.
    """
    lines = _aware_now_calls(ast.parse(path.read_text(encoding="utf-8")))
    assert not lines, (
        f"{path.relative_to(SRC)} builds a timezone-aware datetime at line(s) "
        f"{lines}. ORM datetime columns are naive — use "
        f"`from src.utils.time import utcnow` instead, or asyncpg will reject "
        f"the value at runtime."
    )
