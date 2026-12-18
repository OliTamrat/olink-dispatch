"""A very small PDF writer: text, lines, filled boxes and pictures on Letter pages.

Invoices need a real PDF attachment (brokers and factoring companies file the
document itself), but nothing here needs more than two faces, rules and
shaded rows. The default is the standard Helvetica pair, built into every PDF
reader. `Pdf(family="plex")` embeds IBM Plex Sans instead (the face Olink's
printed documents use), from small Latin-1 copies in src/assets/fonts, so no
extra package is needed either way.

Text is written in WinAnsi (Latin-1). Characters outside it are replaced, so a
name with an accent prints and an emoji becomes "?".

Coordinates are PDF points from the top-left corner of the page (y grows
downwards), which is how layouts read; the writer flips them for PDF.
"""

from __future__ import annotations

import zlib
from collections.abc import Callable
from dataclasses import dataclass, field
from functools import cache
from pathlib import Path

from src.services.pdf_fonts import FONTS

_FONT_DIR = Path(__file__).resolve().parent.parent / "assets" / "fonts"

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


def text_width(text: str, size: float, bold: bool = False, family: str = "helvetica") -> float:
    total = 0
    if family == "plex":
        widths = FONTS["plex-bold" if bold else "plex"]["widths"]
        for ch in clean(text):
            code = ord(ch)
            total += (widths[code - 32] if 32 <= code <= 255 else 0) or 600
    else:
        table = _HELV_BOLD if bold else _HELV
        for ch in clean(text):
            code = ord(ch)
            total += table[code - 32] if 32 <= code <= 126 else 556
    return total * size / 1000.0


def wrap(text: str, size: float, width: float, bold: bool = False, family: str = "helvetica") -> list[str]:
    """Break text into lines no wider than `width`, keeping its own line breaks."""
    lines: list[str] = []
    for para in clean(text).split("\n"):
        words = para.split(" ")
        line = ""
        for word in words:
            trial = f"{line} {word}" if line else word
            if text_width(trial, size, bold, family) <= width or not line:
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


@cache
def _font_file(name: str) -> bytes:
    return (_FONT_DIR / name).read_bytes()


def _embedded_font(add, key: str) -> bytes:  # noqa: ANN001 — Pdf.output's local add()
    """Add an embedded TrueType face's file and descriptor; returns its font dict.

    Called after the pages are added, so the page content stays the PDF's first stream."""
    f = FONTS[key]
    data = zlib.compress(_font_file(f["file"]))
    file_obj = add(b"<< /Length %d /Length1 %d /Filter /FlateDecode >>\nstream\n%s\nendstream"
                   % (len(data), len(_font_file(f["file"])), data))
    base = ("OLKDSP+" + f["base"] + ("-Bold" if key.endswith("bold") and "Bold" not in f["base"] else "")).encode()
    desc = add(
        b"<< /Type /FontDescriptor /FontName /%s /Flags 32 /FontBBox [%s] /ItalicAngle 0 "
        b"/Ascent %d /Descent %d /CapHeight %d /StemV %d /FontFile2 %d 0 R >>"
        % (base, " ".join(str(v) for v in f["bbox"]).encode(), f["ascent"], f["descent"],
           f["cap_height"], f["stem_v"], file_obj)
    )
    widths = " ".join(str(w) for w in f["widths"]).encode()
    return (
        b"<< /Type /Font /Subtype /TrueType /BaseFont /%s /FirstChar 32 /LastChar 255 "
        b"/Widths [%s] /FontDescriptor %d 0 R /Encoding /WinAnsiEncoding >>" % (base, widths, desc)
    )


def _embedded_image(add: Callable[[bytes], int], img: PdfImage) -> int:
    """Add a picture (and its transparency mask) as image XObjects; returns its number."""
    if img.kind == "jpeg":
        space = b"/DeviceGray" if img.components == 1 else b"/DeviceRGB"
        return int(add(
            b"<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace %s "
            b"/BitsPerComponent 8 /Filter /DCTDecode /Length %d >>\nstream\n%s\nendstream"
            % (img.width, img.height, space, len(img.data), img.data)
        ))
    smask = b""
    if img.alpha is not None:
        a = zlib.compress(img.alpha)
        mask = add(
            b"<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceGray "
            b"/BitsPerComponent 8 /Filter /FlateDecode /Length %d >>\nstream\n%s\nendstream"
            % (img.width, img.height, len(a), a)
        )
        smask = b" /SMask %d 0 R" % mask
    data = zlib.compress(img.data)
    return int(add(
        b"<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceRGB "
        b"/BitsPerComponent 8 /Filter /FlateDecode%s /Length %d >>\nstream\n%s\nendstream"
        % (img.width, img.height, smask, len(data), data)
    ))


@dataclass
class _Page:
    ops: list[bytes] = field(default_factory=list)
    images: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class PdfImage:
    """A picture to place on a page.

    kind "flate": `data` is 8-bit RGB pixels (width*height*3 bytes) and `alpha`
    optional 8-bit transparency (width*height bytes).
    kind "jpeg": `data` is a whole JPEG file, embedded as is; `components` is 1
    (gray) or 3 (RGB).
    """

    width: int
    height: int
    data: bytes
    kind: str = "flate"
    alpha: bytes | None = None
    components: int = 3


class Pdf:
    def __init__(self, title: str = "", family: str = "helvetica") -> None:
        if family not in ("helvetica", "plex"):
            raise ValueError(f"unknown font family {family!r}")
        self.title = title
        self.family = family
        self.pages: list[_Page] = []
        self._images: dict[str, PdfImage] = {}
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
            x -= text_width(text, size, bold, self.family)
        elif align == "center":
            x -= text_width(text, size, bold, self.family) / 2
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

    def image(self, x: float, y: float, w: float, h: float, img: PdfImage) -> None:
        """Draw a picture with its top-left corner at (x, y), scaled to w by h points."""
        if img.kind not in ("flate", "jpeg"):
            raise ValueError(f"unknown image kind {img.kind!r}")
        name = next((k for k, v in self._images.items() if v is img), None)
        if name is None:
            name = f"Im{len(self._images) + 1}"
            self._images[name] = img
        if name not in self.pages[-1].images:
            self.pages[-1].images.append(name)
        self._ops.append(
            b"q %.2f 0 0 %.2f %.2f %.2f cm /%s Do Q" % (w, h, x, PAGE_H - y - h, name.encode())
        )

    def width(self, text: str, size: float, bold: bool = False) -> float:
        return text_width(text, size, bold, self.family)

    def wrap(self, text: str, size: float, width: float, bold: bool = False) -> list[str]:
        return wrap(text, size, width, bold, self.family)

    def mark(self) -> int:
        """A place in the current page's drawing order, for round_box(at=...)."""
        return len(self._ops)

    def round_box(
        self, x: float, y: float, w: float, h: float, r: float, fill: tuple[int, int, int],
        at: int | None = None,
    ) -> None:
        """Filled rectangle with rounded corners (radius r), top-left corner at (x, y).

        `at` (from mark()) paints it underneath what was drawn after that mark, for a
        panel whose height is only known once its contents are laid out."""
        r = max(0.0, min(r, w / 2, h / 2))
        k = r * 0.5523  # control point offset for a quarter circle
        x0, x1 = x, x + w
        y0, y1 = PAGE_H - y - h, PAGE_H - y  # PDF space: bottom, top
        op = (
                f"{_rgb(fill)} rg {x0 + r:.2f} {y0:.2f} m {x1 - r:.2f} {y0:.2f} l "
                f"{x1 - r + k:.2f} {y0:.2f} {x1:.2f} {y0 + r - k:.2f} {x1:.2f} {y0 + r:.2f} c "
                f"{x1:.2f} {y1 - r:.2f} l "
                f"{x1:.2f} {y1 - r + k:.2f} {x1 - r + k:.2f} {y1:.2f} {x1 - r:.2f} {y1:.2f} c "
                f"{x0 + r:.2f} {y1:.2f} l "
                f"{x0 + r - k:.2f} {y1:.2f} {x0:.2f} {y1 - r + k:.2f} {x0:.2f} {y1 - r:.2f} c "
                f"{x0:.2f} {y0 + r:.2f} l "
                f"{x0:.2f} {y0 + r - k:.2f} {x0 + r - k:.2f} {y0:.2f} {x0 + r:.2f} {y0:.2f} c f"
        ).encode()
        if at is None:
            self._ops.append(op)
        else:
            self._ops.insert(at, op)

    def output(self) -> bytes:
        objects: list[bytes] = []

        def add(obj: bytes) -> int:
            objects.append(obj)
            return len(objects)

        catalog = add(b"")  # filled in once the page tree number is known
        pages_obj = add(b"")
        if self.family == "plex":
            f1 = add(b"")  # embedded faces go after the pages (see below)
            f2 = add(b"")
        else:
            f1 = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
            f2 = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>")
        kids: list[int] = []
        contents: list[int] = []
        for page in self.pages:
            stream = zlib.compress(b"\n".join(page.ops))
            contents.append(add(
                b"<< /Length %d /Filter /FlateDecode >>\nstream\n%s\nendstream" % (len(stream), stream)
            ))
            kids.append(add(b""))  # the page dict is written once the pictures have numbers
        # Pictures go after the pages, so the page content stays the PDF's first stream.
        image_refs = {name: _embedded_image(add, img) for name, img in self._images.items()}
        for page, content, kid in zip(self.pages, contents, kids, strict=True):
            xobjects = b""
            if page.images:
                xobjects = b" /XObject << %s >>" % b" ".join(
                    b"/%s %d 0 R" % (n.encode(), image_refs[n]) for n in page.images
                )
            objects[kid - 1] = (
                b"<< /Type /Page /Parent %d 0 R /MediaBox [0 0 %d %d] "
                b"/Resources << /Font << /F1 %d 0 R /F2 %d 0 R >>%s >> /Contents %d 0 R >>"
                % (pages_obj, PAGE_W, PAGE_H, f1, f2, xobjects, content)
            )
        if self.family == "plex":
            for slot, key in ((f1, "plex"), (f2, "plex-bold")):
                objects[slot - 1] = _embedded_font(add, key)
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
