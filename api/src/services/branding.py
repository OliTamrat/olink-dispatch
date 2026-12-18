"""A carrier's own look: its logo and one brand colour.

Olink Dispatch is sold to many carriers, and each one wants its documents and
screens to carry its own name and mark. This module is the gate every logo and
colour passes through before it is stored, and the one place that reads them
back for printing.

The logo is re-built, not stored as sent:

* PNG is decoded to pixels and written out again as a plain PNG with only the
  chunks a picture needs. Text, EXIF, time stamps, ICC profiles and anything a
  phone or editor tucked into the file are dropped, along with any bytes after
  the image. Big logos are scaled down to at most ``LOGO_MAX_SIDE`` pixels.
* JPEG cannot be decoded here without an imaging library, so its segments are
  read one by one and only those that draw the picture are kept: EXIF (which
  carries GPS position and camera serials), XMP, comments and every other
  application block are removed.
* SVG, GIF, WebP and HEIC are refused. SVG in particular can carry script.

The colour is a hex value the carrier picks. It is only accepted if text in that
colour is readable on white (WCAG contrast 4.5:1 or more), because it prints the
carrier's name on invoices and pay statements, which are white paper.

No imaging package is needed: zlib does the PNG work, and the PDF writer
(src/services/pdf_lite.py) embeds what this module produces.
"""

from __future__ import annotations

import hashlib
import re
import struct
import uuid
import zlib
from dataclasses import dataclass

from src.services.pdf_lite import PdfImage

__all__ = [
    "DEFAULT_BRAND_COLOR",
    "LOGO_MAX_BYTES",
    "LOGO_MAX_SIDE",
    "BrandingError",
    "CleanLogo",
    "LogoPixels",
    "clean_logo",
    "color_tuple",
    "contrast_on_white",
    "decode_clean_png",
    "jpeg_info",
    "logo_pdf_image",
    "logo_storage_path",
    "normalize_brand_color",
    "pdf_image_from_logo",
]

# Olink Dispatch's printed-document violet, used when a carrier picks nothing.
DEFAULT_BRAND_COLOR = "#6d28d9"
# Plenty for a sharp logo on a letter page and a phone screen.
LOGO_MAX_SIDE = 512
# What we accept as sent. A clean logo is far smaller.
LOGO_MAX_BYTES = 5 * 1024 * 1024
# Larger pictures are refused instead of scaled, so one upload can't tie up the API.
_MAX_INPUT_SIDE = 2000
_MIN_SIDE = 16
MIN_CONTRAST = 4.5

_PNG_SIG = b"\x89PNG\r\n\x1a\n"
_HEX = re.compile(r"^#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$")


class BrandingError(ValueError):
    """A logo or colour we won't store. The message is shown to the carrier as is."""


@dataclass(frozen=True)
class CleanLogo:
    data: bytes
    content_type: str  # image/png or image/jpeg
    width: int
    height: int


@dataclass(frozen=True)
class LogoPixels:
    """8-bit RGB pixels, and 8-bit alpha when the logo has transparency."""

    width: int
    height: int
    rgb: bytes
    alpha: bytes | None


# --------------------------------------------------------------------------- #
# Colour                                                                       #
# --------------------------------------------------------------------------- #


def _rgb(hex_color: str) -> tuple[int, int, int]:
    h = hex_color.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def contrast_on_white(hex_color: str) -> float:
    """WCAG 2 contrast ratio of the colour against white (1 to 21)."""

    def channel(c: int) -> float:
        s = c / 255
        return s / 12.92 if s <= 0.04045 else ((s + 0.055) / 1.055) ** 2.4

    r, g, b = (channel(c) for c in _rgb(hex_color))
    lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    return 1.05 / (lum + 0.05)


def normalize_brand_color(value: str | None) -> str | None:
    """'#ABC' or 'aabbcc' -> '#aabbcc'. None or blank means "use the default".

    Raises BrandingError for anything that isn't a hex colour, or one too light
    to read on white paper."""
    if value is None or not value.strip():
        return None
    m = _HEX.match(value.strip())
    if not m:
        raise BrandingError("Pick a colour as a hex value, like #1f4e79.")
    h = m.group(1).lower()
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    color = f"#{h}"
    ratio = contrast_on_white(color)
    if ratio < MIN_CONTRAST:
        raise BrandingError(
            f"That colour is too light to read on white paper (contrast {ratio:.1f} to 1, "
            f"{MIN_CONTRAST:g} needed). Pick a darker shade."
        )
    return color


def color_tuple(value: str | None) -> tuple[int, int, int]:
    """The carrier's colour as RGB for the PDF writer, falling back to the default."""
    try:
        return _rgb(normalize_brand_color(value) or DEFAULT_BRAND_COLOR)
    except BrandingError:
        return _rgb(DEFAULT_BRAND_COLOR)


# --------------------------------------------------------------------------- #
# Logo: entry point                                                            #
# --------------------------------------------------------------------------- #


def clean_logo(data: bytes) -> CleanLogo:
    """Check an uploaded logo and return a metadata-free copy to store."""
    if not data:
        raise BrandingError("The file is empty.")
    if len(data) > LOGO_MAX_BYTES:
        raise BrandingError("The logo is larger than 5 MB. Save a smaller copy and try again.")
    if data.startswith(_PNG_SIG):
        px = _decode_png(data)
        px = _shrink(px, LOGO_MAX_SIDE)
        return CleanLogo(_encode_png(px), "image/png", px.width, px.height)
    if data.startswith(b"\xff\xd8"):
        out, w, h = _clean_jpeg(data)
        return CleanLogo(out, "image/jpeg", w, h)
    if data.lstrip()[:5].lower() in (b"<?xml", b"<svg ") or b"<svg" in data[:512].lower():
        raise BrandingError("SVG logos can't be used. Save the logo as a PNG and upload that.")
    raise BrandingError("Upload the logo as a PNG or JPG file.")


def _check_size(w: int, h: int) -> None:
    if w < _MIN_SIDE or h < _MIN_SIDE:
        raise BrandingError(f"The logo is too small ({w}x{h} pixels). Use one at least {_MIN_SIDE} pixels across.")
    if w > _MAX_INPUT_SIDE or h > _MAX_INPUT_SIDE:
        raise BrandingError(
            f"The logo is too large ({w}x{h} pixels). Use one under {_MAX_INPUT_SIDE} pixels on each side."
        )


# --------------------------------------------------------------------------- #
# PNG                                                                          #
# --------------------------------------------------------------------------- #

_CHANNELS = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}
_ADAM7 = ((0, 0, 8, 8), (4, 0, 8, 8), (0, 4, 4, 8), (2, 0, 4, 4), (0, 2, 2, 4), (1, 0, 2, 2), (0, 1, 1, 2))


def _png_chunks(data: bytes) -> list[tuple[bytes, bytes]]:
    pos, chunks = len(_PNG_SIG), []
    while True:
        if pos + 8 > len(data):
            raise BrandingError("The PNG file is cut short. Export it again and retry.")
        (length,) = struct.unpack(">I", data[pos : pos + 4])
        ctype = data[pos + 4 : pos + 8]
        body = data[pos + 8 : pos + 8 + length]
        crc = data[pos + 8 + length : pos + 12 + length]
        if len(body) != length or len(crc) != 4:
            raise BrandingError("The PNG file is cut short. Export it again and retry.")
        if struct.unpack(">I", crc)[0] != zlib.crc32(ctype + body) & 0xFFFFFFFF:
            raise BrandingError("The PNG file is damaged. Export it again and retry.")
        chunks.append((ctype, body))
        pos += 12 + length
        if ctype == b"IEND":
            return chunks  # anything after IEND is ignored, and not kept


def _paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    return b if pb <= pc else c


def _unfilter(raw: bytes, pos: int, rows: int, stride: int, bpp: int) -> tuple[list[bytearray], int]:
    out: list[bytearray] = []
    prev = bytearray(stride)
    for _ in range(rows):
        if pos + 1 + stride > len(raw):
            raise BrandingError("The PNG file is damaged. Export it again and retry.")
        ftype = raw[pos]
        line = bytearray(raw[pos + 1 : pos + 1 + stride])
        pos += 1 + stride
        if ftype == 1:
            for i in range(bpp, stride):
                line[i] = (line[i] + line[i - bpp]) & 0xFF
        elif ftype == 2:
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 0xFF
        elif ftype == 3:
            for i in range(stride):
                left = line[i - bpp] if i >= bpp else 0
                line[i] = (line[i] + ((left + prev[i]) >> 1)) & 0xFF
        elif ftype == 4:
            for i in range(stride):
                left = line[i - bpp] if i >= bpp else 0
                upleft = prev[i - bpp] if i >= bpp else 0
                line[i] = (line[i] + _paeth(left, prev[i], upleft)) & 0xFF
        elif ftype != 0:
            raise BrandingError("The PNG file is damaged. Export it again and retry.")
        out.append(line)
        prev = line
    return out, pos


def _samples(line: bytearray, width: int, channels: int, depth: int) -> list[int]:
    """One scanline as 8-bit samples."""
    n = width * channels
    if depth == 8:
        return list(line[:n])
    if depth == 16:
        return list(line[0 : 2 * n : 2])  # the high byte is the 8-bit value
    per = 8 // depth
    mask = (1 << depth) - 1
    vals = []
    for i in range(n):
        byte = line[i // per]
        vals.append((byte >> (8 - depth * (i % per + 1))) & mask)
    return vals


def _decode_png(data: bytes) -> LogoPixels:
    chunks = _png_chunks(data)
    if not chunks or chunks[0][0] != b"IHDR" or len(chunks[0][1]) != 13:
        raise BrandingError("The PNG file is damaged. Export it again and retry.")
    w, h, depth, ctype, comp, filt, interlace = struct.unpack(">IIBBBBB", chunks[0][1])
    _check_size(w, h)
    if ctype not in _CHANNELS or comp != 0 or filt != 0 or interlace not in (0, 1):
        raise BrandingError("This PNG uses a format we can't read. Export it again as a standard PNG.")
    allowed = {0: (1, 2, 4, 8, 16), 2: (8, 16), 3: (1, 2, 4, 8), 4: (8, 16), 6: (8, 16)}
    if depth not in allowed[ctype]:
        raise BrandingError("This PNG uses a format we can't read. Export it again as a standard PNG.")

    palette = b"".join(body for t, body in chunks if t == b"PLTE")
    trns = b"".join(body for t, body in chunks if t == b"tRNS")
    if ctype == 3 and not palette:
        raise BrandingError("The PNG file is damaged. Export it again and retry.")
    try:
        raw = zlib.decompressobj().decompress(
            b"".join(body for t, body in chunks if t == b"IDAT"), 64 * 1024 * 1024
        )
    except zlib.error as e:
        raise BrandingError("The PNG file is damaged. Export it again and retry.") from e

    channels = _CHANNELS[ctype]
    bpp = max(1, channels * depth // 8)

    if not interlace and depth == 8 and ctype in (2, 6):
        # The usual export: plain 8-bit RGB or RGBA. Slice instead of walking pixels.
        lines, _ = _unfilter(raw, 0, h, w * channels, bpp)
        flat = b"".join(lines)
        if ctype == 2:
            if len(trns) < 6:  # no transparent key colour: nothing else to work out
                return LogoPixels(w, h, flat, None)
        else:
            rgb_fast = bytearray(w * h * 3)
            rgb_fast[0::3], rgb_fast[1::3], rgb_fast[2::3] = flat[0::4], flat[1::4], flat[2::4]
            a_fast = flat[3::4]
            if a_fast.count(255) == len(a_fast):
                return LogoPixels(w, h, bytes(rgb_fast), None)
            if a_fast.count(0) == len(a_fast):
                raise BrandingError("The logo is fully transparent, so there is nothing to show.")
            return LogoPixels(w, h, bytes(rgb_fast), bytes(a_fast))

    # Sample grid (palette index / gray / RGB(A)), filled pass by pass if interlaced.
    grid: list[list[int]] = [[0] * (w * channels) for _ in range(h)]
    pos = 0
    passes = _ADAM7 if interlace else ((0, 0, 1, 1),)
    for x0, y0, dx, dy in passes:
        pw = (w - x0 + dx - 1) // dx
        ph = (h - y0 + dy - 1) // dy
        if pw <= 0 or ph <= 0:
            continue
        stride = (pw * channels * depth + 7) // 8
        lines, pos = _unfilter(raw, pos, ph, stride, bpp)
        for j, line in enumerate(lines):
            vals = _samples(line, pw, channels, depth)
            row = grid[y0 + j * dy]
            for i in range(pw):
                x = x0 + i * dx
                row[x * channels : x * channels + channels] = vals[i * channels : i * channels + channels]

    scale = {1: 255, 2: 85, 4: 17}.get(depth, 1) if ctype in (0, 4) else 1
    rgb = bytearray(w * h * 3)
    alpha = bytearray(w * h)
    has_alpha = False
    trns_gray = struct.unpack(">H", trns[:2])[0] if ctype == 0 and len(trns) >= 2 else None
    trns_rgb = struct.unpack(">HHH", trns[:6]) if ctype == 2 and len(trns) >= 6 else None
    k = 0
    for row in grid:
        for i in range(w):
            if ctype == 3:
                idx = row[i]
                if idx * 3 + 2 >= len(palette):
                    raise BrandingError("The PNG file is damaged. Export it again and retry.")
                r, g, b = palette[idx * 3 : idx * 3 + 3]
                a = trns[idx] if idx < len(trns) else 255
            elif ctype == 0:
                v = row[i]
                r = g = b = min(255, v * scale)
                a = 0 if trns_gray is not None and depth <= 8 and v == trns_gray else 255
            elif ctype == 4:
                r = g = b = row[2 * i]
                a = row[2 * i + 1]
            elif ctype == 2:
                r, g, b = row[3 * i : 3 * i + 3]
                a = 0 if trns_rgb is not None and depth == 8 and (r, g, b) == trns_rgb else 255
            else:
                r, g, b, a = row[4 * i : 4 * i + 4]
            rgb[3 * k : 3 * k + 3] = bytes((r, g, b))
            alpha[k] = a
            has_alpha = has_alpha or a != 255
            k += 1
    if has_alpha and not any(alpha):
        raise BrandingError("The logo is fully transparent, so there is nothing to show.")
    return LogoPixels(w, h, bytes(rgb), bytes(alpha) if has_alpha else None)


def _shrink(px: LogoPixels, max_side: int) -> LogoPixels:
    """Scale down (area average, weighted by transparency) so both sides fit max_side."""
    big = max(px.width, px.height)
    if big <= max_side:
        return px
    w = max(1, round(px.width * max_side / big))
    h = max(1, round(px.height * max_side / big))
    xs = [(x * px.width // w, max(x * px.width // w + 1, (x + 1) * px.width // w)) for x in range(w)]
    rgb = bytearray(w * h * 3)
    alpha = bytearray(w * h) if px.alpha is not None else None
    for y in range(h):
        y0 = y * px.height // h
        y1 = max(y0 + 1, (y + 1) * px.height // h)
        for x, (x0, x1) in enumerate(xs):
            sr = sg = sb = sa = 0
            for yy in range(y0, y1):
                row = yy * px.width
                for i in range(row + x0, row + x1):
                    a = px.alpha[i] if px.alpha is not None else 255
                    sr += px.rgb[3 * i] * a
                    sg += px.rgb[3 * i + 1] * a
                    sb += px.rgb[3 * i + 2] * a
                    sa += a
            o = y * w + x
            if sa:
                rgb[3 * o] = (sr + sa // 2) // sa
                rgb[3 * o + 1] = (sg + sa // 2) // sa
                rgb[3 * o + 2] = (sb + sa // 2) // sa
            if alpha is not None:
                n = (y1 - y0) * (x1 - x0)
                alpha[o] = (sa + n // 2) // n
    return LogoPixels(w, h, bytes(rgb), bytes(alpha) if alpha is not None else None)


def _chunk(ctype: bytes, body: bytes) -> bytes:
    return struct.pack(">I", len(body)) + ctype + body + struct.pack(">I", zlib.crc32(ctype + body) & 0xFFFFFFFF)


def _encode_png(px: LogoPixels) -> bytes:
    """A plain 8-bit RGB or RGBA PNG: IHDR, IDAT, IEND and nothing else."""
    channels = 4 if px.alpha is not None else 3
    rows = bytearray()
    for y in range(px.height):
        rows.append(0)
        if px.alpha is None:
            rows += px.rgb[y * px.width * 3 : (y + 1) * px.width * 3]
        else:
            for x in range(y * px.width, (y + 1) * px.width):
                rows += px.rgb[3 * x : 3 * x + 3]
                rows.append(px.alpha[x])
    ihdr = struct.pack(">IIBBBBB", px.width, px.height, 8, 6 if channels == 4 else 2, 0, 0, 0)
    return _PNG_SIG + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + _chunk(b"IEND", b"")


def decode_clean_png(data: bytes) -> LogoPixels:
    """Read back a logo this module wrote (or any standard PNG), for the PDF writer."""
    return _decode_png(data)


# --------------------------------------------------------------------------- #
# JPEG                                                                         #
# --------------------------------------------------------------------------- #

# Segments that draw the picture. Everything else (APP1 EXIF/XMP, APP2 ICC,
# APP13 Photoshop, COM comments, other APPn) is dropped.
_SOF = {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}
_KEEP = _SOF | {0xC4, 0xCC, 0xDB, 0xDD}


def _jpeg_segments(data: bytes) -> tuple[list[tuple[int, bytes]], bytes]:
    """(marker, whole segment bytes) up to SOS, and the scan data from SOS to EOI."""
    pos, segs = 2, []
    while pos < len(data):
        if data[pos] != 0xFF:
            raise BrandingError("The JPG file is damaged. Export it again and retry.")
        while pos < len(data) and data[pos] == 0xFF:
            pos += 1  # fill bytes
        if pos + 2 >= len(data):
            break
        marker = data[pos]
        pos += 1
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
            continue
        if marker == 0xD9:
            break
        (length,) = struct.unpack(">H", data[pos : pos + 2])
        if length < 2 or pos + length > len(data):
            raise BrandingError("The JPG file is cut short. Export it again and retry.")
        seg = bytes((0xFF, marker)) + data[pos : pos + length]
        pos += length
        if marker == 0xDA:
            end = data.rfind(b"\xff\xd9")
            if end < pos:
                raise BrandingError("The JPG file is cut short. Export it again and retry.")
            segs.append((marker, seg))
            return segs, data[pos:end]
        segs.append((marker, seg))
    raise BrandingError("The JPG file has no picture data. Export it again and retry.")


def jpeg_info(data: bytes) -> tuple[int, int, int]:
    """(width, height, components) from a JPEG's frame header."""
    for marker, seg in _jpeg_segments(data)[0]:
        if marker in _SOF:
            _, h, w, comps = struct.unpack(">BHHB", seg[4:10])
            return w, h, comps
    raise BrandingError("The JPG file has no picture data. Export it again and retry.")


def _clean_jpeg(data: bytes) -> tuple[bytes, int, int]:
    segs, scan = _jpeg_segments(data)
    w, h, comps = jpeg_info(data)
    _check_size(w, h)
    if comps not in (1, 3):
        raise BrandingError("This JPG uses print (CMYK) colours. Save it as an RGB JPG or a PNG.")
    if not any(m in _SOF for m, _ in segs):
        raise BrandingError("The JPG file has no picture data. Export it again and retry.")
    # Minimal JFIF header so every viewer reads it the same way; then picture segments.
    jfif = b"\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
    body = b"".join(seg for m, seg in segs if m in _KEEP or m == 0xDA or m == 0xEE)
    return b"\xff\xd8" + jfif + body + scan + b"\xff\xd9", w, h


# --------------------------------------------------------------------------- #
# Reading the stored logo back                                                 #
# --------------------------------------------------------------------------- #

# Stored logo paths carry a content hash, so a path's bytes never change and
# can be kept in memory. Small: a few dozen carriers' logos at most.
_PDF_LOGO_CACHE: dict[str, PdfImage] = {}
_PDF_LOGO_CACHE_MAX = 64


def logo_storage_path(carrier_id: uuid.UUID, logo: CleanLogo) -> str:
    """Where a carrier's logo lives in the private bucket: under its own folder."""
    digest = hashlib.sha256(logo.data).hexdigest()[:16]
    ext = "png" if logo.content_type == "image/png" else "jpg"
    return f"{carrier_id}/branding/logo-{digest}.{ext}"


def pdf_image_from_logo(data: bytes, path: str) -> PdfImage | None:
    """The stored logo as a picture for the PDF writer, or None if it can't be read."""
    try:
        if path.endswith(".jpg"):
            w, h, comps = jpeg_info(data)
            return PdfImage(w, h, data, kind="jpeg", components=comps)
        px = decode_clean_png(data)
        return PdfImage(px.width, px.height, px.rgb, alpha=px.alpha)
    except BrandingError:
        return None


async def logo_pdf_image(logo_path: str | None) -> PdfImage | None:
    """Fetch and decode a carrier's stored logo for printing. None when there is
    no logo or it can't be read: the document then prints the name alone."""
    if not logo_path:
        return None
    if logo_path in _PDF_LOGO_CACHE:
        return _PDF_LOGO_CACHE[logo_path]
    from src.integrations.storage import download_object

    data = await download_object(logo_path)
    img = pdf_image_from_logo(data, logo_path) if data else None
    if img is not None:
        if len(_PDF_LOGO_CACHE) >= _PDF_LOGO_CACHE_MAX:
            _PDF_LOGO_CACHE.pop(next(iter(_PDF_LOGO_CACHE)))
        _PDF_LOGO_CACHE[logo_path] = img
    return img
