"""A very small PDF writer: text, lines and filled boxes on Letter pages.

Invoices need a real PDF attachment (brokers and factoring companies file the
document itself), but nothing here needs more than the two standard Helvetica
faces, rules and shaded rows. Those are built into every PDF reader, so no
font files are embedded and no extra package is needed.

Text is written in WinAnsi (Latin-1). Characters outside it are replaced, so a
name with an accent prints and an emoji becomes "?".

Coordinates are PDF points from the top-left corner of the page (y grows
downwards), which is how layouts read; the writer flips them for PDF.
"""

from __future__ import annotations

import zlib
from dataclasses import dataclass, field

PAGE_W = 612.0  # US Letter, points
PAGE_H = 792.0

# Advance widths (1/1000 em) for ASCII 32..126, from the standard Adobe metrics.
_HELV = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
]
_HELV_BOLD = [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
    975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
    333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
    611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
]

_SWAPS = {
    "‘": "'", "’": "'", "“": '"', "”": '"',
    "–": "-", "—": "-", "…": "...", " ": " ", "•": "-",
}


def clean(text: str) -> str:
    """Text as it will print: smart quotes and dashes made plain, Latin-1 only."""
    out = "".join(_SWAPS.get(ch, ch) for ch in str(text))
    out = out.replace("\r", "").replace("\t", " ")
    return out.encode("latin-1", "replace").decode("latin-1")


def text_width(text: str, size: float, bold: bool = False) -> float:
    table = _HELV_BOLD if bold else _HELV
    total = 0
    for ch in clean(text):
        code = ord(ch)
        total += table[code - 32] if 32 <= code <= 126 else 556
    return total * size / 1000.0


def wrap(text: str, size: float, width: float, bold: bool = False) -> list[str]:
    """Break text into lines no wider than `width`, keeping its own line breaks."""
    lines: list[str] = []
    for para in clean(text).split("\n"):
        words = para.split(" ")
        line = ""
        for word in words:
            trial = f"{line} {word}" if line else word
            if text_width(trial, size, bold) <= width or not line:
                line = trial
            else:
                lines.append(line)
                line = word
        lines.append(line)
    return lines


def _escape(text: str) -> bytes:
    raw = clean(text).encode("latin-1")
    return raw.replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")


def _rgb(color: tuple[int, int, int]) -> str:
    return " ".join(f"{c / 255:.3f}" for c in color)


@dataclass
class _Page:
    ops: list[bytes] = field(default_factory=list)


class Pdf:
    def __init__(self, title: str = "") -> None:
        self.title = title
        self.pages: list[_Page] = []
        self.add_page()

    def add_page(self) -> None:
        self.pages.append(_Page())

    @property
    def _ops(self) -> list[bytes]:
        return self.pages[-1].ops

    def text(
        self,
        x: float,
        y: float,
        text: str,
        size: float = 10,
        bold: bool = False,
        color: tuple[int, int, int] = (20, 20, 24),
        align: str = "left",
    ) -> None:
        """Write one line with its baseline at y. align is left, right or center at x."""
        if not text:
            return
        if align == "right":
            x -= text_width(text, size, bold)
        elif align == "center":
            x -= text_width(text, size, bold) / 2
        font = "F2" if bold else "F1"
        self._ops.append(
            b"BT /%s %.2f Tf %s rg %.2f %.2f Td (%s) Tj ET"
            % (font.encode(), size, _rgb(color).encode(), x, PAGE_H - y, _escape(text))
        )

    def line(
        self,
        x1: float,
        y1: float,
        x2: float,
        y2: float,
        width: float = 0.75,
        color: tuple[int, int, int] = (200, 200, 208),
    ) -> None:
        self._ops.append(
            b"%s RG %.2f w %.2f %.2f m %.2f %.2f l S"
            % (_rgb(color).encode(), width, x1, PAGE_H - y1, x2, PAGE_H - y2)
        )

    def box(self, x: float, y: float, w: float, h: float, fill: tuple[int, int, int]) -> None:
        """Filled rectangle, top-left corner at (x, y)."""
        self._ops.append(
            b"%s rg %.2f %.2f %.2f %.2f re f" % (_rgb(fill).encode(), x, PAGE_H - y - h, w, h)
        )

    def output(self) -> bytes:
        objects: list[bytes] = []

        def add(obj: bytes) -> int:
            objects.append(obj)
            return len(objects)

        catalog = add(b"")  # filled in once the page tree number is known
        pages_obj = add(b"")
        f1 = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
        f2 = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>")
        kids: list[int] = []
        for page in self.pages:
            stream = zlib.compress(b"\n".join(page.ops))
            content = add(
                b"<< /Length %d /Filter /FlateDecode >>\nstream\n%s\nendstream" % (len(stream), stream)
            )
            kids.append(
                add(
                    b"<< /Type /Page /Parent %d 0 R /MediaBox [0 0 %d %d] "
                    b"/Resources << /Font << /F1 %d 0 R /F2 %d 0 R >> >> /Contents %d 0 R >>"
                    % (pages_obj, PAGE_W, PAGE_H, f1, f2, content)
                )
            )
        objects[catalog - 1] = b"<< /Type /Catalog /Pages %d 0 R >>" % pages_obj
        objects[pages_obj - 1] = b"<< /Type /Pages /Kids [%s] /Count %d >>" % (
            b" ".join(b"%d 0 R" % k for k in kids),
            len(kids),
        )
        info = add(b"<< /Title (%s) /Producer (Olink Dispatch) >>" % _escape(self.title))

        out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets: list[int] = []
        for i, obj in enumerate(objects, start=1):
            offsets.append(len(out))
            out += b"%d 0 obj\n%s\nendobj\n" % (i, obj)
        xref = len(out)
        out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
        for off in offsets:
            out += b"%010d 00000 n \n" % off
        out += b"trailer\n<< /Size %d /Root %d 0 R /Info %d 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (
            len(objects) + 1,
            catalog,
            info,
            xref,
        )
        return bytes(out)
