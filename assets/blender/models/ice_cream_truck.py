"""An ice cream truck for Alamo Square -> public/models/props/ice-cream-truck.glb.

Run in headless Blender (the baked shadow needs its mathutils; numpy draws everything else):
    blender -b --factory-startup -noaudio --python-exit-code 1 --python assets/blender/models/ice_cream_truck.py

The classic American ice cream step van (park-polish, 2026-11-30, from photographs of trucks in
California, Louisiana, Massachusetts and Ontario on Wikimedia Commons, for comparison only): a
square white body on a short-nosed chassis, a split flat windshield, a lit "ICE CREAM" box sign
over the cab, the serving window on the curb side with its stainless frame, sill, a little awning
and the menu of pictures and prices all round it, big cone and ice pop pictures on the street side,
"WATCH FOR CHILDREN" across the back, a pastel stripe low down, chrome bumpers and grille, round
headlamps, dual rear wheels, the freezer's condenser on the roof.

Every picture and letter is drawn here (a 5 x 7 pixel alphabet, scaled up, with an outline); no
photograph pixels are used. No brand: the truck says what it sells.

Frame: glTF metres, origin on the ground under the middle, front toward -z, the serving window
on +x (the curb side when it drives forward on the right). Placement: waterfront/ice-cream-truck/.
"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "lib"))
import ggp_kit as K  # noqa: E402

kit = K.Kit()
kit.subdiv = 0.45
rng = np.random.default_rng(1957)

# ------------------------------------------------------------------ dimensions (metres)
W = 2.3            # body width
ZF, ZB = -1.95, 3.05  # body box front (behind the cab) and back
Y0, Y1 = 0.62, 2.78  # body skirt and roof
CAB_F = -2.52      # foot of the windshield
NOSE = -3.06       # front of the grille
HOOD = 1.18        # hood top
CAB_TOP = 2.56
WR = 0.41          # wheel radius
AXLE_F, AXLE_R = -2.2, 1.95
WIN = (0.25, 1.85, 1.32, 2.16)  # serving window: z0, z1, y0, y1 (curb side)

# ------------------------------------------------------------------ the drawn decal atlas
FONT = {
    "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    "B": ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    "C": ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    "D": ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "F": ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    "G": ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
    "H": ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    "I": ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
    "K": ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    "U": ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    "V": ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    "W": ["10001", "10001", "10001", "10101", "10101", "10101", "01010"],
    "Y": ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    "$": ["00100", "01111", "10100", "01110", "00101", "11110", "00100"],
    "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
    "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
    "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
    "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
    ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
    " ": ["00000"] * 7,
}
WHITE = np.array([246, 246, 241], float)
INK = np.array([40, 30, 46], float)


def blank(h, w, color=WHITE):
    img = np.zeros((h, w, 3))
    img[:] = color
    return img


def text_mask(s, px, gap=1):
    """A boolean image of the string in the 5 x 7 alphabet, `px` pixels a dot, rounded dots."""
    cols = len(s) * (5 + gap) - gap
    m = np.zeros((7 * px, cols * px), bool)
    yy, xx = np.mgrid[0:px, 0:px]
    dot = (np.hypot(xx - (px - 1) / 2, yy - (px - 1) / 2) <= px * 0.62)
    for k, ch in enumerate(s):
        g = FONT[ch]
        for r in range(7):
            for c in range(5):
                if g[r][c] == "1":
                    y, x = r * px, (k * (5 + gap) + c) * px
                    m[y:y + px, x:x + px] |= dot
                    # bridge to the right and below so strokes are solid
                    if c < 4 and g[r][c + 1] == "1":
                        m[y + px // 5:y + px - px // 5, x + px // 2:x + px + px // 2] = True
                    if r < 6 and g[r + 1][c] == "1":
                        m[y + px // 2:y + px + px // 2, x + px // 5:x + px - px // 5] = True
    return m


def dilate(m, r):
    out = m.copy()
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if dx * dx + dy * dy <= r * r:
                out |= np.roll(np.roll(m, dy, 0), dx, 1)
    return out


def stamp(img, mask, x, y, color, outline=None, ow=0, shadow=None):
    """Put `mask` with its top-left at (x, y); optional outline and drop shadow."""
    h, w = mask.shape
    pad = ow + 4
    big = np.zeros((h + 2 * pad, w + 2 * pad), bool)
    big[pad:pad + h, pad:pad + w] = mask
    x0, y0 = x - pad, y - pad
    reg = img[max(0, y0):y0 + big.shape[0], max(0, x0):x0 + big.shape[1]]
    b = big[max(0, -y0):max(0, -y0) + reg.shape[0], max(0, -x0):max(0, -x0) + reg.shape[1]]
    if shadow is not None:
        sh = np.roll(np.roll(dilate(big, ow) if ow else big, 3, 0), 3, 1)
        sh = sh[max(0, -y0):max(0, -y0) + reg.shape[0], max(0, -x0):max(0, -x0) + reg.shape[1]]
        reg[sh] = reg[sh] * 0.55 + np.array(shadow, float) * 0.45
    if outline is not None and ow:
        o = dilate(big, ow)[max(0, -y0):max(0, -y0) + reg.shape[0], max(0, -x0):max(0, -x0) + reg.shape[1]]
        reg[o] = outline
    reg[b] = color


def text(img, s, cx, cy, px, color, outline=None, ow=0, shadow=None):
    m = text_mask(s, px)
    stamp(img, m, int(cx - m.shape[1] / 2), int(cy - m.shape[0] / 2), color, outline, ow, shadow)


def disc(img, cx, cy, r, color, soft=1.5):
    h, w = img.shape[:2]
    y0, y1, x0, x1 = max(0, int(cy - r - 3)), min(h, int(cy + r + 3)), max(0, int(cx - r - 3)), min(w, int(cx + r + 3))
    yy, xx = np.mgrid[y0:y1, x0:x1]
    a = np.clip((r - np.hypot(xx - cx, yy - cy)) / soft + 0.5, 0, 1)[..., None]
    img[y0:y1, x0:x1] = img[y0:y1, x0:x1] * (1 - a) + np.array(color, float) * a


def rrect(img, x0, y0, x1, y1, r, color, soft=1.2):
    h, w = img.shape[:2]
    X0, X1, Y0_, Y1_ = max(0, int(x0) - 2), min(w, int(x1) + 2), max(0, int(y0) - 2), min(h, int(y1) + 2)
    yy, xx = np.mgrid[Y0_:Y1_, X0:X1]
    qx = np.maximum(np.maximum(x0 + r - xx, xx - (x1 - r)), 0)
    qy = np.maximum(np.maximum(y0 + r - yy, yy - (y1 - r)), 0)
    inside_box = (xx >= x0) & (xx <= x1) & (yy >= y0) & (yy <= y1)
    d = np.where(inside_box, r - np.hypot(qx, qy), -1)
    a = np.clip(d / soft + 0.5, 0, 1)[..., None]
    img[Y0_:Y1_, X0:X1] = img[Y0_:Y1_, X0:X1] * (1 - a) + np.array(color, float) * a


def tri(img, pts, color):
    (ax, ay), (bx, by), (cx, cy) = pts
    h, w = img.shape[:2]
    x0, x1 = max(0, int(min(ax, bx, cx))), min(w, int(max(ax, bx, cx)) + 1)
    y0, y1 = max(0, int(min(ay, by, cy))), min(h, int(max(ay, by, cy)) + 1)
    yy, xx = np.mgrid[y0:y1, x0:x1] + 0.5
    e = lambda px, py, qx, qy: (qx - px) * (yy - py) - (qy - py) * (xx - px)
    s1, s2, s3 = e(ax, ay, bx, by), e(bx, by, cx, cy), e(cx, cy, ax, ay)
    m = ((s1 >= 0) & (s2 >= 0) & (s3 >= 0)) | ((s1 <= 0) & (s2 <= 0) & (s3 <= 0))
    img[y0:y1, x0:x1][m] = color
    return m


def cone(img, cx, cy, s, scoops):
    """A waffle cone (point down) with stacked scoops; (cx, cy) the rim centre, s the rim width in px."""
    h = s * 1.55
    m = tri(img, [(cx - s / 2, cy), (cx + s / 2, cy), (cx, cy + h)], (214, 160, 88))
    # waffle hatch
    y0, x0 = int(cy), int(cx - s / 2)
    yy, xx = np.mgrid[y0:y0 + m.shape[0], x0:x0 + m.shape[1]]
    hatch = ((np.abs(((xx + yy) % (s * 0.22)) - s * 0.11) < s * 0.018) | (np.abs(((xx - yy) % (s * 0.22)) - s * 0.11) < s * 0.018)) & m
    img[y0:y0 + m.shape[0], x0:x0 + m.shape[1]][hatch] = (168, 112, 52)
    rrect(img, cx - s * 0.56, cy - s * 0.06, cx + s * 0.56, cy + s * 0.1, s * 0.05, (196, 140, 70))
    for k, col in enumerate(scoops):
        r = s * (0.5 - 0.06 * k)
        yc = cy - s * 0.22 - k * s * 0.62
        disc(img, cx, yc, r, col)
        disc(img, cx - r * 0.35, yc - r * 0.35, r * 0.25, np.minimum(255, np.array(col, float) * 1.18))  # shine
        for j in range(5):  # the drip edge
            disc(img, cx - r + j * r / 2, yc + r * 0.62, r * 0.28, col)
    disc(img, cx + s * 0.05, cy - s * 0.22 - (len(scoops) - 1) * s * 0.62 - s * 0.52, s * 0.12, (200, 30, 50))  # cherry


def popsicle(img, cx, cy, w, color, bite=False, dip=None, bands=None):
    h = w * 2.1
    rrect(img, cx - w * 0.09, cy + h * 0.42, cx + w * 0.09, cy + h * 0.78, w * 0.06, (222, 190, 130))
    if bands:
        n = len(bands)
        for i, c in enumerate(bands):
            rrect(img, cx - w / 2, cy - h / 2 + i * h / n, cx + w / 2, cy - h / 2 + (i + 1) * h / n + 1, w * (0.45 if i == 0 else 0.04), c)
    else:
        rrect(img, cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, w * 0.45, color)
    if dip is not None:
        rrect(img, cx - w / 2, cy - h / 2, cx + w / 2, cy - h / 2 + h * 0.4, w * 0.45, dip)
    disc(img, cx - w * 0.22, cy - h * 0.25, w * 0.1, np.minimum(255, np.array(color, float) * 1.25))
    if bite:
        disc(img, cx + w * 0.5, cy - h * 0.38, w * 0.26, WHITE)


def sandwich(img, cx, cy, w):
    rrect(img, cx - w / 2, cy - w * 0.3, cx + w / 2, cy + w * 0.3, w * 0.08, (70, 42, 30))
    rrect(img, cx - w / 2 + 3, cy - w * 0.1, cx + w / 2 - 3, cy + w * 0.1, 2, (250, 246, 232))
    for k in range(5):
        for j in (-1, 1):
            disc(img, cx - w * 0.38 + k * w * 0.19, cy + j * w * 0.2, w * 0.025, (40, 22, 16))


def menu_panel(img, x0, y0, cols, rows, cell, items):
    """Pictures in cells with yellow price tags: the menu of the truck."""
    rrect(img, x0 - 10, y0 - 10, x0 + cols * cell + 10, y0 + rows * cell + 10, 14, (34, 120, 186))
    for r in range(rows):
        for c in range(cols):
            x, y = x0 + c * cell, y0 + r * cell
            rrect(img, x + 5, y + 5, x + cell - 5, y + cell - 5, 10, (250, 250, 246))
            kind, *a = items[(r * cols + c) % len(items)]
            cx, cy = x + cell / 2, y + cell * 0.44
            if kind == "pop":
                popsicle(img, cx, cy - cell * 0.04, cell * 0.24, *a)
            elif kind == "cone":
                cone(img, cx, cy + cell * 0.02, cell * 0.28, a[0])
            elif kind == "sand":
                sandwich(img, cx, cy, cell * 0.55)
            price = a[-1] if kind == "sand" else ("$4" if (r + c) % 2 else "$5")
            rrect(img, x + cell * 0.25, y + cell * 0.76, x + cell * 0.75, y + cell * 0.95, 6, (250, 214, 40))
            text(img, price if isinstance(price, str) else "$3", x + cell / 2, y + cell * 0.855, max(2, int(cell / 40)), (200, 30, 40))


PINK, BLUE, RED, CHOC, VAN, MINT = (240, 120, 170), (60, 150, 220), (220, 40, 50), (110, 66, 40), (248, 236, 210), (150, 222, 190)
MENU = [("pop", RED, False, None, [RED, (250, 250, 250), BLUE]), ("cone", [VAN, PINK]), ("pop", (250, 140, 40), True, None, None),
        ("sand", "$3"), ("pop", (250, 250, 250), False, CHOC, None), ("cone", [CHOC]), ("pop", (120, 200, 80), False, None, None),
        ("cone", [MINT, PINK, VAN]), ("pop", (250, 220, 60), True, None, None)]

PXM = 409.6  # atlas pixels a metre
A = 2048
atlas = blank(A, A)
SH = int((Y1 - Y0) * PXM)  # 885: the height of a side


def side_curb(img):
    """Curb side (+x): the front is on the right of the image. u = (ZB - z) * PXM, v = (Y1 - y) * PXM."""
    v = lambda y: int((Y1 - y) * PXM)
    u = lambda z: int((ZB - z) * PXM)
    # pastel stripe low down with a pink pinstripe, the panel line above the skirt
    img[v(0.92):v(Y0), :] = (120, 196, 226)
    img[v(0.98):v(0.92), :] = (236, 96, 150)
    # big lettering along the top
    text(img, "ICE CREAM", u(0.6), v(2.5), 23, (230, 36, 72), (24, 44, 110), 8, shadow=INK)
    # the window (dark glass with the lit freezer and a hanging menu card inside)
    z0, z1, y0, y1 = WIN
    rrect(img, u(z1) - 18, v(y1) - 18, u(z0) + 18, v(y0) + 18, 10, (196, 200, 204))
    rrect(img, u(z1), v(y1), u(z0), v(y0), 4, (40, 54, 62))
    img[v(y0) - 70:v(y0), u(z1):u(z0)] = (150, 170, 180)  # freezer lids
    for k in range(5):
        x = u(z1) + 12 + k * (u(z0) - u(z1) - 24) // 5
        img[v(y0) - 66:v(y0) - 6, x:x + 6] = (90, 104, 112)
    rrect(img, u(z1) + 30, v(y1) + 30, u(z1) + 190, v(y1) + 150, 6, (250, 214, 40))
    text(img, "CONES", u(z1) + 110, v(y1) + 90, 5, (200, 30, 40))
    img[v(y1):v(y0), (u(z1) + u(z0)) // 2 - 4:(u(z1) + u(z0)) // 2 + 4] = (196, 200, 204)  # the sliding sash
    # menus either side of the window, a third under it
    cell = 150
    menu_panel(img, u(z1) - 3 * cell - 40, v(2.2), 3, 3, cell, MENU)
    menu_panel(img, u(z0) + 40, v(2.2), 2, 3, cell, MENU[4:] + MENU[:4])
    menu_panel(img, u(z1) + 40, v(y0) + 40, 4, 1, (u(z0) - u(z1) - 80) // 4, MENU[2:])
    # the rear quarter: a big cone; the front quarter: soft serve
    cone(img, u(2.55), v(1.85), 150, [VAN, PINK])
    text(img, "SOFT SERVE", u(-1.15), v(1.12), 6, (34, 120, 186))
    # door seam and the rear corner pillar lines
    img[:, u(-1.42):u(-1.42) + 4] = img[:, u(-1.42):u(-1.42) + 4] * 0.7


def side_street(img):
    """Street side (-x): the front is on the left. u = (z - ZF) * PXM."""
    v = lambda y: int((Y1 - y) * PXM)
    u = lambda z: int((z - ZF) * PXM)
    img[v(0.92):v(Y0), :] = (120, 196, 226)
    img[v(0.98):v(0.92), :] = (236, 96, 150)
    text(img, "ICE CREAM", u(0.55), v(2.48), 26, (230, 36, 72), (24, 44, 110), 9, shadow=INK)
    text(img, "SUNDAES . SHAKES . CONES", u(0.55), v(2.08), 8, (34, 120, 186))
    cone(img, u(-1.1), v(1.75), 170, [CHOC, VAN, PINK])
    popsicle(img, u(0.15), v(1.48), 110, RED, bands=[RED, (250, 250, 250), BLUE])
    popsicle(img, u(1.0), v(1.48), 110, (250, 140, 40), True)
    sandwich(img, u(1.85), v(1.42), 210)
    cone(img, u(2.6), v(1.6), 140, [MINT, PINK])
    img[:, u(-1.42):u(-1.42) + 4] = img[:, u(-1.42):u(-1.42) + 4] * 0.7


def rear(img, x0, y0, w, h):
    sub = img[y0:y0 + h, x0:x0 + w]
    sub[:] = WHITE
    sub[int(h * 0.82):, :] = (120, 196, 226)
    text(sub, "WATCH FOR", w // 2, int(h * 0.18), 9, (20, 20, 24))
    text(sub, "CHILDREN", w // 2, int(h * 0.34), 11, (226, 40, 70), (20, 20, 24), 3)
    cone(sub, int(w * 0.25), int(h * 0.55), 70, [PINK])
    cone(sub, int(w * 0.75), int(h * 0.55), 70, [CHOC])


def sign(img, x0, y0, w, h):
    sub = img[y0:y0 + h, x0:x0 + w]
    sub[:] = (226, 40, 70)
    sub[: h // 9, :] = (250, 250, 246)
    sub[-h // 9:, :] = (250, 250, 246)
    text(sub, "ICE CREAM", w // 2, h // 2, max(4, h // 11), (255, 255, 255), (120, 10, 30), 3)


curb = atlas[0:SH, :]
side_curb(curb)
street = atlas[1024:1024 + SH, :]
side_street(street)
REAR_BOX = (0, 900, 1024, 120)   # x, y, w, h in the atlas
SIGN_BOX = (1024, 900, 1024, 120)
rear(atlas, *REAR_BOX)
sign(atlas, *SIGN_BOX)
CAB_BOX = (0, 1930, 1024, 118)    # the cab doors: plain white with the stripe
atlas[1930:2048, 0:1024] = WHITE
atlas[1930 + 90:2048, 0:1024] = (120, 196, 226)
atlas[1930 + 80:1930 + 90, 0:1024] = (236, 96, 150)

# a little road grime low down and on the corners (the truck works for a living)
yy, xx = np.mgrid[0:A, 0:A]
grime = K.noise(A, 7, beta=2.2, low=6) if hasattr(K, "noise") else np.zeros((A, A))
atlas = atlas * (1 - 0.035 * np.clip(grime, -1, 1)[..., None])
atlas = np.clip(atlas, 0, 255).astype(np.uint8)
T_DECAL = kit.texture(atlas, "ice cream truck decals", q=4)
DECAL = kit.material("ice_cream_truck_body", base=T_DECAL, rough=0.42, metal=0.0)
SIGN_LIT = kit.material("light_destination_sign", base=T_DECAL, rough=0.5, emissive=(0.9, 0.85, 0.8), emissive_tex=T_DECAL)
PAINT = kit.material("ice_cream_truck_paint", color=(244, 244, 238), rough=0.4)
STRIPE = kit.material("ice_cream_truck_stripe", color=(120, 196, 226), rough=0.45)
CHROME = kit.material("ice_cream_truck_chrome", color=(220, 222, 226), rough=0.18, metal=1.0)
STEEL = kit.material("ice_cream_truck_stainless", color=(186, 190, 194), rough=0.35, metal=0.9)
BLACK = kit.material("ice_cream_truck_rubber", color=(26, 26, 28), rough=0.85)
DARK = kit.material("ice_cream_truck_chassis", color=(44, 44, 46), rough=0.7, metal=0.3)
GLASS = kit.material("ice_cream_truck_glass", color=(36, 48, 56), rough=0.08, metal=0.6)
LAMP = kit.material("light_headlight", color=(240, 240, 232), rough=0.1, emissive=(1.0, 0.96, 0.86))
TAIL = kit.material("light_taillight", color=(170, 20, 24), rough=0.2, emissive=(1.0, 0.1, 0.08))
AMBER = kit.material("light_status", color=(240, 150, 30), rough=0.2, emissive=(1.0, 0.55, 0.1))
AWN_W = 512
awn = np.zeros((64, AWN_W, 3))
awn[:] = (250, 250, 246)
for k in range(0, AWN_W, 64):
    awn[:, k:k + 32] = (236, 96, 150)
AWNING = kit.material("ice_cream_truck_awning", base=kit.texture(awn.astype(np.uint8), "awning stripes"), rough=0.8, double=True)

# ------------------------------------------------------------------ body
UVS = lambda x, y: (x / A, y / A)


def side_quad(sx, z0, z1, y0, y1, mat=None):
    """One curb-side (sx=+1) or street-side (sx=-1) panel of the body, mapped into its atlas region."""
    x = sx * W / 2
    if sx > 0:
        uv = lambda z, y: UVS((ZB - z) * PXM, (Y1 - y) * PXM)
    else:
        uv = lambda z, y: UVS((z - ZF) * PXM, 1024 + (Y1 - y) * PXM)
    pts = [(x, y0, z0), (x, y0, z1), (x, y1, z1), (x, y1, z0)]
    kit.poly(pts, mat or DECAL, uv=[uv(p[2], p[1]) for p in pts], face=(sx, 0, 0))


ARCH = 0.52  # wheel arch half width
for sx in (-1, 1):
    # the side in panels around the two wheel arches (the arch tops at Y0 + 0.36)
    zs = [ZF, AXLE_F - ARCH, AXLE_F + ARCH, AXLE_R - ARCH - 0.25, AXLE_R + ARCH + 0.25, ZB]
    zs = [z for z in zs if ZF <= z <= ZB]
    cuts = sorted(set([ZF, AXLE_R - ARCH - 0.25, AXLE_R + ARCH + 0.25, ZB]))
    for a, b in zip(cuts, cuts[1:]):
        if abs((a + b) / 2 - AXLE_R) < ARCH + 0.3:
            side_quad(sx, a, b, Y0 + 0.4, Y1)
            # the arch: a rounded cut drawn as a fan of panels above the dual wheels
            n = 10
            for k in range(n):
                t0, t1 = math.pi * k / n, math.pi * (k + 1) / n
                r = ARCH + 0.25
                za, zb = AXLE_R - r * math.cos(t0), AXLE_R - r * math.cos(t1)
                ya, yb = Y0 + 0.4 * math.sin(t0) * 0 + max(Y0, Y0 + 0.4 - 0.4 * (1 - math.sin(t0))), max(Y0, Y0 + 0.4 - 0.4 * (1 - math.sin(t1)))
                side_quad(sx, min(za, zb), max(za, zb), min(ya, yb), Y0 + 0.4)
        else:
            side_quad(sx, a, b, Y0, Y1)
# roof with rounded long edges, the front and back faces
ROUND = 0.12
for k in range(4):
    a0, a1 = (math.pi / 2) * k / 4, (math.pi / 2) * (k + 1) / 4
    for sx in (-1, 1):
        p = lambda a: (sx * (W / 2 - ROUND + ROUND * math.sin(a)), Y1 - ROUND + ROUND * math.cos(a))
        (xa, ya), (xb, yb) = p(a0), p(a1)
        kit.quad((xa, ya, ZF), (xb, yb, ZF), (xb, yb, ZB), (xa, ya, ZB), PAINT, face=(sx * math.sin(a0 + 0.3), math.cos(a0 + 0.3), 0))
kit.quad((-W / 2 + ROUND, Y1, ZF), (W / 2 - ROUND, Y1, ZF), (W / 2 - ROUND, Y1, ZB), (-W / 2 + ROUND, Y1, ZB), PAINT, face=(0, 1, 0))
# side panels stop ROUND under the roof edge: fill the strip
for sx in (-1, 1):
    side_quad(sx, ZF, ZB, Y1 - ROUND, Y1 - 0.001)
# back: rear doors with the "WATCH FOR CHILDREN" panel
rx, ry, rw, rh = REAR_BOX
kit.poly([(W / 2, Y0, ZB), (-W / 2, Y0, ZB), (-W / 2, Y1 - 0.62, ZB), (W / 2, Y1 - 0.62, ZB)], PAINT, face=(0, 0, 1))
kit.poly([(W / 2, Y1 - 0.62, ZB), (-W / 2, Y1 - 0.62, ZB), (-W / 2, Y1, ZB), (W / 2, Y1, ZB)], DECAL,
         uv=[UVS(rx, ry + rh), UVS(rx + rw, ry + rh), UVS(rx + rw, ry), UVS(rx, ry)], face=(0, 0, 1))
for x in (-0.004, 0.004):
    kit.box(x - 0.006, Y0 + 0.05, ZB, x + 0.006, Y1 - 0.66, ZB + 0.01, DARK)  # the door seam
for sx in (-1, 1):
    kit.box(sx * 0.5 - 0.22, 1.35, ZB, sx * 0.5 + 0.22, 1.95, ZB + 0.012, GLASS)  # rear door windows
    kit.box(sx * 0.95 - 0.08, 0.78, ZB, sx * 0.95 + 0.08, 1.12, ZB + 0.04, TAIL)
    kit.box(sx * 0.95 - 0.07, 1.14, ZB, sx * 0.95 + 0.07, 1.26, ZB + 0.04, AMBER)
kit.box(-0.08, 1.1, ZB + 0.01, 0.08, 1.16, ZB + 0.05, CHROME)  # handle
kit.poly([(-W / 2, Y0, ZF), (W / 2, Y0, ZF), (W / 2, Y1, ZF), (-W / 2, Y1, ZF)], PAINT, face=(0, 0, -1))
kit.flat([(-W / 2, ZF), (W / 2, ZF), (W / 2, ZB), (-W / 2, ZB)], Y0, DARK, down=True)

# ------------------------------------------------------------------ cab and nose
CW = 2.12
cx0, cy0, cw, ch = CAB_BOX
cab_uv = lambda u, y: UVS(cx0 + u * cw, cy0 + (CAB_TOP - y) / (CAB_TOP - Y0) * ch)
for sx in (-1, 1):
    x = sx * CW / 2
    # cab side: below the window, the pillar strips round it, the door window glass
    for (z0, z1, y0, y1) in ((CAB_F, ZF, Y0, 1.42), (CAB_F + 0.18, ZF, 2.36, CAB_TOP), (ZF - 0.12, ZF, 1.42, 2.36)):
        pts = [(x, y0, z0), (x, y0, z1), (x, y1, z1), (x, y1, z0)]
        kit.poly(pts, DECAL, uv=[cab_uv((p[2] - CAB_F) / (ZF - CAB_F), p[1]) for p in pts], face=(sx, 0, 0))
    # the A pillar follows the windshield slope
    kit.poly([(x, 1.42, CAB_F), (x, 1.42, CAB_F + 0.16), (x, CAB_TOP, CAB_F + 0.36), (x, CAB_TOP, CAB_F + 0.18)], PAINT, face=(sx, 0, 0))
    kit.poly([(x, 1.42, CAB_F + 0.16), (x, 1.42, ZF - 0.12), (x, 2.36, ZF - 0.12), (x, 2.36, CAB_F + 0.33)], GLASS, face=(sx, 0, 0))
    kit.box(x - 0.01, 1.42, CAB_F + 0.16, x + 0.01 if sx > 0 else x + 0.01, 1.46, ZF - 0.12, CHROME)
    # mirror on an arm
    mx = sx * (CW / 2 + 0.26)
    kit.tube((sx * CW / 2, 2.0, CAB_F + 0.25), (mx, 2.05, CAB_F + 0.2), 0.012, 0.012, 5, CHROME)
    kit.box(mx - 0.06, 1.78, CAB_F + 0.16, mx + 0.06, 2.12, CAB_F + 0.24, DARK)
    kit.box(mx - 0.055, 1.79, CAB_F + 0.155, mx + 0.055, 2.11, CAB_F + 0.165, GLASS)
    # step and door handle
    kit.box(sx * CW / 2 - 0.02, 0.48, ZF - 0.55, sx * CW / 2 + sx * 0.12, 0.52, ZF - 0.08, STEEL)
    kit.box(sx * CW / 2 - 0.01, 1.36, ZF - 0.3, sx * CW / 2 + sx * 0.025, 1.39, ZF - 0.16, CHROME)
# windshield: two flat panes either side of a centre post, leaning back
for sx in (-1, 1):
    kit.poly([(sx * 0.02, 1.42, CAB_F), (sx * (CW / 2 - 0.06), 1.42, CAB_F), (sx * (CW / 2 - 0.06), 2.42, CAB_F + 0.3), (sx * 0.02, 2.42, CAB_F + 0.3)], GLASS, face=(0, 0.3, -1))
kit.poly([(-0.02, 1.42, CAB_F - 0.003), (0.02, 1.42, CAB_F - 0.003), (0.02, 2.42, CAB_F + 0.297), (-0.02, 2.42, CAB_F + 0.297)], PAINT, face=(0, 0.3, -1))
kit.poly([(-CW / 2, 2.42, CAB_F + 0.3), (CW / 2, 2.42, CAB_F + 0.3), (CW / 2, CAB_TOP, CAB_F + 0.36), (-CW / 2, CAB_TOP, CAB_F + 0.36)], PAINT, face=(0, 0.3, -1))
kit.poly([(-CW / 2, 1.36, CAB_F - 0.02), (CW / 2, 1.36, CAB_F - 0.02), (CW / 2, 1.42, CAB_F), (-CW / 2, 1.42, CAB_F)], PAINT, face=(0, 0.3, -1))
kit.flat([(-CW / 2, CAB_F + 0.36), (CW / 2, CAB_F + 0.36), (CW / 2, ZF), (-CW / 2, ZF)], CAB_TOP, PAINT)
for sx in (-1, 1):
    kit.tube((sx * 0.45, 2.44, CAB_F + 0.29), (sx * 0.05, 1.5, CAB_F + 0.02), 0.008, 0.008, 4, DARK)  # wipers
# the nose: hood, fenders, grille, lamps, bumper
NW = 1.9
kit.box(-NW / 2, 0.62, NOSE + 0.06, NW / 2, HOOD, CAB_F, PAINT)
kit.poly([(-NW / 2, HOOD, NOSE + 0.06), (NW / 2, HOOD, NOSE + 0.06), (NW / 2, 1.36, CAB_F - 0.02), (-NW / 2, 1.36, CAB_F - 0.02)], PAINT, face=(0, 1, -0.3))
for sx in (-1, 1):
    kit.poly([(sx * NW / 2, HOOD, NOSE + 0.06), (sx * NW / 2, HOOD, CAB_F), (sx * NW / 2, 1.36, CAB_F)], PAINT, face=(sx, 0, 0))
    # fenders over the front wheels
    kit.box(sx * NW / 2 - (0.0 if sx > 0 else 0.14), 0.62, AXLE_F - 0.55, sx * NW / 2 + (0.14 if sx > 0 else 0.0), 0.98, AXLE_F + 0.45, PAINT)
kit.box(-0.62, 0.66, NOSE, 0.62, 1.08, NOSE + 0.07, CHROME)  # grille surround
for k in range(7):
    y = 0.7 + k * 0.055
    kit.box(-0.56, y, NOSE - 0.012, 0.56, y + 0.022, NOSE + 0.01, DARK if k % 2 else CHROME)
for sx in (-1, 1):
    kit.cylinder(sx * 0.78, NOSE + 0.04, 0.115, 0.0, 1.0, 16, CHROME) if False else None
    with kit.xf(K.translate(sx * 0.78, 0.88, NOSE + 0.02)):
        G = np.zeros((17, 3, 3))
        a = np.linspace(0, 2 * math.pi, 17)
        for j, (r, dz) in enumerate(((0.12, 0.05), (0.12, -0.005), (0.0, -0.03))):
            G[:, j] = np.stack([r * np.cos(a), r * np.sin(a), np.full_like(a, dz)], 1)
        kit.grid(G, CHROME, flip=True)
        G2 = G.copy()
        G2[:, :, :2] *= 0.82
        G2[:, :, 2] -= 0.012
        kit.grid(G2, LAMP, flip=True)
    kit.box(sx * 0.78 - 0.08, 0.68, NOSE - 0.01, sx * 0.78 + 0.08, 0.74, NOSE + 0.02, AMBER)
kit.box(-1.1, 0.42, NOSE - 0.16, 1.1, 0.6, NOSE - 0.02, CHROME)  # front bumper
kit.box(-1.15, 0.38, ZB + 0.02, 1.15, 0.56, ZB + 0.2, CHROME)    # rear step bumper
kit.box(-0.18, 0.44, NOSE - 0.18, 0.18, 0.56, NOSE - 0.15, kit.material("ice_cream_truck_plate", color=(236, 232, 214), rough=0.6))
kit.box(-0.18, 0.62, ZB + 0.0, 0.18, 0.74, ZB + 0.02, kit.material("ice_cream_truck_plate_rear", color=(236, 232, 214), rough=0.6))

# ------------------------------------------------------------------ the box sign over the cab, roof lights, condenser
sx0, sy0, sw, sh_ = SIGN_BOX
kit.box(-0.98, CAB_TOP, CAB_F + 0.5, 0.98, CAB_TOP + 0.04, ZF + 0.05, DARK)
for face_z, fz in ((CAB_F + 0.52, -1), (ZF + 0.04, 1)):
    pts = [(-0.95, CAB_TOP + 0.06, face_z), (0.95, CAB_TOP + 0.06, face_z), (0.95, CAB_TOP + 0.48, face_z), (-0.95, CAB_TOP + 0.48, face_z)]
    if fz > 0:
        uv = [UVS(sx0 + sw, sy0 + sh_), UVS(sx0, sy0 + sh_), UVS(sx0, sy0), UVS(sx0 + sw, sy0)]
    else:
        uv = [UVS(sx0, sy0 + sh_), UVS(sx0 + sw, sy0 + sh_), UVS(sx0 + sw, sy0), UVS(sx0, sy0)]
    kit.poly(pts, SIGN_LIT, uv=uv, face=(0, 0, fz))
for sxx in (-1, 1):
    kit.poly([(sxx * 0.95, CAB_TOP + 0.06, CAB_F + 0.52), (sxx * 0.95, CAB_TOP + 0.06, ZF + 0.04), (sxx * 0.95, CAB_TOP + 0.48, ZF + 0.04), (sxx * 0.95, CAB_TOP + 0.48, CAB_F + 0.52)], PAINT, face=(sxx, 0, 0))
    kit.cylinder(sxx * 0.75, CAB_F + 0.7, 0.07, CAB_TOP + 0.48, CAB_TOP + 0.6, 10, AMBER, cap=AMBER)
kit.flat([(-0.95, CAB_F + 0.52), (0.95, CAB_F + 0.52), (0.95, ZF + 0.04), (-0.95, ZF + 0.04)], CAB_TOP + 0.48, PAINT)
kit.box(-0.55, Y1, 1.6, 0.55, Y1 + 0.36, 2.55, PAINT)  # freezer condenser on the roof
for k in range(8):
    z = 1.68 + k * 0.105
    kit.box(-0.5, Y1 + 0.08, z, 0.5, Y1 + 0.3, z + 0.05, DARK)
kit.cylinder(0.0, 2.08, 0.25, Y1 + 0.36, Y1 + 0.39, 16, DARK, cap=STEEL)
kit.box(-0.3, Y1, -0.6, 0.3, Y1 + 0.12, 0.2, PAINT)  # roof vent
for sxx in (-1, 1):
    for z in (ZF + 0.1, 1.0, ZB - 0.1):
        kit.box(sxx * (W / 2) - 0.02, Y1 - 0.2, z - 0.04, sxx * (W / 2) + 0.02, Y1 - 0.14, z + 0.04, AMBER)  # clearance lamps

# ------------------------------------------------------------------ the serving window (curb side, +x)
z0, z1, y0, y1 = WIN
xw = W / 2
kit.box(xw - 0.005, y0 - 0.06, z0 - 0.06, xw + 0.03, y0, z1 + 0.06, STEEL)       # frame
kit.box(xw - 0.005, y1, z0 - 0.06, xw + 0.03, y1 + 0.06, z1 + 0.06, STEEL)
for z in (z0 - 0.06, z1):
    kit.box(xw - 0.005, y0, z, xw + 0.03, y1, z + 0.06, STEEL)
kit.box(xw - 0.005, y0, (z0 + z1) / 2 - 0.025, xw + 0.02, y1, (z0 + z1) / 2 + 0.025, STEEL)  # sliding sash
kit.box(xw, y0 - 0.05, z0 - 0.1, xw + 0.32, y0 - 0.02, z1 + 0.1, STEEL)           # sill counter
for z in (z0 + 0.1, z1 - 0.1):
    kit.tube((xw, y0 - 0.32, z), (xw + 0.3, y0 - 0.05, z), 0.012, 0.012, 4, STEEL)  # brackets
# striped awning over the window, sloping out, with a scalloped valance
ax0, ax1, ay = xw + 0.02, xw + 0.55, y1 + 0.12
uvA = [(0, 0), (AWN_W / 64 / 8 * 1.0, 0), (1.0, 1.0), (0, 1.0)]
kit.poly([(ax0, ay + 0.12, z0 - 0.15), (ax0, ay + 0.12, z1 + 0.15), (ax1, ay - 0.1, z1 + 0.15), (ax1, ay - 0.1, z0 - 0.15)], AWNING,
         uv=[(0, 0), (1, 0), (1, 1), (0, 1)], face=(0.3, 1, 0))
n = 12
for k in range(n):
    za, zb = z0 - 0.15 + (z1 - z0 + 0.3) * k / n, z0 - 0.15 + (z1 - z0 + 0.3) * (k + 1) / n
    kit.poly([(ax1, ay - 0.1, za), (ax1, ay - 0.1, zb), (ax1, ay - 0.24, (za + zb) / 2)], AWNING, uv=[(k / n, 0.2), ((k + 1) / n, 0.2), ((k + 0.5) / n, 0.8)], face=(1, 0, 0))
for z in (z0 - 0.12, z1 + 0.12):
    kit.tube((xw, ay - 0.35, z), (ax1 - 0.02, ay - 0.1, z), 0.01, 0.01, 4, STEEL)
kit.box(xw + 0.02, ay + 0.06, z0 - 0.18, xw + 0.12, ay + 0.18, z1 + 0.18, STEEL)  # roller box
# a few things on the sill: napkin holder and a tip jar
kit.box(xw + 0.08, y0 - 0.02, z0 + 0.3, xw + 0.16, y0 + 0.1, z0 + 0.42, STEEL)
kit.cylinder(xw + 0.14, z1 - 0.35, 0.05, y0 - 0.02, y0 + 0.12, 10, GLASS)

# ------------------------------------------------------------------ chassis, wheels
kit.box(-0.55, 0.32, NOSE + 0.2, 0.55, 0.62, ZB - 0.1, DARK)   # frame rails
kit.box(-0.85, 0.38, AXLE_R + 0.7, -0.35, 0.6, AXLE_R + 1.0, DARK)  # fuel tank / generator box
kit.box(0.4, 0.36, -0.9, 1.05, 0.6, 0.2, DARK)
kit.tube((-0.7, 0.36, ZB - 0.3), (-0.7, 0.34, ZB + 0.12), 0.035, 0.035, 6, CHROME)  # tailpipe


def wheel(x, z, sx, dual=False):
    tw = 0.24
    for k in (range(2) if dual else range(1)):
        xo = x - sx * k * 0.26
        a = np.linspace(0, 2 * math.pi, 25)
        prof = [(0.0, -tw / 2 + 0.03), (0.24, -tw / 2), (0.36, -tw / 2), (WR - 0.02, -tw / 2 + 0.02), (WR, 0.0), (WR - 0.02, tw / 2 - 0.02), (0.36, tw / 2), (0.24, tw / 2), (0.0, tw / 2 - 0.03)]
        # tyre (black) around the axis along x
        G = np.zeros((25, 5, 3))
        for j, (r, dx) in enumerate(prof[2:7]):
            G[:, j] = np.stack([np.full_like(a, xo + dx * sx), WR + r * np.sin(a), z + r * np.cos(a)], 1)
        kit.grid(G, BLACK, flip=sx < 0)
        if k == 0:
            # outer face: rim (white steel) and the chrome hub
            for (r0, r1, mat, dx) in ((0.36, 0.24, BLACK, tw / 2), (0.24, 0.09, PAINT, tw / 2 - 0.03), (0.09, 0.0, CHROME, tw / 2 + 0.02)):
                G = np.zeros((25, 2, 3))
                for j, r in enumerate((r0, r1)):
                    G[:, j] = np.stack([np.full_like(a, xo + dx * sx), WR + r * np.sin(a), z + r * np.cos(a)], 1)
                kit.grid(G, mat, flip=sx > 0)
            for h in range(6):
                t = h * math.pi / 3
                kit.box(xo + sx * (tw / 2 - 0.02) - 0.01, WR + 0.17 * math.sin(t) - 0.02, z + 0.17 * math.cos(t) - 0.02,
                        xo + sx * (tw / 2 - 0.02) + 0.01, WR + 0.17 * math.sin(t) + 0.02, z + 0.17 * math.cos(t) + 0.02, DARK)


for sx in (-1, 1):
    wheel(sx * (NW / 2 - 0.08), AXLE_F, sx)
    wheel(sx * (W / 2 - 0.14), AXLE_R, sx, dual=True)
    kit.box(sx * (W / 2 - 0.2), 0.12, AXLE_R + 0.62, sx * (W / 2 - 0.19), 0.6, AXLE_R + 0.82, BLACK)  # mud flaps

kit.bake_ao(rays=40, dist=1.6, strength=0.75, floor=0.0, skip=("ice_cream_truck_glass", "light_headlight", "light_taillight", "light_status", "light_destination_sign"), gamma=0.9)
kit.write(os.path.join("props", "ice-cream-truck.glb"), "ice-cream-truck", budget=15_000,
          extras={"fcModel": "ice-cream-truck", "lengthM": round(ZB + 0.2 - (NOSE - 0.16), 2), "front": "-z", "serviceSide": "+x",
                  "note": "Drawn by assets/blender/models/ice_cream_truck.py (park-polish)."})
