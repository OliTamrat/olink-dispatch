"""The pay statement template is one design shipped in three places.

operator-dashboard, the driver app and the dispatch app can't import from each
other, so each holds a copy of payStatement.ts. This test keeps them
byte-identical — edit one, copy it to the other two.
"""

import hashlib
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[2]
COPIES = [
    ROOT / "operator-dashboard/src/lib/payStatement.ts",
    ROOT / "mobile/apps/driver/lib/payStatement.ts",
    ROOT / "mobile/apps/dispatch/src/lib/payStatement.ts",
]


def test_pay_statement_template_copies_are_identical() -> None:
    digests = {
        p.relative_to(ROOT).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in COPIES
    }
    assert len(set(digests.values())) == 1, (
        f"payStatement.ts copies differ — copy the edited one to the others: {digests}"
    )


def test_template_has_no_signature_block_and_prints_masked_ids_only() -> None:
    src = COPIES[0].read_text()
    assert "signature" not in src.lower()
    assert "taxIdMasked" in src and "never a full number" in src
