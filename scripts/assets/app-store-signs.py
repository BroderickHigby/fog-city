"""Signs with real names or logos, painted again with invented names, for the App Store edition of the game
(waterfront/app-store/edition.mjs) -> waterfront/app-store/signs/ and signs.json there.

Every picture keeps its file name, its size and the place of everything on it, so the game's code does not
change. The website keeps its own pictures. The names are the ones of scripts/qa/apple/fictional-signs.mjs
and fictional-shops.mjs where those have one. Faces of real people in the photographs are blurred.

Run it again when one of the pictures changes (the App Store build stops until then):
    python3 scripts/assets/app-store-signs.py [part of a file name ...]
(needs Pillow with WebP, numpy and the Liberation fonts; FOG_CITY_FONTS names another folder with them)
"""
import hashlib
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(REPO, "waterfront", "app-store", "signs")
NOTE = os.path.join(OUT, "signs.json")
FONTS = os.environ.get("FOG_CITY_FONTS", "/usr/share/fonts/truetype/liberation")

SERIF, SERIF_ITALIC, SERIF_PLAIN = "LiberationSerif-Bold", "LiberationSerif-BoldItalic", "LiberationSerif-Regular"
SERIF_PLAIN_ITALIC, SANS = "LiberationSerif-Italic", "LiberationSans-Bold"


# --- letters ---------------------------------------------------------------------------------------------

def ink(text, font, spacing=0.0):
    """The letters as a mask, cut to their ink. spacing: extra room after each letter, in letter heights."""
    f = ImageFont.truetype(os.path.join(FONTS, font + ".ttf"), 160)
    if spacing:
        at, places = 0.0, []
        for ch in text:
            places.append((at, ch))
            at += f.getlength(ch) + spacing * 160
        width = at
    else:
        places, width = [(0, text)], f.getlength(text)
    mask = Image.new("L", (math.ceil(width) + 160, 320), 0)
    d = ImageDraw.Draw(mask)
    for x, ch in places:
        d.text((60 + x, 40), ch, font=f, fill=255)
    return mask.crop(mask.getbbox())


def blend(img, colour, mask, at=(0, 0)):
    """Lays a colour (or a picture of the mask's size) on img through a mask."""
    if isinstance(colour, tuple) and img.mode == "RGBA" and len(colour) == 3:
        colour += (255,)
    if isinstance(colour, Image.Image):
        colour = colour.convert(img.mode)
        img.paste(colour, at, mask)
    else:
        img.paste(colour, (at[0], at[1], at[0] + mask.width, at[1] + mask.height), mask)


def write(img, box, text, colour, font=SERIF, spacing=0.0, keep=False):
    """Letters that fill the box (x0, y0, x1, y1). keep: they keep their own proportions, in the middle."""
    x0, y0, x1, y1 = box
    m, w, h = ink(text, font, spacing), x1 - x0, y1 - y0
    if keep:
        s = min(w / m.width, h / m.height)
        nw, nh = max(1, round(m.width * s)), max(1, round(m.height * s))
        x0, y0, w, h = x0 + (w - nw) // 2, y0 + (h - nh) // 2, nw, nh
    blend(img, colour, m.resize((w, h), Image.LANCZOS), (x0, y0))


def warp(mask, corners, size, smooth=3):
    """The mask laid on four corners (top left, top right, bottom right, bottom left) of a picture."""
    big = [(x * smooth, y * smooth) for x, y in corners]
    w, h = mask.size
    rows, values = [], []
    for (x, y), (u, v) in zip(big, [(0, 0), (w, 0), (w, h), (0, h)]):
        rows += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]
        values += [u, v]
    k = np.linalg.solve(np.array(rows, float), np.array(values, float))
    full = mask.transform((size[0] * smooth, size[1] * smooth), Image.PERSPECTIVE, tuple(k), Image.BICUBIC)
    return full.resize(size, Image.LANCZOS)


def write_on(img, corners, text, colour, font=SERIF, spacing=0.0, soft=0.0):
    """Letters on a sign that a photograph shows at an angle."""
    m = warp(ink(text, font, spacing), corners, img.size)
    blend(img, colour, m.filter(ImageFilter.GaussianBlur(soft)) if soft else m)


# --- grounds ---------------------------------------------------------------------------------------------

def fill(img, box, colour):
    ImageDraw.Draw(img).rectangle([box[0], box[1], box[2] - 1, box[3] - 1], fill=colour)


def tile(img, box, strip):
    """Covers the box with a clean strip (x0, x1) of the same rows, mirrored side by side."""
    x0, y0, x1, y1 = box
    a = np.asarray(img)
    clean = a[y0:y1, strip[0]:strip[1]]
    pair = np.concatenate([clean, clean[:, ::-1]], axis=1)
    reps = math.ceil((x1 - x0) / pair.shape[1])
    img.paste(Image.fromarray(np.tile(pair, (1, reps, 1))[:, : x1 - x0]), (x0, y0))


def pull_up(img, mask, foot, edge=4):
    """Covers what the mask shows with the colours at the foot of each column (corrugated metal, planks on end)."""
    a = np.asarray(img).astype(np.float32)
    row = a[foot:foot + edge].mean(axis=0, keepdims=True)
    img.paste(Image.fromarray(np.uint8(np.repeat(row, img.height, axis=0).round())), (0, 0), mask)


def plain_rows(img, box, rule):
    """Gives each row of the box the middle colour of its pixels whose r, g, b pass a rule."""
    x0, y0, x1, y1 = box
    a = np.asarray(img)[y0:y1, x0:x1].astype(np.int16)
    good = rule(a[..., 0], a[..., 1], a[..., 2])
    rows = np.stack([np.median(row[on], axis=0) if on.any() else np.median(a[good], axis=0) for row, on in zip(a, good)])
    img.paste(Image.fromarray(np.uint8(np.repeat(rows[:, None], x1 - x0, axis=1))), (x0, y0))


def heal(img, mask, rounds=400, only=None):
    """Covers what the mask shows with the colours around it, which run into each other. only: a mask of the
    pixels that may give their colour (a sign's own board, not the wall next to it)."""
    box = mask.getbbox()
    box = (max(0, box[0] - 3), max(0, box[1] - 3), min(img.width, box[2] + 3), min(img.height, box[3] + 3))
    hole = np.asarray(mask.crop(box)) > 0
    if only:
        hole |= np.asarray(only.crop(box)) == 0
    a = np.asarray(img.convert("RGB").crop(box)).astype(np.float32)
    a[hole] = a[~hole].mean(axis=0)
    for _ in range(rounds):
        p = np.pad(a, ((1, 1), (1, 1), (0, 0)), mode="edge")
        a[hole] = ((p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) / 4)[hole]
    out = Image.fromarray(np.uint8(np.clip(a, 0, 255).round()))
    img.paste(out.convert(img.mode), box[:2], mask.crop(box).point(lambda v: 255 if v else 0))


def pixels(img, box, rule, grow=1):
    """The mask of the box's pixels whose r, g, b pass a rule, made wider by grow pixels."""
    a = np.asarray(img.convert("RGB")).astype(np.int16)
    on = np.zeros(a.shape[:2], bool)
    x0, y0, x1, y1 = box
    part = a[y0:y1, x0:x1]
    on[y0:y1, x0:x1] = rule(part[..., 0], part[..., 1], part[..., 2])
    m = Image.fromarray(np.uint8(on) * 255)
    return m.filter(ImageFilter.MaxFilter(2 * grow + 1)) if grow else m


def shape(img, points=None, oval=None):
    """The mask of a polygon or an oval."""
    m = Image.new("L", img.size, 0)
    d = ImageDraw.Draw(m)
    if points:
        d.polygon(points, fill=255)
    if oval:
        d.ellipse(oval, fill=255)
    return m


def soften(img, oval, radius):
    """Blurs an oval of a photograph: a face, or letters that nobody needs to read."""
    m = shape(img, oval=oval).filter(ImageFilter.GaussianBlur(1.5))
    img.paste(img.filter(ImageFilter.GaussianBlur(radius)), (0, 0), m)


def smooth_drawing(size, draw, scale=4):
    """A mask drawn larger and made smaller: smooth edges. draw(d, scale)"""
    m = Image.new("L", (size[0] * scale, size[1] * scale), 0)
    draw(ImageDraw.Draw(m), scale)
    return m.resize(size, Image.LANCZOS)


# --- the pictures ----------------------------------------------------------------------------------------

def pier39_entrance(img):
    neon, navy, teal = (227, 78, 52), (32, 88, 124), (28, 122, 142)
    fill(img, (0, 146, 768, 246), neon + (0,))
    write(img, (12, 150, 752, 238), "Loud Harbor Cafe", neon, SERIF_ITALIC)
    fill(img, (200, 266, 560, 312), navy + (0,))
    fill(img, (200, 312, 560, 364), teal + (0,))
    write(img, (288, 274, 532, 306), "TIDE HOUSE", navy)
    write(img, (288, 321, 532, 353), "AQUARIUM", teal)
    waves = smooth_drawing((56, 66), lambda d, s: [d.line(
        [(x * s, (y + 5 * math.sin(x / 56 * 4 * math.pi)) * s) for x in range(4, 53)], fill=255, width=6 * s, joint="curve")
        for y in (12, 33, 54)])
    blend(img, teal, waves, (212, 279))
    fill(img, (104, 410, 664, 488), (235, 219, 196, 255))
    write(img, (113, 416, 655, 485), "Fog City Keepsakes", (158, 78, 66), SERIF_PLAIN)


def pier45_franciscan(img):
    red, shade = (160, 62, 70), (122, 118, 112)
    tile(img, (100, 26, 668, 75), (20, 90))
    write(img, (121, 35, 653, 74), "BREAKWATER", shade, SANS, 0.28)
    write(img, (118, 32, 650, 71), "BREAKWATER", red, SANS, 0.28)
    # The crab without its rider: the one of the fleet's sign, larger.
    crab = img.crop((822, 426, 898, 472))
    clear = Image.fromarray(np.uint8(np.clip((225 - np.asarray(crab).astype(np.float32)[..., 1]) * 2, 0, 255)))
    tile(img, (318, 105, 448, 204), (14, 56))
    tile(img, (364, 103, 402, 105), (14, 56))
    size = (126, 76)
    blend(img, crab.resize(size, Image.LANCZOS), clear.resize(size, Image.LANCZOS), (320, 116))
    fill(img, (822, 38, 1452, 180), img.getpixel((800, 110)))
    write(img, (838, 58, 1440, 172), "Breakwater", (52, 56, 66), SERIF_ITALIC)
    fill(img, (596, 286, 944, 346), img.getpixel((560, 320)))
    write(img, (598, 294, 938, 331), "DECKHAND’S PIER 43", (217, 205, 170))
    tile(img, (936, 402, 1354, 443), (902, 932))
    write(img, (945, 405, 1346, 441), "GULL & ANCHOR", (170, 60, 64), SANS)


def pier41_gates(img):
    for y in (0, 160, 320, 480):
        fill(img, (36, y + 9, 196, y + 28), img.getpixel((30, y + 18)))
        write(img, (42, y + 11, 188, y + 23), "TIDE & STAR FLEET", (222, 232, 232), SANS)


def pier41_terminal(img):
    fill(img, (170, 146, 356, 174), img.getpixel((160, 160)))
    write(img, (179, 151, 345, 169), "TIDE&STAR", (84, 92, 122))
    fill(img, (612, 188, 924, 222), img.getpixel((606, 205)))
    write(img, (632, 196, 902, 213), "HILL BUS  ·  SAN FRANCISCO", (243, 229, 205), SANS)
    inside = ImageChops.multiply(shape(img, oval=(110, 279, 402, 499)), shape(img, points=[(100, 414), (412, 414), (412, 446), (100, 446)]))
    blend(img, img.getpixel((256, 410)), inside)
    write(img, (138, 421, 374, 440), "TIDE & STAR FLEET", (240, 232, 214))
    tile(img, (59, 580, 484, 654), (488, 508))
    write(img, (62, 589, 478, 645), "Buoy Bell Lobster", (240, 226, 206), SERIF_PLAIN)


def pier41_vessels(img):
    fill(img, (0, 14, 512, 84), img.getpixel((256, 6)))
    write(img, (18, 24, 495, 73), "TIDE & STAR FLEET", (44, 62, 96))


def golden_eye(img):
    fill(img, (300, 24, 708, 116), img.getpixel((280, 70)))
    write(img, (308, 34, 697, 106), "Golden Heron", (209, 189, 153), SERIF_PLAIN_ITALIC)
    fill(img, (392, 140, 632, 250), img.getpixel((360, 200)))
    # A low sun over the bay.
    def sun(d, s):
        d.pieslice([70 * s, 40 * s, 130 * s, 100 * s], 180, 360, fill=255)
        for i in range(7):
            a = math.pi * (i + 0.5) / 7
            d.line([(100 + r * math.cos(a)) * s if k == 0 else (70 - r * math.sin(a)) * s for r in (40, 58) for k in (0, 1)], fill=255, width=5 * s)
        for y, w in ((78, 78), (88, 54)):
            d.rounded_rectangle([(100 - w) * s, (y - 2) * s, (100 + w) * s, (y + 2) * s], 2 * s, fill=255)
    blend(img, (178, 138, 78), smooth_drawing((200, 96), sun), (412, 146))


def museum_shops(img):
    tile(img, (226, 8, 536, 84), (20, 200))
    write(img, (228, 33, 540, 68), "TIDE FITNESS", (142, 44, 58))
    tile(img, (108, 118, 662, 176), (12, 104))
    write(img, (118, 126, 652, 169), "SPICE CORNER", (238, 208, 128))


def visitor_frontage(img):
    ground = img.getpixel((815, 300))
    fill(img, (840, 20, 950, 690), ground)
    for i, letter in enumerate("MARINER"):
        w = 30 if letter == "I" else 88
        write(img, (894 - w // 2, 30 + i * 94, 894 + w // 2, 104 + i * 94), letter, (217, 206, 192))
    fill(img, (100, 836, 668, 894), img.getpixel((60, 866)))
    write(img, (122, 846, 643, 885), "MARINER", (209, 196, 174), SERIF_PLAIN, 0.42)
    fill(img, (60, 934, 710, 996), img.getpixel((30, 966)))
    write(img, (78, 946, 693, 984), "SILVER SEAL", (209, 196, 174), SERIF_PLAIN, 0.32)
    # The park service's emblem, twice, and the people in the photographs.
    for oval in ((602, 668, 629, 697), (740, 668, 760, 683)):
        heal(img, shape(img, oval=oval), 400, pixels(img, (590, 655, 770, 695), lambda r, g, b: r + g + b < 200, 0))
    soften(img, (45, 306, 80, 338), 5)
    soften(img, (714, 705, 734, 722), 4)


def rowing_clubs(img):
    slate, brick = (52, 92, 116), (122, 70, 56)
    fill(img, (120, 38, 392, 82), slate + (0,))
    write(img, (130, 46, 382, 74), "PELICAN", slate, SERIF, 0.3)
    fill(img, (776, 194, 852, 276), brick + (0,))
    for y0, y1, x0, x1 in ((192, 238, 790, 767.5), (234, 282, 766, 790)):
        oar = shape(img, points=[(x0 - 6, y0), (x0 + 6, y0), (x1 + 6, y1), (x1 - 6, y1)])
        blend(img, (155, 131, 80, 255), ImageChops.multiply(oar, shape(img, points=[(775, 190), (800, 190), (800, 284), (775, 284)])))
    write(img, (794, 202, 848, 270), "C", brick)
    fill(img, (584, 712, 952, 772), brick + (0,))
    write(img, (594, 722, 942, 764), "SOUTH COVE.", brick, SANS)
    # The round window: dark glass where the club's animal was.
    fish = pixels(img, (1090, 850, 1480, 975), lambda r, g, b: (b > 95) & (b > r + 25), 4)
    heal(img, ImageChops.multiply(fish, shape(img, oval=(1085, 850, 1475, 985))), 900)


def bakery_letters(img):
    """BAYRISE as letters with a face, an edge and a side below, like the photographed ones."""
    w, h = img.size
    img.paste((190, 170, 168, 0), (0, 0, w, h))
    letters, at, s = "BAYRISE", 6, 3
    room = [70, 76, 76, 72, 34, 66, 64]
    gap = (w - 12 - sum(room)) / (len(room) - 1)
    face = Image.new("L", (w * s, h * s), 0)
    for ch, cell in zip(letters, room):
        m = ink(ch, SANS).resize((round((cell - 8) * s), 70 * s), Image.LANCZOS)
        face.paste(m, (round((at + 4) * s), 9 * s), m)
        at += cell + gap
    edge = face.filter(ImageFilter.MaxFilter(4 * s + 1)).filter(ImageFilter.MaxFilter(3))
    side = edge
    for dy in range(1, 11 * s, 3):
        side = ImageChops.lighter(side, ImageChops.offset(edge, 0, dy))
    small = lambda m: m.resize((w, h), Image.LANCZOS)
    blend(img, (156, 138, 136), small(side))
    blend(img, (208, 200, 192), small(edge))
    blend(img, (200, 92, 100), small(face))


def bakery_sign(img):
    """The oval over the bakery's door: a plain oval with the invented name."""
    box = (0, 257, 256, 434)
    fill(img, box, img.getpixel((20, 270)))
    sign = shape(img, oval=(6, 260, 249, 450)).crop(box)
    sky = np.linspace((208, 215, 230), (172, 184, 207), box[3] - box[1])[:, None]
    img.paste(Image.fromarray(np.uint8(np.repeat(sky, 256, axis=1).round())), box[:2], sign)

    def ring(d, s, grow, colour_fill):
        cx, cy = 128 * s, 90 * s
        d.ellipse([cx - (100 + grow) * s, cy - (62 + grow) * s, cx + (100 + grow) * s, cy + (62 + grow) * s], fill=colour_fill)
    maroon, gold, cream = (110, 30, 38), (196, 156, 84), (240, 234, 220)
    for grow, colour in ((3, gold), (0, maroon), (-12, gold), (-14, cream)):
        blend(img, colour, smooth_drawing((256, 180), lambda d, s: ring(d, s, grow, 255)), (0, 256))

    def sun(d, s):
        d.pieslice([104 * s, 50 * s, 152 * s, 98 * s], 180, 360, fill=255)
        for i in range(5):
            a = math.pi * (i + 0.5) / 5
            d.line([(128 + 29 * math.cos(a)) * s, (74 - 29 * math.sin(a)) * s, (128 + 38 * math.cos(a)) * s, (74 - 38 * math.sin(a)) * s], fill=255, width=3 * s)
    blend(img, gold, smooth_drawing((256, 180), sun), (0, 256))
    write(img, (58, 334, 198, 361), "BAYRISE", (40, 52, 84))
    write(img, (74, 368, 182, 381), "SOURDOUGH", maroon, SANS)


def shed_signs(img):
    tile(img, (24, 630, 762, 744), (14, 24))
    outline = ink("MUSEUM OF MACHINES", SERIF).resize((696, 68), Image.LANCZOS)
    big = Image.new("L", (712, 84), 0)
    big.paste(outline, (8, 8))
    blend(img, (62, 54, 62), big.filter(ImageFilter.MaxFilter(5)), (32, 646))
    blend(img, (164, 76, 78), big, (32, 646))
    tile(img, (808, 618, 1372, 670), (793, 806))
    write(img, (812, 632, 1362, 661), "MUSEUM OF MACHINES", (118, 58, 56), SERIF, 0.16)


def ballpark_gate(img):
    """The neon oval without the team's cap mark: a plain ball with two seams."""
    ground = (62, 56, 78)
    blend(img, ground, shape(img, oval=(501, 446, 609, 632)).filter(ImageFilter.GaussianBlur(1)))
    cx, cy, r = 554, 538, 40

    def tubes(d, s, width):
        d.ellipse([(60 - r) * s, (60 - r) * s, (60 + r) * s, (60 + r) * s], outline=255, width=width * s)
        for side in (-1, 1):
            x = 60 + side * 1.35 * r
            half = 47
            start = 180 - half if side > 0 else -half
            d.arc([(x - 0.92 * r) * s, (60 - 0.92 * r) * s, (x + 0.92 * r) * s, (60 + 0.92 * r) * s], start, start + 2 * half, fill=255, width=width * s)
    for width, colour in ((11, (128, 26, 34)), (7, (226, 46, 40)), (3, (252, 176, 120))):
        blend(img, colour, smooth_drawing((120, 120), lambda d, s: tubes(d, s, width)), (cx - 60, cy - 60))


def audiffred(img):
    """The oval sign at the door: the crackled ground from above and below the letters, then other letters."""
    letters = pixels(img, (1586, 78, 1902, 196), lambda r, g, b: (r > b + 4) | (r + g + b < 250), 4)
    letters = ImageChops.multiply(letters, shape(img, points=[(1602, 80), (1902, 80), (1906, 196), (1586, 196), (1590, 100)]))
    ground = img.copy()
    for (y0, y1), dy in (((78, 140), -56), ((140, 196), 50)):
        ground.paste(img.crop((1586, y0 + dy, 1902, y1 + dy)), (1586, y0))
        tile(ground, (1586, y0, 1902, y1), (1690, 1790))
    img.paste(ground, (0, 0), letters)
    m = ink("BRASSERIE", SERIF, 0.04).resize((286, 74), Image.LANCZOS)
    blend(img, (74, 66, 58), m, (1604, 106))
    blend(img, (168, 144, 96), m, (1601, 102))
    blend(img, (196, 176, 128), ImageChops.multiply(m, ImageChops.offset(ImageChops.invert(m), 0, 5)), (1601, 102))


def city_lights(img):
    navy = (36, 42, 66)
    # The long board: its own colour in place of the letters, then all the words again.
    board = shape(img, points=[(276, 331), (1100, 356), (1100, 405), (276, 374)])
    letters = ImageChops.multiply(pixels(img, (290, 330, 1092, 404), lambda r, g, b: r + g + b < 610, 3), board)
    light = pixels(img, (276, 331, 1100, 405), lambda r, g, b: r + g + b > 600, 0)
    heal(img, letters, 700, ImageChops.multiply(board, light))
    for corners, text in (([(298, 339), (384, 341), (384, 376), (298, 374)], "CITY"),
                          ([(394, 342), (524, 346), (524, 380), (394, 376)], "LAMPS"),
                          ([(549, 346), (772, 353), (772, 387), (549, 380)], "Booksellers"),
                          ([(803, 354), (834, 355), (834, 390), (803, 389)], "&"),
                          ([(861, 356), (1072, 363), (1072, 397), (861, 390)], "Publishers")):
        write_on(img, corners, text, navy, soft=0.5)
    # The black fascia on the left.
    heal(img, pixels(img, (92, 500, 198, 536), lambda r, g, b: r > 78, 3), 300)
    write_on(img, [(101, 510), (189, 514), (189, 528), (101, 524)], "LAMPS", (236, 236, 228), SERIF_PLAIN, 0.42, soft=0.3)
    # The arcs of small letters on the windows, and the yellow label on the shelf.
    heal(img, pixels(img, (24, 560, 146, 618), lambda r, g, b: r + g + b > 170, 2), 200)
    gold = lambda r, g, b: (r > b + 18) & (r > 96)
    white = lambda r, g, b: r + g + b > 330
    for rule, points in ((gold, [(330, 612), (331, 594), (341, 579), (355, 567), (381, 559), (381, 575), (364, 580), (352, 592), (343, 612)]),
                         (gold, [(388, 558), (404, 562), (422, 574), (434, 590), (442, 612), (428, 617), (420, 597), (406, 582), (388, 574)]),
                         (white, [(574, 618), (576, 600), (590, 583), (612, 572), (637, 565), (637, 583), (616, 591), (600, 602), (590, 620)]),
                         (white, [(644, 570), (664, 573), (686, 585), (700, 602), (706, 622), (690, 624), (678, 604), (660, 591), (644, 586)])):
        area = shape(img, points=points)
        heal(img, ImageChops.multiply(area, pixels(img, area.getbbox(), rule, 1)), 200)
    label = pixels(img, (802, 609, 858, 627), lambda r, g, b: r > b + 60, 0)
    fill(img, (803, 611, 856, 624), tuple(int(v * 0.72) for v in np.median(np.asarray(img)[np.asarray(label) > 0], axis=0)))


def vesuvio(img):
    # The painted glass upstairs: each pane becomes a mirrored pattern of its own colours.
    for x0, x1 in ((458, 520), (527, 558), (561, 591), (598, 656)):
        half, y0, y1 = math.ceil((x1 - x0) / 2), 408, 489
        left = img.crop((x0, y0, x0 + half, y1)).filter(ImageFilter.GaussianBlur(0.8))
        mix = Image.blend(left, left.transpose(Image.FLIP_TOP_BOTTOM), 0.5)
        img.paste(mix, (x0, y0))
        img.paste(mix.transpose(Image.FLIP_LEFT_RIGHT), (x1 - half, y0))
    # The blue letters on the shop window, and the beer's name at the foot of the chalk board.
    blue = pixels(img, (258, 526, 384, 568), lambda r, g, b: (b > r + 6) & (r + g + b < 330), 2)
    blue = blue.filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.MinFilter(7))
    blue.paste(0, (321, 520, 330, 570))  # (the post between the panes)
    heal(img, blue, 400, pixels(img, (250, 520, 400, 580), lambda r, g, b: (r + g + b < 170) & (b < r + 4), 0))
    fill(img, (700, 751, 747, 760), (34, 34, 36))
    # The painted wall.
    heal(img, pixels(img, (938, 548, 1142, 606), lambda r, g, b: (r > b + 26) & (r > 84), 2), 500)
    m = warp(ink("SOLSTICE", SANS, 0.06), [(946, 558), (1134, 560), (1134, 596), (946, 594)], img.size)
    grain = Image.fromarray(np.random.default_rng(1).integers(150, 256, (img.height, img.width), np.uint8))
    blend(img, (176, 146, 78), ImageChops.multiply(m.filter(ImageFilter.GaussianBlur(0.6)), grain))
    # The people.
    for oval in ((153, 606, 176, 634), (1104, 632, 1132, 660), (1233, 636, 1260, 658), (1332, 640, 1346, 662), (944, 415, 968, 436), (312, 407, 331, 427)):
        soften(img, oval, 2.6)


def tosca(img):
    # The long neon sign: the plain board behind the tubes, in the sun, and where the upright sign shades it.
    plain_rows(img, (99, 201, 488, 217), lambda r, g, b: r + g + b > 690)
    shade = shape(img, points=[(431, 199), (453, 199), (447, 215), (431, 215)])
    blend(img, (158, 166, 188), shade.filter(ImageFilter.GaussianBlur(0.8)))
    write_on(img, [(150, 203), (424, 203), (424, 214), (150, 214)], "TENOR  CAFE", (166, 172, 186), SANS, 0.5, soft=0.4)
    # The upright sign: rust where the letters were.
    face = shape(img, points=[(477, 0), (492, 0), (490, 100), (474, 86)])
    rust = np.asarray(img)[np.asarray(ImageChops.multiply(pixels(img, (470, 0, 496, 104), lambda r, g, b: r > g + 28, 0), face)) > 0]
    letters = ImageChops.multiply(pixels(img, (470, 0, 496, 96), lambda r, g, b: g > 118, 2), face)
    blend(img, tuple(int(v) for v in np.median(rust, axis=0)), letters.filter(ImageFilter.GaussianBlur(0.7)))
    # The letter board of the club next door.
    board = shape(img, points=[(899, 202), (1062, 199), (1062, 254), (899, 257)])
    letters = ImageChops.multiply(pixels(img, (898, 199, 1063, 258), lambda r, g, b: r + g + b < 560, 1), board)
    heal(img, letters, 300, ImageChops.multiply(pixels(img, (898, 199, 1063, 258), lambda r, g, b: r + g + b > 600, 0), board))
    for y, x0, x1, text in ((208, 930, 1026, "POETRY  NIGHT"), (223, 926, 1030, "EVERY  TUESDAY"), (239, 934, 1022, "DOORS  AT  EIGHT")):
        write_on(img, [(x0, y + 1.5), (x1, y), (x1, y + 7), (x0, y + 8.5)], text, (38, 60, 92), SANS, 0.18, soft=0.4)
    soften(img, (898, 326, 916, 344), 3)


def klockars(img):
    # Boards from lower on the wall where the letters were, then the new name in the old letters' colours.
    words = shape(img, points=[(168, 312), (386, 322), (386, 353), (168, 343)])
    a = np.asarray(img.convert("L")).astype(np.float32)
    y0, y1, x0, x1 = 306, 358, 160, 392
    around = (np.asarray(words) == 0)[y0:y1, x0:x1]
    miss = {(dx, dy): np.abs(a[y0:y1, x0:x1] - a[y0 + dy:y1 + dy, x0 + dx:x1 + dx])[around].mean()
            for dy in range(74, 96) for dx in range(-20, 80, 4)}
    dx, dy = min(miss, key=miss.get)
    img.paste(ImageChops.offset(img, -dx, -dy), (0, 0), words.filter(ImageFilter.GaussianBlur(1.5)))
    for shift, colour in ((1.6, (84, 60, 58)), (0, (58, 40, 42))):
        write_on(img, [(173 + shift, 316 + shift), (378 + shift, 326 + shift), (378 + shift, 349 + shift), (173 + shift, 339 + shift)],
                 "EMBER & ANVIL", colour, SANS, 0.12, soft=0.5)
    # The gallery's name on the black board.
    heal(img, pixels(img, (0, 526, 44, 566), lambda r, g, b: r + g + b > 96, 3), 300)
    heal(img, pixels(img, (40, 526, 88, 566), lambda r, g, b: r > b + 8, 3), 300)
    heal(img, pixels(img, (6, 622, 60, 636), lambda r, g, b: r + g + b > 170, 3), 300)


def bowling_club(img):
    pull_up(img, shape(img, points=[(271, 51), (464, 41), (464, 113), (271, 121)]).filter(ImageFilter.GaussianBlur(1)), 121)
    # A word in the sign's own colours: cream at the top, blue at the foot, a brown shade behind.
    m = warp(ink("ALLEY", SERIF), [(276, 56), (456, 46), (456, 103), (276, 112)], img.size)
    blend(img, (92, 66, 58), ImageChops.offset(m, 4, 4))
    blend(img, (54, 44, 44), m.filter(ImageFilter.MaxFilter(3)))
    t = np.clip((np.arange(img.height) - 58) / 46, 0, 1)[:, None, None]
    colours = np.array((240, 232, 214)) * (1 - t) + np.array((146, 206, 218)) * t
    blend(img, Image.fromarray(np.uint8(np.repeat(colours, img.width, axis=1))), m)


def castro_marquee(img):
    for box in ((8, 114, 262, 140), (30, 141, 246, 166)):
        heal(img, pixels(img, box, lambda r, g, b: r + g + b < 520, 2), 400)
    black = (30, 30, 36)
    write(img, (20, 118, 250, 137), "FOG CITY FILM NIGHT  EVERY FRIDAY", black, SANS)
    write(img, (44, 143, 228, 162), "SING ALONG AT EIGHT", black, SANS)


PICTURES = {
    "waterfront/pier39/entrance-signs.webp": pier39_entrance,
    "waterfront/pier41/gate-signs.webp": pier41_gates,
    "waterfront/pier41/terminal-signs.webp": pier41_terminal,
    "waterfront/pier41/vessel-lettering.webp": pier41_vessels,
    "waterfront/pier45/franciscan-signs.webp": pier45_franciscan,
    "waterfront/pier45/bakery-letters.png": bakery_letters,
    "waterfront/pier45/bakery-materials.webp": bakery_sign,
    "waterfront/pier45/sheds-materials.webp": shed_signs,
    "waterfront/hyde-pier/visitor-frontage.webp": visitor_frontage,
    "waterfront/hyde-pier/clubs-decals.webp": rowing_clubs,
    "waterfront/soma-streets/golden-eye-signs.webp": golden_eye,
    "waterfront/soma-streets/museum-shop-signs.webp": museum_shops,
    "waterfront/city-facades/audiffred/elevations.webp": audiffred,
    "waterfront/north-beach/city-lights.webp": city_lights,
    "waterfront/north-beach/vesuvio.webp": vesuvio,
    "waterfront/landmark-studies/surfaces/castro-marquee.webp": castro_marquee,
    "assets/blender/data/colmap/second-street-marquee.webp": ballpark_gate,
    "public/landmark-studies/building-fronts/tosca-cafe.webp": tosca,
    "public/landmark-studies/building-fronts/klockars-blacksmith.webp": klockars,
    "public/landmark-studies/building-fronts/mission-bowling-club.webp": bowling_club,
}

sha256 = lambda data: hashlib.sha256(data).hexdigest()


def main():
    os.makedirs(OUT, exist_ok=True)
    note = {"made": "scripts/assets/app-store-signs.py", "signs": {}}
    if os.path.exists(NOTE):
        with open(NOTE) as f:
            note["signs"] = json.load(f)["signs"]
    for source, paint in PICTURES.items():
        if sys.argv[1:] and not any(part in source for part in sys.argv[1:]):
            continue
        with open(os.path.join(REPO, source), "rb") as f:
            before = f.read()
        img = Image.open(os.path.join(REPO, source))
        img = img.convert("RGBA" if img.mode in ("RGBA", "LA", "P") else "RGB")
        size = img.size
        paint(img)
        assert img.size == size
        name = os.path.basename(source)
        out = os.path.join(OUT, name)
        if name.endswith(".png"):
            img.save(out)
        else:
            img.save(out, "WEBP", quality=90, method=6, exact=img.mode == "RGBA")
        with open(out, "rb") as f:
            made = f.read()
        note["signs"][source] = {"fromSha256": sha256(before), "sha256": sha256(made)}
        print(f"{name}: {size[0]}x{size[1]}, {len(before)} -> {len(made)} bytes")
    note["signs"] = {source: note["signs"][source] for source in PICTURES if source in note["signs"]}
    with open(NOTE, "w") as f:
        json.dump(note, f, indent=1)
        f.write("\n")


if __name__ == "__main__":
    main()
