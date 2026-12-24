"""The ballpark's sign sheet without real logos, for the App Store edition of the game
(waterfront/app-store/edition.mjs) -> waterfront/app-store/oracle-park-signs.webp.

It starts from public/textures/oracle-park/atlas.webp (assets/blender/tools/oracle_park_atlas.py), keeps the
size and every cell in place, and changes four cells:
    coke          empty: the bottle in left field has no script
    banner_green  a plain baseball without the team name across it
    banner_black  the same baseball in place of the cap insignia
    flag_orange, flag_black   the same baseball in place of the cap insignia
The words in letters (ORACLE PARK, GIANTS and so on) stay, as on the other real places in the game.

Run it again when the sheet changes (the App Store build stops until then):
    python3 scripts/assets/oracle-park-plain-signs.py      (needs Pillow with WebP)
"""
import hashlib
import json
import os

from PIL import Image, ImageDraw

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SHEET = os.path.join(REPO, "public", "textures", "oracle-park", "atlas.webp")
CELLS = os.path.join(REPO, "assets", "blender", "data", "oracle-park-atlas.json")
OUT = os.path.join(REPO, "waterfront", "app-store", "oracle-park-signs.webp")
NOTE = os.path.join(REPO, "waterfront", "app-store", "oracle-park-signs.json")

ORANGE = (253, 90, 30, 255)   # the banners' frame, as in the sheet
LEATHER = (238, 232, 214, 255)
SEAM = (190, 60, 44, 255)
SMOOTH = 4  # draw larger, then shrink: smooth edges


def ball(r):
    """A baseball of radius r pixels with two seams, on a clear ground."""
    s = r * SMOOTH
    size = 2 * s
    img = Image.new("RGBA", (size, size), LEATHER[:3] + (0,))
    ImageDraw.Draw(img).ellipse([0, 0, size - 1, size - 1], fill=LEATHER)
    seams = Image.new("RGBA", (size, size), SEAM[:3] + (0,))
    d = ImageDraw.Draw(seams)
    for side in (-1, 1):
        cx = s + side * 1.32 * s
        d.ellipse([cx - 0.86 * s, s - 0.86 * s, cx + 0.86 * s, s + 0.86 * s], outline=SEAM, width=max(1, round(0.045 * s)))
    # (the seams end at the ball's edge)
    img.paste(seams, (0, 0), Image.composite(seams.getchannel("A"), Image.new("L", (size, size), 0), img.getchannel("A")))
    return img.resize((2 * r, 2 * r), Image.LANCZOS)


def main():
    with open(CELLS) as f:
        cells = json.load(f)["cells"]
    with open(SHEET, "rb") as f:
        source = hashlib.sha256(f.read()).hexdigest()
    sheet = Image.open(SHEET).convert("RGBA")
    draw = ImageDraw.Draw(sheet)

    def put_ball(cx, cy, r):
        sheet.alpha_composite(ball(r), (cx - r, cy - r))

    x, y, w, h = cells["coke"]
    draw.rectangle([x, y, x + w - 1, y + h - 1], fill=(232, 74, 28, 0))  # the sheet's clear ground
    # The banners: the ground and the frame again down to the words, then the ball where the mark was.
    for name, words, middle in (("banner_green", 0.54, 0.30), ("banner_black", 0.60, 0.33)):
        x, y, w, h = cells[name]
        ground = sheet.getpixel((x + 24, y + 24))
        draw.rectangle([x, y, x + w - 1, y + int(h * words)], fill=ground)
        draw.rectangle([x + 6, y + 6, x + w - 7, y + h - 7], outline=ORANGE, width=3)
        put_ball(x + w // 2, y + int(h * middle), int(w * 0.36))
    for name in ("flag_orange", "flag_black"):
        x, y, w, h = cells[name]
        ground = sheet.getpixel((x + 16, y + 16))
        draw.rectangle([x, y, x + w - 1, y + h - 1], fill=ground)
        put_ball(x + w // 2, y + h // 2, int(h * 0.36))

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    sheet.save(OUT, "WEBP", quality=92, method=6, exact=True)
    with open(OUT, "rb") as f:
        made = f.read()
    with open(NOTE, "w") as f:
        json.dump({"made": "scripts/assets/oracle-park-plain-signs.py", "from": "public/textures/oracle-park/atlas.webp",
                   "fromSha256": source, "sha256": hashlib.sha256(made).hexdigest(), "bytes": len(made)}, f, indent=1)
        f.write("\n")
    print(f"{os.path.relpath(OUT, REPO)}: {sheet.width}x{sheet.height}, {len(made)} bytes")


if __name__ == "__main__":
    main()
