"""Draws the pixel-helmet icons. Run: python scripts/make_icons.py (needs Pillow)."""
from pathlib import Path
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "src-tauri" / "icons"

# 16x16. H shell, h shade, s shine, F face or visor, E eye, B lower face, G grille
HELMET = [
    "................",
    "....HHHHHH......",
    "..HHHssHHHHH....",
    ".HHHssHHHHHHH...",
    ".HHssHHHHHHHHH..",
    "HHHsHHHHHHHHHH..",
    "HHHHHHHHHHHHHH..",
    "hHHHHHHHHHHHHHhh",
    "hhhhhhhhhhhhhhhh",
    "hHHhFFFFFEFFEF..",
    "hHHhFFFFFEFFEF..",
    "hHHGGGGGGGGGGGG.",
    ".hhBBGBBGBBGBBG.",
    "..hBBGBBGBBGBBG.",
    "...BBBBBBBBBB...",
    "....BBBBBBBB....",
]

BLUE = {"H": "#2A3FA8", "h": "#1C2C7A", "s": "#4C63D0", "F": "#E8B48C",
        "E": "#1B2340", "B": "#DDA63F", "G": "#B8C0C8"}
RED = {"H": "#D40000", "h": "#9E0000", "s": "#FF5A4A", "F": "#1B2340",
       "E": "#4C63D0", "B": "#D40000", "G": "#FFE14D"}


def helmet(palette):
    im = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    for y, row in enumerate(HELMET):
        assert len(row) == 16, (y, len(row))
        for x, c in enumerate(row):
            if c != ".":
                rgb = palette[c].lstrip("#")
                im.putpixel((x, y), tuple(int(rgb[i:i + 2], 16) for i in (0, 2, 4)) + (255,))
    return im


def scaled(im, size):
    return im.resize((size, size), Image.NEAREST)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    blue, red = helmet(BLUE), helmet(RED)
    scaled(blue, 32).save(OUT / "32x32.png")
    scaled(blue, 128).save(OUT / "128x128.png")
    scaled(blue, 256).save(OUT / "128x128@2x.png")
    scaled(blue, 512).save(OUT / "icon.png")
    scaled(blue, 32).save(OUT / "tray-stokes.png")
    scaled(red, 32).save(OUT / "tray-hamilton.png")
    sizes = [16, 32, 48, 64, 128, 256]
    frames = [scaled(blue, s) for s in sizes]
    frames[-1].save(OUT / "icon.ico", sizes=[(s, s) for s in sizes], append_images=frames[:-1])


if __name__ == "__main__":
    main()
