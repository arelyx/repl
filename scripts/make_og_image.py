#!/usr/bin/env python3
"""Render frontend/public/og-image.png, the 1200x630 link-preview card.

Colors come from the theme tokens in frontend/src/styles/ and the mark from
frontend/src/components/Logo.tsx. Fonts are the Red Hat variable fonts the
SPA ships (frontend/node_modules/@fontsource-variable/*, so run `npm ci`
first); they are woff2, which Pillow can't open, so fontTools + brotli
unpack them. Without those it falls back to DejaVu.

    pip install pillow fonttools brotli
    python scripts/make_og_image.py
"""
import io
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "frontend" / "public" / "og-image.png"
FONTS = ROOT / "frontend" / "node_modules" / "@fontsource-variable"

W, H = 1200, 630
S = 2  # supersample, then downscale for smooth edges

GRAPHITE = "#1c2029"  # --background
SLATE = "#222731"     # --card
TILE = "#2c3240"      # logo tile
WIRE = "#363d4b"      # --border
FG = "#dce1ea"        # --foreground
MUTED = "#939cad"     # --muted-foreground
PRIMARY = "#82aaff"   # --primary
IGNITION = "#f2b544"  # --color-ignition


def font(family: str, size: int, weight: int):
    path = FONTS / family / "files" / f"{family}-latin-wght-normal.woff2"
    try:
        from fontTools.ttLib import TTFont

        buf = io.BytesIO()
        tt = TTFont(path)
        tt.flavor = None
        tt.save(buf)
        buf.seek(0)
        f = ImageFont.truetype(buf, size * S)
        f.set_variation_by_axes([weight])
        return f
    except Exception as e:  # missing fonts or fontTools
        print(f"note: {family} unavailable ({e}); using DejaVu")
        mono = "mono" in family
        name = "DejaVuSansMono" if mono else "DejaVuSans"
        bold = "-Bold" if weight >= 600 else ""
        return ImageFont.truetype(f"/usr/share/fonts/truetype/dejavu/{name}{bold}.ttf", size * S)


def logo_mark(d: ImageDraw.ImageDraw, x: int, y: int, size: int) -> None:
    """Logo.tsx's 32x32 viewBox, scaled to `size` px at (x, y)."""
    k = size / 32 * S
    x, y = x * S, y * S

    def p(px: float, py: float):
        return (x + px * k, y + py * k)

    d.rounded_rectangle([p(1, 1), p(31, 31)], radius=5 * k, fill=TILE, outline=PRIMARY, width=round(2 * k))
    w = round(3 * k)
    pts = [p(9, 11), p(15, 16), p(9, 21)]
    d.line(pts, fill=FG, width=w, joint="curve")
    for c in (pts[0], pts[2]):  # round caps
        d.ellipse([c[0] - w / 2, c[1] - w / 2, c[0] + w / 2, c[1] + w / 2], fill=FG)
    d.rounded_rectangle([p(17, 19), p(24, 22)], radius=1 * k, fill=IGNITION)


def main() -> None:
    img = Image.new("RGB", (W * S, H * S), GRAPHITE)
    d = ImageDraw.Draw(img)

    # Faint grid, like the wire between workspace tiles.
    for gx in range(0, W, 60):
        d.line([(gx * S, 0), (gx * S, H * S)], fill="#1f2430", width=S)
    for gy in range(0, H, 60):
        d.line([(0, gy * S), (W * S, gy * S)], fill="#1f2430", width=S)

    # Slate panel with a top bar, standing in for the workspace.
    px0, py0, px1, py1 = 72, 72, W - 72, H - 72
    d.rounded_rectangle([px0 * S, py0 * S, px1 * S, py1 * S], radius=16 * S, fill=SLATE, outline=WIRE, width=2 * S)
    d.line([(px0 * S, (py0 + 56) * S), (px1 * S, (py0 + 56) * S)], fill=WIRE, width=2 * S)
    for i, c in enumerate(("#3a4150", "#3a4150", "#3a4150")):
        cx, cy = px0 + 32 + i * 22, py0 + 28
        d.ellipse([(cx - 6) * S, (cy - 6) * S, (cx + 6) * S, (cy + 6) * S], fill=c)
    # Run button in the ignition color, as in the workspace title bar.
    rx1 = px1 - 28
    rx0 = rx1 - 104
    d.rounded_rectangle([rx0 * S, (py0 + 14) * S, rx1 * S, (py0 + 42) * S], radius=4 * S, fill=IGNITION)
    tri = [(rx0 + 20, py0 + 21), (rx0 + 20, py0 + 35), (rx0 + 32, py0 + 28)]
    d.polygon([(a * S, b * S) for a, b in tri], fill="#1a1405")
    d.text(((rx0 + 42) * S, (py0 + 28) * S), "Run", font=font("red-hat-text", 18, 700), fill="#1a1405", anchor="lm")

    # Mark + wordmark.
    logo_mark(d, px0 + 64, py0 + 120, 120)
    d.text(((px0 + 216) * S, (py0 + 180) * S), "Repl", font=font("red-hat-display", 112, 700), fill=FG, anchor="lm")

    d.text(
        ((px0 + 66) * S, (py0 + 296) * S),
        "Code, run, and collaborate in the browser",
        font=font("red-hat-text", 38, 500),
        fill=FG,
        anchor="lm",
    )
    d.text(
        ((px0 + 66) * S, (py0 + 344) * S),
        "in dozens of languages.",
        font=font("red-hat-text", 38, 500),
        fill=MUTED,
        anchor="lm",
    )
    mono = font("red-hat-mono", 26, 500)
    d.text(((px0 + 66) * S, (py0 + 418) * S), "$", font=mono, fill=PRIMARY, anchor="lm")
    d.text(((px0 + 92) * S, (py0 + 418) * S), "python main.py · npm run dev · cargo run", font=mono, fill=MUTED, anchor="lm")

    img = img.resize((W, H), Image.LANCZOS)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    img.save(OUT, optimize=True)
    print(f"wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
