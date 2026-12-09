"""Every dimension of the Fogline fuel station, in metres, with the source of each one.

Frame (game / glTF local, right-handed, +Y up), the same convention as
`scripts/blender-buildings/supermarket/market_common.py`:

    +X  along the main-street frontage
    +Y  up; Y = 0 is the top of the forecourt slab
    +Z  from the property line into the lot (the public sidewalk is at Z < 0)

The station stands on a real lot: the fuel canopy and the convenience store on
19th Avenue, San Francisco, as the city's own records draw them
(`public/data/sf/sf-city.json.gz`, detail buildings 267730627 and 267730623).
`tools/site_report.py` prints those records and their surroundings; the canopy's
and the shop's footprints below are those records' oriented boxes, so the model
lands on the surveyed building outlines. The lot's other dimensions are design
values fitted between them.

Three kinds of number live here:

* **Table values.** Anything a California standard fixes is read at build time
  from `scripts/world-data/sources/california-street-standards.json` (the same
  table `eo_data::standards::CaStandards` reads) and from the approved
  deviations in `native/eo-data/src/standards.rs`. A missing value stops the
  build; nothing falls back to a literal.
* **Cited values.** Accessibility dimensions the federal ADA Standards fix and
  the California table does not carry are cited in `SOURCES`.
* **Design values.** The station's own architecture (canopy build-up, islands,
  dispensers, shop fit-out, pylon). They are chosen the way an architect would
  for this lot and are labelled as design values, so nobody mistakes them for a
  survey.

The kerb, the sidewalk, the driveway aprons and every street marking are not in
this asset: `eo-street` builds them from the same table.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
_STANDARDS = REPO_ROOT / "scripts" / "world-data" / "sources" / "california-street-standards.json"
_DEVIATIONS = REPO_ROOT / "native" / "eo-data" / "src" / "standards.rs"

_ENTRIES = {e["id"]: e for e in json.loads(_STANDARDS.read_text(encoding="utf-8"))["entries"]}


def metric(entry_id: str, key: str | None = None) -> float:
    """The table's verified metric value; an error when it has none."""
    if entry_id not in _ENTRIES:
        raise SystemExit(f"[params] the California street-standards table has no entry \"{entry_id}\"")
    v = _ENTRIES[entry_id].get("metricValue")
    if key is not None:
        v = v.get(key) if isinstance(v, dict) else None
    if not isinstance(v, (int, float)):
        raise SystemExit(f"[params] \"{entry_id}\"{'' if key is None else ' [' + key + ']'} has no verified scalar metric value")
    return float(v)


def approved_deviation(deviation_id: str) -> float:
    """The game value of an approved deviation in `CALIFORNIA_STREET_DEVIATIONS`."""
    src = _DEVIATIONS.read_text(encoding="utf-8")
    m = re.search(r'id:\s*"' + re.escape(deviation_id) + r'",(?:(?!\bid:\s*").)*?game_value:\s*([0-9]+(?:\.[0-9]+)?)(?:(?!\bid:\s*").)*?status:\s*DeviationStatus::Approved', src, re.S)
    if not m:
        raise SystemExit(f"[params] no approved deviation \"{deviation_id}\" in {_DEVIATIONS.name}")
    return float(m.group(1))


# --------------------------------------------------------------- table values
# Accessible parking (CBC Chapter 11B) and the ordinary off-street stall
# (SF Planning Code), read from the table; the lot's line width from the
# approved deviation `lot-stall-line-width`.
ACCESSIBLE_SPACE_W = metric("parking-accessible-space", "carWidth")
ACCESSIBLE_SPACE_L = metric("parking-accessible-space", "length")
ACCESSIBLE_AISLE_W = metric("parking-accessible-access-aisle", "width")
ACCESSIBLE_HATCH_SPACING = metric("parking-accessible-access-aisle", "hatchSpacingMax")
ACCESSIBLE_LETTER_H = metric("parking-accessible-access-aisle", "noParkingLetterHeightMin")
ACCESSIBLE_ISA_SIZE = metric("parking-accessible-surface-isa", "symbolSizeMin")
ACCESSIBLE_SIGN_BOTTOM = metric("parking-accessible-signs", "bottomHeightMin")
ACCESSIBLE_SIGN_AREA = metric("parking-accessible-signs", "signAreaMin")
ACCESSIBLE_CLEAR_H = metric("parking-vertical-clearance-accessible", "min")
ACCESSIBLE_MAX_SLOPE = metric("parking-accessible-slope")
STALL_W = metric("parking-stall-off-street-sf", "width")
STALL_L = metric("parking-stall-off-street-sf", "length")
LOT_LINE_W = approved_deviation("lot-stall-line-width")

# ------------------------------------------------------------- the surveyed lot
# Frame: +X runs north along 19th Avenue (toward Lincoln Way), +Z runs east
# from 19th Avenue into the lot (toward the shop). The model's origin sits at
# (-22.60 m north, -8.70 m east) relative to the canopy centre so the slab's
# west edge meets 19th Avenue's sidewalk, its north edge meets Lincoln Way's,
# and its south edge reaches 0.6 m north of the neighbouring apartment
# (267730613) to carry the full drive-through car-wash approach loop (OSM
# 1357099397) inside the paved lot.
#
# The canopy record's oriented box (OSM 267730627): 12.33 m along 19th Avenue
# (+X) and 16.22 m east-west into the lot (+Z), its west edge 0.59 m inside the
# property line.
CANOPY_X = (16.435, 28.765)
CANOPY_Z = (0.59, 16.81)
# The shop record's full oriented box (OSM 267730623): 23.53 m along 19th Ave
# and 15.66 m deep, spanning both the convenience store (west 8.50 m) and the
# attached drive-through car wash bay (east 6.79 m over OSM tunnel 1357099403).
SHOP_RECORD_X = (16.23, 39.76)
SHOP_RECORD_Z = (22.11, 37.77)
# The convenience store building (west half of record 267730623, matching the
# ~8.5 m x 23.5 m white roof in aerial imagery): 23.53 m north-south, 8.50 m
# deep, 5.30 m behind the canopy's east edge.
SHOP_X = (16.23, 39.76)
SHOP_Z = (22.11, 30.61)
SHOP_HEIGHT = 6.0              # parapet height from aerial shadows and sf-shell-19th.jpg
CANOPY_HEIGHT = 5.0            # the canopy record's height
SITE_RECORDS = {"canopy": 267730627, "shop": 267730623}

# --------------------------------------------------------------------------- lot
LOT_W = 45.5
LOT_D = 38.2
SLAB_T = 0.16
SLAB_GRID = 3.0
SLAB_JOINT = 0.012
SLAB_BEVEL = 0.006

# ------------------------------------------------------------------------ canopy
# The station in `refs/sf-shell-19th.jpg`: the fascia's posted clearance is 16 ft
# (4.88 m) and its height is about 0.26 of the clear height (~1.28 m; total
# canopy top 6.16 m, matching the Esri aerial shadow ratio).
CLEAR_H = 4.88                # 16 ft, the clearance the station posts
FASCIA_H = 1.28
DECK_T = 0.44
FASCIA_T = 0.05
FASCIA_MODULE = 1.0
FASCIA_JOINT = 0.006
# The bands, measured down from the fascia top: white, yellow, red, white.
BAND_TOP = 0.24
YELLOW_BOT = 0.96
RED_BOT = 1.13
DOWNLIGHT_W = 0.30            # long axis east-west (along Z), parallel to north/south fascia
DOWNLIGHT_D = 1.10
DOWNLIGHT_XS = (18.10, 21.10, 24.10, 27.10)
DOWNLIGHT_ZS = (2.30, 5.50, 8.70, 11.90, 15.10)

# ----------------------------------------------------------------------- columns
# Two north-south pump islands (parallel to 19th Avenue), 8.0 m apart east-west
# across the 16.22 m canopy; two square grey columns per island inboard of the
# dispensers, flanking the middle bins (as seen in sf-shell-19th.jpg).
ISLAND_ZS = (4.70, 12.70)      # west island (pumps 5/7), east island (pumps 1/3)
COLUMN_XS = (20.60, 24.60)
COLUMN_ZS = ISLAND_ZS
COLUMN_W = 0.38                # square grey columns
COLUMN_BASE = 0.52
COLUMN_BASE_T = 0.025
COLUMN_CAPITAL = 0.50
PUMP_SIGN_Y = 2.52             # bay-number box mounted cleanly (+0.14 m) above the 2.38 m dispenser valance
PUMP_SIGN = 0.24

# ----------------------------------------------------------------------- islands
ISLAND_W = 1.30
ISLAND_X = (17.45, 27.75)      # 10.30 m north-south along 19th Avenue
ISLAND_H = 0.15
ISLAND_KERB_T = 0.16
DISPENSER_XS = (19.15, 26.05)  # south and north dispensers on each island
BIN_X = 22.60                  # middle of the island, between the two columns
HOOP_XS = (17.70, 27.50)
HOOP_H = 0.90
HOOP_W = 0.62
HOOP_R = 0.028

# --------------------------------------------------------------------- dispensers
# 1:1 commercial California fuel dispenser locked to BLUEPRINT.md Sheet M-301
# (Gilbarco Encore 700 S MDE-3802 / MDE-3985 envelope, FTC 16 CFR Part 306
# 3" x 2.5" octane labels, ADA 2010 308.3.1 ergonomic zoning):
# - Overall height 2.38 m (93.7 in), pedestal width 1.06 m (41.7 in), depth 0.58 m (22.8 in)
# - Tall commercial lower hydraulic cabinet 0.84 m (33.1 in) off island top
# - Waist-height uniform grade selector row (0.85..1.09 m) — identical button & FTC
#   label geometry on both 3-grade (Pumps 1-6) and 4-grade (Pumps 7-8) units
# - Recessed CRIND payment bay (1.09..1.43 m) & eye-level register brow (1.43..1.62 m)
# - Sleek wrap-around canopy valance 1.24 m x 0.64 m x 0.34 m (2.04..2.38 m)
DISP_W = 1.06
DISP_D = 0.58
DISP_H = 2.38
DISP_PLINTH_H = 0.08
DISP_LOWER_H = 0.84
DISP_HEAD_Y = 0.84
DISP_HEAD_TOP_Y = 1.62
DISP_VALANCE_Y0 = 2.04
DISP_VALANCE_Y1 = 2.38
DISP_VALANCE_W = 1.24
DISP_VALANCE_D = 0.64
DISP_TOPPER_Y = 1.68           # promotional topper standing in the open portal window
DISP_TOPPER_H = 0.30
DISP_KEYPAD_Y = (1.16, 1.30)   # ergonomic ADA 2010 308.3.1 reach zone
DISP_NOZZLE_Y = 1.12
DISP_HOSE_R = 0.019
DISP_GRADES = ("87", "89", "91")

# -------------------------------------------------------------------------- shop
# North wall (facing Lincoln Way in sf-shell-19th.jpg) rises to ~6.0 m with a
# dark lower dado, light grey stucco middle, warm ochre upper band and a proud
# grey precast parapet cornice; rooftop equipment sits screened behind the
# parapet above SHOP_ROOF_Y.
SHOP_PARAPET_Y = 6.00
SHOP_ROOF_Y = 4.60
SHOP_WALL_T = 0.26
SHOP_BASE_H = 0.30
SHOP_DADO_Y = 1.80
SHOP_OCHRE_Y = 4.45
SHOP_CORNICE_Y = 5.60
SHOP_CORNICE_OUT = 0.16
GLAZE_Y = (0.16, 2.55)
STOREFRONT_TOP_Y = 3.15
SIGN_BAND_Y = (3.45, 4.25)
DOOR_X = (26.55, 28.45)       # two 0.95 m leaves at the OSM footway entrance 1357099402
DOOR_LEAF_W = 0.95            # ADA 2010 404.2.3: 815 mm minimum clear width
DOOR_H = 2.15
DOOR_STILE = 0.045
STOREFRONT_MODULE = 1.5
INTERIOR_CEIL_Y = 3.10
ATM_X = 33.0                  # the storefront module that carries the ATM
# The fit-out, shared by the interior builder and the collision boxes so the two
# cannot drift apart. Inside the 23.01 m x 7.98 m interior, four gondolas run
# perpendicular to the storefront (along Z) south of the entrance, facing the
# rear cooler wall; the checkout counter stands north of the entrance.
SHOP_INT_X = (SHOP_X[0] + SHOP_WALL_T, SHOP_X[1] - SHOP_WALL_T)
SHOP_INT_Z = (SHOP_Z[0] + SHOP_WALL_T, SHOP_Z[1] - SHOP_WALL_T)
GONDOLA_XS = (18.80, 21.10, 23.40, 25.70)
GONDOLA_Z = (SHOP_Z[0] + 2.44, SHOP_Z[0] + 5.84)
GONDOLA_HALF_W = 0.42
GONDOLA_H = 1.52
COOLER_DOORS = 10
COOLER_DOOR_W = 0.82
COOLER_X = (SHOP_INT_X[0] + 0.6, SHOP_INT_X[0] + 0.6 + COOLER_DOORS * COOLER_DOOR_W + 0.08)
COOLER_DEPTH = 0.72
COOLER_H = 2.42
COUNTER_X = (30.70, 35.90)
COUNTER_Z = (SHOP_Z[0] + 5.09, SHOP_Z[0] + 5.79)
COUNTER_H = 0.96
BACK_COUNTER_Z = (SHOP_Z[1] - SHOP_WALL_T - 0.70, SHOP_Z[1] - SHOP_WALL_T - 0.15)
BACK_COUNTER_H = 0.90
COFFEE_Z = (SHOP_Z[0] + 2.40, SHOP_Z[0] + 5.40)
COFFEE_H = 0.94
FREEZER_X = (30.00, 31.80)
FREEZER_Z = (SHOP_Z[0] + 0.55, SHOP_Z[0] + 1.25)
FREEZER_H = 0.95
# The entrance stands open: both leaves are swung inward, so the shop can be
# walked into (the collision leaves the doorway clear).
DOOR_OPEN_DEG = 85.0

# ------------------------------------------------------- drive-through car wash
# Attached directly to the store's east wall (Z = 30.61) inside the east half
# of OSM record 267730623, straddling OSM tunnel 1357099403 (south portal at
# X = 17.91, north exit onto Lincoln Way at X = 39.66, centreline Z ~ 34.60).
# Two-zone roof matching aerial imagery: planted sedum green roof over the main
# south wash bay and flat grey membrane roof over the north exit/dryer bay.
CARWASH_X = (17.90, 39.76)
CARWASH_Z = (SHOP_Z[1], 37.40)
CARWASH_EQUIP_Z = (SHOP_Z[1], 32.25)     # mechanical / chemical room beside store wall
CARWASH_TUNNEL_Z = (32.25, 37.05)        # 4.80 m interior tunnel width, centre Z = 34.65
CARWASH_PORTAL_Z = (32.75, 36.55)        # 3.80 m clear drive-through opening at both ends
CARWASH_PORTAL_H = 3.10                  # clear opening height (posted 9' clearance bar)
CARWASH_CEIL_Y = 3.55
CARWASH_ROOF_Y = 3.90
CARWASH_DADO_Y = 1.50
CARWASH_OCHRE_Y = 3.55
CARWASH_CORNICE_Y = 4.15
CARWASH_PARAPET_Y = 4.45
CARWASH_CORNICE_OUT = 0.12
CARWASH_WALL_T = 0.35
CARWASH_PORTAL_WALL_T = 0.32
CARWASH_GREEN_ROOF_X = (18.25, 33.76)    # planted green roof over main wash tunnel
CARWASH_GREY_ROOF_X = (33.76, 39.44)     # light-grey membrane roof over north exit bay
CARWASH_LANE_Z = (CARWASH_PORTAL_Z[0] + CARWASH_PORTAL_Z[1]) * 0.5
CARWASH_ARCH_XS = (21.20, 26.80, 32.40)
CARWASH_BRUSH_XS = (23.80, 29.40)
CARWASH_DRYER_X = 36.60
CARWASH_LIGHT_XS = (20.00, 24.50, 29.00, 33.50, 37.80)
# Approach pay station island and overhead clearance gantry south of the portal.
PAY_ISLAND_X = (12.00, 15.80)
PAY_ISLAND_Z = (30.70, 32.00)
PAY_ISLAND_H = 0.15
CLEARANCE_GANTRY_X = 16.55
CLEARANCE_BAR_Y = 2.86

# ------------------------------------------------------------------------- pylon
# The photograph's pylon at the 19th Avenue & Lincoln Way street corner (~6.75 m
# tall, sleek matte silver-aluminum cabinet on twin galvanized legs over a low
# concrete pad, matching `01_Shell_gas_station_in_San_Francisco.jpg`).
PYLON_POS = (42.50, 1.48)
PYLON_YAW_DEG = -90.0
PYLON_W = 2.28
PYLON_D = 0.34
PYLON_CABINET_Y = (2.15, 6.75)
PYLON_LEG = 0.20
PYLON_FOOTING = 0.56
PYLON_FOOTING_H = 0.28
PYLON_PAD_W = 2.60
PYLON_PAD_D = 0.94
PYLON_PAD_H = 0.11
PYLON_DIGIT_H = 0.24
PYLON_ROWS = (("Regular", "4.45", "4.65"), ("Plus", "4.65", "4.85"), ("Premium", "4.85", "5.05"), ("Diesel", "5.19", "5.39"))
PYLON_ROW_Y = (4.30, 3.84, 3.38, 2.92)
PYLON_DIESEL_ROW = 3

# ------------------------------------------------------------------------- site
# Where the forecourt meets the sidewalk; the kerb cuts themselves are the
# street layer's, from the same OSM driveways the city data carries.
DRIVEWAY_MAIN_XS = ((9.6, 13.6), (34.1, 38.1))
# The planter along Lincoln Way, as sf-shell-19th.jpg shows it: a raised kerb
# bed with a clipped hedge, a taller concrete block at its west end carrying
# the lot light pole, tank vent risers in the bed, and white bollards.
PLANTER_X = (43.10, 44.30)
PLANTER_Z = (13.50, 19.60)
PLANTER_H = 0.22
HEDGE_H = 0.62
PLANTER_BLOCK_Z = (13.50, 14.50)
PLANTER_BLOCK_H = 0.75
BOLLARD_W = 0.16
BOLLARD_H = 0.92
# Landscape island separating the south parking stalls from the car-wash
# queuing lane (matching the aerial's planted island on the south-east side)
# and a low planted strip at the south-west boundary corner.
DRIVE_PLANTER_X = (6.40, 11.40)
DRIVE_PLANTER_Z = (29.70, 31.60)
SW_PLANTER_X = (0.65, 2.15)
SW_PLANTER_Z = (0.60, 4.30)
# The parking bays stand perpendicular to the shop's south wall (matching the
# painted stalls south of the store in the aerial, clear of the car-wash lane).
# Space, access aisle, ordinary stall.
PARKING_X = (SHOP_X[0] - 0.35 - ACCESSIBLE_SPACE_L, SHOP_X[0] - 0.35)
PARKING_ZS = (22.60, 22.60 + ACCESSIBLE_SPACE_W, 22.60 + ACCESSIBLE_SPACE_W + ACCESSIBLE_AISLE_W, 22.60 + ACCESSIBLE_SPACE_W + ACCESSIBLE_AISLE_W + STALL_W)
WHEEL_STOP_H = 0.10
WHEEL_STOP_D = 0.15
LOW_WALL_H = 0.90
LOW_WALL_T = 0.22
LOW_WALL_Z = (0.30, 37.85)
EAST_WALL_Z = (37.65, 37.87)
EAST_WALL_SOUTH_X = (0.52, CARWASH_X[0])
EAST_WALL_SOUTH_H = 1.90
EAST_WALL_NORTH_X = (CARWASH_X[1], 45.46)
EAST_WALL_NORTH_H = 0.95
# Trash enclosure tucked neatly against the south boundary wall, well clear of
# both the south 19th Ave driveway and the car-wash turnaround loop.
TRASH_X = (0.65, 2.45)
TRASH_Z = (5.00, 9.00)
TRASH_H = 1.90
EV_X = SHOP_X[0]              # wall-mounted on the shop's south wall, facing -X
EV_ZS = (PARKING_ZS[0] + 0.60, (PARKING_ZS[2] + PARKING_ZS[3]) * 0.5)
EV_SIGN_Z = PARKING_ZS[1] - 0.30   # the accessible bay's sign post, clear of its charger
EV_H = 1.90
EV_SCREEN_Y = (1.00, 1.20)    # ADA 2010 308.3.1
ICE_X = (37.30, 39.00)
ICE_Z = (SHOP_Z[0] - 0.75, SHOP_Z[0] - 0.05)
ICE_H = 1.95
PROPANE_X = (35.50, 36.90)
PROPANE_Z = (SHOP_Z[0] - 0.65, SHOP_Z[0] - 0.05)
PROPANE_H = 1.25
AIR_POS = (5.40, 2.15)
FILL_X = 33.00
FILL_ZS = (11.50, 12.70, 13.90)
VENT_X = (PLANTER_X[0] + PLANTER_X[1]) * 0.5
VENT_ZS = (16.10, 16.60, 17.10)
VENT_H = 5.15
SOLAR_ROWS = 2
SOLAR_COLS = 12
SOLAR_PANEL = (1.75, 1.05)
SOLAR_TILT_DEG = 10.0

# ----------------------------------------------------------------------- sources
SOURCES = {
    "CANOPY_X / CANOPY_Z": "the oriented box of detail building 267730627 (fuel canopy) in public/data/sf/sf-city.json.gz (12.33 m along 19th Ave x 16.22 m east-west)",
    "SHOP_RECORD_X / SHOP_RECORD_Z": "the oriented box of detail building 267730623 (convenience store + drive-through car wash) in the same file",
    "SHOP_X / SHOP_Z / SHOP_PARAPET_Y": "west 8.5 m building footprint inside record 267730623 from aerial imagery (Esri & USGS NAIP 2022) and 6.0 m parapet height from aerial shadows and sf-shell-19th.jpg",
    "CARWASH_X / CARWASH_Z / CARWASH_LANE_Z": "east 6.79 m drive-through car wash bay inside record 267730623 aligned over OSM service tunnel 1357099403 and exit 1357099398, with green sedum roof + north grey roof from aerial imagery",
    "LOT_W": "45.5 m north-south lot spanning Lincoln Way sidewalk south to 0.6 m north of neighbouring building 267730613 so the full OSM 1357099397 drive-through approach loop sits on paved concrete",
    "CANOPY_HEIGHT": "the canopy record's height in the same file",
    "CLEAR_H / FASCIA_H / BAND_TOP / YELLOW_BOT / RED_BOT": "the station's own photograph (the reference set's sf-shell-19th.jpg): 16 ft posted clearance and ~1.28 m fascia (~0.26 of clear height, matching aerial shadows)",
    "COLUMN_W / DISP_* / PYLON_* / PLANTER_*": "the same photograph and aerial imagery",
    "ACCESSIBLE_SPACE_W / _L": "california-street-standards.json `parking-accessible-space` (CBC 11B-502.2)",
    "ACCESSIBLE_AISLE_W / HATCH_SPACING / LETTER_H": "california-street-standards.json `parking-accessible-access-aisle` (CBC 11B-502.3)",
    "ACCESSIBLE_ISA_SIZE": "california-street-standards.json `parking-accessible-surface-isa` (CBC 11B-502.6.4)",
    "ACCESSIBLE_SIGN_BOTTOM / _AREA": "california-street-standards.json `parking-accessible-signs` (CBC 11B-502.6)",
    "ACCESSIBLE_CLEAR_H": "california-street-standards.json `parking-vertical-clearance-accessible` (CBC 11B-502.5)",
    "STALL_W / STALL_L": "california-street-standards.json `parking-stall-off-street-sf` (SF Planning Code Sec. 154(a))",
    "LOT_LINE_W": "the approved deviation `lot-stall-line-width` in native/eo-data/src/standards.rs",
    "DISP_KEYPAD_Y / EV_SCREEN_Y": "ADA 2010 Standards for Accessible Design 308.3.1 (side reach 380-1220 mm) and 309.3, https://www.access-board.gov/ada/ (read 2026-12-04)",
    "DISP_NOZZLE_Y": "design value, inside the ADA 2010 308.3.1 side-reach range",
    "DOOR_LEAF_W": "ADA 2010 404.2.3 (815 mm minimum clear width): a 0.95 m leaf with a 45 mm stile and a 50 mm stop leaves 0.86 m",
    "CLEAR_H": "posted 16 ft (4.88 m) clearance in sf-shell-19th.jpg",
    "everything else": "design value: the station's own architecture, fitted to this lot",
    "kerb, sidewalk, driveway aprons, street markings": "not in this asset; eo-street reads them from the same table",
}
