"""Turn raw iPhone screenshots into App Store + Google Play listing assets.

Usage (from the repo root, any Python with Pillow):

    python scripts/store_screenshots.py --app dispatch shots/*.PNG
    python scripts/store_screenshots.py --app driver shots/*.PNG --out store-assets

Writes, per app:
  ios/NN.png            6.9" iPhone set — exactly 1320x2868, RGB, no transparency
  play/NN.png           Google Play phone set — 1080x1920 (9:16), 24-bit RGB
  play/feature-graphic.png   1024x500, required by Play
  play/icon-512.png     512x512 store icon

Why the raw files fail:
  * Google Play rejects any screenshot whose long side is more than twice the
    short side. iPhone 16/17 Pro Max captures are 1320x2868 (2.17:1), so they
    are refused as-is; here they are placed on a 9:16 canvas instead.
  * App Store Connect refuses images with an alpha channel or a size that is not
    one of the slot's exact sizes (edited or cropped captures, HEIC exports).
    Here every iOS image is flattened to RGB and fitted to 1320x2868.

Screenshots are never stretched or cropped: they are scaled uniformly and
centred, so what the listing shows is exactly what the app shows (Apple 2.3.3).
"""

import argparse
import pathlib

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = pathlib.Path(__file__).resolve().parents[1]
FONTS = ROOT / "mobile/node_modules/@expo-google-fonts/ibm-plex-sans"
BG = (9, 9, 11)  # colors.bg in both apps' theme
VIOLET = (124, 58, 237)  # colors.brand

IOS_SIZES = {(1320, 2868), (1290, 2796), (1260, 2736)}
IOS_TARGET = (1320, 2868)
PLAY_TARGET = (1080, 1920)

APPS = {
    "dispatch": {
        "name": "Olink Dispatch",
        "tagline": "AI dispatch for small trucking fleets",
        "icon": ROOT / "mobile/apps/dispatch/assets/icon.png",
    },
    "driver": {
        "name": "Olink Driver",
        "tagline": "Loads, navigation and pay for your drivers",
        "icon": ROOT / "mobile/apps/driver/assets/images/icon.png",
    },
}


def font(weight: str, size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    path = FONTS / weight / f"IBMPlexSans_{weight}.ttf"
    try:
        return ImageFont.truetype(str(path), size)
    except OSError:
        return ImageFont.load_default()


def rgb(img: Image.Image) -> Image.Image:
    """Flatten any transparency onto the app background; store slots reject alpha."""
    if img.mode in ("RGBA", "LA", "P"):
        img = img.convert("RGBA")
        flat = Image.new("RGB", img.size, BG)
        flat.paste(img, mask=img.split()[-1])
        return flat
    return img.convert("RGB")


def backdrop(size: tuple[int, int]) -> Image.Image:
    """App background with a soft violet glow at the top."""
    w, h = size
    base = Image.new("RGB", size, BG)
    glow = Image.new("RGB", size, BG)
    d = ImageDraw.Draw(glow)
    d.ellipse((-w * 0.3, -h * 0.35, w * 1.3, h * 0.35), fill=(46, 22, 92))
    glow = glow.filter(ImageFilter.GaussianBlur(radius=w // 5))
    return Image.blend(base, glow, 0.85)


def fit(img: Image.Image, box: tuple[int, int]) -> Image.Image:
    scale = min(box[0] / img.width, box[1] / img.height)
    return img.resize((round(img.width * scale), round(img.height * scale)), Image.LANCZOS)


def rounded(img: Image.Image, radius: int) -> tuple[Image.Image, Image.Image]:
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, img.width - 1, img.height - 1), radius, fill=255)
    return img, mask


def ios_shot(img: Image.Image) -> Image.Image:
    img = rgb(img)
    if img.size in IOS_SIZES:
        return img if img.size == IOS_TARGET else img.resize(IOS_TARGET, Image.LANCZOS)
    canvas = Image.new("RGB", IOS_TARGET, BG)
    shot = fit(img, IOS_TARGET)
    canvas.paste(shot, ((IOS_TARGET[0] - shot.width) // 2, (IOS_TARGET[1] - shot.height) // 2))
    return canvas


def play_shot(img: Image.Image) -> Image.Image:
    img = rgb(img)
    canvas = backdrop(PLAY_TARGET)
    shot = fit(img, (PLAY_TARGET[0] - 120, PLAY_TARGET[1] - 120))
    shot, mask = rounded(shot, radius=round(shot.width * 0.07))
    x = (PLAY_TARGET[0] - shot.width) // 2
    y = (PLAY_TARGET[1] - shot.height) // 2
    shadow = Image.new("L", PLAY_TARGET, 0)
    ImageDraw.Draw(shadow).rounded_rectangle(
        (x, y + 12, x + shot.width, y + shot.height + 12), round(shot.width * 0.07), fill=150
    )
    canvas.paste((0, 0, 0), mask=shadow.filter(ImageFilter.GaussianBlur(24)))
    canvas.paste(shot, (x, y), mask)
    return canvas


def feature_graphic(app: dict[str, object]) -> Image.Image:
    size = (1024, 500)
    canvas = backdrop(size)
    icon = rgb(Image.open(str(app["icon"]))).resize((240, 240), Image.LANCZOS)
    icon, mask = rounded(icon, 54)
    canvas.paste(icon, (90, 130), mask)
    d = ImageDraw.Draw(canvas)
    d.text((380, 175), str(app["name"]), font=font("700Bold", 64), fill=(250, 250, 250))
    d.text((382, 262), str(app["tagline"]), font=font("500Medium", 28), fill=(196, 181, 253))
    return canvas


def main() -> None:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("--app", choices=sorted(APPS), required=True)
    ap.add_argument("--out", default="store-assets")
    ap.add_argument("shots", nargs="+", help="screenshots in listing order")
    args = ap.parse_args()

    app = APPS[args.app]
    out = pathlib.Path(args.out) / args.app
    (out / "ios").mkdir(parents=True, exist_ok=True)
    (out / "play").mkdir(parents=True, exist_ok=True)

    for i, path in enumerate(args.shots, start=1):
        src = Image.open(path)
        ios_shot(src).save(out / "ios" / f"{i:02d}.png", optimize=True)
        play_shot(src).save(out / "play" / f"{i:02d}.png", optimize=True)
        print(f"{path}: {src.size[0]}x{src.size[1]} {src.mode} -> ios 1320x2868, play 1080x1920")

    feature_graphic(app).save(out / "play" / "feature-graphic.png")
    icon = rgb(Image.open(str(app["icon"]))).resize((512, 512), Image.LANCZOS)
    icon.save(out / "play" / "icon-512.png")
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
