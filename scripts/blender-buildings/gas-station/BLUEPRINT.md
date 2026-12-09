# Fogline Fuel Station — Architectural & Mechanical Blueprint Specification

Single-source-of-truth engineering blueprint for the opt-in `--gas-station` site at **19th Avenue & Lincoln Way, San Francisco** (lot `45.50 m × 38.20 m`, anchored on surveyed city records `267730627` fuel canopy and `267730623` convenience store + drive-through car wash).

All dimensions below are read directly from [`params.py`](params.py) and verified deterministically by [`generate_blueprint.py`](generate_blueprint.py). No literal dimension in any builder module may diverge from this blueprint.

---

## Coordinate Frame (Model Local, Right-Handed, +Y Up)

| Axis | Direction | Origin |
| --- | --- | --- |
| `+X` | North along 19th Avenue (toward Lincoln Way) | `X = 0.00 m` at south lot line (`0.60 m` north of neighboring building `267730613`) |
| `+Y` | Vertical up | `Y = 0.00 m` at top of forecourt slab (tilted smoothly at runtime to match street ground plane) |
| `+Z` | East into the lot from 19th Avenue | `Z = 0.00 m` at west property line (19th Ave public sidewalk is `Z < 0`) |

---

## Sheet A-101 — Site Plan & Civil Schedule

| Zone / Element | X Span (m) | Z Span (m) | Elevation / Height (m) | Standard / Source |
| --- | --- | --- | --- | --- |
| Total paved lot | `0.00 .. 45.50` | `0.00 .. 38.20` | `Y = 0.00` (`0.16 m` slab) | Surveyed lot fitted to `267730627` & `267730623` |
| Poured concrete canopy pad | `15.00 .. 30.00` | `0.00 .. 18.00` | `Y = 0.00`, `3.0 m` saw-cut grid | Two-surface CA forecourt standard |
| Poured concrete UST tank pad | `30.00 .. 36.00` | `9.00 .. 18.00` | `Y = 0.00`, 5 API RP 1637 manholes at `X=33.0` | API RP 1637 / CA SWRCB |
| Scored storefront promenade | `15.00 .. 42.00` | `19.50 .. 22.50` | `Y = +0.002`, `1.5–2.0 m` control joints | ADA 2010 accessible route |
| Weathered blacktop apron & loop | Remaining lot | Remaining lot | `Y = 0.00`, rolled 4K asphalt | Seamless drive-through approach loop |
| Fuel canopy footprint | `16.435 .. 28.765` (`12.33 m`) | `0.59 .. 16.81` (`16.22 m`) | Clear `4.88 m` (`16' 0"`), fascia top `6.16 m` | OSM record `267730627` + posted `16' 0"` |
| West pump island (Pumps 5–8) | `17.45 .. 27.75` (`10.30 m`) | `4.05 .. 5.35` (`1.30 m`, `cz=4.70`) | Curb `H = 0.15 m`, bullnose ends | `8.00 m` center-to-center lane spacing |
| East pump island (Pumps 1–4) | `17.45 .. 27.75` (`10.30 m`) | `12.05 .. 13.35` (`1.30 m`, `cz=12.70`) | Curb `H = 0.15 m`, bullnose ends | Two-sided 4-bay fueling configuration |
| Convenience store ("Fogline Market") | `16.23 .. 39.76` (`23.53 m`) | `22.11 .. 30.61` (`8.50 m`) | Parapet `6.00 m`, roof `4.60 m`, ceiling `3.10 m` | West half of OSM record `267730623` |
| Drive-through car wash | `17.90 .. 39.76` (`21.86 m`) | `30.61 .. 37.40` (`6.79 m`) | Parapet `4.45 m`, clear portal `3.80 × 3.10 m` | East half of `267730623` over OSM tunnel `1357099403` |
| Price pylon (19th & Lincoln corner) | `X = 42.30` | `Z = 2.60` | Cabinet `3.00 .. 8.20 m` (`2.48 × 0.44 m`) | Corner arterial visibility |
| Accessible + EV parking bays | `10.39 .. 15.88` | `22.60 .. 30.00` | Dual 150 kW wall pedestals at `X = 16.23` | CBC 11B-502 & SF Planning Code Sec. 154(a) |
| Air / Water / Vacuum island | `X = 7.20` | `Z = 2.20` | Pedestal `H = 1.62 m`, yellow bollards | Free CA customer air/water compliance (BPC §13651) |
| Lincoln Way planter & vent risers | `43.10 .. 44.30` | `11.60 .. 18.20` | Curb `0.22 m`, boxwood `0.62 m`, vents `3.60 m` | Multi-cluster California coastal boxwood |

---

## Sheet A-201 — Canopy, Storefront & Column Architecture

- **Canopy Structure**:
  - Clear soffit underside: `4.88 m` (`16' 0"`), paneled in `1.5 m` white enameled aluminum (`enamel-metal`, 4K `Metal029`, recessed `6 mm` reveal seams — zero stucco bump).
  - Fascia height: `1.28 m` (`4.88 .. 6.16 m`), anodized top coping + lower drip trim + yellow (`0.72 m`) and crimson (`0.17 m`) enamel bands.
  - Lighting grid: `4 × 5 = 20` recessed prismatic LED luminaires (`0.30 × 1.10 m`, 5000K).
  - Fire suppression: red Schedule-40 overhead dry-chemical manifold (`Y = 4.815 m`) with twin brass fusible-link drop nozzles straddling every dispenser bay + 4 corner weatherproof security dome cameras.
- **Canopy Columns (`4 × square steel`, `0.38 × 0.38 m`)**:
  - Positions: `X ∈ {20.60, 24.60}`, `Z ∈ {4.70, 12.70}`.
  - Weathered bolted baseplate (`0.52 m` square) + scuff collar (`0.34 m`) + reveal bands (`1.55 m`, `3.10 m`).
  - **Column bay-number plaques**: `0.24 m` (`9.5"`) square yellow framed plaques mounted at `Y = 2.52 .. 2.76 m` — cleanly **+0.14 m above** the `2.38 m` dispenser canopy valance so column signage never clashes with dispenser pump numbers while remaining uncropped in dispenser-height framing.
  - Emergency Fuel Shut-Off station on NE column (`iz=1, ix=1`): UV0 placard (`1.56..1.77 m`) + hooded red mushroom push-button (`1.24..1.50 m`).
- **Storefront & Lived-In Interior**:
  - Aluminum curtain-wall glazing (`Y = 0.16 .. 2.55 m`), inward-swung `85°` double doors (`1.90 × 2.15 m`, ADA clear `0.86 m` per leaf), outdoor bagged `ICE` chest (`1.70 × 0.70 × 1.95 m`), steel mesh `PROPANE EXCHANGE` cage (`1.40 × 0.60 × 1.25 m`), outdoor ATM alcove.
  - Interior: `2'×4'` acoustic tile grid (`Y = 3.10 m`), 4 stocked retail gondolas (`1.52 m` tall) with UV0 product/price strips, 10-door lit glass beverage cooler wall (`2.42 m`), focal wood-clad coffee/fountain/slushie/grill bar, POS counter with acrylic sneeze guard & backwall.

---

## Sheet M-301 — 1:1 Commercial Fuel Dispenser (Gilbarco Encore 700 S / FTC 16 CFR Part 306)

Built in local coordinates (`+X / -X` customer faces, `Z` width, `Y = 0` on top of the `0.15 m` island curb; placed rotated `yaw = 90°` on each island).

### Overall Envelope

| Parameter | Metric | Imperial | Reference |
| --- | --- | --- | --- |
| Overall Height (`DISP_H`) | `2.380 m` | `93.7 in` | Gilbarco Encore 700 S `MDE-3802` |
| Pedestal Width (`DISP_W`) | `1.060 m` | `41.7 in` | Gilbarco Encore 700 S (`41.6 in`) |
| Cabinet Depth (`DISP_D`) | `0.580 m` | `22.8 in` | Gilbarco Encore 700 S (`21.5–23.6 in`) |
| Sleek Valance Width (`DISP_VALANCE_W`) | `1.240 m` | `48.8 in` | `90 mm` shoulder overhang per side |
| Valance Depth (`DISP_VALANCE_D`) | `0.640 m` | `25.2 in` | Flush wrap-around housing |
| Valance Height (`2.04 .. 2.38 m`) | `0.340 m` | `13.4 in` | Commercial valance band |
| Twin Columns (`|Z| = 0.355 .. 0.530 m`) | `0.175 m` each | `6.9 in` | Houses recessed CARB nozzle boots |
| Central Electronics Bay (`Z = -0.355 .. +0.355 m`) | `0.710 m` | `28.0 in` | Houses grades, CRIND, and register |

### Vertical Ergonomic Zoning & 1:1 Aspect-Locked UV0 Schedule

Every UV0 graphic plate is aspect-locked to **< 0.5% geometric distortion** (zero stretched numerals or squished LCDs):

| Vertical Zone (Island Local `Y`) | Component | Physical Quad (W × H) | Atlas Tile (`1024 px` grid) | Aspect Match |
| --- | --- | --- | --- | --- |
| `0.000 .. 0.080 m` | Diamond-plate sump + rubber kickplate + drip lip | `1.096 × 0.080 m` | 4K `DiamondPlate008C` + `Rubber004` | 4K CC0 |
| `0.080 .. 0.840 m` | Tall lower hydraulic cabinet + cam lock + louvers | Door UV `0.970 × 0.736 m` | `lower_door` `528 × 400 px` | `1.318` vs `1.320` (`0.15%`) |
| `0.852 .. 1.092 m` | **Uniform Grade Selector Row** (identical size on 3-grade & 4-grade!) | Bay `0.124 × 0.232 m` | — | 3-grade `u = ±0.146, 0`; 4-grade `u = ±0.207, ±0.069` |
| `↳ 1.038 .. 1.076 m` | Backlit 4-digit PPU LCD (`4.45⁹`..`5.19⁹`) | `0.102 × 0.038 m` | `ppu_*` `312 × 116 px` | `2.684` vs `2.690` (`0.2%`) |
| `↳ 0.876 .. 0.994 m` | **FTC 16 CFR 306 Octane Badge + PUSH** (`87`/`89`/`91`/`DSL`) | `0.090 × 0.118 m` (FTC inner `76 × 64 mm` = `3.0" × 2.5"`) | `octane_*` `256 × 336 px` | `0.763` vs `0.762` (`0.1%`) |
| `↳ 1.000 .. 1.016 m` | 5-LED Active Grade Lens Bar | `0.088 × 0.016 m` | `leds_on/off` `440 × 80 px` | `5.500` vs `5.500` (`0.0%`) |
| `1.094 .. 1.430 m` | **Recessed CRIND Payment Bay** (`46 mm` setback) | — | — | ADA 2010 `308.3.1` reach zone |
| `↳ 1.202 .. 1.402 m` | 10.4" Backlit Color ATM/CRIND Screen + 8 soft-keys | `0.220 × 0.200 m` | `crind_*` `512 × 466 px` | `1.100` vs `1.099` (`0.1%`) |
| `↳ 1.168 .. 1.304 m` | Shielded 4×4 Stainless PCI EPP PIN Keypad + tactile `5` | `0.116 × 0.136 m` | `epp_keypad` `296 × 348 px` | `0.853` vs `0.851` (`0.2%`) |
| `↳ 1.326 .. 1.408 m` | Contactless NFC Tap Pad | `0.118 × 0.080 m` | `nfc_pad` `512 × 348 px` | `1.475` vs `1.471` (`0.3%`) |
| `↳ 1.204 .. 1.298 m` | Chrome EMV Chip Reader Throat | `0.118 × 0.094 m` | `emv_bezel` `512 × 408 px` | `1.255` vs `1.255` (`0.0%`) |
| `1.432 .. 1.620 m` | **Eye-Level Backlit Register Brow** | — | — | Flush with columns |
| `↳ 1.454 .. 1.594 m` | Backlit `THIS SALE $ / GALLONS` LCD | `0.464 × 0.140 m` | `reg_1..8` `512 × 154 px` | `3.314` vs `3.325` (`0.3%`) |
| `↳ 1.498 .. 1.594 m` | Compact Pump Position Tag (`1`..`8`, `56 mm` numeral) | `0.118 × 0.096 m` | 3D beveled text + enamel tag | Restrained scale |
| `1.620 .. 2.040 m` | Open-air portal + double-sided `CAR WASH` promo topper | `0.520 × 0.276 m` | `promo_topper` `640 × 340 px` | `1.884` vs `1.882` (`0.1%`) |
| `2.040 .. 2.380 m` | **Sleek Curved Canopy Valance** (`1.24 × 0.64 m`) | `0.900 × 0.258 m` | `valance_main` `1024 × 294 px` | `3.488` vs `3.483` (`0.15%`) |
| `↳ 2.138 m` | Valance Pump Numeral (crimson tab) | `0.135 m` numeral height | 3D beveled white text | Balanced commercial scale |
| `0.850 .. 1.310 m` | Front-recessed CARB EVR Phase II Nozzle Boot & Coaxial Hose | `0.156 × 0.460 m` pocket | 6-pleat bellows + brass swivel | `hose_u = ±0.505` valance drop |

---

## Sheet M-302 — Drive-Through Car Wash Tunnel & Equipment

- Footprint: `X = 17.90 .. 39.76 m` (`21.86 m` long), `Z = 30.61 .. 37.40 m` (`6.79 m` wide), tunnel center `Z = 34.65 m`.
- Mechanical/chemical dosing room (`Z = 30.61 .. 32.25 m`) separated by wet ceramic tile + viewing window showing translucent chemical drums & PLC telemetry panel.
- Clear drivable envelope: `3.80 m` wide × `3.10 m` portal height (`2.86 m` chained `MAX CLEARANCE 7' 0"` gantry at `X = 16.55 m`).
- Equipment sequence south → north: pay island (`X = 12.00 .. 15.80 m`, dark-slate backlit menu `$18 / $15 / $11` + touchscreen pay kiosk) → clearance gantry → Pre-Soak arch (`21.20 m`) → Front feathered microfiber brushes (`23.80 m`) → Triple Foam arch (`26.80 m`) + oscillating mitter curtain → Rear feathered brushes (`29.40 m`) → Spot-Free Rinse arch (`32.40 m`) → Triple spiral-scroll `TURBO DRY` blowers (`36.60 m`) → Lincoln Way exit (`39.76 m`) with `GO>` matrix signal.
- Roof zones: planted multi-tone sedum green roof (`X = 18.25 .. 33.76 m`) + light-grey membrane exit roof (`X = 33.76 .. 39.44 m`).

---

## Material, Photometry & `$game-cinematic` Lookdev Schedule

- **4K CC0 PBR Sets (opt-in `--gas-station` only: `56` sets vs `51` default)**:
  - Shared architectural concrete/stucco/masonry + 5 dedicated ambientCG 4K industrial sets (`Metal049A` brushed stainless, `DiamondPlate008C` sump/grates, `Metal029` smooth satin architectural enamel, `Rubber004` molded boots/hoses, `Fabric030` microfiber wash brushes) + `clean_asphalt` multi-scale weathered blacktop + `wet-concrete` / `wet-wash-tile` glossy wet car-wash surfaces.
- **14 Deterministic UV0 PBR Graphic Sets (`42` 512×512 RGBA8 PNGs, hash-verified in `gas-station.provenance.json`)**:
  - `tex_dispenser.py` (4 sets), `tex_carwash.py` (5 sets), `tex_station.py` (5 sets).
- **Cinematic Photometry Hierarchy**:
  - Canopy LEDs: crisp `5200K` neutral-cool downlights over concrete fueling pad (`10.5 m` reach).
  - Convenience store interior: warm `3400K` welcoming glow spilling through dark-tinted Fresnel glass onto the promenade.
  - Car wash tunnel: crisp `6200K` cool industrial LED strips reflected in glossy wet concrete (`F_WET_SURFACE` + Lagarde specular occlusion) against amber/gold `TURBO DRY` & warm entry menu accents.
  - Forecourt perimeter: motivated approach spill over pay kiosk, south turnaround lane, EV chargers, Air/Water tower, and corner pylon apron.
- **Regenerate Visual Blueprint Sheets**:
  ```sh
  python3 scripts/blender-buildings/gas-station/generate_blueprint.py --out tmp/gas-station/blueprint
  ```
