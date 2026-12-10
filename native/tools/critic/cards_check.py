#!/usr/bin/env python3
"""Check that every vegetation card frames its subject, from the data on disk (no GPU, no network).

  cards_check.py [--cards FILE] [--data DIR] [--width 1920 --height 1080] [--only a,b] [--out FILE.json]
  cards_check.py manifests DIR [--cards FILE] [--data DIR] [--out FILE.json]   # after a capture

Before a capture, for every card of a cards file (`cards/veg-cards.shots.json`):

- the pose is a latitude and longitude (`geo_eye`, or `geo` for an aerial),
  inside the city's elevation grid, with the eye above the surveyed ground
  (`geo_eye`: `height_m` over it; `geo`: the camera's height above mean sea
  level over the ground under the camera);
- the eye is not inside a surveyed building: the footprints of
  `sf-city.json.gz`, `sf-footprints.json.gz` and
  `sf-footprint-supplement.json` (whichever are on disk), below the
  building's recorded height;
- every subject the card names is in the frame: `_subject_trees` are DataSF
  street-tree ids (`sf-tree-sizes.json.gz`), each sized by the USDA Urban
  Tree Database equations of `sf-tree-allometry.json` as eo-data
  `TreeSizes::species_size` sizes it; `_subject_points` are latitude and
  longitude points with a height above the ground. A subject is in the
  frame when at least one of its points projects inside the 16:9 frame
  (`--width`/`--height`) of the pose's vertical field of view; the share of
  its points inside is reported. A tree whose species `_species` does not
  name is a wrong id;
- the card's class (`_class`, the card table of Docs/VEGETATION-PLAN.md
  section 2.2) holds: its distance band, a street row's eight trees, a
  season's dates, a night's sun, an overcast or wet card's weather.

A subject hidden behind a surveyed building, an unsized tree (vertical
framing not checked) and a card with no approved photograph are warnings,
not failures: the game moves some buildings off the streets, so a surveyed
footprint is not always the drawn one (the capture's own manifest says
whether the drawn eye is inside a drawn building).

After a capture (`manifests DIR`): each card's manifest in DIR (eo-app
`--shots` writes `<name>.json` beside the PNG) must carry none of the notes
that refuse a capture (capture_round.BAD_NOTES), its resolved eye must stand
where the card puts it, above the drawn ground, and the subjects must be in
the frame of the camera eo-app resolved.

Every height here is game y on the surveyed ground (NAVD88 + the eo-data
datum shift); the drawn street surface can stand up to about half a metre
over it (sf-city.json `roadSurfaceLift`), which moves nothing in or out of a
frame at these distances.
"""

import argparse
import gzip
import json
import math
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import common  # noqa: E402

DEFAULT_CARDS = os.path.join(common.TOOLS, "cards", "veg-cards.shots.json")
DEFAULT_DATA = os.path.join(common.REPO, "public", "data", "sf")

# eo-data lib.rs: game y of NAVD88 zero, mean sea level in game y, the sea floor outside the grid.
NAVD88_TO_GAME_Y = -(0.969 + 0.55)
SEA_LEVEL_Y = -0.55
SEA_FLOOR_Y = -0.55 - 2.5
ELEVATION_VERSION = "sf-elevation-3dep-cudem-v2"
# eo-render camera.rs: the near plane (a point nearer than this is not drawn).
NEAR_M = 0.5
# The eye height of the gate's cards and the bench's street walk (eo-app bench.rs EYE_HEIGHT_M).
EYE_HEIGHT_M = 1.7
# The game's sun (eo-look sun.rs `sun_at`): its site and clock.
SUN_LAT_DEG = 37.7749
SUN_LON_DEG = -122.4194
SUN_UTC_OFFSET_H = -7.0
# Civil twilight ends with the sun 6 degrees under the horizon (the US Naval Observatory's definition).
CIVIL_TWILIGHT_DEG = -6.0
# A resolved eye this far from the card's latitude and longitude has moved: eo-app writes the eye as
# 32-bit floats, which hold a coordinate of up to 10 km to about 1 mm.
EYE_MOVED_M = 0.01
# Points along a tree for the frame test: the axis from the ground to the top, and the crown's sides.
TREE_AXIS_POINTS = 9
# The lawn cards' centre ray is marched in steps of this many metres (a hundredth of the 1 m card's
# distance), at most this far.
GROUND_STEP_M = 0.01
GROUND_REACH_M = 50.0
# Buildings are indexed in square cells this wide (metres) for the eye and sight-line tests.
BUILDING_CELL_M = 50.0

WET_WEATHER = ("drizzle", "light-rain", "sun-rain", "rain", "heavy-rain", "storm", "damp")

# The card table of Docs/VEGETATION-PLAN.md section 2.2, one class per row (the two clips are not
# shots and have no class here), and the species cards kept from the first set. `band` is the
# table's distance, in metres, measured as `measure` says:
#   trunk        horizontal distance from the eye to the subject tree's trunk axis;
#   crown        distance from the eye to the surface of the subject tree's crown, a sphere of the
#                allometric crown diameter whose top is the tree's top (INFERRED shape: the
#                allometry gives a diameter and a height, not a form). Where the leaves hang is
#                only known in the drawn game, so outside the band is a warning: a probe fits it;
#   ground       horizontal distance to where the frame's centre ray meets the surveyed ground,
#                marched in GROUND_STEP_M steps (the table's 1 m and 4 m: a value that rounds to it,
#                since the table states whole metres);
#   point        horizontal distance to the first `_subject_points` entry;
#   range        distance from the camera to a `geo` pose's target.
CLASSES = {
    "near_leaf": {"what": "Near leaf, 0.5-1 m", "band": (0.5, 1.0), "measure": "crown", "band_warns": True},
    # the table's "trunk and ground contact": the tree's foot in the frame
    "single_tree": {"what": "Single tree, 15-20 m", "band": (15.0, 20.0), "measure": "trunk", "base": True},
    "street_row": {"what": "Street row along the kerb, at least 8 trees", "min_trees": 8},
    "park_interior": {"what": "Park interior, under canopy"},
    "forest_edge": {"what": "Forest edge"},
    "hill": {"what": "Hill at 0.5-2 km", "band": (500.0, 2000.0), "measure": "point"},
    "lawn_1m": {"what": "Lawn at 1 m", "band": (1.0, 1.0), "measure": "ground"},
    "lawn_4m": {"what": "Lawn at 4 m", "band": (4.0, 4.0), "measure": "ground"},
    "backlight": {"what": "Golden-hour backlight", "sun": "in front"},
    "overcast": {"what": "Overcast", "weather": ("overcast",)},
    "aerial": {"what": "Aerial over canopy, 150-300 m", "band": (150.0, 300.0), "measure": "range"},
    # the table's "flare, ground contact": the tree's foot in the frame
    "trunk": {"what": "Trunk at 2-3 m", "band": (2.0, 3.0), "measure": "trunk", "base": True},
    # astronomical spring of a common year: the March equinox (20 March, day 79) to the June solstice (20-21 June, day 171)
    "blossom": {"what": "Blossom row in spring", "days": (79, 171)},
    "bare_winter": {"what": "Bare deciduous tree in January", "days": (1, 31)},
    "wet": {"what": "Street tree after rain", "weather": WET_WEATHER},
    "night_lamp": {"what": "Crown under a street lamp at night", "sun": "night"},
    "species": {"what": "A species card of the first set (11-28), migrated to latitude and longitude"},
}
STATUSES = ("approved", "candidate photo", "needs photo", "re-approve")


class Problem(Exception):
    pass


# ---------------------------------------------------------------------------
# Data on disk.


def _load(path):
    with (gzip.open(path, "rt", encoding="utf-8") if path.endswith(".gz") else open(path, "r", encoding="utf-8")) as f:
        return json.load(f)


class Frame:
    """The city's plan projection (sf-city.json `meta`; eo-data `PlanFrame`): x east, z south, metres."""

    def __init__(self, center_lat, center_lon, m_per_deg_lat, m_per_deg_lon):
        self.clat, self.clon, self.mlat, self.mlon = center_lat, center_lon, m_per_deg_lat, m_per_deg_lon

    def xz(self, lat, lon):
        return (lon - self.clon) * self.mlon, (self.clat - lat) * self.mlat

    def latlon(self, x, z):
        return self.clat - z / self.mlat, self.clon + x / self.mlon


def plan_frame(data_dir=DEFAULT_DATA):
    """The city's plan frame from the elevation grid's header alone (no samples read)."""
    with gzip.open(os.path.join(data_dir, "sf-elevation.bin.gz"), "rb") as f:
        head = f.read(8)
        if head[:4] != b"EOEL":
            raise Problem(f"{data_dir}/sf-elevation.bin.gz: not an elevation grid")
        meta = json.loads(f.read(struct.unpack_from("<I", head, 4)[0]))
    c, p = meta["center"], meta["projection"]
    return Frame(c["lat"], c["lon"], p["metersPerDegreeLat"], p["metersPerDegreeLon"])


class Elevation:
    """sf-elevation.bin.gz read as eo-data `ElevationGrid::sample_surveyed` reads it (game y), rows decoded on demand."""

    def __init__(self, path):
        raw = gzip.open(path, "rb").read() if path.endswith(".gz") else open(path, "rb").read()
        if raw[:4] != b"EOEL":
            raise Problem(f"{path}: not an elevation grid")
        n = struct.unpack_from("<I", raw, 4)[0]
        self.meta = json.loads(raw[8:8 + n])
        if self.meta.get("version") != ELEVATION_VERSION:
            raise Problem(f"{path}: {self.meta.get('version')}, expected {ELEVATION_VERSION}")
        m = self.meta
        self.w, self.h, self.cell = m["width"], m["height"], float(m["cellSize"])
        self.ox, self.oz, self.nodata = float(m["originX"]), float(m["originZ"]), m["nodata"]
        self.raw, self.body = raw, 8 + n
        self.planes = ({}, {})

    def _row(self, plane, z):
        rows = self.planes[plane]
        if z not in rows:
            off = self.body + (plane * self.w * self.h + z * self.w) * 2
            d = struct.unpack_from(f"<{self.w}h", self.raw, off)
            out, prev = [], 0
            for v in d:
                if v == self.nodata:
                    out.append(None)
                    continue
                prev += v
                out.append(prev)
            rows[z] = out
        return rows[z]

    def contains(self, x, z):
        return self.ox <= x <= self.ox + self.w * self.cell and self.oz <= z <= self.oz + self.h * self.cell

    def sample(self, x, z):
        """Surveyed ground, game y (None outside the grid)."""
        if not self.contains(x, z):
            return None
        fx, fz = (x - self.ox) / self.cell - 0.5, (z - self.oz) / self.cell - 0.5
        x0, z0 = math.floor(fx), math.floor(fz)
        tx, tz = fx - x0, fz - z0
        x1, z1 = x0 + 1, z0 + 1
        x0, z0 = min(max(x0, 0), self.w - 1), min(max(z0, 0), self.h - 1)
        x1, z1 = min(x1, self.w - 1), min(z1, self.h - 1)
        corners = ((x0, z0), (x1, z0), (x0, z1), (x1, z1))
        ws = ((1 - tx) * (1 - tz), tx * (1 - tz), (1 - tx) * tz, tx * tz)
        lid = [self._row(0, zz)[xx] for xx, zz in corners]
        top = [self._row(1, zz)[xx] for xx, zz in corners]
        lid = [None if v is None else v / 100.0 + NAVD88_TO_GAME_Y for v in lid]
        if any(lid[i] is not None and top[i] is None for i in range(4)):
            acc = sum(lid[i] * ws[i] for i in range(4) if lid[i] is not None)
            wsum = sum(ws[i] for i in range(4) if lid[i] is not None)
            if wsum > 1e-6:
                return acc / wsum
        acc = sum(top[i] * ws[i] for i in range(4) if top[i] is not None)
        wsum = sum(ws[i] for i in range(4) if top[i] is not None)
        return acc / wsum / 100.0 + NAVD88_TO_GAME_Y if wsum > 1e-6 else SEA_FLOOR_Y


def _eval_eq(e, x):
    """One Urban Tree Database equation at `x` (eo-data `Equation::eval`), held to its application range."""
    a, b, c, d, ee = (e.get(k, 0.0) for k in ("a", "b", "c", "d", "e"))
    q = e["eq"]

    def w(k):
        return {"1": 1.0, "2": math.sqrt(x), "3": x}.get(k, x * x)

    if q == "lin":
        v = a + b * x
    elif q == "quad":
        v = a + b * x + c * x * x
    elif q == "cub":
        v = a + b * x + c * x * x + d * x ** 3
    elif q == "quart":
        v = a + b * x + c * x * x + d * x ** 3 + ee * x ** 4
    elif q.startswith("loglogw"):
        v = math.exp(a + b * math.log(math.log(x + 1.0)) + w(q[7:]) * c / 2.0)
    elif q.startswith("expow"):
        v = math.exp(a + b * x + w(q[5:]) * c / 2.0)
    else:
        return float("nan")
    lo = e.get("min") if e.get("min") is not None else -math.inf
    hi = e.get("max") if e.get("max") is not None else math.inf
    return min(max(v, lo), hi)


class Trees:
    """sf-tree-sizes.json.gz (DataSF street trees, PDDL) with the allometry of sf-tree-allometry.json."""

    def __init__(self, sizes_path, allometry_path):
        d = _load(sizes_path)
        self.meta = d["meta"]
        self.species = d["species"]
        self.alloc = d["speciesAllometry"]
        self.index = {t: i for i, t in enumerate(d["treeid"])}
        self.x, self.z, self.sp, self.dbh = d["x"], d["z"], d["sp"], d["dbh"]
        a = _load(allometry_path) if os.path.exists(allometry_path) else None
        self.equations = a["equations"] if a else []
        self.broadleaf = a["broadleaf"] if a else []
        self.placeholder_in = ((a or {}).get("young") or {}).get("placeholderDbhIn")

    def get(self, tid):
        i = self.index.get(tid)
        if i is None:
            return None
        dbh = self.dbh[i] / 10.0 if self.dbh[i] >= 0 else None
        return {"id": tid, "x": self.x[i] / 10.0, "z": self.z[i] / 10.0, "species": self.species[self.sp[i]], "dbh_in": dbh,
                "placeholder_dbh": dbh is not None and self.placeholder_in is not None and abs(dbh - self.placeholder_in) < 1e-9,
                "size": self.size(self.sp[i], dbh)}

    def _size_of(self, rec, cm):
        lo, hi = rec.get("dbhCm") or [None, None]
        x = min(max(cm, lo if lo is not None else 0.0), hi if hi is not None else math.inf)
        return _eval_eq(rec["crown"], x), _eval_eq(rec["height"], x)

    def size(self, sp, dbh_in):
        """(crown diameter, height), metres (eo-data `TreeSizes::species_size`); None for a palm, an unsized species or no DBH."""
        if dbh_in is None or not self.equations:
            return None
        cm = dbh_in * 2.54
        k = self.alloc[sp]
        if k >= 0:
            c, h = self._size_of(self.equations[k], cm)
        elif k == -2 and self.broadleaf:
            cs, hs = zip(*(self._size_of(self.equations[i], cm) for i in self.broadleaf))
            c, h = _median(cs), _median(hs)
        else:
            return None
        return (c, h) if math.isfinite(c) and math.isfinite(h) and c > 0 and h > 0 else None


def _median(v):
    s = sorted(v)
    n = len(s)
    return s[n // 2] if n % 2 else 0.5 * (s[n // 2 - 1] + s[n // 2])


class Buildings:
    """Surveyed building footprints (x east, z south, metres) with heights, in a grid of BUILDING_CELL_M cells."""

    def __init__(self, files):
        self.items, self.grid, self.sources, self.tallest = [], {}, [], 0.0
        for path, key in files:
            if not os.path.exists(path):
                continue
            rows = _load(path).get(key) or []
            self.sources.append({"file": os.path.basename(path), "footprints": len(rows)})
            for b in rows:
                pts = b.get("points") or []
                if len(pts) < 6 or b.get("height") is None:
                    continue
                ring = list(zip(pts[0::2], pts[1::2]))
                xs, zs = [p[0] for p in ring], [p[1] for p in ring]
                k = len(self.items)
                self.tallest = max(self.tallest, float(b["height"]))
                self.items.append((str(b.get("id")), float(b["height"]), (min(xs), min(zs), max(xs), max(zs)), ring))
                for gx in range(int(math.floor(min(xs) / BUILDING_CELL_M)), int(math.floor(max(xs) / BUILDING_CELL_M)) + 1):
                    for gz in range(int(math.floor(min(zs) / BUILDING_CELL_M)), int(math.floor(max(zs) / BUILDING_CELL_M)) + 1):
                        self.grid.setdefault((gx, gz), []).append(k)

    def near(self, x, z):
        return self.grid.get((int(math.floor(x / BUILDING_CELL_M)), int(math.floor(z / BUILDING_CELL_M))), [])

    def containing(self, x, z):
        """Every footprint holding (x, z): (id, height)."""
        out = []
        for k in self.near(x, z):
            bid, h, (x0, z0, x1, z1), ring = self.items[k]
            if x0 <= x <= x1 and z0 <= z <= z1 and _inside(ring, x, z):
                out.append((bid, h))
        return out

    def along(self, ax, az, bx, bz):
        """Footprints whose cells the segment a-b passes (stepped at half a cell)."""
        n = max(1, int(math.hypot(bx - ax, bz - az) / (BUILDING_CELL_M / 2)) + 1)
        seen = set()
        for i in range(n + 1):
            t = i / n
            for k in self.near(ax + (bx - ax) * t, az + (bz - az) * t):
                seen.add(k)
        return seen


def _inside(ring, x, z):
    """Even-odd rule."""
    c = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, zi = ring[i]
        xj, zj = ring[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
            c = not c
        j = i
    return c


def _seg_t(ax, az, bx, bz, cx, cz, dx, dz):
    """Parameter along a-b where it crosses c-d (None if they do not cross)."""
    rx, rz, sx, sz = bx - ax, bz - az, dx - cx, dz - cz
    den = rx * sz - rz * sx
    if abs(den) < 1e-12:
        return None
    t = ((cx - ax) * sz - (cz - az) * sx) / den
    u = ((cx - ax) * rz - (cz - az) * rx) / den
    return t if 0.0 <= t <= 1.0 and 0.0 <= u <= 1.0 else None


class Data:
    """The data a check reads, from DIR (public/data/sf)."""

    def __init__(self, data_dir=DEFAULT_DATA):
        self.dir = data_dir
        p = lambda f: os.path.join(data_dir, f)
        meta = _load(p("sf-tree-sizes.json.gz"))["meta"]["frame"] if os.path.exists(p("sf-tree-sizes.json.gz")) else None
        if meta is None:
            raise Problem(f"{data_dir}: no sf-tree-sizes.json.gz")
        self.frame = Frame(meta["centerLat"], meta["centerLon"], meta["metersPerDegreeLat"], meta["metersPerDegreeLon"])
        self.elevation = Elevation(p("sf-elevation.bin.gz"))
        em = self.elevation.meta
        if (em["center"]["lat"], em["center"]["lon"]) != (meta["centerLat"], meta["centerLon"]):
            raise Problem("the elevation grid and the tree list name different frames")
        self.trees = Trees(p("sf-tree-sizes.json.gz"), p("sf-tree-allometry.json"))
        self.buildings = Buildings([(p("sf-city.json.gz"), "detailBuildings"), (p("sf-footprints.json.gz"), "detailBuildings"),
                                    (p("sf-footprint-supplement.json"), "buildings")])

    def ground(self, x, z):
        return self.elevation.sample(x, z)


# ---------------------------------------------------------------------------
# The sun as the game places it (eo-look sun.rs `sun_at`, the NOAA approximation).


def sun_at(day_of_year, hour):
    """(altitude, azimuth) in degrees of the game's sun on a day of the year at a game hour (UTC-7)."""
    h = hour % 24.0
    g = (2 * math.pi / 365.0) * (day_of_year - 1.0 + (h - SUN_UTC_OFFSET_H - 12.0) / 24.0)
    eq_time = 229.18 * (0.000075 + 0.001868 * math.cos(g) - 0.032077 * math.sin(g) - 0.014615 * math.cos(2 * g) - 0.040849 * math.sin(2 * g))
    decl = (0.006918 - 0.399912 * math.cos(g) + 0.070257 * math.sin(g) - 0.006758 * math.cos(2 * g) + 0.000907 * math.sin(2 * g)
            - 0.002697 * math.cos(3 * g) + 0.00148 * math.sin(3 * g))
    off = eq_time + 4.0 * SUN_LON_DEG - 60.0 * SUN_UTC_OFFSET_H
    ha = math.radians((h * 60.0 + off) / 4.0 - 180.0)
    lat = math.radians(SUN_LAT_DEG)
    cz = max(-1.0, min(1.0, math.sin(lat) * math.sin(decl) + math.cos(lat) * math.cos(decl) * math.cos(ha)))
    alt = math.asin(cz)
    az = math.atan2(math.sin(ha), math.cos(ha) * math.sin(lat) - math.tan(decl) * math.cos(lat)) + math.pi
    return math.degrees(alt), math.degrees(az) % 360.0


# ---------------------------------------------------------------------------
# Cameras.


class Camera:
    """A pinhole camera in game metres (x east, y up, z south); yaw from north toward east, pitch up positive (eo-render Camera)."""

    def __init__(self, eye, yaw_deg, pitch_deg, vfov_deg, aspect):
        self.eye = eye
        self.yaw, self.pitch, self.vfov, self.aspect = yaw_deg, pitch_deg, vfov_deg, aspect
        y, p = math.radians(yaw_deg), math.radians(pitch_deg)
        self.fwd = (math.sin(y) * math.cos(p), math.sin(p), -math.cos(y) * math.cos(p))
        self.right = (math.cos(y), 0.0, math.sin(y))
        f, r = self.fwd, self.right
        self.up = (r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0])
        self.ty = math.tan(math.radians(vfov_deg) / 2.0)
        self.tx = self.ty * aspect

    @property
    def hfov(self):
        return math.degrees(2.0 * math.atan(self.tx))

    def project(self, p):
        """(u, v, depth): u, v in -1..1 inside the frame (v up); None behind the near plane."""
        d = (p[0] - self.eye[0], p[1] - self.eye[1], p[2] - self.eye[2])
        cz = sum(a * b for a, b in zip(d, self.fwd))
        if cz < NEAR_M:
            return None
        cx = sum(a * b for a, b in zip(d, self.right))
        cy = sum(a * b for a, b in zip(d, self.up))
        return cx / (cz * self.tx), cy / (cz * self.ty), cz

    def sees(self, p):
        q = self.project(p)
        return q is not None and abs(q[0]) <= 1.0 and abs(q[1]) <= 1.0

    def bearing_off(self, az_deg):
        """Signed degrees from the camera's heading to a compass bearing."""
        return (az_deg - self.yaw + 180.0) % 360.0 - 180.0


def pose_of(card, data, aspect):
    """The card's camera on the surveyed ground and a description of its pose. Raises Problem."""
    fr, el = data.frame, data.elevation
    if "geo_eye" in card:
        g = card["geo_eye"]
        for k in ("lat", "lon", "height_m", "heading"):
            if not isinstance(g.get(k), (int, float)):
                raise Problem(f"geo_eye has no {k}")
        x, z = fr.xz(g["lat"], g["lon"])
        ground = data.ground(x, z)
        if ground is None:
            raise Problem(f"the eye ({g['lat']}, {g['lon']}) is outside the elevation grid")
        if not 0.0 < g["height_m"] <= 500.0:
            raise Problem(f"geo_eye height_m {g['height_m']} is not above the ground (eo-app takes 0 to 500 m)")
        fov = card.get("fov", g.get("fov"))
        if fov is None:
            raise Problem("no field of view (geo_eye fov)")
        cam = Camera((x, ground + g["height_m"], z), g["heading"], g.get("pitch", 0.0), fov, aspect)
        return cam, {"kind": "geo_eye", "eye_xz": [round(x, 2), round(z, 2)], "ground_y": round(ground, 3), "eye_above_ground_m": g["height_m"]}
    if "geo" in card or ("lat" in card and "lon" in card):
        g = card.get("geo") or card
        for k in ("lat", "lon", "alt", "range", "heading", "tilt"):
            if not isinstance(g.get(k), (int, float)):
                raise Problem(f"geo has no {k}")
        tx, tz = fr.xz(g["lat"], g["lon"])
        ty = g["alt"] + SEA_LEVEL_Y
        hd, tl = math.radians(g["heading"]), math.radians(g["tilt"])
        # the look direction in east, north, up (eo-data `look_forward_enu`); the camera stands `range` back along it
        fe, fn, fu = math.sin(tl) * math.sin(hd), math.sin(tl) * math.cos(hd), -math.cos(tl)
        ex, ey, ez = tx - g["range"] * fe, ty - g["range"] * fu, tz + g["range"] * fn
        ground = data.ground(ex, ez)
        if ground is None or data.ground(tx, tz) is None:
            raise Problem("the camera or its target is outside the elevation grid")
        fov = card.get("fov", g.get("fov"))
        if fov is None:
            raise Problem("no field of view (geo fov)")
        cam = Camera((ex, ey, ez), g["heading"], g["tilt"] - 90.0, fov, aspect)
        return cam, {"kind": "geo", "eye_xz": [round(ex, 2), round(ez, 2)], "ground_y": round(ground, 3), "eye_above_ground_m": round(ey - ground, 2),
                     "target_xz": [round(tx, 2), round(tz, 2)], "range_m": g["range"],
                     "note": "flat east-north-up in the city's plan frame (eo-data look_at_camera uses the ellipsoid: under 0.4 m apart at 2 km)"}
    if "eye" in card:
        raise Problem("the pose is game metres (`eye`): a v2 card is a latitude and longitude (`geo_eye`, or `geo`)")
    raise Problem("no pose")


# ---------------------------------------------------------------------------
# Subjects.


def tree_points(t, ground, cam):
    """Points on a tree: its axis from the ground to the top and the sides of its crown across the view (None: not sized)."""
    if not t["size"]:
        return None
    crown, height = t["size"]
    pts = [(t["x"], ground + height * i / (TREE_AXIS_POINTS - 1), t["z"]) for i in range(TREE_AXIS_POINTS)]
    r = crown / 2.0
    cy = ground + max(r, height - r)
    rx, rz = cam.right[0], cam.right[2]
    pts += [(t["x"] + rx * r, cy, t["z"] + rz * r), (t["x"] - rx * r, cy, t["z"] - rz * r)]
    return pts


def _species_match(species, wanted):
    """A list species ("Platanus x hispanica :: Sycamore, London Plane") against names ("Platanus x acerifolia"): same genus."""
    sci = species.split("::")[0].strip().lower()
    genus = sci.split(" ")[0] if sci else ""
    return any(genus and genus == w.strip().lower().split(" ")[0] for w in wanted)


def hidden_by(data, cam, p):
    """The surveyed building the sight line from the eye to `p` passes through below its top (None: clear)."""
    return blocked_between(data, cam.eye, p)


def blocked_between(data, a, p):
    """The surveyed building the straight line from `a` to `p` passes through below its top (None: clear)."""
    ax, ay, az = a
    bx, by, bz = p
    for k in data.buildings.along(ax, az, bx, bz):
        bid, h, (x0, z0, x1, z1), ring = data.buildings.items[k]
        if max(ax, bx) < x0 or min(ax, bx) > x1 or max(az, bz) < z0 or min(az, bz) > z1:
            continue
        if _inside(ring, bx, bz):
            continue  # the subject point itself stands in this footprint (a tree in a courtyard)
        ts = [t for t in (_seg_t(ax, az, bx, bz, *ring[i - 1], *ring[i]) for i in range(len(ring))) if t is not None]
        for t in ts:
            x, z = ax + (bx - ax) * t, az + (bz - az) * t
            g = data.ground(x, z)
            if g is not None and ay + (by - ay) * t < g + h:
                return bid
    return None


def centre_ray_ground(data, cam, step=GROUND_STEP_M, reach=GROUND_REACH_M):
    """Horizontal metres from the eye to where the frame's centre ray meets the surveyed ground (None: not within `reach`)."""
    ex, ey, ez = cam.eye
    fx, fy, fz = cam.fwd
    for i in range(1, int(reach / step) + 1):
        s = i * step
        x, y, z = ex + fx * s, ey + fy * s, ez + fz * s
        g = data.ground(x, z)
        if g is not None and y <= g:
            return round(math.hypot(x - ex, z - ez), 2)
    return None


def frame_subject(data, cam, pts):
    """How a subject's points sit in the frame: share inside, nearest distance, and whether a building hides every one inside."""
    inside = [p for p in pts if cam.sees(p)]
    out = {"points": len(pts), "in_frame": len(inside), "share_in_frame": round(len(inside) / float(len(pts)), 3)}
    if inside:
        picks = [inside[0], inside[len(inside) // 2], inside[-1]]
        blocked = [hidden_by(data, cam, p) for p in picks]
        if all(blocked):
            out["hidden_by_building"] = blocked[0]
    return out


def check_card(card, data, aspect=16 / 9.0, cam=None, pose=None):
    """One card's checks: {name, class, status, pose, subjects, measures, problems, warnings}."""
    name = card.get("name", "?")
    res = {"name": name, "class": card.get("_class"), "status": card.get("_status"), "problems": [], "warnings": [], "subjects": [], "measures": {}}
    cls = CLASSES.get(card.get("_class"))
    if cls is None:
        res["problems"].append(f"_class {card.get('_class')!r} is not one of {sorted(CLASSES)}")
        cls = {}
    if card.get("_status") not in STATUSES:
        res["problems"].append(f"_status {card.get('_status')!r} is not one of {list(STATUSES)}")
    elif card["_status"] != "approved":
        res["warnings"].append(f"photo: {card['_status']}")
    if cam is None:
        try:
            cam, pose = pose_of(card, data, aspect)
        except Problem as e:
            res["problems"].append(str(e))
            return res
    res["pose"] = {**pose, "heading_deg": round(cam.yaw, 2), "pitch_deg": round(cam.pitch, 2), "vfov_deg": cam.vfov, "hfov_deg": round(cam.hfov, 2)}
    ex, ey, ez = cam.eye
    g_eye = data.ground(ex, ez)
    if g_eye is None:
        res["problems"].append("the eye is outside the elevation grid")
        return res
    if ey <= g_eye:
        res["problems"].append(f"the eye is {g_eye - ey:.2f} m under the surveyed ground")
    for bid, h in data.buildings.containing(ex, ez):
        if ey < g_eye + h:
            res["problems"].append(f"the eye is inside building {bid} ({h:.1f} m tall; the eye {ey - g_eye:.1f} m up)")

    wanted = card.get("_species") or []
    first_dist = {}
    trees_in = 0
    for tid in card.get("_subject_trees") or []:
        t = data.trees.get(tid)
        if t is None:
            res["problems"].append(f"tree {tid} is not in the DataSF street-tree list")
            continue
        g = data.ground(t["x"], t["z"])
        s = {"tree": tid, "species": t["species"], "dbh_in": t["dbh_in"], "horizontal_m": round(math.hypot(t["x"] - ex, t["z"] - ez), 2)}
        if wanted and not _species_match(t["species"], wanted):
            res["problems"].append(f"tree {tid} is {t['species'].split('::')[0].strip()}, not one of {wanted}")
        if g is None:
            res["problems"].append(f"tree {tid} is outside the elevation grid")
            res["subjects"].append(s)
            continue
        pts = tree_points(t, g, cam)
        s["base_in_frame"] = cam.sees((t["x"], g, t["z"]))
        if pts is None:
            # an unsized tree (a palm, or no DBH): its bearing only, at the eye's height
            q = cam.project((t["x"], ey, t["z"]))
            ok = q is not None and abs(q[0]) <= 1.0
            s.update({"in_frame": 1 if ok else 0, "share_in_frame": None, "note": "not sized by the allometry: the bearing only, vertical framing not checked"})
            res["warnings"].append(f"tree {tid} is not sized ({t['species'].split('::')[0].strip()}): only its bearing is checked")
        else:
            s.update({"crown_m": round(t["size"][0], 2), "height_m": round(t["size"][1], 2), **frame_subject(data, cam, pts)})
            if t["placeholder_dbh"]:
                res["warnings"].append(f"tree {tid}: the list's DBH is its {data.trees.placeholder_in} in placeholder, not a measurement; its size is that DBH's")
            r = t["size"][0] / 2.0
            centre = (t["x"], g + max(r, t["size"][1] - r), t["z"])
            s["crown_surface_m"] = round(abs(math.dist(cam.eye, centre) - r), 2)
        if s.get("hidden_by_building"):
            res["warnings"].append(f"tree {tid} is in the frame, but surveyed building {s['hidden_by_building']} stands between it and the eye")
        if not s.get("in_frame"):
            res["problems"].append(f"tree {tid} is not in the frame")
        else:
            trees_in += 1
        first_dist.setdefault("tree", s)
        res["subjects"].append(s)
    for sp in card.get("_subject_points") or []:
        if not all(isinstance(sp.get(k), (int, float)) for k in ("lat", "lon")):
            res["problems"].append(f"subject point {sp} has no lat/lon")
            continue
        x, z = data.frame.xz(sp["lat"], sp["lon"])
        g = data.ground(x, z)
        if g is None:
            res["problems"].append(f"subject point {sp.get('what')} is outside the elevation grid")
            continue
        hs = sp.get("height_m", 0.0)
        hs = hs if isinstance(hs, list) else [hs, hs]
        pts = [(x, g + hs[0] + (hs[1] - hs[0]) * i / 4.0, z) for i in range(5)] if hs[1] > hs[0] else [(x, g + hs[0], z)]
        s = {"point": sp.get("what"), "horizontal_m": round(math.hypot(x - ex, z - ez), 2), **frame_subject(data, cam, pts)}
        if not s["in_frame"]:
            res["problems"].append(f"subject point {sp.get('what')} is not in the frame")
        first_dist.setdefault("point", s)
        res["subjects"].append(s)
    if not card.get("_subject_trees") and not card.get("_subject_points"):
        res["warnings"].append("no subject on record: framing not checked")

    # the class
    band, measure = cls.get("band"), cls.get("measure")
    val = None
    if measure == "trunk" and "tree" in first_dist:
        val = first_dist["tree"]["horizontal_m"]
    elif measure == "crown" and "tree" in first_dist:
        val = first_dist["tree"].get("crown_surface_m")
    elif measure == "point" and "point" in first_dist:
        val = first_dist["point"]["horizontal_m"]
    elif measure == "range":
        val = pose.get("range_m")
    elif measure == "ground":
        val = centre_ray_ground(data, cam)
    if measure:
        res["measures"]["distance_m"] = {"value": val, "band": list(band), "measure": measure}
        if val is None:
            res["problems"].append(f"{cls['what']}: no {measure} distance (the class needs a subject{' and a downward view' if measure == 'ground' else ''})")
        elif measure == "ground":
            if round(val) != band[0]:
                res["problems"].append(f"{cls['what']}: the centre ray meets the ground {val} m away")
        elif not band[0] <= val <= band[1]:
            msg = f"{cls['what']}: {measure} distance {val} m is outside {band[0]}-{band[1]} m"
            if cls.get("band_warns"):
                res["warnings"].append(msg + " (on the INFERRED crown sphere: fit the stand with a probe in the game)")
            else:
                res["problems"].append(msg)
    if cls.get("base") and "tree" in first_dist and not first_dist["tree"].get("base_in_frame"):
        res["problems"].append(f"{cls['what']}: the foot of tree {first_dist['tree']['tree']} (its ground contact) is not in the frame")
    if cls.get("min_trees") and trees_in < cls["min_trees"]:
        res["problems"].append(f"{cls['what']}: {trees_in} subject trees in the frame")
    res["measures"]["trees_in_frame"] = trees_in
    day, hour, weather = card.get("day_of_year"), card.get("time_of_day"), card.get("weather")
    if cls.get("days"):
        lo, hi = cls["days"]
        if not isinstance(day, (int, float)) or not lo <= day <= hi:
            res["problems"].append(f"{cls['what']}: day_of_year {day} is not {lo}-{hi}")
    if cls.get("weather") and weather not in cls["weather"]:
        res["problems"].append(f"{cls['what']}: weather {weather!r} is not one of {list(cls['weather'])}")
    if cls.get("sun"):
        if not isinstance(day, (int, float)) or not isinstance(hour, (int, float)):
            res["problems"].append(f"{cls['what']}: needs day_of_year and time_of_day for the sun")
        else:
            alt, az = sun_at(day, hour)
            off = cam.bearing_off(az)
            res["measures"]["sun"] = {"altitude_deg": round(alt, 2), "azimuth_deg": round(az, 2), "off_heading_deg": round(off, 2), "model": "eo-look sun.rs sun_at"}
            if cls["sun"] == "in front" and (alt <= 0.0 or abs(off) > cam.hfov / 2.0):
                res["problems"].append(f"{cls['what']}: the sun ({alt:.1f} deg up, {off:+.1f} deg off the heading) is not up in front of the camera")
            elif cls["sun"] == "in front":
                # backlight needs sun on the crowns: the ray from each subject's crown toward the sun, as far as it
                # takes to climb over the tallest surveyed building
                lit = []
                ray = data.buildings.tallest / max(math.tan(math.radians(alt)), 1e-3)
                sx, sy, sz = (math.sin(math.radians(az)) * math.cos(math.radians(alt)), math.sin(math.radians(alt)),
                              -math.cos(math.radians(az)) * math.cos(math.radians(alt)))
                for s in res["subjects"]:
                    t = data.trees.get(s.get("tree")) if s.get("tree") else None
                    if not t or not t["size"]:
                        continue
                    g = data.ground(t["x"], t["z"])
                    r = t["size"][0] / 2.0
                    c = (t["x"], g + max(r, t["size"][1] - r), t["z"])
                    by = blocked_between(data, c, (c[0] + sx * ray, c[1] + sy * ray, c[2] + sz * ray))
                    s["sun_on_crown"] = by is None
                    if by is not None:
                        s["sun_blocked_by"] = by
                    lit.append(by is None)
                res["measures"]["sunlit_subjects"] = sum(lit)
                if lit and not any(lit):
                    res["problems"].append(f"{cls['what']}: surveyed buildings shade every subject crown from the sun")
            if cls["sun"] == "night" and alt >= CIVIL_TWILIGHT_DEG:
                res["problems"].append(f"{cls['what']}: the sun is {alt:.1f} deg up, not past civil twilight ({CIVIL_TWILIGHT_DEG} deg)")
    return res


# ---------------------------------------------------------------------------
# After a capture.


def camera_of_manifest(m):
    r = m.get("resolved") or {}
    eye = r.get("eye")
    if not eye or r.get("yaw_deg") is None or r.get("pitch_deg") is None or not r.get("fov_y_deg"):
        raise Problem("the manifest has no resolved eye, yaw, pitch and field of view")
    aspect = r.get("aspect") or (m.get("width") / float(m.get("height")))
    return Camera(tuple(eye), r["yaw_deg"], r["pitch_deg"], r["fov_y_deg"], aspect)


def check_manifest(card, m, data):
    """A captured card: the notes that refuse a capture, the eye where the card puts it and above the drawn ground, the subjects in the resolved frame."""
    import capture_round
    try:
        cam = camera_of_manifest(m)
    except Problem as e:
        return {"name": card.get("name"), "problems": [str(e)], "warnings": [], "subjects": [], "measures": {}}
    eg = (m.get("resolved") or {}).get("eye_geodetic") or {}
    res = check_card(card, data, cam.aspect, cam=cam, pose={"kind": "resolved", "eye_geodetic": eg})
    for n in m.get("notes") or []:
        if any(b in n for b in capture_round.BAD_NOTES):
            res["problems"].append(f"capture note: {n}")
    g = card.get("geo_eye")
    if g and eg.get("lat") is not None:
        x0, z0 = data.frame.xz(g["lat"], g["lon"])
        x1, z1 = data.frame.xz(eg["lat"], eg["lon"])
        moved = math.hypot(x1 - x0, z1 - z0)
        res["measures"]["eye_moved_m"] = round(moved, 4)
        if moved > EYE_MOVED_M:
            res["problems"].append(f"the resolved eye stands {moved:.2f} m from the card's latitude and longitude")
    above = eg.get("above_drawn_ground_m")
    if above is not None:
        res["measures"]["eye_above_drawn_ground_m"] = round(above, 3)
        if above <= 0.0:
            res["problems"].append(f"the resolved eye is {-above:.2f} m under the drawn ground")
    return res


# ---------------------------------------------------------------------------


def load_cards(path, only=None):
    cards = common.load_json(path)
    if not isinstance(cards, list):
        raise Problem(f"{path}: a JSON array of cards")
    names = [c.get("name") for c in cards]
    if len(set(names)) != len(names):
        raise Problem(f"{path}: card names repeat")
    if only:
        want = set(only)
        missing = want - set(names)
        if missing:
            raise Problem(f"no cards {sorted(missing)} in {path}")
        cards = [c for c in cards if c["name"] in want]
    return cards


def print_results(results):
    bad = 0
    for r in results:
        ok = not r["problems"]
        bad += 0 if ok else 1
        d = (r.get("measures") or {}).get("distance_m") or {}
        dist = f" {d.get('measure')} {d.get('value')} m" if d else ""
        print(f"{'ok  ' if ok else 'FAIL'} {r['name']:28s} {str(r.get('class')):14s} trees in frame {r['measures'].get('trees_in_frame', 0):2d}{dist}")
        for p in r["problems"]:
            print(f"       problem: {p}")
        for w in r["warnings"]:
            print(f"       warning: {w}")
    print(f"{len(results) - bad} of {len(results)} cards pass")
    return bad


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("mode", nargs="?", choices=["cards", "manifests"], default="cards")
    ap.add_argument("dir", nargs="?", help="manifests: the folder eo-app wrote <name>.json into")
    ap.add_argument("--cards", default=DEFAULT_CARDS)
    ap.add_argument("--data", default=DEFAULT_DATA)
    ap.add_argument("--width", type=int, default=1920)
    ap.add_argument("--height", type=int, default=1080)
    ap.add_argument("--only")
    ap.add_argument("--out")
    a = ap.parse_args(argv)
    try:
        cards = load_cards(a.cards, [s for s in (a.only or "").split(",") if s])
        data = Data(a.data)
        if a.mode == "manifests":
            if not a.dir:
                raise Problem("manifests DIR")
            results = []
            for c in cards:
                mp = os.path.join(a.dir, c["name"] + ".json")
                if os.path.exists(mp):
                    results.append(check_manifest(c, common.load_json(mp), data))
            if not results:
                raise Problem(f"no card manifests in {a.dir}")
        else:
            results = [check_card(c, data, a.width / float(a.height)) for c in cards]
    except (Problem, common.Refused) as e:
        common.die(str(e))
    bad = print_results(results)
    if a.out:
        common.check_outside_worktrees(a.out, "--out")
        common.save_json(a.out, {"cards_file": os.path.basename(a.cards), "cards_sha256": common.sha256_file(a.cards), "mode": a.mode,
                                 "buildings": data.buildings.sources, "made": common.now_iso(), "results": results})
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
