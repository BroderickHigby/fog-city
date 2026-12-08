#!/usr/bin/env python3
"""Deterministic high-DPI (2048 -> 1024 supersampled) UI, signage, keypad, COP,
Braille plaque, and inspection-permit texture atlas generator for hyper-realistic
Embarcadero & reusable transit station hero GLBs.

Invoked automatically by `scripts/blender-subway/build_station_heroes.py` using
system Python + Pillow (with macOS HelveticaNeue / Arial TrueType fonts and clean
fallback), writing temporary PNG atlases into the requested output directory:

  * `tvm_screen_albedo.png`   (1024x1024) — full-frame backlit Clipper TVM LCD UI
  * `tvm_graphics_albedo.png` (1024x1024) — backlit `TICKETS & CLIPPER` canopy header,
                                            glowing blue Clipper NFC tap pad, PCI `ENTER PIN`
                                            LCD, 16 metallic keypad key tops, bill/coin/hopper/ADA placards
  * `tvm_graphics_normal.png` (1024x1024) — matching tangent-space micro-relief (Braille dots, key emboss)
  * `tvm_graphics_orm.png`    (1024x1024) — matching AO / roughness / metalness
  * `elevator_ui_albedo.png`  (1024x1024) — glowing amber dot-matrix floor readouts (`C`, `M`, `B`, arrows),
                                            ADA Braille COP button plaques, jamb floor designation plates,
                                            California State Elevator Inspection Permit, perforated speaker grille
  * `elevator_ui_normal.png`  (1024x1024) — matching raised Braille dots, recessed speaker holes & bezel relief
  * `elevator_ui_orm.png`     (1024x1024) — matching AO / roughness / metalness
  * `elevator_emit_albedo.png`(1024x1024) — dedicated self-illuminated amber dot-matrix displays & COP/portal arrows

All artwork is 100% original (Apache-2.0); zero third-party copyrighted logos or imagery.
"""

from __future__ import annotations

import argparse
import math
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont


OUT_RES = 1024
SS = 2  # 2x supersampling (2048 -> 1024 LANCZOS) for razor-sharp typography


def load_font(size: int, bold: bool = False, mono: bool = False) -> ImageFont.FreeTypeFont:
    candidates = []
    if mono:
        candidates += [
            "/System/Library/Fonts/Menlo.ttc",
            "/System/Library/Fonts/Supplemental/Courier New Bold.ttf" if bold else "/System/Library/Fonts/Supplemental/Courier New.ttf",
        ]
    if bold:
        candidates += [
            "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
            "/System/Library/Fonts/HelveticaNeue.ttc",
            "/System/Library/Fonts/Helvetica.ttc",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ]
    else:
        candidates += [
            "/System/Library/Fonts/Supplemental/Arial.ttf",
            "/System/Library/Fonts/HelveticaNeue.ttc",
            "/System/Library/Fonts/Helvetica.ttc",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ]
    for path in candidates:
        if os.path.isfile(path):
            try:
                idx = 1 if (bold and path.endswith("HelveticaNeue.ttc")) else 0
                return ImageFont.truetype(path, size, index=idx)
            except Exception:
                try:
                    return ImageFont.truetype(path, size)
                except Exception:
                    pass
    return ImageFont.load_default()


def load_cjk_font(size: int) -> ImageFont.FreeTypeFont:
    for path in (
        "/System/Library/Fonts/PingFang.ttc",
        "/System/Library/Fonts/STHeiti Medium.ttc",
        "/System/Library/Fonts/Hiragino Sans GB.ttc",
    ):
        if os.path.isfile(path):
            try:
                return ImageFont.truetype(path, size, index=0)
            except Exception:
                pass
    return load_font(size, bold=True)


def draw_centered_text(draw: ImageDraw.ImageDraw, cx: float, cy: float, text: str, font, fill):
    bb = draw.textbbox((0, 0), text, font=font)
    w = bb[2] - bb[0]
    h = bb[3] - bb[1]
    draw.text((cx - w * 0.5 - bb[0], cy - h * 0.5 - bb[1]), text, font=font, fill=fill)


def draw_rrect(draw: ImageDraw.ImageDraw, box, radius: int, fill=None, outline=None, width: int = 1):
    draw.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)


def draw_star5(draw, cx: float, cy: float, r_out: float, fill):
    pts = []
    r_in = r_out * 0.42
    for i in range(10):
        ang = -math.pi * 0.5 + i * math.pi / 5.0
        r = r_out if i % 2 == 0 else r_in
        pts.append((cx + r * math.cos(ang), cy + r * math.sin(ang)))
    draw.polygon(pts, fill=fill)


def draw_braille_cell(draw_alb, draw_nrm, x0: int, y0: int, dots: tuple[int, ...], pitch: int = 14, r: int = 4, col=(218, 224, 232)):
    """Draw one 6-dot Braille cell (1..6) onto albedo + tangent-space normal (+Y up)."""
    # Dot indices: 1(0,0), 2(0,1), 3(0,2), 4(1,0), 5(1,1), 6(1,2)
    coords = {
        1: (0, 0), 2: (0, 1), 3: (0, 2),
        4: (1, 0), 5: (1, 1), 6: (1, 2),
    }
    for d in dots:
        gx, gy = coords[d]
        cx = x0 + gx * pitch
        cy = y0 + gy * pitch
        draw_alb.ellipse((cx - r, cy - r, cx + r, cy + r), fill=col)
        if draw_nrm is not None:
            # Raised hemispherical dome hint in OpenGL +Y normal map
            draw_nrm.ellipse((cx - r - 1, cy - r - 1, cx + r + 1, cy + r + 1), fill=(128, 185, 235))
            draw_nrm.ellipse((cx - r + 1, cy - r + 1, cx + r - 1, cy + r - 1), fill=(128, 128, 255))


def draw_dot_matrix_char(draw, cx: float, cy: float, ch: str, step: int, rad: int, lit_col, dim_col):
    """Crisp 5x7 amber LED dot-matrix glyph."""
    glyphs = {
        'C': [
            "01110",
            "10001",
            "10000",
            "10000",
            "10000",
            "10001",
            "01110",
        ],
        'M': [
            "10001",
            "11011",
            "10101",
            "10101",
            "10001",
            "10001",
            "10001",
        ],
        'B': [
            "11110",
            "10001",
            "10001",
            "11110",
            "10001",
            "10001",
            "11110",
        ],
        '^': [
            "00100",
            "01110",
            "10101",
            "00100",
            "00100",
            "00100",
            "00100",
        ],
        'v': [
            "00100",
            "00100",
            "00100",
            "00100",
            "10101",
            "01110",
            "00100",
        ],
    }
    rows = glyphs[ch]
    w = (5 - 1) * step
    h = (7 - 1) * step
    x0 = cx - w * 0.5
    y0 = cy - h * 0.5
    for ry, row in enumerate(rows):
        for rx, bit in enumerate(row):
            px = x0 + rx * step
            py = y0 + ry * step
            col = lit_col if bit == '1' else dim_col
            if bit == '1':
                # Soft inner glow halo around lit LED dot
                halo = (min(255, int(lit_col[0] * 0.45)), min(255, int(lit_col[1] * 0.40)), min(255, int(lit_col[2] * 0.25)))
                draw.ellipse((px - rad * 1.55, py - rad * 1.55, px + rad * 1.55, py + rad * 1.55), fill=halo)
            draw.ellipse((px - rad, py - rad, px + rad, py + rad), fill=col)


# ============================================================================ 1. TVM LCD TOUCHSCREEN ATLAS

def build_tvm_screen(out_dir: str):
    W = OUT_RES * SS
    H = OUT_RES * SS
    img = Image.new("RGB", (W, H), (8, 17, 32))
    draw = ImageDraw.Draw(img)

    # Subtle vertical navy gradient on backlit IPS panel
    for y in range(0, H, 4):
        t = y / H
        c = (
            int(10 + 7 * (1.0 - t)),
            int(21 + 14 * (1.0 - t)),
            int(40 + 22 * (1.0 - t)),
        )
        draw.rectangle((0, y, W, y + 4), fill=c)

    # Top status header strip
    draw.rectangle((0, 0, W, 156), fill=(6, 15, 29))
    draw.rectangle((0, 156, W, 166), fill=(24, 155, 224))
    draw.ellipse((54, 58, 92, 96), fill=(46, 226, 118))
    draw.text((116, 48), "EMBARCADERO STATION", font=load_font(54, bold=True), fill=(240, 248, 255))
    draw.text((1260, 56), "BART / CLIPPER KIOSK  •  10:42 AM", font=load_font(40, bold=False), fill=(154, 198, 232))

    # Main welcome prompt
    draw_centered_text(draw, W * 0.5, 242, "Tap Your Clipper Card or Choose an Option", load_font(68, bold=True), (245, 250, 255))
    draw_centered_text(draw, W * 0.5, 316, "Cash, Credit / Debit & Mobile Wallet Accepted  •  No Convenience Fee", load_font(40, bold=False), (168, 204, 234))

    # Twin primary action tiles
    # Left: Add Value (Transit Blue)
    draw_rrect(draw, (64, 378, 996, 686), radius=28, fill=(14, 108, 186), outline=(92, 196, 255), width=5)
    # Mini Clipper card graphic inside left tile
    draw_rrect(draw, (108, 456, 300, 582), radius=16, fill=(8, 46, 94), outline=(145, 212, 255), width=4)
    draw.line((112, 542, 296, 496), fill=(246, 146, 38), width=12)
    draw.line((112, 558, 296, 512), fill=(52, 188, 244), width=10)
    draw.text((334, 434), "ADD VALUE TO", font=load_font(44, bold=True), fill=(198, 236, 255))
    draw.text((334, 492), "CLIPPER CARD", font=load_font(68, bold=True), fill=(255, 255, 255))
    draw.text((334, 586), "Load fare or pass onto existing card", font=load_font(34, bold=False), fill=(208, 236, 255))

    # Right: Buy New Card (Transit Teal)
    draw_rrect(draw, (1052, 378, 1984, 686), radius=28, fill=(10, 128, 118), outline=(94, 230, 212), width=5)
    draw.ellipse((1106, 460, 1246, 600), fill=(7, 78, 74), outline=(165, 246, 236), width=5)
    draw.rectangle((1168, 494, 1184, 566), fill=(255, 255, 255))
    draw.rectangle((1140, 522, 1212, 538), fill=(255, 255, 255))
    draw.text((1282, 434), "BUY NEW", font=load_font(44, bold=True), fill=(202, 252, 244))
    draw.text((1282, 492), "CLIPPER CARD", font=load_font(68, bold=True), fill=(255, 255, 255))
    draw.text((1282, 586), "$3.00 card fee + initial transit value", font=load_font(34, bold=False), fill=(204, 248, 240))

    # Quick Add Value Row
    draw.text((68, 728), "QUICK ADD VALUE", font=load_font(40, bold=True), fill=(120, 186, 236))
    quick = [
        ("$5", "SINGLE TRIP", False),
        ("$10", "ROUND TRIP", False),
        ("$20", "POPULAR", True),
        ("$40", "COMMUTER", False),
    ]
    qw = 450
    qgap = 40
    for i, (amt, sub, active) in enumerate(quick):
        qx0 = 64 + i * (qw + qgap)
        qx1 = qx0 + qw
        bg = (18, 96, 174) if active else (16, 36, 66)
        bd = (118, 212, 255) if active else (58, 102, 148)
        draw_rrect(draw, (qx0, 786, qx1, 1024), radius=22, fill=bg, outline=bd, width=6 if active else 3)
        draw_centered_text(draw, (qx0 + qx1) * 0.5, 876, amt, load_font(86, bold=True), (255, 255, 255))
        draw_centered_text(draw, (qx0 + qx1) * 0.5, 968, sub, load_font(34, bold=True), (186, 228, 255) if active else (150, 184, 216))

    # Fare table panel
    draw_rrect(draw, (64, 1072, 1984, 1720), radius=24, fill=(10, 24, 46), outline=(44, 82, 124), width=3)
    draw.rectangle((68, 1076, 1980, 1164), fill=(15, 36, 66))
    draw.text((104, 1098), "BAY AREA RAIL FARES FROM EMBARCADERO", font=load_font(40, bold=True), fill=(138, 204, 250))
    draw.text((1430, 1098), "ONE-WAY", font=load_font(38, bold=True), fill=(168, 204, 236))
    draw.text((1706, 1098), "ROUND TRIP", font=load_font(38, bold=True), fill=(168, 204, 236))

    fares = [
        ((38, 162, 236),  "SF Local (Montgomery • Powell • Civic Ctr)", "$2.40",  "$4.80"),
        ((244, 196, 36),  "Oakland / Downtown Berkeley (Transbay)",     "$4.25",  "$8.50"),
        ((54, 196, 102),  "Daly City / Balboa Park / Colma",            "$3.85",  "$7.70"),
        ((232, 66, 60),   "SFO International Airport (Direct)",         "$10.55", "$21.10"),
        ((244, 134, 34),  "Muni Metro Single Ride (Level -2)",          "$2.50",  "2-HR XFER"),
    ]
    for ri, (dot_c, dest, ow, rt) in enumerate(fares):
        ry = 1192 + ri * 102
        if ri > 0:
            draw.line((96, ry - 12, 1952, ry - 12), fill=(26, 52, 86), width=2)
        draw.ellipse((106, ry + 18, 138, ry + 50), fill=dot_c)
        draw.text((164, ry + 12), dest, font=load_font(42, bold=False), fill=(228, 238, 248))
        draw.text((1452, ry + 12), ow, font=load_font(44, bold=True), fill=(255, 255, 255))
        draw.text((1730, ry + 12), rt, font=load_font(42, bold=False), fill=(176, 214, 242))

    # Bottom language & utility buttons
    langs = [
        (64,   404,  "ENGLISH",       True,  load_font(42, bold=True)),
        (434,  774,  "ESPAÑOL",       False, load_font(42, bold=True)),
        (804,  1064, "中文",           False, load_cjk_font(46)),
        (1176, 1608, "CHECK BALANCE", False, load_font(40, bold=True)),
        (1638, 1984, "ADA AUDIO",     False, load_font(40, bold=True)),
    ]
    for x0, x1, label, active, fnt in langs:
        bg = (16, 126, 206) if active else (16, 38, 68)
        bd = (118, 216, 255) if active else (72, 124, 174)
        draw_rrect(draw, (x0, 1776, x1, 1958), radius=20, fill=bg, outline=bd, width=4)
        draw_centered_text(draw, (x0 + x1) * 0.5, 1867, label, fnt, (255, 255, 255))

    out = img.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS)
    out.save(os.path.join(out_dir, "tvm_screen_albedo.png"))


# ============================================================================ 2. TVM GRAPHICS / HEADER / NFC / KEYPAD ATLAS

def build_tvm_graphics(out_dir: str):
    """UV layout (glTF V=0 top / PIL y=0 top; note glTF UV v=0 is TOP in image coordinates):
    Wait: Blender UV v=1 is image TOP (y=0), v=0 is image BOTTOM (y=H)!
    We document exact Blender UV (u, v) boxes cleanly:
      - Canopy Header (`u: 0.02..0.98, v: 0.64..0.98`, PIL `y: 41..737`):
          Backlit `TICKETS & CLIPPER` canopy sign face (navy + white + cyan/orange stripe)
      - Clipper NFC Tap Pad (`u: 0.02..0.46, v: 0.24..0.60`, PIL `y: 819..1556`):
          Glowing cobalt-blue contactless NFC target pad
      - PCI `ENTER PIN` LCD (`u: 0.50..0.98, v: 0.44..0.60`, PIL `y: 819..1147`):
          Backlit monochrome blue-white `ENTER PIN` strip
      - 4x4 PIN Keypad Keys (`u: 0.50..0.98, v: 0.24..0.42`, PIL `y: 1188..1556`):
          16 key face legends (`1 2 3 X`, `4 5 6 <`, `7 8 9 -`, `* 0 # OK`)
      - Black Anodized Hardware Placards (`u: 0.02..0.98, v: 0.02..0.21`, PIL `y: 1618..2007`):
          Row A (`v: 0.12..0.21`):
            `TAKE CLIPPER CARD & RECEIPT` (`u: 0.02..0.52`),
            `CHANGE & COIN RETURN`        (`u: 0.54..0.98`)
          Row B (`v: 0.02..0.11`):
            `$1  $5  $10  $20`            (`u: 0.02..0.34`),
            `CARD READER`                 (`u: 0.36..0.64`),
            `ADA AUDIO / BRAILLE`         (`u: 0.66..0.98`)
    """
    W = OUT_RES * SS
    H = OUT_RES * SS
    alb = Image.new("RGB", (W, H), (14, 22, 34))
    nrm = Image.new("RGB", (W, H), (128, 128, 255))
    # ORM: R=AO(255), G=Rough(90 ~ 0.35), B=Metal(25 ~ 0.10)
    orm = Image.new("RGB", (W, H), (255, 86, 20))
    da = ImageDraw.Draw(alb)
    dn = ImageDraw.Draw(nrm)
    do = ImageDraw.Draw(orm)

    def uv_box(u0, v0, u1, v1):
        # Blender UV v=1 is PIL y=0, v=0 is PIL y=H
        return (int(round(u0 * W)), int(round((1.0 - v1) * H)), int(round(u1 * W)), int(round((1.0 - v0) * H)))

    # 1) Backlit Canopy Header (`TICKETS & CLIPPER`)
    hb = uv_box(0.02, 0.64, 0.98, 0.98)
    da.rectangle(hb, fill=(7, 20, 42))
    do.rectangle(hb, fill=(255, 42, 8))  # glossy acrylic sign face
    # Left transit pill logo
    lx, ly = hb[0] + 92, hb[1] + 150
    draw_rrect(da, (lx, ly, lx + 168, ly + 62), radius=24, fill=(32, 168, 236))
    draw_rrect(da, (lx + 38, ly + 84, lx + 206, ly + 146), radius=24, fill=(236, 242, 248))
    # Vertical hairline divider
    da.rectangle((lx + 248, hb[1] + 74, lx + 256, hb[3] - 134), fill=(52, 94, 146))
    # Subtitle + main headline
    da.text((lx + 292, hb[1] + 72), "BAY AREA RAIL   •   CLIPPER", font=load_font(56, bold=True), fill=(116, 198, 248))
    da.text((lx + 286, hb[1] + 152), "TICKETS & CLIPPER", font=load_font(124, bold=True), fill=(250, 253, 255))
    da.text((lx + 292, hb[1] + 318), "ADD VALUE   •   BUY NEW CARD   •   CHECK BALANCE", font=load_font(44, bold=False), fill=(192, 222, 246))
    # Contactless emblem circle on right
    rcx, rcy = hb[2] - 156, hb[1] + 228
    da.ellipse((rcx - 94, rcy - 94, rcx + 94, rcy + 94), fill=(12, 42, 82), outline=(66, 188, 248), width=8)
    for rr in (26, 46, 66):
        da.arc((rcx - rr - 14, rcy - rr, rcx + rr - 14, rcy + rr), start=-46, end=46, fill=(216, 242, 255), width=8)
    # Iconic bottom transit stripe (cyan / white / amber-orange)
    sy = hb[3] - 96
    da.rectangle((hb[0], sy, hb[2], sy + 30), fill=(32, 174, 238))
    da.rectangle((hb[0], sy + 30, hb[2], sy + 52), fill=(240, 246, 252))
    da.rectangle((hb[0], sy + 52, hb[2], sy + 84), fill=(242, 134, 32))

    # 2) Glowing Blue Clipper NFC Contactless Tap Pad
    nb = uv_box(0.02, 0.24, 0.46, 0.60)
    draw_rrect(da, nb, radius=54, fill=(10, 62, 142), outline=(44, 146, 238), width=10)
    do.rectangle(nb, fill=(255, 58, 6))  # smooth glossy polycarbonate pad
    ncx = (nb[0] + nb[2]) * 0.5
    ncy = (nb[1] + nb[3]) * 0.5 + 10
    # Concentric glowing target rings
    da.ellipse((ncx - 236, ncy - 236, ncx + 236, ncy + 236), fill=(12, 84, 178), outline=(92, 212, 255), width=16)
    da.ellipse((ncx - 196, ncy - 196, ncx + 196, ncy + 196), fill=(14, 102, 206), outline=(176, 236, 255), width=8)
    # Contactless wave emblem inside circle
    for rr in (28, 52, 76, 100):
        da.arc((ncx - rr - 14, ncy - rr - 34, ncx + rr - 14, ncy + rr - 34), start=-48, end=48, fill=(244, 252, 255), width=12)
    draw_centered_text(da, ncx, ncy + 96, "TAP HERE", load_font(44, bold=True), (242, 252, 255))
    draw_centered_text(da, ncx, nb[1] + 58, "CLIPPER CARD", load_font(44, bold=True), (186, 232, 255))

    # 3) PCI `ENTER PIN` Backlit Monochrome LCD
    pb = uv_box(0.50, 0.44, 0.98, 0.60)
    da.rectangle(pb, fill=(18, 28, 42))
    draw_rrect(da, (pb[0] + 24, pb[1] + 24, pb[2] - 24, pb[3] - 24), radius=16, fill=(198, 218, 236), outline=(46, 68, 92), width=6)
    do.rectangle(pb, fill=(255, 48, 5))
    draw_centered_text(da, (pb[0] + pb[2]) * 0.5, (pb[1] + pb[3]) * 0.5 - 24, "ENTER PIN", load_font(86, bold=True), (16, 28, 48))
    draw_centered_text(da, (pb[0] + pb[2]) * 0.5, (pb[1] + pb[3]) * 0.5 + 64, "PRESS OK WHEN DONE", load_font(38, bold=True), (48, 72, 102))

    # 4) 4x4 PCI Metal PIN Keypad Key Tops (mapped 1:1 to 16 individual 3D keys!)
    kb = uv_box(0.50, 0.24, 0.98, 0.42)
    da.rectangle(kb, fill=(32, 36, 42))
    do.rectangle(kb, fill=(255, 84, 195))  # metallic stainless keys
    keys = [
        ["1", "2", "3", "X"],
        ["4", "5", "6", "<"],
        ["7", "8", "9", ""],
        ["*", "0", "#", "OK"],
    ]
    kw = (kb[2] - kb[0]) / 4.0
    kh = (kb[3] - kb[1]) / 4.0
    for r in range(4):
        for c in range(4):
            x0 = int(kb[0] + c * kw + 8)
            y0 = int(kb[1] + r * kh + 6)
            x1 = int(kb[0] + (c + 1) * kw - 8)
            y1 = int(kb[1] + (r + 1) * kh - 6)
            lbl = keys[r][c]
            if lbl == "X":
                bg, fg, met = (196, 36, 36), (255, 246, 246), 30
            elif lbl == "<":
                bg, fg, met = (224, 174, 24), (24, 20, 12), 30
            elif lbl == "OK":
                bg, fg, met = (24, 154, 68), (246, 255, 248), 30
            else:
                bg, fg, met = (196, 204, 212), (22, 26, 34), 215
            draw_rrect(da, (x0, y0, x1, y1), radius=10, fill=bg, outline=(120, 126, 134), width=3)
            do.rectangle((x0, y0, x1, y1), fill=(255, 76 if met > 100 else 110, met))
            if lbl:
                draw_centered_text(da, (x0 + x1) * 0.5, (y0 + y1) * 0.5, lbl, load_font(54, bold=True), fg)

    # 5) Black Anodized Hardware Placards (Row A + Row B)
    # Row A1: TAKE CLIPPER CARD & RECEIPT
    ra1 = uv_box(0.02, 0.12, 0.52, 0.21)
    draw_rrect(da, ra1, radius=12, fill=(14, 17, 22), outline=(66, 74, 84), width=4)
    do.rectangle(ra1, fill=(255, 118, 52))
    draw_centered_text(da, (ra1[0] + ra1[2]) * 0.5, (ra1[1] + ra1[3]) * 0.5, "TAKE CLIPPER CARD & RECEIPT", load_font(54, bold=True), (236, 242, 248))

    # Row A2: CHANGE & COIN RETURN
    ra2 = uv_box(0.54, 0.12, 0.98, 0.21)
    draw_rrect(da, ra2, radius=12, fill=(14, 17, 22), outline=(66, 74, 84), width=4)
    do.rectangle(ra2, fill=(255, 118, 52))
    draw_centered_text(da, (ra2[0] + ra2[2]) * 0.5, (ra2[1] + ra2[3]) * 0.5, "CHANGE & COIN RETURN", load_font(54, bold=True), (236, 242, 248))

    # Row B1: Bill denominations $1 $5 $10 $20
    rb1 = uv_box(0.02, 0.02, 0.34, 0.11)
    draw_rrect(da, rb1, radius=12, fill=(14, 18, 22), outline=(60, 70, 80), width=4)
    do.rectangle(rb1, fill=(255, 108, 42))
    denoms = ["$1", "$5", "$10", "$20"]
    dw = (rb1[2] - rb1[0] - 40) / 4.0
    for i, d_txt in enumerate(denoms):
        dx0 = int(rb1[0] + 20 + i * dw + 6)
        dx1 = int(rb1[0] + 20 + (i + 1) * dw - 6)
        draw_rrect(da, (dx0, rb1[1] + 28, dx1, rb1[3] - 28), radius=10, fill=(20, 68, 42), outline=(72, 186, 112), width=4)
        draw_centered_text(da, (dx0 + dx1) * 0.5, (rb1[1] + rb1[3]) * 0.5, d_txt, load_font(44, bold=True), (228, 252, 236))

    # Row B2: CARD READER
    rb2 = uv_box(0.36, 0.02, 0.64, 0.11)
    draw_rrect(da, rb2, radius=12, fill=(14, 17, 22), outline=(66, 74, 84), width=4)
    do.rectangle(rb2, fill=(255, 118, 52))
    draw_centered_text(da, (rb2[0] + rb2[2]) * 0.5, (rb2[1] + rb2[3]) * 0.5, "CREDIT / DEBIT", load_font(54, bold=True), (236, 242, 248))

    # Row B3: ADA AUDIO / BRAILLE brushed stainless plate
    rb3 = uv_box(0.66, 0.02, 0.98, 0.11)
    draw_rrect(da, rb3, radius=12, fill=(182, 190, 198), outline=(104, 112, 120), width=4)
    do.rectangle(rb3, fill=(255, 82, 220))
    # Headphone icon on left
    hcx, hcy = rb3[0] + 104, (rb3[1] + rb3[3]) * 0.5 + 4
    da.arc((hcx - 44, hcy - 44, hcx + 44, hcy + 44), start=180, end=360, fill=(24, 28, 34), width=9)
    da.rounded_rectangle((hcx - 52, hcy - 6, hcx - 30, hcy + 34), radius=6, fill=(24, 28, 34))
    da.rounded_rectangle((hcx + 30, hcy - 6, hcx + 52, hcy + 34), radius=6, fill=(24, 28, 34))
    da.text((rb3[0] + 186, rb3[1] + 24), "ADA AUDIO", font=load_font(46, bold=True), fill=(22, 26, 34))
    # Braille cells underneath
    for bi, dots in enumerate(((1,), (1, 4, 5), (1,), (1, 3, 6), (1, 4, 5), (2, 4), (1, 3, 5))):
        draw_braille_cell(da, dn, rb3[0] + 190 + bi * 46, rb3[1] + 92, dots, pitch=14, r=4, col=(48, 54, 62))

    alb.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS).save(os.path.join(out_dir, "tvm_graphics_albedo.png"))
    nrm.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS).save(os.path.join(out_dir, "tvm_graphics_normal.png"))
    orm.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS).save(os.path.join(out_dir, "tvm_graphics_orm.png"))


# ============================================================================ 3. ELEVATOR UI / COP / PERMIT / BRAILLE / DISPLAY ATLASES

def build_elevator_atlases(out_dir: str):
    """Two dedicated high-DPI elevator graphic atlases:

    A) `elevator_ui_{albedo,normal,orm}.png` (matte/anodized/paper non-emissive):
       - California State Elevator Inspection Permit (`u: 0.02..0.48, v: 0.42..0.98`)
       - 8 ADA Tactile Braille COP Plaques (2x4 grid, `u: 0.52..0.98, v: 0.42..0.98`):
           Row 0 (`v: 0.85..0.98`): `C` (left), `M` (right)
           Row 1 (`v: 0.71..0.84`): `B` (left), `OPEN` (right)
           Row 2 (`v: 0.57..0.70`): `ALARM` (left), `CLOSE` (right)
           Row 3 (`v: 0.42..0.55`): `FIRE II` (left), `PHONE` (right)
       - 3 Jamb Floor Designation Plates (`u: 0.02..0.58, v: 0.04..0.36`):
           `★C` (`u: 0.02..0.19`), `M` (`u: 0.21..0.38`), `B` (`u: 0.40..0.58`)
       - Perforated Intercom Speaker Grille (`u: 0.62..0.98, v: 0.04..0.36`)

    B) `elevator_emit_albedo.png` (backlit / dot-matrix LED displays, multiplied by emissive):
       - Top-left (`u: 0.02..0.48, v: 0.52..0.98`): Cab COP & Transom Display `M ↑` (amber LED matrix)
       - Top-right (`u: 0.52..0.98, v: 0.52..0.98`): Landing Transom Display `C ↓` (amber LED matrix)
       - Bottom-left (`u: 0.02..0.48, v: 0.02..0.48`): Landing Transom Display `M ↓` (amber LED matrix)
       - Bottom-right (`u: 0.52..0.98, v: 0.02..0.48`): Landing Transom Display `B ↑` (amber LED matrix)
    """
    W = OUT_RES * SS
    H = OUT_RES * SS
    alb = Image.new("RGB", (W, H), (22, 25, 30))
    nrm = Image.new("RGB", (W, H), (128, 128, 255))
    orm = Image.new("RGB", (W, H), (255, 130, 36))
    da = ImageDraw.Draw(alb)
    dn = ImageDraw.Draw(nrm)
    do = ImageDraw.Draw(orm)

    def uv_box(u0, v0, u1, v1):
        return (int(round(u0 * W)), int(round((1.0 - v1) * H)), int(round(u1 * W)), int(round((1.0 - v0) * H)))

    # ---- A1: California State Elevator Inspection Permit
    pb = uv_box(0.02, 0.42, 0.48, 0.98)
    da.rectangle(pb, fill=(238, 234, 222))
    do.rectangle(pb, fill=(255, 48, 4))  # under glossy protective acrylic glazing
    # Outer double border
    da.rectangle((pb[0] + 24, pb[1] + 24, pb[2] - 24, pb[3] - 24), outline=(28, 46, 78), width=6)
    da.rectangle((pb[0] + 36, pb[1] + 36, pb[2] - 36, pb[3] - 36), outline=(146, 152, 160), width=2)
    # Navy header band
    da.rectangle((pb[0] + 36, pb[1] + 36, pb[2] - 36, pb[1] + 206), fill=(18, 38, 72))
    pcx = (pb[0] + pb[2]) * 0.5
    draw_centered_text(da, pcx, pb[1] + 92, "STATE OF CALIFORNIA", load_font(54, bold=True), (242, 245, 250))
    draw_centered_text(da, pcx, pb[1] + 158, "CONVEYANCE OPERATING PERMIT", load_font(36, bold=True), (206, 222, 242))
    # Capacity highlight box
    da.rectangle((pb[0] + 62, pb[1] + 238, pb[2] - 62, pb[1] + 344), fill=(224, 228, 234), outline=(58, 74, 98), width=3)
    draw_centered_text(da, pcx, pb[1] + 274, "MAXIMUM CAPACITY", load_font(30, bold=True), (48, 56, 70))
    draw_centered_text(da, pcx, pb[1] + 316, "3,500 LBS  •  23 PERSONS", load_font(44, bold=True), (16, 26, 44))
    # Inspection table rows
    rows = [
        ("STATION:",     "EMBARCADERO (SF)"),
        ("UNIT ID:",     "CONVEYANCE #E-01"),
        ("TYPE:",        "TRACTION PASSENGER"),
        ("LANDINGS:",    "CONCOURSE / MUNI / BART"),
        ("INSPECTED:",   "VALID THRU 12/2027"),
        ("AUTHORITY:",   "CAL/OSHA ELEVATOR UNIT"),
    ]
    for i, (k, v) in enumerate(rows):
        ry = pb[1] + 382 + i * 86
        da.text((pb[0] + 68, ry), k, font=load_font(30, bold=True), fill=(52, 62, 76))
        da.text((pb[0] + 336, ry), v, font=load_font(30, bold=False), fill=(22, 26, 34))
        da.line((pb[0] + 62, ry + 56, pb[2] - 62, ry + 56), fill=(184, 184, 178), width=2)
    # Gold State Seal & signature
    scx, scy = pb[0] + 184, pb[3] - 146
    da.ellipse((scx - 74, scy - 74, scx + 74, scy + 74), fill=(196, 152, 54), outline=(126, 94, 28), width=6)
    da.ellipse((scx - 52, scy - 52, scx + 52, scy + 52), fill=(24, 48, 88), outline=(228, 192, 92), width=4)
    draw_centered_text(da, scx, scy, "CA", load_font(46, bold=True), (242, 220, 146))
    da.text((pb[0] + 318, pb[3] - 196), "CERTIFIED INSPECTOR", font=load_font(28, bold=True), fill=(48, 56, 68))
    da.line((pb[0] + 318, pb[3] - 118, pb[2] - 78, pb[3] - 118), fill=(42, 48, 58), width=3)
    da.text((pb[0] + 318, pb[3] - 104), "PERMIT NO. SF-04192-A", font=load_font(28, bold=False), fill=(58, 66, 78))

    # ---- A2: 8 ADA Braille COP Plaques (2x4 grid)
    plaques = [
        # (u0, v0, u1, v1, big_text, sub_text, braille_cells, has_star)
        (0.52, 0.85, 0.74, 0.98, "C",     "CONCOURSE", ((1, 4),), True),
        (0.76, 0.85, 0.98, 0.98, "M",     "MUNI",      ((1, 3, 4),), False),
        (0.52, 0.71, 0.74, 0.84, "B",     "BART",      ((1, 2),), False),
        (0.76, 0.71, 0.98, 0.84, "◄|►",   "OPEN",      ((1, 3, 5), (1, 2, 3, 4)), False),
        (0.52, 0.57, 0.74, 0.70, "ALARM", "EMERGENCY", ((1,), (1, 2, 3)), False),
        (0.76, 0.57, 0.98, 0.70, "►|◄",   "CLOSE",     ((1, 4), (1, 2, 3)), False),
        (0.52, 0.42, 0.74, 0.55, "FIRE",  "PHASE II",  ((1, 2, 4), (2, 4)), False),
        (0.76, 0.42, 0.98, 0.55, "PHONE", "HELP",      ((1, 2, 3, 4), (1, 2, 5)), False),
    ]
    for (u0, v0, u1, v1, main_t, sub_t, bcells, has_star) in plaques:
        bx = uv_box(u0, v0, u1, v1)
        draw_rrect(da, bx, radius=18, fill=(18, 20, 25), outline=(88, 94, 104), width=5)
        do.rectangle(bx, fill=(255, 134, 48))  # non-glare matte anodized ADA plaque
        cx = (bx[0] + bx[2]) * 0.5
        fsize = 86 if len(main_t) <= 2 else (64 if len(main_t) <= 3 else 52)
        if has_star:
            draw_star5(da, cx - 46, bx[1] + 76, 30, (242, 246, 252))
            draw_centered_text(da, cx + 26, bx[1] + 76, main_t, load_font(fsize, bold=True), (242, 246, 252))
        else:
            draw_centered_text(da, cx, bx[1] + 76, main_t, load_font(fsize, bold=True), (242, 246, 252))
        draw_centered_text(da, cx, bx[1] + 150, sub_t, load_font(30, bold=True), (182, 194, 210))
        # Raised Braille cells along bottom
        total_bw = len(bcells) * 44
        bx0 = int(cx - total_bw * 0.5 + 8)
        for bi, dots in enumerate(bcells):
            draw_braille_cell(da, dn, bx0 + bi * 48, bx[3] - 64, dots, pitch=14, r=5, col=(236, 240, 246))

    # ---- A3: 3 Jamb Floor Designation / Universal ADA Elevator Plates (★C, Universal C•M•B, B)
    jambs = [
        (0.02, 0.04, 0.19, 0.36, "C", "CONCOURSE",  ((1, 4),), True),
        (0.40, 0.04, 0.58, 0.36, "B", "BART",       ((1, 2),), False),
    ]
    for (u0, v0, u1, v1, big_t, sub_t, bcells, has_star) in jambs:
        jb = uv_box(u0, v0, u1, v1)
        draw_rrect(da, jb, radius=24, fill=(18, 21, 27), outline=(176, 184, 194), width=10)
        do.rectangle(jb, fill=(255, 128, 60))
        cx = (jb[0] + jb[2]) * 0.5
        if has_star:
            draw_star5(da, cx - 72, jb[1] + 210, 48, (244, 248, 254))
            draw_centered_text(da, cx + 44, jb[1] + 210, big_t, load_font(158, bold=True), (244, 248, 254))
        else:
            draw_centered_text(da, cx, jb[1] + 210, big_t, load_font(174, bold=True), (244, 248, 254))
        draw_centered_text(da, cx, jb[1] + 382, sub_t, load_font(42, bold=True), (190, 204, 220))
        for bi, dots in enumerate(bcells):
            draw_braille_cell(da, dn, int(cx - 18 + bi * 52), jb[3] - 140, dots, pitch=24, r=8, col=(238, 242, 248))

    # Universal ADA Elevator Directory jamb plaque (`u: 0.21..0.38, v: 0.04..0.36`) used on all 3 shared landing portals
    jb = uv_box(0.21, 0.04, 0.38, 0.36)
    draw_rrect(da, jb, radius=24, fill=(18, 21, 27), outline=(176, 184, 194), width=10)
    do.rectangle(jb, fill=(255, 128, 60))
    cx = (jb[0] + jb[2]) * 0.5
    # Crisp geometric elevator cab + up/down arrows icon
    cy_ic = jb[1] + 185
    draw_rrect(da, (cx - 72, cy_ic - 74, cx + 72, cy_ic + 74), radius=14, fill=(24, 30, 40), outline=(238, 244, 252), width=10)
    # Up arrow (left) & Down arrow (right) inside box
    da.polygon([(cx - 28, cy_ic - 42), (cx - 52, cy_ic - 8), (cx - 4, cy_ic - 8)], fill=(238, 244, 252))
    da.rectangle((cx - 35, cy_ic - 10, cx - 21, cy_ic + 42), fill=(238, 244, 252))
    da.polygon([(cx + 28, cy_ic + 42), (cx + 4, cy_ic + 8), (cx + 52, cy_ic + 8)], fill=(238, 244, 252))
    da.rectangle((cx + 21, cy_ic - 42, cx + 35, cy_ic + 10), fill=(238, 244, 252))
    draw_centered_text(da, cx, jb[1] + 328, "ELEVATOR", load_font(48, bold=True), (244, 248, 254))
    draw_centered_text(da, cx, jb[1] + 402, "C • M • B", load_font(54, bold=True), (168, 206, 240))
    for bi, dots in enumerate(((1, 5), (1, 2, 3), (1, 5))):
        draw_braille_cell(da, dn, int(cx - 72 + bi * 58), jb[3] - 134, dots, pitch=22, r=7, col=(238, 242, 248))

    # ---- A4: Perforated Circular Intercom Speaker Grille (brushed stainless + dark acoustic holes)
    sb = uv_box(0.62, 0.04, 0.98, 0.36)
    da.rectangle(sb, fill=(184, 190, 196))
    do.rectangle(sb, fill=(255, 76, 232))  # brushed stainless
    scx = (sb[0] + sb[2]) * 0.5
    scy = (sb[1] + sb[3]) * 0.5
    for ring_i, (rad, count) in enumerate(((0, 1), (42, 6), (84, 12), (126, 18), (168, 24), (210, 30))):
        for k in range(count):
            ang = 2.0 * math.pi * k / count + ring_i * 0.17
            hx = scx + rad * math.cos(ang)
            hy = scy + rad * math.sin(ang)
            hr = 11
            da.ellipse((hx - hr, hy - hr, hx + hr, hy + hr), fill=(10, 12, 15))
            do.ellipse((hx - hr, hy - hr, hx + hr, hy + hr), fill=(70, 220, 20))
            dn.ellipse((hx - hr - 2, hy - hr - 2, hx + hr + 2, hy + hr + 2), fill=(128, 72, 225))
            dn.ellipse((hx - hr + 2, hy - hr + 2, hx + hr - 2, hy + hr - 2), fill=(128, 128, 255))

    alb.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS).save(os.path.join(out_dir, "elevator_ui_albedo.png"))
    nrm.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS).save(os.path.join(out_dir, "elevator_ui_normal.png"))
    orm.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS).save(os.path.join(out_dir, "elevator_ui_orm.png"))

    # ---- B: Dedicated Self-Illuminated Amber Dot-Matrix LED Floor Displays
    emit = Image.new("RGB", (W, H), (3, 4, 6))
    de = ImageDraw.Draw(emit)
    amber_lit = (255, 168, 32)
    amber_dim = (26, 16, 6)
    panels = [
        (0.02, 0.52, 0.48, 0.98, 'M', '^'),  # Cab COP & inside header
        (0.52, 0.52, 0.98, 0.98, 'C', 'v'),  # Concourse landing transom
        (0.02, 0.02, 0.48, 0.48, 'M', 'v'),  # Muni landing transom
        (0.52, 0.02, 0.98, 0.48, 'B', '^'),  # BART landing transom
    ]
    for (u0, v0, u1, v1, ch, arr) in panels:
        eb = uv_box(u0, v0, u1, v1)
        de.rectangle(eb, fill=(4, 5, 7))
        # Subtle dark dot-matrix grid background
        cy = (eb[1] + eb[3]) * 0.5
        cx_l = eb[0] + (eb[2] - eb[0]) * 0.34
        cx_r = eb[0] + (eb[2] - eb[0]) * 0.68
        draw_dot_matrix_char(de, cx_l, cy, ch, step=48, rad=16, lit_col=amber_lit, dim_col=amber_dim)
        draw_dot_matrix_char(de, cx_r, cy, arr, step=44, rad=14, lit_col=amber_lit, dim_col=amber_dim)

    emit.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS).save(os.path.join(out_dir, "elevator_emit_albedo.png"))


def build_pirelli_floor(out_dir: str):
    """Seamless 512x512 Pirelli Pastigliato coin-stud rubber transit floor PBR maps (8x8 studs/tile).
    When tiled 4x3 across the 2.00 x 1.60 m cab floor -> 32x24 crisp raised rubber studs (62 mm pitch,
    36 mm dia) with analytical beveled tangent normals and satin-stud / matte-channel roughness."""
    cell = 64
    tiles = 8
    size = cell * tiles  # 512
    a_cell = []
    n_cell = []
    o_cell = []
    half = (cell - 1) * 0.5
    r_flat = 0.50
    r_bevel = 0.64
    r_ao = 0.78
    for py in range(cell):
        dy = (py - half) / (cell * 0.5)
        for px in range(cell):
            dx = (px - half) / (cell * 0.5)
            d = math.hypot(dx, dy)
            # Subtle micro-grain deterministic hash
            h = ((px * 374761393 + py * 668265263) ^ ((px * 1274126177) >> 13)) & 0xFF
            grain = (h / 255.0 - 0.5) * 4.0
            if d <= r_flat:
                # Satin-buffed raised circular Pirelli rubber stud top
                val = 48.0 + grain * 0.7
                alb = (int(val * 0.94), int(val * 0.97), int(val * 1.04))
                nrm = (128, 128, 255)
                orm = (255, 92, 6)  # AO=1.0, rough=0.36 (catches downlight sheen), metal=0.02
            elif d < r_bevel:
                # Smooth beveled circular shoulder -> crisp specular highlight ring!
                t = (d - r_flat) / (r_bevel - r_flat)
                # Slope magnitude peaks in middle of bevel
                slope = math.sin(t * math.pi) * 0.85
                ux = dx / max(d, 1e-6)
                uy = dy / max(d, 1e-6)
                nx = ux * slope
                ny = -uy * slope  # OpenGL +Y tangent normal
                nz = math.sqrt(max(0.05, 1.0 - nx * nx - ny * ny))
                nrm = (
                    max(0, min(255, int(round((nx * 0.5 + 0.5) * 255)))),
                    max(0, min(255, int(round((ny * 0.5 + 0.5) * 255)))),
                    max(0, min(255, int(round((nz * 0.5 + 0.5) * 255)))),
                )
                val = 48.0 * (1.0 - t) + 24.0 * t + grain * 0.5
                alb = (int(val * 0.94), int(val * 0.97), int(val * 1.04))
                ao = int(round(255 * (1.0 - 0.22 * t)))
                rgh = int(round(92 * (1.0 - t) + 196 * t))
                orm = (ao, rgh, 5)
            else:
                # Matte recessed rubber channel between studs with soft base AO collar
                ao_f = 0.78 + 0.18 * min(1.0, (d - r_bevel) / max(r_ao - r_bevel, 1e-4))
                val = 23.0 + grain * 0.9
                alb = (int(val * 0.94), int(val * 0.97), int(val * 1.04))
                nrm = (128, 128, 255)
                orm = (int(round(ao_f * 255)), 212, 4)  # matte rough=0.83
            a_cell.append(alb)
            n_cell.append(nrm)
            o_cell.append(orm)

    def tile_map(pixels):
        tile = Image.new("RGB", (cell, cell))
        tile.putdata(pixels)
        full = Image.new("RGB", (size, size))
        for ty in range(tiles):
            for tx in range(tiles):
                full.paste(tile, (tx * cell, ty * cell))
        return full

    tile_map(a_cell).save(os.path.join(out_dir, "elevator_floor_albedo.png"))
    tile_map(n_cell).save(os.path.join(out_dir, "elevator_floor_normal.png"))
    tile_map(o_cell).save(os.path.join(out_dir, "elevator_floor_orm.png"))


def build_faregate_and_pavilion_atlases(out_dir: str):
    """High-DPI backlit atlases for Next-Gen BART Faregates (`faregate_emit_albedo.png`)
    and Market St Glass Elevator Pavilion (`street_pavilion_emit_albedo.png`)."""
    W = OUT_RES * SS
    H = OUT_RES * SS

    def uv_box(u0, v0, u1, v1):
        return (int(round(u0 * W)), int(round((1.0 - v1) * H)), int(round(u1 * W)), int(round((1.0 - v0) * H)))

    # ---- A: Next-Gen BART Faregate Backlit Graphics (`faregate_emit_albedo.png`)
    fg = Image.new("RGB", (W, H), (8, 12, 18))
    df = ImageDraw.Draw(fg)

    # 1) Glowing cobalt-blue Clipper contactless NFC tap pad (`u: 0.02..0.48, v: 0.42..0.98`)
    nb = uv_box(0.02, 0.42, 0.48, 0.98)
    draw_rrect(df, nb, radius=68, fill=(10, 68, 162), outline=(66, 178, 252), width=14)
    draw_rrect(df, (nb[0] + 24, nb[1] + 24, nb[2] - 24, nb[3] - 24), radius=52, fill=(14, 92, 206), outline=(142, 218, 255), width=6)
    ncx = (nb[0] + nb[2]) * 0.5
    ncy = (nb[1] + nb[3]) * 0.5 - 64
    # Crisp contactless arcs radiating upward/outward + stylized Clipper card emblem
    for rr in (78, 124, 170):
        df.arc((ncx - rr, ncy - rr - 30, ncx + rr, ncy + rr - 30), start=224, end=316, fill=(242, 250, 255), width=14)
    # Stylized transit card / sailboat wave triangle inside NFC target
    df.polygon([(ncx, ncy - 10), (ncx - 78, ncy + 116), (ncx + 78, ncy + 116)], fill=(238, 248, 255))
    df.polygon([(ncx, ncy + 26), (ncx - 42, ncy + 94), (ncx + 42, ncy + 94)], fill=(14, 92, 206))
    df.line((ncx - 92, ncy + 138, ncx + 92, ncy + 138), fill=(116, 214, 255), width=12)
    draw_centered_text(df, ncx, nb[3] - 148, "CLIPPER", load_font(104, bold=True), (246, 252, 255))
    draw_centered_text(df, ncx, nb[3] - 66, "TAP CARD OR PHONE", load_font(42, bold=True), (184, 228, 255))

    # 2) Backlit Rider Status LCD (`u: 0.52..0.98, v: 0.62..0.98`): "GO  /  $24.50"
    lb = uv_box(0.52, 0.62, 0.98, 0.98)
    draw_rrect(df, lb, radius=32, fill=(14, 22, 34), outline=(74, 92, 114), width=8)
    draw_rrect(df, (lb[0] + 24, lb[1] + 24, lb[2] - 24, lb[3] - 24), radius=22, fill=(214, 234, 248), outline=(52, 86, 122), width=6)
    lcx = (lb[0] + lb[2]) * 0.5
    draw_rrect(df, (lb[0] + 44, lb[1] + 42, lb[2] - 44, lb[1] + 126), radius=12, fill=(18, 128, 66))
    draw_centered_text(df, lcx, lb[1] + 84, "CLIPPER  •  VALID", load_font(44, bold=True), (242, 255, 246))
    draw_centered_text(df, lcx, lb[1] + 270, "GO", load_font(196, bold=True), (16, 38, 68))
    draw_centered_text(df, lcx, lb[3] - 118, "BAL  $24.50", load_font(76, bold=True), (28, 66, 108))

    # 3) Front Bullnose Emerald-Green Pixelated LED Directional Entry Arrow (`u: 0.02..0.48, v: 0.02..0.38`)
    ab = uv_box(0.02, 0.02, 0.48, 0.38)
    draw_rrect(df, ab, radius=36, fill=(4, 7, 10), outline=(44, 54, 62), width=8)
    acx = (ab[0] + ab[2]) * 0.5
    acy = (ab[1] + ab[3]) * 0.5
    # Crisp glowing emerald-green downward-left / lane entry LED matrix arrow
    arrow_grid = [
        "...........",
        "....###....",
        "....###....",
        "....###....",
        "....###....",
        ".#########.",
        "..#######..",
        "...#####...",
        "....###....",
        ".....#.....",
        "...........",
    ]
    step_a = 52
    for ri, row in enumerate(arrow_grid):
        for ci, ch in enumerate(row):
            px = acx + (ci - 5.0) * step_a
            py = acy + (ri - 5.0) * step_a
            col = (24, 255, 102) if ch == "#" else (8, 24, 14)
            rr = 19 if ch == "#" else 12
            df.ellipse((px - rr, py - rr, px + rr, py + rr), fill=col)

    # 4) Accessible Wide-Lane Cyan Badge (`u: 0.52..0.98, v: 0.02..0.58`)
    wb = uv_box(0.52, 0.02, 0.98, 0.58)
    draw_rrect(df, wb, radius=36, fill=(10, 48, 92), outline=(68, 178, 244), width=10)
    wcx = (wb[0] + wb[2]) * 0.5
    wcy = (wb[1] + wb[3]) * 0.5 - 40
    df.ellipse((wcx - 210, wcy - 210, wcx + 210, wcy + 210), fill=(12, 86, 168), outline=(238, 248, 255), width=16)
    draw_centered_text(df, wcx, wcy, "ADA", load_font(148, bold=True), (242, 250, 255))
    draw_centered_text(df, wcx, wb[3] - 110, "ACCESSIBLE LANE", load_font(58, bold=True), (192, 232, 255))

    fg.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS).save(os.path.join(out_dir, "faregate_emit_albedo.png"))

    # ---- B: 1:1 BART Market Street Flat-Roof Street Elevator Enclosure Signage (`street_pavilion_emit_albedo.png`)
    # Pure dead-black opaque acrylic mask (RGB 4,5,6 -> emits 0.0 under F_UV0_MAPS emissive modulation!)
    # so ONLY the crisp white letters, icon tiles, and amber LED readout illuminate.
    sp = Image.new("RGB", (W, H), (4, 5, 6))
    ds = ImageDraw.Draw(sp)

    # 1) Authentic BART 6-inch modular matte-black street transom strip (`u: 0.02..0.98, v: 0.84..0.98` -> exact 6.86:1
    #    matching 1.80 m x 0.26 m flush roof fascia — ZERO stretching, ZERO racing stripes, ZERO 'ELEVATOR TO TRAINS'!)
    hb = uv_box(0.02, 0.84, 0.98, 0.98)
    ds.rectangle(hb, fill=(5, 5, 6))
    hh = hb[3] - hb[1]
    hcy = (hb[1] + hb[3]) * 0.5
    tile_s = int(round(hh * 0.62))
    rad_t = max(6, int(round(tile_s * 0.14)))

    # Tile 1: Federal Blue (#0068B4) ISA Wheelchair square
    wx0 = hb[0] + int(round(hh * 0.22))
    wcx, wcy = wx0 + tile_s * 0.5, hcy
    draw_rrect(ds, (wcx - tile_s * 0.5, wcy - tile_s * 0.5, wcx + tile_s * 0.5, wcy + tile_s * 0.5),
               radius=rad_t, fill=(0, 104, 180))
    fg_w = (246, 248, 250)
    sw_i = max(6, int(round(tile_s * 0.085)))
    hr_i = tile_s * 0.085
    ds.ellipse((wcx - tile_s * 0.04 - hr_i, wcy - tile_s * 0.27 - hr_i,
                wcx - tile_s * 0.04 + hr_i, wcy - tile_s * 0.27 + hr_i), fill=fg_w)
    ds.line([(wcx - tile_s * 0.04, wcy - tile_s * 0.16), (wcx - tile_s * 0.03, wcy + tile_s * 0.06)], fill=fg_w, width=sw_i)
    ds.line([(wcx - tile_s * 0.03, wcy - tile_s * 0.04), (wcx + tile_s * 0.15, wcy - tile_s * 0.04)], fill=fg_w, width=sw_i)
    ds.line([(wcx - tile_s * 0.03, wcy + tile_s * 0.06), (wcx + tile_s * 0.18, wcy + tile_s * 0.06),
             (wcx + tile_s * 0.25, wcy + tile_s * 0.28)], fill=fg_w, width=sw_i)
    wr_i = tile_s * 0.19
    ds.arc((wcx - tile_s * 0.04 - wr_i, wcy + tile_s * 0.13 - wr_i,
            wcx - tile_s * 0.04 + wr_i, wcy + tile_s * 0.13 + wr_i), start=25, end=275, fill=fg_w, width=sw_i)

    # Tile 2: Clean white square Elevator pictogram (dark silhouette)
    ecx = wx0 + tile_s + int(round(hh * 0.14)) + tile_s * 0.5
    draw_rrect(ds, (ecx - tile_s * 0.5, hcy - tile_s * 0.5, ecx + tile_s * 0.5, hcy + tile_s * 0.5),
               radius=rad_t, fill=(244, 246, 248))
    ink = (14, 16, 18)
    bw_e = max(5, int(round(tile_s * 0.068)))
    draw_rrect(ds, (ecx - tile_s * 0.30, hcy - tile_s * 0.22, ecx + tile_s * 0.30, hcy + tile_s * 0.34),
               radius=int(tile_s * 0.06), fill=(244, 246, 248), outline=ink, width=bw_e)
    ds.polygon([(ecx - tile_s * 0.14, hcy - tile_s * 0.28), (ecx - tile_s * 0.06, hcy - tile_s * 0.40), (ecx + tile_s * 0.02, hcy - tile_s * 0.28)], fill=ink)
    ds.polygon([(ecx + tile_s * 0.04, hcy - tile_s * 0.40), (ecx + tile_s * 0.12, hcy - tile_s * 0.28), (ecx + tile_s * 0.20, hcy - tile_s * 0.40)], fill=ink)
    for dx_p in (-0.11, 0.11):
        px_p = ecx + dx_p * tile_s
        ds.ellipse((px_p - tile_s * 0.055, hcy - tile_s * 0.14, px_p + tile_s * 0.055, hcy - tile_s * 0.03), fill=ink)
        draw_rrect(ds, (px_p - tile_s * 0.065, hcy - tile_s * 0.01, px_p + tile_s * 0.065, hcy + tile_s * 0.26), radius=5, fill=ink)

    # Crisp Frutiger-lineage white title-case 'Elevator' left + clean 'Embarcadero' right (generous black gap!)
    tx_e = ecx + tile_s * 0.5 + int(round(hh * 0.22))
    f_elev = load_font(int(round(hh * 0.40)), bold=True)
    f_sub = load_font(int(round(hh * 0.27)), bold=False)
    eb_bb = ds.textbbox((0, 0), "Elevator", font=f_elev)
    elev_r = tx_e + (eb_bb[2] - eb_bb[0])
    ds.text((tx_e, hcy - (eb_bb[3] + eb_bb[1]) * 0.5), "Elevator", font=f_elev, fill=(246, 247, 249))
    sub_str = "Embarcadero"
    sb_bb = ds.textbbox((0, 0), sub_str, font=f_sub)
    sub_l = hb[2] - int(hh * 0.24) - (sb_bb[2] - sb_bb[0])
    if elev_r >= sub_l - 80:
        raise RuntimeError(f"street elevator fascia text overlap: {elev_r} vs {sub_l}")
    ds.text((sub_l, hcy - (sb_bb[3] + sb_bb[1]) * 0.5), sub_str, font=f_sub, fill=(198, 204, 212))

    # 2) Subtle recessed matte-charcoal ADA call-plate insert (`u: 0.02..0.48, v: 0.04..0.60`)
    #    Clean dark anodized plaque set inside the brushed stainless door jamb (no glowing cyan cartoon!)
    cb = uv_box(0.02, 0.04, 0.48, 0.60)
    ds.rectangle(cb, fill=(12, 14, 17))
    ccx = (cb[0] + cb[2]) * 0.5
    draw_centered_text(ds, ccx, cb[1] + 128, "CONCOURSE", load_font(56, bold=True), (218, 224, 230))
    draw_centered_text(ds, ccx, cb[1] + 206, "BART  •  MUNI", load_font(42, bold=False), (146, 154, 164))
    # Subtle warm-white circular illuminated ring centered at 52% down from top (`v = 0.48` inside box)
    bcy = cb[1] + (cb[3] - cb[1]) * 0.52
    ds.ellipse((ccx - 148, bcy - 148, ccx + 148, bcy + 148), fill=(18, 20, 24), outline=(232, 204, 134), width=16)
    ds.polygon([(ccx, bcy + 76), (ccx - 68, bcy - 42), (ccx + 68, bcy - 42)], fill=(238, 232, 214))
    # Tactile Braille dots strip below button
    for bi in range(6):
        bx = ccx - 125 + bi * 50
        ds.ellipse((bx - 8, cb[3] - 134, bx + 8, cb[3] - 118), fill=(168, 174, 182))
        ds.ellipse((bx - 8, cb[3] - 96, bx + 8, cb[3] - 80), fill=(168, 174, 182))

    # 3) Street Enclosure Transom Amber Floor Readout (`u: 0.52..0.98, v: 0.04..0.60`)
    sb = uv_box(0.52, 0.04, 0.98, 0.60)
    ds.rectangle(sb, fill=(4, 5, 6))
    scy = (sb[1] + sb[3]) * 0.5
    draw_dot_matrix_char(ds, sb[0] + (sb[2] - sb[0]) * 0.34, scy, "C", step=52, rad=18, lit_col=(255, 174, 34), dim_col=(18, 12, 5))
    draw_dot_matrix_char(ds, sb[0] + (sb[2] - sb[0]) * 0.68, scy, "v", step=48, rad=16, lit_col=(255, 174, 34), dim_col=(18, 12, 5))

    sp.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS).save(os.path.join(out_dir, "street_pavilion_emit_albedo.png"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-dir", required=True)
    args = ap.parse_args()
    os.makedirs(args.out_dir, exist_ok=True)
    build_tvm_screen(args.out_dir)
    build_tvm_graphics(args.out_dir)
    build_elevator_atlases(args.out_dir)
    build_pirelli_floor(args.out_dir)
    build_faregate_and_pavilion_atlases(args.out_dir)
    print(f"[hero-atlases] generated crisp 1024x1024 TVM, elevator, faregate & street pavilion atlases in {args.out_dir}")


if __name__ == "__main__":
    main()
