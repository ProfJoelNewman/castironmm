#!/usr/bin/env python3
"""
Generate the full PWA icon suite, Apple Touch Icon, favicons, and 1200x630 Open Graph
social share banner for Cast Iron Men's Meeting from the forged-iron master artwork.
"""

import argparse
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont


PROJECT_ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = PROJECT_ROOT / "icons"
DEFAULT_MASTER = Path(
    "/home/jnewman/.gemini/antigravity/brain/eb53ac16-4a1e-445a-86a6-edfd72140ee5/"
    "cast_iron_icon_master_v3_1796403936274.jpg"
)


def create_maskable(src: Image.Image, size: int, scale: float = 0.78) -> Image.Image:
    """Place master emblem cleanly inside the Android maskable safe zone (80% circle)."""
    # Sample corner background tone from master image for seamless dark steel bleed
    corner = src.resize((16, 16), Image.Resampling.LANCZOS).getpixel((0, 0))
    bg = Image.new("RGBA", (size, size), (*corner[:3], 255))

    # Add subtle radial dark vignette / brushed feel using blurred stretched master
    stretched = src.resize((size, size), Image.Resampling.LANCZOS).filter(
        ImageFilter.GaussianBlur(radius=max(12, size // 18))
    )
    bg = Image.blend(bg, stretched.convert("RGBA"), 0.45)

    inner_size = int(size * scale)
    fg = src.resize((inner_size, inner_size), Image.Resampling.LANCZOS).convert("RGBA")

    # Soft feathered edge mask on fg so it blends seamlessly into the dark brushed steel canvas
    mask = Image.new("L", (inner_size, inner_size), 0)
    draw = ImageDraw.Draw(mask)
    pad = max(6, inner_size // 22)
    draw.rounded_rectangle(
        [pad, pad, inner_size - pad, inner_size - pad],
        radius=inner_size // 6,
        fill=255,
    )
    mask = mask.filter(ImageFilter.GaussianBlur(radius=max(6, inner_size // 26)))

    offset = (size - inner_size) // 2
    bg.paste(fg, (offset, offset), mask)
    return bg.convert("RGB")


def load_font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont:
    candidates = (
        [
            "/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        ]
        if bold
        else [
            "/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        ]
    )
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size=size)
    return ImageFont.load_default()


def create_og_banner(src: Image.Image) -> Image.Image:
    """Create a 1200x630 Open Graph preview image for SMS / iMessage / Facebook sharing."""
    w, h = 1200, 630
    canvas = Image.new("RGBA", (w, h), (9, 11, 14, 255))

    # Ultra-subtle machined steel grid composited cleanly with low alpha
    grid = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    g_line = ImageDraw.Draw(grid)
    for x in range(0, w, 42):
        g_line.line([(x, 0), (x, h)], fill=(255, 255, 255, 11), width=1)
    for y in range(0, h, 42):
        g_line.line([(0, y), (w, y)], fill=(255, 255, 255, 11), width=1)
    canvas = Image.alpha_composite(canvas, grid)

    # Top molten ember accent bar
    draw = ImageDraw.Draw(canvas)
    for x in range(w):
        t = x / w
        g = int(106 + (176 - 106) * t)
        b = int(32 * t)
        draw.line([(x, 0), (x, 7)], fill=(255, g, b, 255))

    # Left forged emblem medallion
    emblem_size = 420
    emblem = src.resize((emblem_size, emblem_size), Image.Resampling.LANCZOS).convert("RGBA")
    mask = Image.new("L", (emblem_size, emblem_size), 0)
    mdraw = ImageDraw.Draw(mask)
    mdraw.rounded_rectangle([0, 0, emblem_size, emblem_size], radius=54, fill=255)

    # Warm orange glow behind medallion
    glow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow)
    gdraw.ellipse([36, 60, 510, 560], fill=(255, 106, 0, 72))
    glow = glow.filter(ImageFilter.GaussianBlur(radius=48))
    canvas = Image.alpha_composite(canvas, glow)
    ex, ey = 76, (h - emblem_size) // 2
    canvas.paste(emblem, (ex, ey), mask)

    # Thin metallic ember border around medallion
    draw = ImageDraw.Draw(canvas)
    draw.rounded_rectangle(
        [ex, ey, ex + emblem_size, ey + emblem_size],
        radius=54,
        outline=(255, 146, 48, 175),
        width=3,
    )

    # Right typography column (with generous right safe margin)
    tx = 548
    f_eyebrow = load_font(23, bold=True)
    f_title = load_font(92, bold=True)
    f_sub = load_font(44, bold=True)
    f_body = load_font(27, bold=False)
    f_verse = load_font(21, bold=True)

    draw.text((tx, 132), "FAITH  •  BROTHERHOOD  •  STRENGTH", font=f_eyebrow, fill=(255, 152, 48, 255))
    draw.text((tx, 174), "CAST IRON", font=f_title, fill=(242, 245, 250, 255))
    draw.text((tx, 278), "MEN'S MEETING", font=f_sub, fill=(255, 176, 32, 255))

    # Divider line
    draw.rectangle([tx, 348, tx + 520, 352], fill=(255, 106, 0, 220))

    draw.text((tx, 378), "Every 3rd Thursday  •  6:00 PM – 8:00 PM", font=f_body, fill=(224, 229, 236, 255))
    draw.text((tx, 420), "Directions, Schedule, Materials & RSVP", font=f_body, fill=(160, 170, 184, 255))
    draw.text((tx, 482), "“AS IRON SHARPENS IRON” — PROVERBS 27:17", font=f_verse, fill=(255, 148, 46, 255))

    return canvas.convert("RGB")


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate Cast Iron PWA icons and OG preview.")
    parser.add_argument("--master", type=Path, default=DEFAULT_MASTER)
    args = parser.parse_args()

    if not args.master.exists():
        raise FileNotFoundError(f"Master icon not found: {args.master}")

    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    master = Image.open(args.master).convert("RGB")

    # Standard square icons
    for name, sz in [
        ("icon-512.png", 512),
        ("icon-192.png", 192),
        ("apple-touch-icon.png", 180),
        ("favicon-64.png", 64),
        ("favicon-32.png", 32),
    ]:
        out = master.resize((sz, sz), Image.Resampling.LANCZOS)
        out.save(ICONS_DIR / name, format="PNG", optimize=True)
        print(f"Wrote {ICONS_DIR / name} ({sz}x{sz})")

    # Maskable safe-zone icons for Android adaptive icons
    for name, sz in [
        ("icon-maskable-512.png", 512),
        ("icon-maskable-192.png", 192),
    ]:
        out = create_maskable(master, sz, scale=0.76)
        out.save(ICONS_DIR / name, format="PNG", optimize=True)
        print(f"Wrote {ICONS_DIR / name} ({sz}x{sz} maskable)")

    # Social Open Graph preview card
    og = create_og_banner(master)
    og.save(ICONS_DIR / "og-share.png", format="PNG", optimize=True)
    print(f"Wrote {ICONS_DIR / 'og-share.png'} (1200x630)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
