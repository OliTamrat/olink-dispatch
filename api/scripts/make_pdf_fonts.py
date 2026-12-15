"""Rebuild the IBM Plex Sans files the invoice PDF embeds.

Run by hand when the fonts change, with fontTools available (it is not a
dependency of the API):

    python scripts/make_pdf_fonts.py <folder with IBMPlexSans-Regular.ttf and -Bold.ttf>

It cuts each face down to the Latin-1 characters the PDF writer prints, saves
it to src/assets/fonts, and writes src/services/pdf_fonts.py with the widths
and metrics the writer needs to measure text without fontTools.
"""

from __future__ import annotations

import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

FACES = {"plex": "IBMPlexSans-Regular.ttf", "plex-bold": "IBMPlexSans-Bold.ttf"}
CODES = list(range(32, 127)) + list(range(160, 256))
API = Path(__file__).resolve().parent.parent


def main(src: Path) -> None:
    out_dir = API / "src" / "assets" / "fonts"
    out_dir.mkdir(parents=True, exist_ok=True)
    lines = [
        '"""Widths and metrics of the embedded IBM Plex Sans faces. Made by scripts/make_pdf_fonts.py."""',
        "",
        "from __future__ import annotations",
        "",
        "FONTS: dict[str, dict] = {",
    ]
    for key, name in FACES.items():
        opts = subset.Options()
        opts.name_IDs = ["*"]
        opts.notdef_outline = True
        opts.layout_features = []
        opts.hinting = False
        font = TTFont(src / name)
        sub = subset.Subsetter(opts)
        sub.populate(unicodes=CODES)
        sub.subset(font)
        target = out_dir / name
        font.save(target)

        font = TTFont(target)
        scale = 1000 / font["head"].unitsPerEm
        cmap = font.getBestCmap()
        hmtx = font["hmtx"]
        widths = [round(hmtx[cmap[c]][0] * scale) if c in cmap else 0 for c in range(32, 256)]
        head, os2, hhea = font["head"], font["OS/2"], font["hhea"]
        lines += [
            f"    {key!r}: {{",
            f"        'file': {name!r},",
            f"        'base': {font['name'].getDebugName(6)!r},",
            f"        'bbox': {[round(v * scale) for v in (head.xMin, head.yMin, head.xMax, head.yMax)]},",
            f"        'ascent': {round(hhea.ascent * scale)},",
            f"        'descent': {round(hhea.descent * scale)},",
            f"        'cap_height': {round(os2.sCapHeight * scale)},",
            f"        'stem_v': {120 if 'bold' in key else 80},",
            "        # advance widths (1/1000 em) for codes 32..255; 0 = no glyph",
            f"        'widths': {widths},",
            "    },",
        ]
    lines += ["}", ""]
    (API / "src" / "services" / "pdf_fonts.py").write_text("\n".join(lines))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
