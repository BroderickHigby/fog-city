"""The sign atlas of Oracle Park -> public/textures/oracle-park/atlas.webp and
assets/blender/data/oracle-park-atlas.json (the cell rectangles, in pixels).

assets/blender/models/oracle_park.py embeds the atlas in public/models/oracle-park.glb. The atlas
holds the lettering and marks the real park shows: the ORACLE PARK letters (roof sign, clock towers,
scoreboard), the "HOME OF THE SAN FRANCISCO GIANTS" band of the gate, the Coca-Cola script of the
left-field bottle, the two King Street banners, three flags, the scoreboard clock, the statue plaque
and flat colour swatches for the small solid parts (kayaks, paddlers, flags).

Run with a Python that has Pillow, on macOS (the letter face is Superclarendon, a system font):
    /usr/bin/python3 assets/blender/tools/oracle_park_atlas.py
Two cells are public-domain marks from Wikimedia Commons, kept beside the atlas:
    public/textures/oracle-park/coca-cola-script.webp   File:Coca-Cola logo.svg (public domain)
    public/textures/oracle-park/sf-insignia.webp        File:San Francisco Giants Cap Insignia.svg (public domain)
Everything else is drawn here.
"""
import json
import math
import os

from PIL import Image, ImageDraw, ImageFont

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
TEX = os.path.join(REPO, "public", "textures", "oracle-park")
OUT = os.path.join(TEX, "atlas.webp")
CELLS = os.path.join(REPO, "assets", "blender", "data", "oracle-park-atlas.json")
CLARENDON = "/System/Library/Fonts/Supplemental/SuperClarendon.ttc"
FALLBACK = "/System/Library/Fonts/Supplemental/Georgia Bold.ttf"
W, H = 2048, 1024

ORANGE = (253, 90, 30, 255)      # Giants orange
SIGN = (232, 74, 28, 255)        # the sign letters by day
RIM = (255, 214, 150, 255)       # the neon tube round each letter
CREAM = (243, 229, 196, 255)
GREEN = (28, 62, 52, 255)        # the park's dark green steel
BLACK = (18, 18, 18, 255)


def font(size, face="Bold"):
    try:
        for i in range(8):
            f = ImageFont.truetype(CLARENDON, size, index=i)
            if f.getname()[1] == face:
                return f
    except OSError:
        pass
    return ImageFont.truetype(FALLBACK, size)


def spaced(draw, xy, text, f, fill, track=0, stroke=0, stroke_fill=None):
    x, y = xy
    for ch in text:
        draw.text((x, y), ch, font=f, fill=fill, stroke_width=stroke, stroke_fill=stroke_fill)
        x += draw.textlength(ch, font=f) + track
    return x


def width(draw, text, f, track=0):
    return sum(draw.textlength(ch, font=f) + track for ch in text) - track


def fit_text(img, box, text, face, fill, track_k=0.06, stroke_k=0.0, stroke_fill=None, pad=6):
    """Draw text centred in box (x, y, w, h), as large as fits."""
    x0, y0, w, h = box
    d = ImageDraw.Draw(img)
    size = h
    while size > 6:
        f = font(size, face)
        tr = int(size * track_k)
        st = max(0, int(round(size * stroke_k)))
        l, t, r, b = d.textbbox((0, 0), text.replace(" ", "X"), font=f, stroke_width=st)
        tw = width(d, text, f, tr) + 2 * st
        if tw <= w - 2 * pad and (b - t) <= h - 2 * pad:
            break
        size -= 2
    spaced(d, (x0 + (w - tw) / 2 + st, y0 + (h - (b - t)) / 2 - t), text, f, fill, tr, st, stroke_fill)


def cell_letters(img, box):
    # ORACLE PARK: orange-red slab letters with a pale tube round each one
    fit_text(img, box, "ORACLE PARK", "Bold", SIGN, track_k=0.07, stroke_k=0.035, stroke_fill=RIM, pad=10)


def cell_band(img, box):
    x, y, w, h = box
    d = ImageDraw.Draw(img)
    d.rectangle([x, y, x + w - 1, y + h - 1], fill=GREEN)
    d.rectangle([x, y + 5, x + w - 1, y + 9], fill=(200, 164, 90, 255))
    d.rectangle([x, y + h - 10, x + w - 1, y + h - 6], fill=(200, 164, 90, 255))
    fit_text(img, (x + 20, y + 12, w - 40, h - 24), "HOME OF THE SAN FRANCISCO GIANTS", "Bold", ORANGE, track_k=0.16, pad=4)


def white_of(path, size):
    src = Image.open(path).convert("RGBA")
    src.thumbnail(size, Image.LANCZOS)
    a = src.getchannel("A")
    out = Image.new("RGBA", src.size, (255, 255, 255, 0))
    out.putalpha(a)
    return out


def tinted(path, size, rgb):
    """A mark in one colour. The insignia file is orange on black: its red channel is the mask."""
    src = Image.open(path).convert("RGBA")
    src.thumbnail(size, Image.LANCZOS)
    mask = src.getchannel("R").point(lambda v: min(255, int(v * 255 / 250)))
    col = Image.new("RGBA", src.size, rgb)
    col.putalpha(mask)
    return col


def cell_coke(img, box):
    x, y, w, h = box
    logo = white_of(os.path.join(TEX, "coca-cola-script.webp"), (w - 16, h - 16))
    img.alpha_composite(logo, (x + (w - logo.width) // 2, y + (h - logo.height) // 2))


def cell_banner_green(img, box):
    x, y, w, h = box
    d = ImageDraw.Draw(img)
    d.rectangle([x, y, x + w - 1, y + h - 1], fill=(24, 74, 56, 255))
    d.rectangle([x + 6, y + 6, x + w - 7, y + h - 7], outline=ORANGE, width=3)
    # a baseball with the team name across it
    cx, cy, r = x + w // 2, y + int(h * 0.30), int(w * 0.36)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(238, 232, 214, 255))
    for s in (-1, 1):
        d.arc([cx + s * r * 0.55 - r, cy - r, cx + s * r * 0.55 + r, cy + r], 120 if s > 0 else -60, 240 if s > 0 else 60, fill=(190, 60, 44, 255), width=3)
    fit_text(img, (x + 2, cy - int(h * 0.07), w - 4, int(h * 0.14)), "GIANTS", "Black", ORANGE, track_k=0.0, stroke_k=0.07, stroke_fill=BLACK, pad=2)
    fit_text(img, (x + 8, y + int(h * 0.56), w - 16, int(h * 0.09)), "SAN FRANCISCO", "Bold", CREAM, track_k=0.04, pad=2)
    fit_text(img, (x + 8, y + int(h * 0.70), w - 16, int(h * 0.10)), "ORACLE", "Bold", CREAM, track_k=0.1, pad=2)
    fit_text(img, (x + 8, y + int(h * 0.80), w - 16, int(h * 0.10)), "PARK", "Bold", CREAM, track_k=0.1, pad=2)


def cell_banner_black(img, box):
    x, y, w, h = box
    d = ImageDraw.Draw(img)
    d.rectangle([x, y, x + w - 1, y + h - 1], fill=BLACK)
    d.rectangle([x + 6, y + 6, x + w - 7, y + h - 7], outline=ORANGE, width=3)
    sf = tinted(os.path.join(TEX, "sf-insignia.webp"), (int(w * 0.74), int(h * 0.42)), ORANGE)
    img.alpha_composite(sf, (x + (w - sf.width) // 2, y + int(h * 0.12)))
    fit_text(img, (x + 8, y + int(h * 0.62), w - 16, int(h * 0.10)), "GIANTS", "Black", ORANGE, track_k=0.06, pad=2)
    fit_text(img, (x + 8, y + int(h * 0.76), w - 16, int(h * 0.07)), "BASEBALL", "Bold", CREAM, track_k=0.1, pad=2)


def cell_flag_us(img, box):
    x, y, w, h = box
    d = ImageDraw.Draw(img)
    for i in range(13):
        d.rectangle([x, y + i * h / 13, x + w - 1, y + (i + 1) * h / 13], fill=(178, 34, 52, 255) if i % 2 == 0 else (245, 245, 245, 255))
    cw, ch = int(w * 0.4), int(h * 7 / 13)
    d.rectangle([x, y, x + cw, y + ch], fill=(40, 52, 110, 255))
    for r in range(9):
        n = 6 if r % 2 == 0 else 5
        for c in range(n):
            sx = x + (c + (0.5 if n == 6 else 1.0)) * cw / 6
            sy = y + (r + 0.6) * ch / 9.4
            d.ellipse([sx - 2.4, sy - 2.4, sx + 2.4, sy + 2.4], fill=(245, 245, 245, 255))


def cell_flag_team(img, box, ground, mark):
    x, y, w, h = box
    d = ImageDraw.Draw(img)
    d.rectangle([x, y, x + w - 1, y + h - 1], fill=ground)
    sf = tinted(os.path.join(TEX, "sf-insignia.webp"), (int(w * 0.5), int(h * 0.8)), mark)
    img.alpha_composite(sf, (x + (w - sf.width) // 2, y + (h - sf.height) // 2))


def cell_clock(img, box):
    x, y, w, h = box
    d = ImageDraw.Draw(img)
    cx, cy, r = x + w / 2, y + h / 2, w / 2 - 3
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(26, 26, 26, 255))
    r1 = r - 9
    d.ellipse([cx - r1, cy - r1, cx + r1, cy + r1], fill=(246, 242, 230, 255))
    f = font(int(r * 0.26), "Bold")
    for n in range(1, 13):
        a = math.radians(n * 30 - 90)
        tx, ty = cx + math.cos(a) * r1 * 0.76, cy + math.sin(a) * r1 * 0.76
        l, t, rr, b = d.textbbox((0, 0), str(n), font=f)
        d.text((tx - (rr - l) / 2 - l, ty - (b - t) / 2 - t), str(n), font=f, fill=BLACK)
    for m in range(60):
        a = math.radians(m * 6)
        k0 = 0.90 if m % 5 == 0 else 0.95
        d.line([cx + math.sin(a) * r1 * k0, cy - math.cos(a) * r1 * k0, cx + math.sin(a) * r1 * 0.99, cy - math.cos(a) * r1 * 0.99], fill=BLACK, width=3 if m % 5 == 0 else 1)
    # hands at 7:15, first pitch
    for ang, ln, wd in ((math.radians(7.25 * 30), 0.5, 9), (math.radians(15 * 6), 0.78, 6)):
        d.line([cx - math.sin(ang) * r1 * 0.1, cy + math.cos(ang) * r1 * 0.1, cx + math.sin(ang) * r1 * ln, cy - math.cos(ang) * r1 * ln], fill=BLACK, width=wd)
    d.ellipse([cx - 7, cy - 7, cx + 7, cy + 7], fill=BLACK)


def cell_plaque(img, box):
    x, y, w, h = box
    d = ImageDraw.Draw(img)
    d.rectangle([x, y, x + w - 1, y + h - 1], fill=(66, 54, 40, 255))
    d.rectangle([x + 5, y + 5, x + w - 6, y + h - 6], outline=(120, 100, 70, 255), width=2)
    fit_text(img, (x + 10, y + 12, w - 20, 26), "WILLIE HOWARD MAYS, JR.", "Bold", (164, 140, 100, 255), track_k=0.04, pad=1)
    fit_text(img, (x + 30, y + 40, w - 60, 20), "\"THE SAY HEY KID\"", "Bold", (150, 128, 92, 255), track_k=0.04, pad=1)
    for i in range(9):
        inset = 14 + (i * 7) % 18
        d.rectangle([x + inset, y + 70 + i * 12, x + w - inset, y + 74 + i * 12], fill=(128, 108, 78, 255))


SWATCHES = {
    "red": (200, 44, 40), "yellow": (236, 196, 40), "orange": (240, 110, 30), "blue": (38, 96, 170), "lime": (150, 196, 60),
    "white": (238, 236, 228), "black": (24, 24, 24), "skin_a": (204, 160, 128), "skin_b": (128, 88, 62), "vest": (236, 120, 36),
    "steel": (36, 44, 46), "teal": (50, 150, 150), "navy": (30, 44, 80), "grey": (128, 132, 132), "cokered": (206, 26, 34), "pole": (226, 226, 220),
}


def main():
    img = Image.new("RGBA", (W, H), (232, 74, 28, 0))
    cells = {
        "letters": (0, 0, 2048, 250),
        "band": (0, 258, 2048, 96),
        "coke": (0, 364, 1000, 330),
        "banner_green": (1010, 364, 210, 600),
        "banner_black": (1230, 364, 210, 600),
        "flag_us": (1450, 364, 256, 136),
        "flag_orange": (1450, 510, 256, 136),
        "flag_black": (1450, 656, 256, 136),
        "clock": (1716, 364, 320, 320),
        "plaque": (1716, 694, 320, 190),
    }
    cell_letters(img, cells["letters"])
    cell_band(img, cells["band"])
    cell_coke(img, cells["coke"])
    cell_banner_green(img, cells["banner_green"])
    cell_banner_black(img, cells["banner_black"])
    cell_flag_us(img, cells["flag_us"])
    cell_flag_team(img, cells["flag_orange"], ORANGE, BLACK)
    cell_flag_team(img, cells["flag_black"], BLACK, ORANGE)
    cell_clock(img, cells["clock"])
    cell_plaque(img, cells["plaque"])
    d = ImageDraw.Draw(img)
    for i, (name, rgb) in enumerate(SWATCHES.items()):
        x, y = 8 + (i % 16) * 62, 716 + (i // 16) * 62
        d.rectangle([x, y, x + 55, y + 55], fill=rgb + (255,))
        cells["sw_" + name] = (x + 8, y + 8, 40, 40)
    os.makedirs(TEX, exist_ok=True)
    img.save(OUT, "WEBP", quality=92, method=6, exact=True)
    with open(CELLS, "w") as f:
        json.dump({"made": "assets/blender/tools/oracle_park_atlas.py", "size": [W, H], "cells": cells}, f)
        f.write("\n")
    print(f"atlas.webp {W}x{H}, {os.path.getsize(OUT) // 1024} KiB, {len(cells)} cells")


if __name__ == "__main__":
    main()
