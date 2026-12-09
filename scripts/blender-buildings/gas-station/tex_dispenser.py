#!/usr/bin/env python3
"""Deterministic 512x512 RGBA8 PBR texture & decal generator for the 1:1
commercial California fuel dispenser (`asset_fuel_dispenser.py`), aspect-locked
to `BLUEPRINT.md` Sheet M-301 (max UV distortion <= 0.3% on every plate!).

Authored at 1024x1024 in Pillow using verified Overpass 3.0.5 TrueType fonts
(`market_fonts.py`), downsampled with LANCZOS to 512x512 RGBA8, and saved with
fixed PNG compression (`compress_level=6`) for bit-exact determinism.

Pure-Python atlas coordinate helpers (`ATLAS_SIZE`, `LCD_RECTS`, `CRIND_RECTS`,
`DECAL_RECTS`, `VALANCE_RECTS`, `uv_rect`, `ca_seal_uv_circle`, `epp_key_uv`)
are importable inside Blender's bundled Python without Pillow. Run as a CLI
under `mc.pillow_python()` to generate all 4 texture triplets (`albedo`,
`normal`, `orm`):

    python3 scripts/blender-buildings/gas-station/tex_dispenser.py \
        --out public/assets/buildings/gas-station/textures --json
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[2]
SUPERMARKET_DIR = REPO_ROOT / "scripts" / "blender-buildings" / "supermarket"
if str(SUPERMARKET_DIR) not in sys.path:
    sys.path.insert(0, str(SUPERMARKET_DIR))

ATLAS_SIZE = 1024
OUT_SIZE = 512
URL_PREFIX = "/assets/buildings/gas-station/textures"

# Live per-position register states matching `parts_site.build_dispensers()`
PUMP_REGISTER_STATES: dict[int, tuple[str, str]] = {
    1: ("44.50", "10.000"),
    2: ("27.68", "05.708"),
    3: ("00.00", "00.000"),
    4: ("37.20", "08.000"),
    5: ("18.92", "04.252"),
    6: ("63.05", "13.000"),
    7: ("51.90", "10.000"),
    8: ("00.00", "00.000"),
}

PPU_VALUES: tuple[tuple[str, str], ...] = (
    ("87", "4.459"),
    ("89", "4.659"),
    ("91", "4.859"),
    ("DSL", "5.199"),
)

# ==============================================================================
# Blueprint-Locked 1024x1024 Atlas Pixel Rects (x0, y0, x1, y1 top-down Pillow)
# Every rect matches its 3D quad aspect ratio in `asset_fuel_dispenser.py` <=0.3%
# ==============================================================================

LCD_RECTS: dict[str, tuple[int, int, int, int]] = {
    # 8 backlit Sale/Gallons registers (512 x 154 px = 3.325:1 -> 464 x 140 mm)
    "reg_1": (0, 0, 512, 154),
    "reg_2": (512, 0, 1024, 154),
    "reg_3": (0, 154, 512, 308),
    "reg_4": (512, 154, 1024, 308),
    "reg_5": (0, 308, 512, 462),
    "reg_6": (512, 308, 1024, 462),
    "reg_7": (0, 462, 512, 616),
    "reg_8": (512, 462, 1024, 616),
    # 4 backlit 9/10-cent PPU LCD windows (312 x 116 px = 2.690:1 -> 102 x 38 mm)
    "ppu_87": (0, 620, 312, 736),
    "ppu_89": (312, 620, 624, 736),
    "ppu_91": (0, 736, 312, 852),
    "ppu_DSL": (312, 736, 624, 852),
    # Compact backlit status pills (392 x 76 px = 5.16:1 -> 118 x 24 mm)
    "status_FUELING": (632, 620, 1024, 696),
    "status_DONE": (632, 696, 1024, 772),
    "status_READY": (632, 772, 1024, 848),
    # 5-LED indicator lens bars (440 x 80 px = 5.50:1 -> 88 x 16 mm)
    "leds_on": (0, 872, 440, 952),
    "leds_off": (460, 872, 900, 952),
}

CRIND_RECTS: dict[str, tuple[int, int, int, int]] = {
    # 10.4" CRIND ATM screens (480 x 436 px = 1.101:1 -> 220 x 200 mm)
    "crind_READY": (0, 0, 480, 436),
    "crind_FUELING": (480, 0, 960, 436),
    "crind_DONE": (0, 436, 480, 872),
    # Contactless NFC pad (480 x 324 px = 1.481:1 -> 118 x 80 mm)
    "nfc_pad": (480, 436, 960, 760),
    # Chrome EMV reader bezel (332 x 264 px = 1.258:1 -> 118 x 94 mm)
    "emv_bezel": (480, 760, 812, 1024),
}

DECAL_RECTS: dict[str, tuple[int, int, int, int]] = {
    # FTC 16 CFR Part 306 octane labels + PUSH bar (256 x 336 px = 0.762:1 -> 90 x 118 mm)
    "octane_87": (0, 0, 256, 336),
    "octane_89": (256, 0, 512, 336),
    "octane_91": (512, 0, 768, 336),
    "octane_DSL": (768, 0, 1024, 336),
    # CA Warning + CARB Phase II (368 x 588 px = 0.626:1 -> 148 x 238 mm)
    "ca_warning": (0, 336, 368, 924),
    # Ethanol strip (368 x 100 px = 3.68:1 -> 148 x 40 mm)
    "ethanol_strip": (0, 924, 368, 1024),
    # Brushed stainless 4x4 PCI EPP keypad (296 x 348 px = 0.851:1 -> 116 x 136 mm)
    "epp_keypad": (368, 336, 664, 684),
    # Die-cut SF County Weights & Measures seal (320 x 320 px = 1.000:1)
    "ca_seal": (664, 336, 984, 656),
    # Blue CA ADA Assistance plaque (320 x 320 px = 1.000:1 -> 142 x 142 mm)
    "ada_plaque": (368, 684, 688, 1004),
    "receipt_stub": (688, 684, 848, 860),
    "ul_plate": (848, 684, 1024, 860),
    "boot_gas": (688, 860, 856, 940),
    "boot_dsl": (688, 940, 856, 1020),
    "receipt_hdr": (856, 860, 1024, 940),
    "intercom_help": (856, 940, 1024, 1020),
}

VALANCE_RECTS: dict[str, tuple[int, int, int, int]] = {
    # Sleek canopy valance graphic (960 x 276 px = 3.478:1 -> 900 x 258 mm)
    "valance_main": (0, 0, 960, 276),
    "valance_safety": (0, 276, 960, 316),
    # Double-sided open-portal promo topper (580 x 308 px = 1.883:1 -> 520 x 276 mm)
    "promo_topper": (0, 316, 580, 624),
    # Diesel valance overlay badge (444 x 202 px = 2.198:1 -> 420 x 191 mm)
    "valance_diesel_badge": (580, 316, 1024, 518),
    # Hose clamp mini flags
    "hose_flag_gas": (580, 518, 800, 748),
    "hose_flag_dsl": (800, 518, 1024, 748),
    # Taller commercial lower hydraulic door (528 x 400 px = 1.320:1 -> 970 x 736 mm)
    "lower_door": (0, 624, 528, 1024),
}


def uv_rect(box: tuple[int, int, int, int], inset_px: float = 2.0) -> tuple[float, float, float, float]:
    """Convert 1024x1024 Pillow `(x0, y0, x1, y1)` into Blender UV0 `(u0, vb, u1, vt)`."""
    x0, y0, x1, y1 = box
    u0 = (x0 + inset_px) / float(ATLAS_SIZE)
    u1 = (x1 - inset_px) / float(ATLAS_SIZE)
    vt = 1.0 - (y0 + inset_px) / float(ATLAS_SIZE)
    vb = 1.0 - (y1 - inset_px) / float(ATLAS_SIZE)
    return (u0, vb, u1, vt)


def ca_seal_uv_circle() -> tuple[float, float, float]:
    """Blender UV0 `(uc, vc, radius)` for the die-cut circular County Weights & Measures seal."""
    sx0, sy0, sx1, sy1 = DECAL_RECTS["ca_seal"]
    uc = 0.5 * (sx0 + sx1) / float(ATLAS_SIZE)
    vc = 1.0 - 0.5 * (sy0 + sy1) / float(ATLAS_SIZE)
    rad = 140.5 / float(ATLAS_SIZE)
    return (uc, vc, rad)


def epp_key_uv(row: int, col: int) -> tuple[float, float, float, float]:
    """Exact Blender UV0 box for key `(row, col)` (0..3, 0..3) inside `epp_keypad`."""
    kx0, ky0, kx1, ky1 = DECAL_RECTS["epp_keypad"]
    pad_x, pad_y = 18, 22
    cell_w = (kx1 - kx0 - 2 * pad_x) / 4.0
    cell_h = (ky1 - ky0 - 2 * pad_y) / 4.0
    gx = 5.0
    gy = 5.0
    x0 = kx0 + pad_x + col * cell_w + gx
    y0 = ky0 + pad_y + row * cell_h + gy
    x1 = kx0 + pad_x + (col + 1) * cell_w - gx
    y1 = ky0 + pad_y + (row + 1) * cell_h - gy
    return uv_rect((x0, y0, x1, y1), inset_px=1.0)


# ==============================================================================
# Pillow Drawing Engine
# ==============================================================================

_SEG_MAP = {
    "0": "abcdef", "1": "bc", "2": "abged", "3": "abgcd", "4": "fgbc",
    "5": "afgcd", "6": "afgedc", "7": "abc", "8": "abcdefg", "9": "abfgcd",
    "-": "g", " ": "",
}


def _build_all_textures(out_dir: Path) -> list[dict[str, Any]]:
    from PIL import Image, ImageDraw, ImageFilter, ImageFont
    import market_fonts as mf

    out_dir.mkdir(parents=True, exist_ok=True)
    font_paths = mf.font_paths()
    _font_cache: dict[tuple[str, int], Any] = {}

    def F(weight: str, size: int):
        key = (weight, max(6, int(size)))
        if key not in _font_cache:
            _font_cache[key] = ImageFont.truetype(font_paths[weight], key[1])
        return _font_cache[key]

    def text_center(draw: ImageDraw.ImageDraw, cx: float, cy: float, txt: str, font, fill):
        bb = draw.textbbox((0, 0), txt, font=font)
        tw = bb[2] - bb[0]
        th = bb[3] - bb[1]
        draw.text((cx - tw * 0.5 - bb[0], cy - th * 0.5 - bb[1]), txt, font=font, fill=fill)

    def text_left(draw: ImageDraw.ImageDraw, x: float, cy: float, txt: str, font, fill):
        bb = draw.textbbox((0, 0), txt, font=font)
        th = bb[3] - bb[1]
        draw.text((x - bb[0], cy - th * 0.5 - bb[1]), txt, font=font, fill=fill)

    def text_right(draw: ImageDraw.ImageDraw, x: float, cy: float, txt: str, font, fill):
        bb = draw.textbbox((0, 0), txt, font=font)
        tw = bb[2] - bb[0]
        th = bb[3] - bb[1]
        draw.text((x - tw - bb[0], cy - th * 0.5 - bb[1]), txt, font=font, fill=fill)

    def draw_7seg_digit(draw, x, y, w, h, ch, col_on, col_off=None, slant=0.06):
        """Chamfered liquid-crystal 7-segment digit with optional faint ghost segments."""
        t = max(2.2, w * 0.21)
        ht = t * 0.5
        gap = max(1.0, t * 0.17)

        def sx(px, py):
            return px + (y + h * 0.5 - py) * slant

        def h_seg(xa, xb, ym):
            pts = [
                (xa + gap, ym),
                (xa + gap + ht, ym - ht),
                (xb - gap - ht, ym - ht),
                (xb - gap, ym),
                (xb - gap - ht, ym + ht),
                (xa + gap + ht, ym + ht),
            ]
            return [(sx(px, py), py) for px, py in pts]

        def v_seg(xm, ya, yb):
            pts = [
                (xm, ya + gap),
                (xm + ht, ya + gap + ht),
                (xm + ht, yb - gap - ht),
                (xm, yb - gap),
                (xm - ht, yb - gap - ht),
                (xm - ht, ya + gap + ht),
            ]
            return [(sx(px, py), py) for px, py in pts]

        x0, x1 = x + ht, x + w - ht
        y0, ym, y1 = y + ht, y + h * 0.5, y + h - ht
        polys = {
            "a": h_seg(x0, x1, y0),
            "g": h_seg(x0, x1, ym),
            "d": h_seg(x0, x1, y1),
            "f": v_seg(x0, y0, ym),
            "b": v_seg(x1, y0, ym),
            "e": v_seg(x0, ym, y1),
            "c": v_seg(x1, ym, y1),
        }
        lit = _SEG_MAP.get(ch, "")
        if col_off is not None:
            for k, poly in polys.items():
                if k not in lit:
                    draw.polygon(poly, fill=col_off)
        for k in lit:
            draw.polygon(polys[k], fill=col_on)

    def draw_7seg_string(draw, cx, cy, val: str, digit_h: float, col_on, col_off=None, superscript_last=False, right_x: float | None = None):
        dw = digit_h * 0.56
        sp = digit_h * 0.13
        dot_w = digit_h * 0.22
        widths = []
        for i, ch in enumerate(val):
            if ch == ".":
                widths.append(dot_w)
            else:
                sc = 0.60 if (superscript_last and i == len(val) - 1) else 1.0
                widths.append(dw * sc + sp)
        total = sum(widths) - sp
        x = (right_x - total) if right_x is not None else (cx - total * 0.5)
        for i, ch in enumerate(val):
            if ch == ".":
                r = max(2.2, digit_h * 0.072)
                dy = cy + digit_h * 0.42
                dx = x + dot_w * 0.45
                draw.ellipse((dx - r, dy - r, dx + r, dy + r), fill=col_on)
                x += dot_w
                continue
            is_sup = superscript_last and i == len(val) - 1
            sc = 0.60 if is_sup else 1.0
            dh = digit_h * sc
            cur_w = dw * sc
            y_top = (cy - digit_h * 0.50) if is_sup else (cy - dh * 0.50)
            draw_7seg_digit(draw, x, y_top, cur_w, dh, ch, col_on, col_off=col_off)
            if is_sup:
                by = y_top + dh + 4
                draw.line((x + 2, by, x + cur_w - 2, by), fill=col_on, width=2)
            x += cur_w + sp

    def draw_fogline_mark(draw, cx, cy, r, bg_ring=True):
        """Neutral original Fogline concentric ring mark (no trademark logos)."""
        if bg_ring:
            draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(246, 245, 240, 255))
        r1 = r * 0.90
        draw.ellipse((cx - r1, cy - r1, cx + r1, cy + r1), fill=(192, 24, 30, 255))
        r2 = r * 0.68
        draw.ellipse((cx - r2, cy - r2, cx + r2, cy + r2), fill=(242, 178, 28, 255))
        r3 = r * 0.43
        draw.ellipse((cx - r3, cy - r3, cx + r3, cy + r3), fill=(192, 24, 30, 255))
        r4 = r * 0.25
        draw.ellipse((cx - r4, cy - r4, cx + r4, cy + r4), fill=(244, 186, 36, 255))

    def new_canvas(bg=(20, 24, 28, 255), rough=128, metal=0, ao=245, h=128):
        alb = Image.new("RGBA", (ATLAS_SIZE, ATLAS_SIZE), bg)
        h_im = Image.new("L", (ATLAS_SIZE, ATLAS_SIZE), h)
        ao_im = Image.new("L", (ATLAS_SIZE, ATLAS_SIZE), ao)
        r_im = Image.new("L", (ATLAS_SIZE, ATLAS_SIZE), rough)
        m_im = Image.new("L", (ATLAS_SIZE, ATLAS_SIZE), metal)
        return alb, h_im, ao_im, r_im, m_im

    def to_normal_512(h_img_1024: Image.Image, strength: float = 2.0) -> Image.Image:
        h512 = h_img_1024.filter(ImageFilter.GaussianBlur(radius=0.7)).resize((OUT_SIZE, OUT_SIZE), Image.Resampling.LANCZOS)
        px = list(h512.getdata())
        R = OUT_SIZE
        buf = bytearray(R * R * 4)
        for y in range(R):
            ym, yp = max(0, y - 1), min(R - 1, y + 1)
            rm, rc, rp = ym * R, y * R, yp * R
            for x in range(R):
                xm, xp = max(0, x - 1), min(R - 1, x + 1)
                dx = (px[rc + xp] - px[rc + xm]) * (strength / 255.0)
                dy = (px[rp + x] - px[rm + x]) * (strength / 255.0)
                nx, ny, nz = -dx, dy, 1.0
                inv = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
                i4 = (rc + x) * 4
                buf[i4] = max(0, min(255, int(round((nx * inv * 0.5 + 0.5) * 255.0))))
                buf[i4 + 1] = max(0, min(255, int(round((ny * inv * 0.5 + 0.5) * 255.0))))
                buf[i4 + 2] = max(0, min(255, int(round((nz * inv * 0.5 + 0.5) * 255.0))))
                buf[i4 + 3] = 255
        return Image.frombytes("RGBA", (R, R), bytes(buf))

    def save_ref(im: Image.Image, fname: str) -> dict[str, Any]:
        p = out_dir / fname
        im.save(p, format="PNG", compress_level=6)
        raw = p.read_bytes()
        return {
            "url": f"{URL_PREFIX}/{fname}",
            "sha256": hashlib.sha256(raw).hexdigest(),
            "bytes": len(raw),
        }

    def save_sheet(
        stem: str,
        mat_name: str,
        alb_1024: Image.Image,
        h_1024: Image.Image,
        ao_1024: Image.Image,
        r_1024: Image.Image,
        m_1024: Image.Image,
        *,
        n_str: float = 2.0,
        normal_strength: float = 0.65,
        backlit: bool = False,
    ) -> dict[str, Any]:
        alb = alb_1024.resize((OUT_SIZE, OUT_SIZE), Image.Resampling.LANCZOS)
        nrm = to_normal_512(h_1024, strength=n_str)
        ao = ao_1024.resize((OUT_SIZE, OUT_SIZE), Image.Resampling.LANCZOS)
        rg = r_1024.resize((OUT_SIZE, OUT_SIZE), Image.Resampling.LANCZOS)
        mt = m_1024.resize((OUT_SIZE, OUT_SIZE), Image.Resampling.LANCZOS)
        ff = Image.new("L", (OUT_SIZE, OUT_SIZE), 255)
        orm = Image.merge("RGBA", (ao, rg, mt, ff))
        return {
            "material": mat_name,
            "albedo": save_ref(alb, f"{stem}_albedo.png"),
            "normal": save_ref(nrm, f"{stem}_normal.png"),
            "orm": save_ref(orm, f"{stem}_orm.png"),
            "normal_strength": normal_strength,
            "backlit": backlit,
        }

    specs: list[dict[str, Any]] = []

    # ==========================================================================
    # SHEET 1: gas-uv-pump-lcd (backlit Sale/Gallons registers + 1:1 PPU LCDs)
    # ==========================================================================
    alb, h_im, ao_im, r_im, m_im = new_canvas(bg=(16, 20, 24, 255), rough=145, metal=0, ao=235, h=140)
    da, dh, dao, dr, dm = (ImageDraw.Draw(im) for im in (alb, h_im, ao_im, r_im, m_im))

    def draw_register_panel(box: tuple[int, int, int, int], sale: str, gallons: str):
        x0, y0, x1, y1 = box
        da.rectangle(box, fill=(22, 26, 30, 255))
        dh.rectangle(box, fill=165)
        dr.rectangle(box, fill=140)
        in_box = (x0 + 9, y0 + 9, x1 - 9, y1 - 9)
        da.rectangle(in_box, fill=(36, 42, 46, 255))
        dh.rectangle(in_box, fill=100)
        dao.rectangle(in_box, fill=185)
        lbl_x1 = x0 + 162
        lbl_box = (x0 + 13, y0 + 13, lbl_x1, y1 - 13)
        for yy in range(lbl_box[1], lbl_box[3]):
            t = (yy - lbl_box[1]) / max(1.0, lbl_box[3] - lbl_box[1])
            v = int(round(142 + (1.0 - abs(t - 0.38) * 1.4) * 14 + ((yy * 13) % 3) - 1))
            da.line((lbl_box[0], yy, lbl_box[2], yy), fill=(v - 4, v, v + 3, 255))
        dh.rectangle(lbl_box, fill=118)
        dr.rectangle(lbl_box, fill=88)
        dm.rectangle(lbl_box, fill=75)
        dao.rectangle(lbl_box, fill=230)
        mid_y = y0 + 80
        da.line((lbl_box[0] + 10, mid_y, lbl_box[2] - 10, mid_y), fill=(86, 94, 98, 255), width=2)
        text_left(da, lbl_box[0] + 12, y0 + 42, "THIS SALE", F("bold", 20), (18, 22, 26, 255))
        text_right(da, lbl_box[2] - 10, y0 + 48, "$", F("bold", 26), (18, 22, 26, 255))
        text_left(da, lbl_box[0] + 12, y0 + 102, "GALLONS", F("bold", 20), (18, 22, 26, 255))
        text_left(da, lbl_box[0] + 12, y0 + 128, "ALL TAXES INCLUDED", F("semibold", 11), (42, 48, 52, 255))

        lcd_box = (lbl_x1 + 6, y0 + 13, x1 - 13, y1 - 13)
        lh = lcd_box[3] - lcd_box[1]
        for yy in range(lcd_box[1], lcd_box[3]):
            ty = (yy - lcd_box[1]) / max(1.0, lh)
            edge = max(0.0, 1.0 - abs(ty - 0.52) * 1.35)
            top_sh = min(1.0, (yy - lcd_box[1]) / 14.0)
            shade = (0.86 + 0.14 * edge) * (0.82 + 0.18 * top_sh)
            da.line((lcd_box[0], yy, lcd_box[2], yy), fill=(int(188 * shade), int(205 * shade), int(191 * shade), 255))
        for dx in range(10):
            s = 0.80 + 0.20 * (dx / 10.0)
            da.line((lcd_box[0] + dx, lcd_box[1], lcd_box[0] + dx, lcd_box[3]),
                    fill=(int(175 * s), int(192 * s), int(179 * s), 255))
        da.line((lcd_box[0] + 10, mid_y, lcd_box[2] - 10, mid_y), fill=(154, 168, 156, 255), width=1)
        dh.rectangle(lcd_box, fill=92)
        dr.rectangle(lcd_box, fill=24)
        dm.rectangle(lcd_box, fill=0)
        dao.rectangle(lcd_box, fill=245)

        col_on = (10, 14, 16, 255)
        col_ghost = (166, 181, 169, 255)
        draw_7seg_string(da, 0, y0 + 48, sale, 49.0, col_on, col_off=col_ghost, right_x=lcd_box[2] - 18)
        draw_7seg_string(da, 0, y0 + 110, gallons, 42.0, col_on, col_off=col_ghost, right_x=lcd_box[2] - 18)

    for pnum, (sale, gal) in PUMP_REGISTER_STATES.items():
        draw_register_panel(LCD_RECTS[f"reg_{pnum}"], sale, gal)

    def draw_ppu_panel(box: tuple[int, int, int, int], price: str):
        # Aspect-locked 312 x 116 px (2.69:1 -> 102 x 38 mm): natural real LCD numerals!
        x0, y0, x1, y1 = box
        da.rectangle(box, fill=(20, 24, 28, 255))
        dh.rectangle(box, fill=165)
        dr.rectangle(box, fill=140)
        lcd_box = (x0 + 10, y0 + 10, x1 - 10, y1 - 10)
        lh = lcd_box[3] - lcd_box[1]
        for yy in range(lcd_box[1], lcd_box[3]):
            ty = (yy - lcd_box[1]) / max(1.0, lh)
            top_sh = min(1.0, (yy - lcd_box[1]) / 12.0)
            shade = (0.89 + 0.11 * (1.0 - abs(ty - 0.55) * 1.2)) * (0.84 + 0.16 * top_sh)
            da.line((lcd_box[0], yy, lcd_box[2], yy),
                    fill=(int(196 * shade), int(212 * shade), int(200 * shade), 255))
        dh.rectangle(lcd_box, fill=94)
        dr.rectangle(lcd_box, fill=24)
        dao.rectangle(lcd_box, fill=245)
        text_center(da, (x0 + x1) * 0.5, y0 + 21, "PRICE/GAL • TAXES INCL.", F("semibold", 12), (46, 56, 50, 255))
        draw_7seg_string(
            da, (x0 + x1) * 0.5, y0 + 68, price, 60.0,
            (10, 14, 16, 255), col_off=(174, 189, 177, 255), superscript_last=True,
        )

    for gkey, gprice in PPU_VALUES:
        draw_ppu_panel(LCD_RECTS[f"ppu_{gkey}"], gprice)

    status_defs = (
        ("status_FUELING", "FUELING", (18, 178, 72, 255), (22, 46, 28, 255), (218, 255, 228, 255)),
        ("status_DONE", "COMPLETE", (215, 148, 22, 255), (46, 34, 14, 255), (255, 240, 200, 255)),
        ("status_READY", "READY", (28, 152, 214, 255), (16, 36, 52, 255), (220, 246, 255, 255)),
    )
    for key, lbl, dot_col, bg_col, txt_col in status_defs:
        x0, y0, x1, y1 = LCD_RECTS[key]
        da.rectangle((x0, y0, x1, y1), fill=(16, 20, 24, 255))
        da.rounded_rectangle((x0 + 8, y0 + 8, x1 - 8, y1 - 8), radius=14, fill=bg_col, outline=dot_col, width=4)
        dr.rectangle((x0 + 8, y0 + 8, x1 - 8, y1 - 8), fill=38)
        cx_dot = x0 + 44
        cy = (y0 + y1) * 0.5
        da.ellipse((cx_dot - 12, cy - 12, cx_dot + 12, cy + 12), fill=dot_col)
        da.ellipse((cx_dot - 6, cy - 6, cx_dot + 4, cy + 4), fill=(240, 255, 245, 255))
        text_center(da, (x0 + x1) * 0.5 + 18, cy, lbl, F("bold", 34), txt_col)

    for key, is_lit in (("leds_on", True), ("leds_off", False)):
        x0, y0, x1, y1 = LCD_RECTS[key]
        da.rectangle((x0, y0, x1, y1), fill=(14, 17, 20, 255))
        dh.rectangle((x0, y0, x1, y1), fill=120)
        dr.rectangle((x0, y0, x1, y1), fill=42)
        cy = (y0 + y1) * 0.5
        for li in range(5):
            lx = x0 + 54 + li * 83
            if is_lit:
                da.ellipse((lx - 24, cy - 24, lx + 24, cy + 24), fill=(16, 86, 38, 255))
                da.ellipse((lx - 17, cy - 17, lx + 17, cy + 17), fill=(36, 224, 92, 255))
                da.ellipse((lx - 9, cy - 9, lx + 7, cy + 7), fill=(185, 255, 205, 255))
            else:
                da.ellipse((lx - 17, cy - 17, lx + 17, cy + 17), fill=(24, 34, 28, 255), outline=(44, 52, 48, 255), width=3)
                da.ellipse((lx - 8, cy - 8, lx + 3, cy + 3), fill=(36, 48, 42, 255))
            dh.ellipse((lx - 17, cy - 17, lx + 17, cy + 17), fill=178)
            dr.ellipse((lx - 17, cy - 17, lx + 17, cy + 17), fill=22)

    specs.append(save_sheet(
        "pump-lcd", "gas-uv-pump-lcd", alb, h_im, ao_im, r_im, m_im,
        n_str=1.6, normal_strength=0.45, backlit=True,
    ))

    # ==========================================================================
    # SHEET 2: gas-uv-pump-crind (aspect-locked 480x436 ATM UI + NFC + EMV)
    # ==========================================================================
    alb, h_im, ao_im, r_im, m_im = new_canvas(bg=(12, 18, 26, 255), rough=32, metal=0, ao=242, h=128)
    da, dh, dao, dr, dm = (ImageDraw.Draw(im) for im in (alb, h_im, ao_im, r_im, m_im))

    def draw_crind_screen(box: tuple[int, int, int, int], mode: str):
        x0, y0, x1, y1 = box
        w = x1 - x0
        h = y1 - y0
        for yy in range(y0, y1):
            t = (yy - y0) / max(1.0, h)
            da.line((x0, yy, x1, yy), fill=(int(12 + 12 * t), int(28 + 22 * t), int(52 + 30 * t), 255))
        da.rectangle((x0, y0, x1 - 1, y1 - 1), outline=(8, 12, 18, 255), width=7)
        dr.rectangle(box, fill=24)
        dh.rectangle(box, fill=124)

        hb = (x0 + 7, y0 + 7, x1 - 7, y0 + 58)
        da.rectangle(hb, fill=(10, 20, 34, 255))
        da.line((hb[0], hb[3], hb[2], hb[3]), fill=(238, 174, 26, 255), width=4)
        draw_fogline_mark(da, x0 + 34, y0 + 33, 18)
        text_left(da, x0 + 60, y0 + 33, "FOGLINE", F("bold", 24), (242, 246, 250, 255))

        pill_cfg = {
            "READY": ("READY", (24, 138, 204, 255), (235, 248, 255, 255), False),
            "FUELING": ("FUELING", (26, 162, 68, 255), (235, 255, 240, 255), True),
            "DONE": ("COMPLETE", (212, 146, 24, 255), (255, 246, 224, 255), False),
        }[mode]
        da.rounded_rectangle((x1 - 160, y0 + 16, x1 - 16, y0 + 48), radius=12, fill=pill_cfg[1])
        if pill_cfg[3]:
            da.ellipse((x1 - 148, y0 + 26, x1 - 136, y0 + 38), fill=(215, 255, 225, 255))
            text_center(da, x1 - 78, y0 + 32, pill_cfg[0], F("bold", 18), pill_cfg[2])
        else:
            text_center(da, x1 - 88, y0 + 32, pill_cfg[0], F("bold", 18), pill_cfg[2])

        key_fracs = (0.24, 0.43, 0.62, 0.81)
        if mode == "READY":
            left_lbls = ("DEBIT", "CREDIT", "REWARDS", "HELP")
            right_lbls = ("CAR WASH", "YES -$2", "NO WASH", "CANCEL")
            right_hi = (True, True, False, False)
        elif mode == "FUELING":
            left_lbls = ("RECEIPT", "NO RCPT", "REWARDS", "HELP")
            right_lbls = ("ULTIM $16", "DELUX $13", "EXPR $9", "NO WASH")
            right_hi = (True, True, True, False)
        else:
            left_lbls = ("PRINT", "NO RCPT", "REWARDS", "HELP")
            right_lbls = ("CAR WASH", "YES -$2", "DONE", "NEW SALE")
            right_hi = (True, True, False, False)

        for ki, yf in enumerate(key_fracs):
            ky = int(round(y0 + yf * h))
            da.rounded_rectangle((x0 + 8, ky - 19, x0 + 118, ky + 19), radius=7,
                                 fill=(22, 52, 82, 255), outline=(72, 148, 212, 255), width=2)
            da.polygon([(x0 + 16, ky), (x0 + 25, ky - 7), (x0 + 25, ky + 7)], fill=(120, 214, 255, 255))
            text_left(da, x0 + 30, ky, left_lbls[ki], F("bold", 15), (236, 244, 252, 255))
            hi = right_hi[ki]
            rfill = (20, 96, 152, 255) if hi else (28, 46, 68, 255)
            rout = (242, 186, 40, 255) if hi else (72, 118, 158, 255)
            da.rounded_rectangle((x1 - 118, ky - 19, x1 - 8, ky + 19), radius=7,
                                 fill=rfill, outline=rout, width=2)
            da.polygon([(x1 - 16, ky), (x1 - 25, ky - 7), (x1 - 25, ky + 7)],
                       fill=(248, 198, 52, 255) if hi else (140, 188, 224, 255))
            text_right(da, x1 - 30, ky, right_lbls[ki], F("bold", 14), (246, 248, 252, 255))

        cx = (x0 + x1) * 0.5
        card = (x0 + 124, y0 + 72, x1 - 124, y1 - 20)
        da.rounded_rectangle(card, radius=12, fill=(14, 34, 58, 255), outline=(56, 118, 174, 255), width=2)

        if mode == "READY":
            text_center(da, cx, y0 + 106, "WELCOME", F("bold", 30), (245, 248, 252, 255))
            text_center(da, cx, y0 + 140, "INSERT OR TAP", F("bold", 20), (244, 194, 44, 255))
            text_center(da, cx, y0 + 166, "CARD TO BEGIN", F("bold", 20), (244, 194, 44, 255))
            da.rounded_rectangle((cx - 52, y0 + 194, cx + 14, y0 + 240), radius=7,
                                 fill=(34, 92, 152, 255), outline=(170, 220, 255, 255), width=2)
            da.rounded_rectangle((cx - 42, y0 + 210, cx - 22, y0 + 224), radius=3, fill=(238, 188, 58, 255))
            for ri in range(3):
                rr = 12 + ri * 10
                da.arc((cx + 20 - rr, y0 + 217 - rr, cx + 20 + rr, y0 + 217 + rr),
                       start=-52, end=52, fill=(116, 232, 178, 255), width=3)
            da.rounded_rectangle((card[0] + 8, y0 + 264, card[2] - 8, y0 + 350), radius=9,
                                 fill=(18, 72, 126, 255), outline=(242, 184, 34, 255), width=2)
            text_center(da, cx, y0 + 286, "ADD CAR WASH?", F("bold", 18), (250, 252, 255, 255))
            text_center(da, cx, y0 + 312, "SAVE $2 TODAY", F("bold", 20), (246, 198, 44, 255))
            text_center(da, cx, y0 + 335, "PRESS YES / NO", F("semibold", 13), (195, 224, 248, 255))
            text_center(da, cx, y0 + 382, "OR PAY CASH INSIDE", F("semibold", 14), (170, 200, 226, 255))
        elif mode == "FUELING":
            text_center(da, cx, y0 + 104, "NOW DISPENSING", F("bold", 20), (118, 242, 156, 255))
            text_center(da, cx, y0 + 136, "UNLEADED", F("bold", 30), (246, 250, 254, 255))
            da.rounded_rectangle((card[0] + 14, y0 + 168, card[2] - 14, y0 + 194), radius=7,
                                 fill=(10, 22, 34, 255), outline=(58, 126, 86, 255), width=2)
            for si in range(7):
                sx0 = card[0] + 20 + si * 27
                col_seg = (42, 212, 98, 255) if si < 5 else (26, 52, 42, 255)
                da.rounded_rectangle((sx0, y0 + 173, sx0 + 21, y0 + 189), radius=4, fill=col_seg)
            text_center(da, cx, y0 + 218, "STAY BY NOZZLE", F("semibold", 15), (226, 236, 246, 255))
            text_center(da, cx, y0 + 240, "DO NOT TOP OFF", F("semibold", 14), (242, 186, 48, 255))
            da.rounded_rectangle((card[0] + 8, y0 + 266, card[2] - 8, y0 + 356), radius=9,
                                 fill=(18, 76, 134, 255), outline=(242, 184, 34, 255), width=2)
            text_center(da, cx, y0 + 288, "CAR WASH OFFER", F("bold", 17), (246, 198, 44, 255))
            text_center(da, cx, y0 + 314, "SAVE $2 WITH FUEL", F("bold", 16), (246, 250, 255, 255))
            text_center(da, cx, y0 + 338, "SELECT WASH ON RIGHT", F("semibold", 13), (186, 222, 250, 255))
            text_center(da, cx, y0 + 382, "FOGLINE 19TH & LINCOLN", F("semibold", 13), (150, 184, 214, 255))
        else:
            da.ellipse((cx - 28, y0 + 88, cx + 28, y0 + 144), fill=(24, 152, 72, 255), outline=(136, 242, 168, 255), width=3)
            da.line([(cx - 12, y0 + 116), (cx - 3, y0 + 126), (cx + 14, y0 + 106)], fill=(245, 255, 248, 255), width=5)
            text_center(da, cx, y0 + 172, "THANK YOU!", F("bold", 28), (246, 250, 254, 255))
            text_center(da, cx, y0 + 204, "SALE COMPLETE", F("bold", 18), (246, 196, 44, 255))
            text_center(da, cx, y0 + 232, "TAKE RECEIPT BELOW", F("semibold", 14), (200, 224, 244, 255))
            da.rounded_rectangle((card[0] + 10, y0 + 260, card[2] - 10, y0 + 344), radius=9,
                                 fill=(12, 54, 92, 255), outline=(92, 188, 244, 255), width=2)
            text_center(da, cx, y0 + 284, "CAR WASH CODE", F("semibold", 14), (170, 218, 248, 255))
            text_center(da, cx, y0 + 316, "482 - 91", F("bold", 28), (248, 206, 56, 255))
            text_center(da, cx, y0 + 380, "RETURN NOZZLE TO BOOT", F("semibold", 14), (176, 204, 228, 255))

    draw_crind_screen(CRIND_RECTS["crind_READY"], "READY")
    draw_crind_screen(CRIND_RECTS["crind_FUELING"], "FUELING")
    draw_crind_screen(CRIND_RECTS["crind_DONE"], "DONE")

    # NFC Contactless Tap Pad (480 x 324 px = 1.481:1)
    nx0, ny0, nx1, ny1 = CRIND_RECTS["nfc_pad"]
    da.rectangle((nx0, ny0, nx1, ny1), fill=(12, 14, 18, 255))
    da.rounded_rectangle((nx0 + 12, ny0 + 12, nx1 - 12, ny1 - 12), radius=22,
                         fill=(16, 19, 24, 255), outline=(56, 64, 72, 255), width=4)
    dr.rectangle((nx0, ny0, nx1, ny1), fill=22)
    dh.rounded_rectangle((nx0 + 12, ny0 + 12, nx1 - 12, ny1 - 12), radius=22, fill=145)
    for di in range(4):
        lx = nx0 + 136 + di * 68
        ly = ny0 + 48
        if di == 0:
            da.ellipse((lx - 14, ly - 14, lx + 14, ly + 14), fill=(20, 102, 44, 255))
            da.ellipse((lx - 9, ly - 9, lx + 9, ly + 9), fill=(52, 236, 108, 255))
            da.ellipse((lx - 4, ly - 4, lx + 3, ly + 3), fill=(210, 255, 224, 255))
        else:
            da.ellipse((lx - 9, ly - 9, lx + 9, ly + 9), fill=(26, 36, 30, 255), outline=(52, 60, 56, 255), width=2)
    ncx, ncy = nx0 + 194, ny0 + 152
    da.ellipse((ncx - 8, ncy - 8, ncx + 8, ncy + 8), fill=(238, 242, 246, 255))
    for wi in range(4):
        rr = 22 + wi * 18
        da.arc((ncx - rr, ncy - rr, ncx + rr, ncy + rr), start=-46, end=46, fill=(238, 242, 246, 255), width=8)
    text_left(da, nx0 + 286, ny0 + 138, "TAP", F("bold", 34), (242, 246, 250, 255))
    text_left(da, nx0 + 286, ny0 + 172, "TO PAY", F("semibold", 22), (170, 198, 222, 255))
    badge_defs = (
        ("TAP", (22, 92, 166, 255), (244, 248, 252, 255)),
        ("CHIP", (214, 152, 24, 255), (18, 22, 26, 255)),
        ("DEBIT", (26, 134, 72, 255), (244, 248, 252, 255)),
        ("FLEET", (166, 30, 36, 255), (244, 248, 252, 255)),
    )
    for bi, (blbl, bbg, bfg) in enumerate(badge_defs):
        bx0 = nx0 + 34 + bi * 105
        da.rounded_rectangle((bx0, ny1 - 74, bx0 + 92, ny1 - 28), radius=8, fill=bbg, outline=(210, 218, 226, 255), width=2)
        text_center(da, bx0 + 46, ny1 - 51, blbl, F("bold", 19), bfg)

    # Illuminated EMV Card Reader Bezel (332 x 264 px = 1.258:1) + subtle card-insertion micro-scuffs!
    ex0, ey0, ex1, ey1 = CRIND_RECTS["emv_bezel"]
    ecx = (ex0 + ex1) * 0.5
    da.rectangle((ex0, ey0, ex1, ey1), fill=(26, 30, 34, 255))
    dh.rectangle((ex0, ey0, ex1, ey1), fill=136)
    dr.rectangle((ex0, ey0, ex1, ey1), fill=72)
    dm.rectangle((ex0, ey0, ex1, ey1), fill=160)
    da.rounded_rectangle((ex0 + 12, ey0 + 12, ex1 - 12, ey1 - 12), radius=16,
                         fill=(22, 26, 30, 255), outline=(88, 96, 104, 255), width=4)
    text_center(da, ecx, ey0 + 50, "INSERT CHIP CARD", F("bold", 24), (222, 232, 238, 255))
    slot_y = ey0 + 132
    da.rounded_rectangle((ex0 + 34, slot_y - 28, ex1 - 34, slot_y + 28), radius=12,
                         fill=(14, 28, 20, 255), outline=(44, 226, 102, 255), width=5)
    da.rectangle((ex0 + 48, slot_y - 10, ex1 - 48, slot_y + 10), fill=(4, 6, 8, 255))
    dh.rectangle((ex0 + 48, slot_y - 10, ex1 - 48, slot_y + 10), fill=40)
    dao.rectangle((ex0 + 48, slot_y - 10, ex1 - 48, slot_y + 10), fill=80)
    # Subtle micro-wear polish around card throat mouth (`game-cinematic` Pillar C)
    dr.rounded_rectangle((ex0 + 40, slot_y + 26, ex1 - 40, slot_y + 52), radius=6, fill=48)
    text_center(da, ecx, ey1 - 46, "CHIP UP • REMOVE QUICKLY", F("semibold", 16), (144, 228, 174, 255))

    specs.append(save_sheet(
        "pump-crind", "gas-uv-pump-crind", alb, h_im, ao_im, r_im, m_im,
        n_str=1.5, normal_strength=0.40, backlit=True,
    ))

    # ==========================================================================
    # SHEET 3: gas-uv-pump-decals (1:1 FTC 16 CFR 306 octane badges, CA warning,
    #          EPP keypad with finger-polish wear, seal, ADA plaque, receipt, UL)
    # ==========================================================================
    alb, h_im, ao_im, r_im, m_im = new_canvas(bg=(24, 26, 30, 255), rough=92, metal=0, ao=245, h=128)
    da, dh, dao, dr, dm = (ImageDraw.Draw(im) for im in (alb, h_im, ao_im, r_im, m_im))

    # --- 1. Authentic FTC 16 CFR Part 306 Octane Labels (256 x 336 px -> 90 x 118 mm) ---
    # Inner yellow-bordered FTC decal is 232 x 204 px (~3.0" x 2.6" exact federal proportion!)
    for gnum, gname in (("87", "REGULAR"), ("89", "PLUS"), ("91", "PREMIUM")):
        x0, y0, x1, y1 = DECAL_RECTS[f"octane_{gnum}"]
        cx = (x0 + x1) * 0.5
        ftc_y1 = y1 - 56
        # Matte dark button surround + inset glossy FTC yellow vinyl sticker
        da.rectangle((x0, y0, x1, y1), fill=(16, 18, 22, 255))
        dr.rectangle((x0, y0, x1, y1), fill=72)
        dh.rectangle((x0, y0, x1, y1), fill=118)
        # Yellow FTC sticker plate (236 x 264 -> clean federal margins around numeral!)
        sx0, sy0, sx1, sy1 = x0 + 10, y0 + 10, x1 - 10, ftc_y1 - 6
        da.rectangle((sx0, sy0, sx1, sy1), fill=(242, 192, 26, 255), outline=(14, 16, 18, 255), width=8)
        dh.rectangle((sx0, sy0, sx1, sy1), fill=150)
        dh.rectangle((sx0, sy0, sx1, sy1), outline=164, width=8)
        dr.rectangle((sx0, sy0, sx1, sy1), fill=58)
        # Subtle finger-press polish halo on the heavily used 87 Regular button (roughness-only wear!)
        if gnum == "87":
            dr.ellipse((cx - 64, sy0 + 82, cx + 64, sy0 + 210), fill=36)
        # Black top header band: MINIMUM OCTANE RATING
        da.rectangle((sx0, sy0, sx1, sy0 + 68), fill=(14, 16, 18, 255))
        text_center(da, cx, sy0 + 22, "MINIMUM", F("bold", 21), (245, 200, 38, 255))
        text_center(da, cx, sy0 + 49, "OCTANE RATING", F("bold", 19), (245, 200, 38, 255))
        # Balanced, un-bloated FTC octane numeral with clean breathing room
        text_center(da, cx, sy0 + 140, gnum, F("bold", 108), (12, 14, 16, 255))
        da.line((sx0 + 18, sy0 + 206, sx1 - 18, sy0 + 206), fill=(14, 16, 18, 255), width=4)
        text_center(da, cx, sy0 + 225, "(R+M)/2 METHOD", F("bold", 18), (14, 16, 18, 255))
        text_center(da, cx, sy0 + 247, gname, F("bold", 13), (36, 32, 18, 255))
        # Piano-black integrated PUSH bar
        text_center(da, cx, ftc_y1 + 26, "PUSH", F("bold", 24), (236, 240, 246, 255))

    # --- 2. California EPA Diesel #2 Sticker + PUSH bar (256 x 336 px) ---
    x0, y0, x1, y1 = DECAL_RECTS["octane_DSL"]
    cx = (x0 + x1) * 0.5
    ftc_y1 = y1 - 56
    da.rectangle((x0, y0, x1, y1), fill=(16, 18, 22, 255))
    dr.rectangle((x0, y0, x1, y1), fill=72)
    dh.rectangle((x0, y0, x1, y1), fill=118)
    sx0, sy0, sx1, sy1 = x0 + 10, y0 + 10, x1 - 10, ftc_y1 - 6
    da.rectangle((sx0, sy0, sx1, sy1), fill=(20, 112, 54, 255), outline=(242, 246, 242, 255), width=7)
    dh.rectangle((sx0, sy0, sx1, sy1), fill=150)
    dr.rectangle((sx0, sy0, sx1, sy1), fill=58)
    da.rectangle((sx0, sy0, sx1, sy0 + 64), fill=(242, 246, 242, 255))
    text_center(da, cx, sy0 + 21, "ULTRA-LOW SULFUR", F("bold", 17), (16, 94, 44, 255))
    text_center(da, cx, sy0 + 46, "HIGHWAY FUEL", F("bold", 17), (16, 94, 44, 255))
    text_center(da, cx, sy0 + 112, "DIESEL", F("bold", 50), (248, 250, 248, 255))
    da.rounded_rectangle((cx - 46, sy0 + 148, cx + 46, sy0 + 194), radius=9, fill=(242, 196, 28, 255))
    text_center(da, cx, sy0 + 171, "#2", F("bold", 38), (14, 18, 16, 255))
    da.line((sx0 + 18, sy0 + 208, sx1 - 18, sy0 + 208), fill=(242, 246, 242, 255), width=4)
    text_center(da, cx, sy0 + 227, "MIN CETANE 45", F("bold", 17), (246, 250, 246, 255))
    text_center(da, cx, sy0 + 249, "15 PPM SULFUR MAX", F("semibold", 13), (218, 238, 224, 255))
    text_center(da, cx, ftc_y1 + 26, "PUSH", F("bold", 24), (236, 240, 246, 255))

    # --- 3. California Fire/Safety Warning + CARB Phase II Vapor Recovery Decal ---
    x0, y0, x1, y1 = DECAL_RECTS["ca_warning"]
    cx = (x0 + x1) * 0.5
    da.rectangle((x0, y0, x1, y1), fill=(238, 236, 230, 255))
    dr.rectangle((x0, y0, x1, y1), fill=82)
    dh.rectangle((x0, y0, x1, y1), fill=138)
    da.rectangle((x0 + 7, y0 + 7, x1 - 7, y1 - 7), outline=(36, 40, 46, 255), width=5)
    da.rectangle((x0 + 9, y0 + 9, x1 - 9, y0 + 76), fill=(190, 24, 28, 255))
    text_center(da, cx, y0 + 33, "WARNING", F("bold", 32), (250, 250, 248, 255))
    text_center(da, cx, y0 + 62, "FLAMMABLE • DISPENSING RULES", F("bold", 14), (252, 228, 180, 255))

    rules = (
        ("NO SMOKING", "NO OPEN FLAMES", "smoke"),
        ("STOP ENGINE", "TURN OFF IGNITION", "engine"),
        ("STATIC HAZARD", "REMAIN OUTSIDE CAR", "static"),
        ("DO NOT TOP OFF", "STOP AT FIRST CLICK", "topoff"),
    )
    for ri, (line1, line2, kind) in enumerate(rules):
        ry = y0 + 120 + ri * 78
        ix = x0 + 58
        r_ic = 26
        if kind == "static":
            tri = [(ix, ry - r_ic), (ix - r_ic, ry + r_ic - 4), (ix + r_ic, ry + r_ic - 4)]
            da.polygon(tri, fill=(242, 194, 26, 255), outline=(18, 20, 22, 255))
            da.line(tri + [tri[0]], fill=(18, 20, 22, 255), width=4)
            da.polygon([(ix + 4, ry - 14), (ix - 8, ry + 4), (ix + 1, ry + 4), (ix - 4, ry + 18), (ix + 10, ry - 2), (ix + 1, ry - 2)],
                       fill=(18, 20, 22, 255))
        else:
            da.ellipse((ix - r_ic, ry - r_ic, ix + r_ic, ry + r_ic), fill=(248, 248, 246, 255))
            if kind == "smoke":
                da.rectangle((ix - 16, ry - 2, ix + 12, ry + 6), fill=(26, 28, 32, 255))
                da.rectangle((ix + 9, ry - 2, ix + 16, ry + 6), fill=(196, 54, 28, 255))
                da.arc((ix + 10, ry - 16, ix + 22, ry - 4), start=180, end=350, fill=(60, 64, 70, 255), width=3)
            elif kind == "engine":
                da.ellipse((ix - 15, ry - 9, ix, ry + 6), outline=(22, 24, 28, 255), width=4)
                da.rectangle((ix - 2, ry - 4, ix + 16, ry + 2), fill=(22, 24, 28, 255))
                da.rectangle((ix + 7, ry + 2, ix + 11, ry + 8), fill=(22, 24, 28, 255))
                da.rectangle((ix + 13, ry + 2, ix + 16, ry + 8), fill=(22, 24, 28, 255))
            elif kind == "topoff":
                da.polygon([(ix, ry - 15), (ix - 11, ry + 4), (ix + 11, ry + 4)], fill=(26, 30, 34, 255))
                da.ellipse((ix - 11, ry - 4, ix + 11, ry + 15), fill=(26, 30, 34, 255))
            da.ellipse((ix - r_ic, ry - r_ic, ix + r_ic, ry + r_ic), outline=(196, 24, 28, 255), width=5)
            da.line((ix - 18, ry - 18, ix + 18, ry + 18), fill=(196, 24, 28, 255), width=5)

        text_left(da, x0 + 98, ry - 11, line1, F("bold", 21), (18, 20, 24, 255))
        text_left(da, x0 + 98, ry + 14, line2, F("semibold", 15), (62, 68, 74, 255))
        if ri < 3:
            da.line((x0 + 20, ry + 39, x1 - 20, ry + 39), fill=(204, 202, 196, 255), width=2)

    cy_carb = y0 + 402
    da.rectangle((x0 + 9, cy_carb, x1 - 9, cy_carb + 40), fill=(20, 82, 152, 255))
    text_center(da, cx, cy_carb + 20, "CARB PHASE II VAPOR RECOVERY", F("bold", 16), (246, 248, 252, 255))
    da.rounded_rectangle((x0 + 20, cy_carb + 54, x0 + 108, cy_carb + 154), radius=8,
                         fill=(224, 232, 240, 255), outline=(48, 86, 132, 255), width=2)
    da.line((x0 + 32, cy_carb + 134, x0 + 52, cy_carb + 114), fill=(32, 36, 42, 255), width=8)
    for bi in range(4):
        bx = x0 + 50 + bi * 8
        by = cy_carb + 112 - bi * 8
        da.line((bx - 7, by - 7, bx + 7, by + 7), fill=(24, 28, 32, 255), width=5)
    da.rectangle((x0 + 80, cy_carb + 64, x0 + 98, cy_carb + 96), fill=(20, 82, 152, 255))
    text_left(da, x0 + 120, cy_carb + 70, "1. INSERT FULLY", F("bold", 17), (18, 22, 28, 255))
    text_left(da, x0 + 120, cy_carb + 104, "2. HOLD FLUSH", F("bold", 17), (18, 22, 28, 255))
    text_left(da, x0 + 120, cy_carb + 138, "3. WAIT 5 SEC", F("bold", 17), (18, 22, 28, 255))

    # --- 4. Federal Ethanol Strip ---
    x0, y0, x1, y1 = DECAL_RECTS["ethanol_strip"]
    cx = (x0 + x1) * 0.5
    da.rectangle((x0, y0, x1, y1), fill=(24, 28, 34, 255))
    da.rectangle((x0 + 8, y0 + 8, x1 - 8, y1 - 8), outline=(232, 234, 236, 255), width=4)
    text_center(da, cx, y0 + 36, "CONTAINS UP TO 10% ETHANOL", F("bold", 19), (244, 246, 248, 255))
    text_center(da, cx, y0 + 68, "UNLEADED GASOLINE ONLY • CA ARB", F("semibold", 14), (190, 198, 206, 255))
    dr.rectangle((x0, y0, x1, y1), fill=90)

    # --- 5. Brushed Stainless 4x4 PCI EPP PIN Keypad (296 x 348 px) ---
    kx0, ky0, kx1, ky1 = DECAL_RECTS["epp_keypad"]
    for yy in range(ky0, ky1):
        g = int(round(166 + ((yy * 19) % 11) - 5))
        da.line((kx0, yy, kx1, yy), fill=(g - 2, g, g + 4, 255))
    dr.rectangle((kx0, ky0, kx1, ky1), fill=68)
    dm.rectangle((kx0, ky0, kx1, ky1), fill=224)
    dh.rectangle((kx0, ky0, kx1, ky1), fill=118)
    dao.rectangle((kx0, ky0, kx1, ky1), fill=236)

    key_grid = (
        (("1", ""), ("2", "ABC"), ("3", "DEF"), ("CANCEL", "X")),
        (("4", "GHI"), ("5", "JKL"), ("6", "MNO"), ("CLEAR", "<")),
        (("7", "PQRS"), ("8", "TUV"), ("9", "WXYZ"), ("ENTER", "O")),
        (("*", ""), ("0", ""), ("#", ""), ("HELP", "")),
    )
    action_cols = (
        ((192, 28, 32, 255), (248, 248, 248, 255)),
        ((224, 166, 24, 255), (18, 20, 22, 255)),
        ((24, 144, 66, 255), (248, 248, 248, 255)),
        ((42, 48, 54, 255), (232, 236, 240, 255)),
    )
    pad_x, pad_y = 18, 22
    cw = (kx1 - kx0 - 2 * pad_x) / 4.0
    ch = (ky1 - ky0 - 2 * pad_y) / 4.0
    for r in range(4):
        for c in range(4):
            bx0 = kx0 + pad_x + c * cw + 4
            by0 = ky0 + pad_y + r * ch + 4
            bx1 = kx0 + pad_x + (c + 1) * cw - 4
            by1 = ky0 + pad_y + (r + 1) * ch - 4
            da.rounded_rectangle((bx0 - 3, by0 - 3, bx1 + 3, by1 + 3), radius=7, fill=(28, 32, 36, 255))
            dao.rounded_rectangle((bx0 - 3, by0 - 3, bx1 + 3, by1 + 3), radius=7, fill=110)
            dh.rounded_rectangle((bx0 - 3, by0 - 3, bx1 + 3, by1 + 3), radius=7, fill=65)
            main_t, sub_t = key_grid[r][c]
            kcx, kcy = (bx0 + bx1) * 0.5, (by0 + by1) * 0.5
            if c < 3:
                da.rounded_rectangle((bx0, by0, bx1, by1), radius=6, fill=(198, 204, 210, 255), outline=(126, 134, 142, 255), width=2)
                dh.rounded_rectangle((bx0 + 2, by0 + 2, bx1 - 2, by1 - 2), radius=5, fill=190)
                dao.rounded_rectangle((bx0 + 2, by0 + 2, bx1 - 2, by1 - 2), radius=5, fill=244)
                # Subtle finger-polish sheen on frequently pressed center/number keys
                dr.rounded_rectangle((bx0, by0, bx1, by1), radius=6, fill=48 if (r < 3 or c == 1) else 66)
                dm.rounded_rectangle((bx0, by0, bx1, by1), radius=6, fill=228)
                text_center(da, kcx, kcy - (10 if sub_t else 0), main_t, F("bold", 27), (14, 18, 22, 255))
                if sub_t:
                    text_center(da, kcx, kcy + (12 if (r == 1 and c == 1) else 14), sub_t, F("bold", 10), (42, 48, 54, 255))
                if r == 1 and c == 1:
                    da.ellipse((kcx - 4, kcy + 21, kcx + 4, kcy + 29), fill=(242, 246, 250, 255), outline=(48, 54, 62, 255), width=1)
                    dh.ellipse((kcx - 5, kcy + 20, kcx + 5, kcy + 30), fill=255)
            else:
                bg_c, fg_c = action_cols[r]
                da.rounded_rectangle((bx0, by0, bx1, by1), radius=6, fill=bg_c, outline=(28, 32, 36, 255), width=2)
                dh.rounded_rectangle((bx0 + 2, by0 + 2, bx1 - 2, by1 - 2), radius=5, fill=190)
                dao.rounded_rectangle((bx0 + 2, by0 + 2, bx1 - 2, by1 - 2), radius=5, fill=244)
                dr.rounded_rectangle((bx0, by0, bx1, by1), radius=6, fill=62 if r == 2 else 78)
                dm.rounded_rectangle((bx0, by0, bx1, by1), radius=6, fill=0)
                text_center(da, kcx, kcy - (7 if sub_t else 0), main_t, F("bold", 12), fg_c)
                if sub_t:
                    text_center(da, kcx, kcy + 13, sub_t, F("bold", 17), fg_c)

    # --- 6. California County Weights & Measures Official Seal ---
    sx0, sy0, sx1, sy1 = DECAL_RECTS["ca_seal"]
    scx, scy = (sx0 + sx1) * 0.5, (sy0 + sy1) * 0.5
    da.rectangle((sx0, sy0, sx1, sy1), fill=(230, 228, 222, 255))
    dr.rectangle((sx0, sy0, sx1, sy1), fill=70)
    r_out = 138
    da.ellipse((scx - r_out, scy - r_out, scx + r_out, scy + r_out), fill=(18, 52, 108, 255), outline=(218, 174, 48, 255), width=7)
    dh.ellipse((scx - r_out, scy - r_out, scx + r_out, scy + r_out), fill=158)
    dm.ellipse((scx - r_out, scy - r_out, scx + r_out, scy + r_out), fill=96)
    dr.ellipse((scx - r_out, scy - r_out, scx + r_out, scy + r_out), fill=58)
    r_mid = 90
    da.ellipse((scx - r_mid, scy - r_mid, scx + r_mid, scy + r_mid), fill=(240, 238, 232, 255), outline=(214, 168, 42, 255), width=5)
    text_center(da, scx, scy - 108, "SAN FRANCISCO", F("bold", 14), (248, 248, 246, 255))
    text_center(da, scx, scy + 108, "WEIGHTS & MEAS.", F("bold", 13), (248, 248, 246, 255))
    text_center(da, scx, scy - 54, "CALIFORNIA", F("bold", 19), (18, 52, 108, 255))
    da.line((scx - 42, scy - 16, scx + 42, scy - 16), fill=(192, 140, 22, 255), width=5)
    da.line((scx, scy - 28, scx, scy + 22), fill=(192, 140, 22, 255), width=6)
    da.line((scx - 24, scy + 22, scx + 24, scy + 22), fill=(192, 140, 22, 255), width=6)
    for dx_s in (-38, 38):
        da.line((scx + dx_s, scy - 16, scx + dx_s - 12, scy + 4), fill=(192, 140, 22, 255), width=2)
        da.line((scx + dx_s, scy - 16, scx + dx_s + 12, scy + 4), fill=(192, 140, 22, 255), width=2)
        da.arc((scx + dx_s - 14, scy - 4, scx + dx_s + 14, scy + 12), start=0, end=180, fill=(192, 140, 22, 255), width=4)
    da.rounded_rectangle((scx - 48, scy + 34, scx + 48, scy + 72), radius=8, fill=(18, 52, 108, 255))
    text_center(da, scx, scy + 53, "2026", F("bold", 28), (246, 204, 54, 255))

    # --- 7. Blue California ADA Assistance Plaque (320 x 320 px = 1:1) ---
    ax0, ay0, ax1, ay1 = DECAL_RECTS["ada_plaque"]
    acx = (ax0 + ax1) * 0.5
    da.rectangle((ax0, ay0, ax1, ay1), fill=(20, 78, 152, 255))
    da.rounded_rectangle((ax0 + 12, ay0 + 12, ax1 - 12, ay1 - 12), radius=18,
                         fill=(20, 78, 152, 255), outline=(244, 246, 248, 255), width=6)
    dr.rectangle((ax0, ay0, ax1, ay1), fill=78)
    dh.rounded_rectangle((ax0 + 12, ay0 + 12, ax1 - 12, ay1 - 12), radius=18, outline=162, width=6)
    wy = ay0 + 84
    da.ellipse((acx - 14, wy - 48, acx + 6, wy - 28), fill=(246, 248, 250, 255))
    da.line([(acx - 4, wy - 28), (acx - 4, wy + 2), (acx + 24, wy + 2), (acx + 34, wy + 30), (acx + 44, wy + 26)],
            fill=(246, 248, 250, 255), width=8)
    da.line([(acx - 4, wy - 12), (acx + 20, wy - 12)], fill=(246, 248, 250, 255), width=7)
    da.arc((acx - 36, wy - 6, acx + 18, wy + 48), start=30, end=275, fill=(246, 248, 250, 255), width=8)
    text_center(da, acx, ay0 + 162, "NEED ASSISTANCE?", F("bold", 26), (248, 250, 252, 255))
    text_center(da, acx, ay0 + 198, "PRESS HELP OR", F("semibold", 21), (222, 238, 252, 255))
    text_center(da, acx, ay0 + 226, "HONK HORN", F("bold", 24), (248, 210, 56, 255))
    text_center(da, acx, ay0 + 258, "SELF-SERVE PRICES", F("semibold", 16), (222, 238, 252, 255))
    for bi in range(12):
        bx = ax0 + 54 + bi * 19
        for by_off in (282, 292):
            if (bi * 7 + by_off) % 3 != 0:
                da.ellipse((bx - 3, ay0 + by_off - 3, bx + 3, ay0 + by_off + 3), fill=(196, 220, 244, 255))
                dh.ellipse((bx - 3, ay0 + by_off - 3, bx + 3, ay0 + by_off + 3), fill=225)

    # --- 8. Printed Thermal Receipt Stub ---
    rx0, ry0, rx1, ry1 = DECAL_RECTS["receipt_stub"]
    rcx = (rx0 + rx1) * 0.5
    for yy in range(ry0, ry1):
        t = (yy - ry0) / max(1.0, ry1 - ry0)
        sh = 0.88 + 0.12 * math.sin(t * math.pi)
        v = int(round(244 * sh))
        da.line((rx0, yy, rx1, yy), fill=(v, v, v - 4, 255))
    dr.rectangle((rx0, ry0, rx1, ry1), fill=210)
    text_center(da, rcx, ry0 + 20, "FOGLINE #1942", F("bold", 15), (28, 30, 34, 255))
    text_center(da, rcx, ry0 + 38, "19TH & LINCOLN SF", F("regular", 11), (52, 54, 58, 255))
    da.line((rx0 + 12, ry0 + 50, rx1 - 12, ry0 + 50), fill=(90, 92, 96, 255), width=2)
    text_left(da, rx0 + 14, ry0 + 66, "PUMP 01  REG 87", F("semibold", 12), (28, 30, 34, 255))
    text_left(da, rx0 + 14, ry0 + 84, "GAL      10.000", F("semibold", 12), (28, 30, 34, 255))
    text_left(da, rx0 + 14, ry0 + 104, "TOTAL    $44.50", F("bold", 14), (16, 18, 20, 255))
    da.line((rx0 + 12, ry0 + 118, rx1 - 12, ry0 + 118), fill=(90, 92, 96, 255), width=2)
    for bi in range(28):
        bx = rx0 + 20 + bi * 4
        if (bi * 17 + 5) % 3 != 0:
            da.rectangle((bx, ry0 + 126, bx + (2 if bi % 2 == 0 else 1), ry0 + 150), fill=(24, 26, 28, 255))
    text_center(da, rcx, ry0 + 164, "THANK YOU!", F("bold", 12), (34, 36, 40, 255))

    # --- 9. UL / Manufacturer Riveted Aluminum Serial Plate ---
    ux0, uy0, ux1, uy1 = DECAL_RECTS["ul_plate"]
    ucx = (ux0 + ux1) * 0.5
    da.rectangle((ux0, uy0, ux1, uy1), fill=(176, 182, 188, 255))
    da.rectangle((ux0 + 6, uy0 + 6, ux1 - 6, uy1 - 6), fill=(30, 34, 40, 255), outline=(206, 212, 218, 255), width=3)
    dr.rectangle((ux0, uy0, ux1, uy1), fill=72)
    dm.rectangle((ux0, uy0, ux1, uy1), fill=208)
    for rvx in (ux0 + 16, ux1 - 16):
        for rvy in (uy0 + 16, uy1 - 16):
            da.ellipse((rvx - 6, rvy - 6, rvx + 6, rvy + 6), fill=(212, 216, 222, 255), outline=(64, 68, 74, 255), width=2)
            dh.ellipse((rvx - 6, rvy - 6, rvx + 6, rvy + 6), fill=230)
    text_center(da, ucx, uy0 + 36, "FOGLINE CORP", F("bold", 14), (236, 240, 244, 255))
    text_center(da, ucx, uy0 + 60, "MOD FL-700S", F("bold", 14), (242, 198, 48, 255))
    text_center(da, ucx, uy0 + 84, "UL LISTED 48G2", F("semibold", 12), (218, 224, 230, 255))
    text_center(da, ucx, uy0 + 106, "CARB EVR VR-204", F("semibold", 11), (200, 210, 218, 255))
    text_center(da, ucx, uy0 + 132, "S/N 26-04198", F("bold", 12), (236, 240, 244, 255))
    text_center(da, ucx, uy0 + 154, "120V 60HZ 8A", F("regular", 11), (186, 194, 200, 255))

    # --- 10. Nozzle Boot Hood Badges ---
    for key, bg, fg, bdr, t1, t2 in (
        ("boot_gas", (242, 190, 24, 255), (14, 16, 18, 255), (16, 18, 20, 255), "UNLEADED", "GASOLINE ONLY"),
        ("boot_dsl", (20, 114, 54, 255), (246, 250, 246, 255), (242, 246, 242, 255), "DIESEL #2", "LOW SULFUR"),
    ):
        bx0, by0, bx1, by1 = DECAL_RECTS[key]
        da.rectangle((bx0, by0, bx1, by1), fill=bg)
        da.rectangle((bx0 + 6, by0 + 6, bx1 - 6, by1 - 6), outline=bdr, width=4)
        text_center(da, (bx0 + bx1) * 0.5, by0 + 30, t1, F("bold", 23), fg)
        text_center(da, (bx0 + bx1) * 0.5, by0 + 58, t2, F("bold", 12), fg)
        dr.rectangle((bx0, by0, bx1, by1), fill=76)

    # --- 11. Receipt Header Label & Intercom/Help Plate ---
    rh0, rhu0, rh1, rhu1 = DECAL_RECTS["receipt_hdr"]
    da.rectangle((rh0, rhu0, rh1, rhu1), fill=(24, 28, 32, 255))
    text_center(da, (rh0 + rh1) * 0.5, rhu0 + 28, "RECEIPT", F("bold", 22), (232, 238, 244, 255))
    da.polygon([((rh0 + rh1) * 0.5, rhu1 - 12), ((rh0 + rh1) * 0.5 - 14, rhu1 - 28), ((rh0 + rh1) * 0.5 + 14, rhu1 - 28)],
               fill=(242, 192, 34, 255))
    ih0, ihu0, ih1, ihu1 = DECAL_RECTS["intercom_help"]
    da.rectangle((ih0, ihu0, ih1, ihu1), fill=(184, 24, 28, 255))
    da.rounded_rectangle((ih0 + 8, ihu0 + 8, ih1 - 8, ihu1 - 8), radius=10,
                         fill=(196, 26, 30, 255), outline=(244, 246, 248, 255), width=4)
    text_center(da, (ih0 + ih1) * 0.5, ihu0 + 28, "HELP", F("bold", 24), (250, 250, 250, 255))
    text_center(da, (ih0 + ih1) * 0.5, ihu0 + 56, "PRESS TO CALL", F("bold", 12), (252, 224, 178, 255))

    specs.append(save_sheet(
        "pump-decals", "gas-uv-pump-decals", alb, h_im, ao_im, r_im, m_im,
        n_str=2.2, normal_strength=0.75, backlit=False,
    ))

    # ==========================================================================
    # SHEET 4: gas-uv-pump-valance (sleek valance, topper, diesel badge, taller door)
    # ==========================================================================
    alb, h_im, ao_im, r_im, m_im = new_canvas(bg=(232, 172, 24, 255), rough=52, metal=24, ao=246, h=128)
    da, dh, dao, dr, dm = (ImageDraw.Draw(im) for im in (alb, h_im, ao_im, r_im, m_im))

    # --- 1. Sleek Canopy Valance Graphic Strip (0, 0, 960, 276 = 3.478:1 -> 900 x 258 mm) ---
    vx0, vy0, vx1, vy1 = VALANCE_RECTS["valance_main"]
    vh = vy1 - vy0
    for yy in range(vy0, vy1):
        t = (yy - vy0) / max(1.0, vh)
        sh = 0.94 + 0.08 * math.sin(t * math.pi)
        da.line((vx0, yy, vx1, yy), fill=(int(234 * sh), int(170 * sh), int(22 * sh), 255))
    dr.rectangle((vx0, vy0, vx1, vy1), fill=46)
    dm.rectangle((vx0, vy0, vx1, vy1), fill=28)
    # Refined crimson right-hand pump-number tab (x = 736..960, clean 23% right share!)
    da.rectangle((736, vy0, vx1, vy1), fill=(162, 16, 22, 255))
    da.line((734, vy0, 734, vy1), fill=(246, 244, 238, 255), width=6)
    dh.line((734, vy0, 734, vy1), fill=152, width=6)
    da.line((vx0, vy0 + 10, 732, vy0 + 10), fill=(184, 20, 26, 255), width=5)
    da.line((vx0, vy1 - 10, 732, vy1 - 10), fill=(184, 20, 26, 255), width=5)
    draw_fogline_mark(da, 132, vy0 + 138, 86)
    text_center(da, 476, vy0 + 114, "FOGLINE", F("bold", 84), (174, 18, 24, 255))
    text_center(da, 476, vy0 + 194, "QUALITY CALIFORNIA FUELS", F("bold", 26), (54, 26, 14, 255))
    text_center(da, 848, vy0 + 44, "PUMP", F("bold", 24), (248, 248, 246, 255))

    # Safety strip below valance
    sx0, sy0, sx1, sy1 = VALANCE_RECTS["valance_safety"]
    da.rectangle((sx0, sy0, sx1, sy1), fill=(238, 236, 230, 255))
    da.line((sx0, sy0, sx1, sy0), fill=(160, 164, 168, 255), width=3)
    text_center(da, (sx0 + sx1) * 0.5, (sy0 + sy1) * 0.5, "NO SMOKING   •   TURN ENGINE OFF   •   STAY BY NOZZLE", F("bold", 22), (26, 30, 36, 255))

    # --- 2. Open-Portal Promo Topper (0, 316, 580, 624 = 1.883:1 -> 520 x 276 mm) ---
    px0, py0, px1, py1 = VALANCE_RECTS["promo_topper"]
    ph = py1 - py0
    for yy in range(py0, py1):
        t = (yy - py0) / max(1.0, ph)
        da.line((px0, yy, px1, yy), fill=(int(12 + 16 * (1.0 - t)), int(56 + 52 * (1.0 - t)), int(118 + 76 * (1.0 - t)), 255))
    dr.rectangle((px0, py0, px1, py1), fill=42)
    dm.rectangle((px0, py0, px1, py1), fill=0)
    da.arc((px0 - 60, py0 + 130, px0 + 420, py0 + 360), start=190, end=340, fill=(64, 168, 236, 255), width=10)
    da.rectangle((px0 + 10, py0 + 10, px1 - 10, py0 + 62), fill=(244, 248, 252, 255))
    text_center(da, (px0 + px1) * 0.5, py0 + 36, "FOGLINE EXPRESS CAR WASH", F("bold", 30), (16, 66, 134, 255))
    da.rounded_rectangle((px0 + 22, py0 + 76, px0 + 310, py1 - 26), radius=20,
                         fill=(246, 194, 26, 255), outline=(250, 250, 248, 255), width=5)
    text_center(da, px0 + 166, py0 + 124, "SAVE $2", F("bold", 54), (178, 18, 24, 255))
    text_center(da, px0 + 166, py0 + 178, "WITH FILL-UP!", F("bold", 26), (18, 24, 32, 255))
    text_center(da, px0 + 166, py0 + 222, "PAY AT PUMP & SAVE", F("bold", 17), (16, 62, 122, 255))
    da.rounded_rectangle((px0 + 326, py0 + 76, px1 - 18, py1 - 26), radius=16,
                         fill=(12, 42, 82, 255), outline=(112, 194, 248, 255), width=4)
    text_center(da, px0 + 444, py0 + 100, "DRIVE-THRU WASH", F("bold", 18), (144, 218, 255, 255))
    for ti, (tname, tprice) in enumerate((("ULTIMATE", "$16"), ("DELUXE", "$13"), ("EXPRESS", "$9"))):
        ty = py0 + 136 + ti * 38
        text_left(da, px0 + 344, ty, tname, F("bold", 20), (242, 246, 252, 255))
        text_right(da, px1 - 34, ty, tprice, F("bold", 24), (248, 204, 46, 255))
        if ti < 2:
            da.line((px0 + 344, ty + 19, px1 - 34, ty + 19), fill=(44, 96, 152, 255), width=2)
    text_center(da, px0 + 444, py1 - 44, "CODE ON RECEIPT", F("semibold", 14), (190, 224, 248, 255))

    # --- 3. Diesel Valance Center Overlay Badge (580, 316, 1024, 518 = 2.198:1 -> 420 x 191 mm) ---
    dx0, dy0, dx1, dy1 = VALANCE_RECTS["valance_diesel_badge"]
    for yy in range(dy0, dy1):
        t_local = (yy - dy0) / max(1.0, dy1 - dy0)
        t_full = 0.13 + 0.74 * t_local
        sh = 0.94 + 0.08 * math.sin(t_full * math.pi)
        da.line((dx0, yy, dx1, yy), fill=(int(234 * sh), int(170 * sh), int(22 * sh), 255))
    dr.rectangle((dx0, dy0, dx1, dy1), fill=46)
    dm.rectangle((dx0, dy0, dx1, dy1), fill=28)
    text_center(da, (dx0 + dx1) * 0.5, dy0 + 50, "UNLEADED", F("bold", 50), (174, 18, 24, 255))
    da.rounded_rectangle((dx0 + 28, dy0 + 96, dx1 - 28, dy1 - 24), radius=16,
                         fill=(18, 114, 52, 255), outline=(246, 250, 246, 255), width=5)
    text_center(da, (dx0 + dx1) * 0.5, dy0 + 137, "+ DIESEL #2", F("bold", 44), (248, 252, 248, 255))

    # --- 4. Hose-Clamp Mini Promo Flags ---
    fg0, fgy0, fg1, fgy1 = VALANCE_RECTS["hose_flag_gas"]
    da.rectangle((fg0, fgy0, fg1, fgy1), fill=(244, 192, 24, 255))
    da.rectangle((fg0 + 8, fgy0 + 8, fg1 - 8, fgy1 - 8), outline=(16, 68, 134, 255), width=6)
    da.rectangle((fg0 + 8, fgy0 + 8, fg1 - 8, fgy0 + 74), fill=(16, 68, 134, 255))
    text_center(da, (fg0 + fg1) * 0.5, fgy0 + 41, "CAR WASH", F("bold", 28), (248, 250, 252, 255))
    text_center(da, (fg0 + fg1) * 0.5, fgy0 + 122, "SAVE $2", F("bold", 38), (186, 20, 26, 255))
    text_center(da, (fg0 + fg1) * 0.5, fgy0 + 180, "AT THIS PUMP", F("bold", 19), (20, 24, 30, 255))

    fd0, fdy0, fd1, fdy1 = VALANCE_RECTS["hose_flag_dsl"]
    da.rectangle((fd0, fdy0, fd1, fdy1), fill=(18, 112, 52, 255))
    da.rectangle((fd0 + 8, fdy0 + 8, fd1 - 8, fdy1 - 8), outline=(246, 250, 246, 255), width=6)
    text_center(da, (fd0 + fd1) * 0.5, fdy0 + 54, "DIESEL", F("bold", 38), (248, 252, 248, 255))
    da.rounded_rectangle((fd0 + 36, fdy0 + 92, fd1 - 36, fdy0 + 144), radius=8, fill=(244, 194, 28, 255))
    text_center(da, (fd0 + fd1) * 0.5, fdy0 + 118, "#2 ULSD", F("bold", 26), (14, 18, 16, 255))
    text_center(da, (fd0 + fd1) * 0.5, fdy0 + 180, "CETANE 45", F("bold", 20), (232, 246, 236, 255))

    # --- 5. Taller Commercial Lower Hydraulic Door (0, 624, 528, 1024 = 1.320:1 -> 970 x 736 mm) ---
    lx0, ly0, lx1, ly1 = VALANCE_RECTS["lower_door"]
    lcx = (lx0 + lx1) * 0.5
    split_y = ly0 + 242
    da.rectangle((lx0, ly0, lx1, ly1), fill=(26, 28, 32, 255))
    dh.rectangle((lx0, ly0, lx1, ly1), fill=72)
    dao.rectangle((lx0, ly0, lx1, ly1), fill=118)
    dr.rectangle((lx0, ly0, lx1, ly1), fill=195)

    p_in = (lx0 + 8, ly0 + 8, lx1 - 8, ly1 - 8)
    dh.rectangle(p_in, fill=148)
    dao.rectangle(p_in, fill=248)
    for yy in range(p_in[1], split_y):
        t = (yy - p_in[1]) / max(1.0, split_y - p_in[1])
        sh = 0.92 + 0.10 * math.sin(t * math.pi)
        da.line((p_in[0], yy, p_in[2], yy), fill=(int(184 * sh), int(22 * sh), int(28 * sh), 255))
    dr.rectangle((p_in[0], p_in[1], p_in[2], split_y), fill=50)
    dm.rectangle((p_in[0], p_in[1], p_in[2], split_y), fill=28)

    da.rectangle((p_in[0], split_y, p_in[2], split_y + 9), fill=(242, 240, 234, 255))
    dh.rectangle((p_in[0], split_y, p_in[2], split_y + 9), fill=158)

    for yy in range(split_y + 9, p_in[3]):
        t = (yy - split_y - 9) / max(1.0, p_in[3] - split_y - 9)
        sh = 0.94 + 0.08 * math.sin(t * math.pi)
        da.line((p_in[0], yy, p_in[2], yy), fill=(int(232 * sh), int(168 * sh), int(22 * sh), 255))
    dr.rectangle((p_in[0], split_y + 9, p_in[2], p_in[3]), fill=54)
    dm.rectangle((p_in[0], split_y + 9, p_in[2], p_in[3]), fill=24)

    for sx_seam in (lx0 + 12, lx1 - 12):
        da.line((sx_seam, ly0 + 10, sx_seam, ly1 - 10), fill=(52, 40, 38, 255), width=2)
        dh.line((sx_seam, ly0 + 10, sx_seam, ly1 - 10), fill=110, width=2)

    # Refined, un-stretched commercial brand typography + lower emblem
    text_center(da, lcx, ly0 + 124, "FOGLINE", F("bold", 68), (246, 245, 240, 255))
    text_center(da, lcx, ly0 + 182, "SAN FRANCISCO  •  EST. 1998", F("bold", 16), (244, 206, 152, 255))
    draw_fogline_mark(da, lx1 - 68, split_y + 76, 42)

    # Subtle cam-lock recess shadow at upper-left (`u = -0.335`)
    da.ellipse((lx0 + 74, ly0 + 14, lx0 + 100, ly0 + 40), fill=(62, 18, 22, 255))
    dao.ellipse((lx0 + 74, ly0 + 14, lx0 + 100, ly0 + 40), fill=135)

    # Authentic lived-in dispenser lower-door weathering:
    # 1) Road-splash & shoe-kick grit along lower 76 px
    # 2) Rubber fuel-hose rub scuffs & subtle dried petrol drip streaks under the right-hand nozzle boot
    scuff_y0 = p_in[3] - 76
    for yy in range(scuff_y0, p_in[3]):
        t = (yy - scuff_y0) / 76.0
        band = 0.84 + 0.16 * math.sin(yy * 0.43) + 0.08 * math.cos(yy * 1.11)
        for xx in range(p_in[0], p_in[2]):
            lat = 0.76 + 0.14 * math.sin(xx * 0.017 + 0.4) + 0.07 * math.cos(xx * 0.043 - yy * 0.05) + 0.03 * math.sin(xx * 0.11 + yy * 0.19)
            dirt = min(0.56, (t ** 1.75) * 0.50 * band * lat)
            if dirt > 0.012:
                cr, cg, cb, _ = alb.getpixel((xx, yy))
                nr = int(round(cr * (1.0 - dirt) + 42 * dirt))
                ng = int(round(cg * (1.0 - dirt) + 39 * dirt))
                nb = int(round(cb * (1.0 - dirt) + 35 * dirt))
                alb.putpixel((xx, yy), (nr, ng, nb, 255))
                r_im.putpixel((xx, yy), min(232, int(round(54 + dirt * 310))))
                ao_im.putpixel((xx, yy), max(145, int(round(248 - dirt * 155))))

    # Subtle black rubber hose-chafe rub zone & dried fuel drip streaks along right-side nozzle drop
    for yy in range(p_in[1] + 6, p_in[3] - 8):
        ty = (yy - p_in[1]) / max(1.0, p_in[3] - p_in[1])
        for xx in range(p_in[2] - 82, p_in[2] - 4):
            tx = (xx - (p_in[2] - 82)) / 78.0
            # Soft vertical fuel-drip tracks + curved hose-bump scuff near mid-lower right
            drip_s = max(0.0, math.sin(xx * 0.42 + 0.6) * math.sin(xx * 0.19 + 1.2)) * (1.0 - 0.55 * ty)
            hose_rub = math.exp(-((tx - 0.72) / 0.28) ** 2 - ((ty - 0.52) / 0.34) ** 2) * (0.65 + 0.35 * math.sin(yy * 0.29 + xx * 0.17))
            w_drip = min(0.42, drip_s * 0.34 * max(0.0, tx - 0.25))
            w_rub = min(0.46, hose_rub * 0.44)
            w_tot = max(w_drip, w_rub)
            if w_tot > 0.025:
                cr, cg, cb, _ = alb.getpixel((xx, yy))
                tcol = 22 if w_rub >= w_drip else 32
                alb.putpixel((xx, yy), (
                    int(round(cr * (1.0 - w_tot) + tcol * w_tot)),
                    int(round(cg * (1.0 - w_tot) + tcol * w_tot)),
                    int(round(cb * (1.0 - w_tot) + (tcol - 2) * w_tot)),
                    255,
                ))
                if w_rub > w_drip:
                    r_im.putpixel((xx, yy), min(215, int(round(58 + w_rub * 280))))
                else:
                    r_im.putpixel((xx, yy), max(28, int(round(52 - w_drip * 40))))
                ao_im.putpixel((xx, yy), max(155, int(round(245 - w_tot * 110))))

    specs.append(save_sheet(
        "pump-valance", "gas-uv-pump-valance", alb, h_im, ao_im, r_im, m_im,
        n_str=2.0, normal_strength=0.65, backlit=False,
    ))

    return specs


def main() -> None:
    ap = argparse.ArgumentParser(description="Generate deterministic 512x512 fuel dispenser UV0 PBR textures.")
    ap.add_argument("--out", required=True, help="Output directory for PNG textures")
    ap.add_argument("--json", action="store_true", help="Print JSON array of textures[] manifest entries to stdout")
    args = ap.parse_args()
    specs = _build_all_textures(Path(args.out).resolve())
    if args.json:
        print(json.dumps(specs, indent=2))
    else:
        for s in specs:
            print(f"[tex_dispenser] {s['material']}: {s['albedo']['url']} ({s['albedo']['bytes']} B, sha256 {s['albedo']['sha256'][:12]}...)")


if __name__ == "__main__":
    main()
