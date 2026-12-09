# Fogline fuel station

A hand-built fuel station for the 45.5 × 38.2 m lot on 19th Avenue at Lincoln Way,
built 1:1 to the station in the reference set's photograph `sf-shell-19th.jpg` and
aerial imagery:

- **Canopy & islands**: 12.3 × 16.2 m canopy (12.3 m along 19th Avenue, 16.2 m
  east-west) with smooth enameled sheet-metal (`enamel-metal`) soffit & white/yellow/red
  fascia with recessed aluminum panel reveal seams, specular-reflector recessed 5000K LED
  luminaires, California overhead dry-chemical fire-suppression manifolds/drops/brass
  nozzles above every dispenser, four soffit security dome cameras, posted `16' 0"`
  clearance plaques, weathered-base square columns with double-sided bay-number plaques
  (`1–8`), rainwater chases, fire-extinguisher cabinets and an Emergency Fuel Shut-Off
  station; two north-south islands with flush steel bullnose curb rails, U-shaped crash
  hoops, open-hood commercial trash/towel valets, sculpted island squeegee/towel valets,
  and four double-sided 1:1 commercial fuel dispensers (Pumps 1–8, including dedicated
  green Diesel #2 service on Pumps 7–8 with UV0 backlit LCD/CRIND UIs, FTC octane badges,
  EPP keypad, CARB Phase II nozzles & regulatory decals).
- **Convenience store exterior & lived-in interior**: 23.5 × 8.5 m, 6.0 m-tall store
  articulated with anodized horizontal reveal channels & vertical control joints, low-diffuse
  Fresnel glazing, inward-swung push-bar glass double entry doors, illuminated neon `OPEN`
  sign, framed window promo posters, `24 HOURS` decal, recessed UV0 ATM, clear-door
  bagged-ice merchandiser (`ICE`), and a two-tier welded-mesh `PROPANE EXCHANGE` cage;
  walkable sales floor with 2'×4' suspended acoustic T-bar ceiling grid, hanging category
  aisle signs, stocked UV0-labeled retail gondolas & end-caps, crystal-clear 10-door
  illuminated beverage cooler wall, focal rear-wall self-serve 8-head soda fountain,
  3-barrel frozen slushie machine, stainless coffee airpot urns & pastry showcase, and a
  slatted-wood checkout counter with dual POS terminals, acrylic sneeze guards, hot-dog
  roller grill, backlit menu board & tobacco dispenser.
- **Attached drive-through car wash**: built over OSM tunnel `1357099403` with a modular
  multi-tone sedum green roof + north grey membrane roof, backlit dark-slate menu board,
  interactive pay kiosk, chained `MAX CLEARANCE 7' 0"` gantry pipe, LED matrix `OPEN`/`GO>`
  signals, glossy wet 4K concrete deck & glazed tile dado with wispy foam runoff, bolted
  spray arches with angled brass nozzles & pressure gauges, 4 draped microfiber soft-cloth
  radial brushes, curved-hem oscillating mitter curtain, aerodynamic duckbill `TURBO DRY`
  centrifugal air dryers, and a lit windowed chemical dosing room.
- **Forecourt, landscaping & price pylon**: two-surface California forecourt (poured 4K
  concrete fueling/UST pads with dark expansion-joint caulk, bolted cast-iron API RP 1637
  5-color fill manholes & scored storefront promenade vs 4K weathered blacktop driving
  apron, subtle lane-aligned tire wear decals, south turnaround loop and flared Lincoln Way
  exit curb wings), dense multi-cluster California boxwood planter hedges with bark mulch
  & drip lines, tank vent risers, dual-cable 150 kW DC fast EV chargers with green/ADA
  stalls & rebar-pinned wheel stops, brushed-stainless Air/Water/Vac kiosk with coiled
  yellow air hose & corrugated vac hose, and the 8.2 m backlit monumental `FOGLINE` price
  pylon (`4.45⁹–5.39⁹` 7-segment LEDs + `CAR WASH OPEN` banner) at 19th Ave & Lincoln Way.

The canopy's and the shop's outlines are the city's own records for the lot
(`public/data/sf/sf-city.json.gz`, detail buildings 267730627 and 267730623), so
the model lands on the surveyed building footprints. `tools/site_report.py`
prints those records and their surroundings.

The operator's emblem and the store's name are trademarks and are not
reproduced: a neutral mark and an invented name stand in their place, at the
same size and in the same colours.

## Build

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
  --python-exit-code 1 --python scripts/blender-buildings/gas-station/build_gas_station.py -- \
  --preview tmp/gas-station-preview --views hero,aerial,pump,shopfront,bays,aisle
```

Writes `public/assets/buildings/gas-station/gas-station.glb` (`images == 0`),
the 17 deterministic UV0 PBR texture sets (14 × 512×512 PNG sets plus 3 × 4096×4096
4K scan-backed hero prop & aging sets) under
`public/assets/buildings/gas-station/textures/`, and
`public/assets/buildings/gas-station/gas-station.provenance.json`. The build is
bit-exact deterministic: repeated runs produce identical SHA-256 digests on both
the GLB and every texture file. `--night` renders the preview set at night,
`--no-export` builds without writing the GLB or textures.

## Files

| Path | What |
| --- | --- |
| `BLUEPRINT.md` | Engineering specification, dimensional schedules, UV0 aspect-lock table & photometry schedule |
| `generate_blueprint.py` | Deterministic CAD blueprint generator reading directly from `params.py` (Sheets `A-101`, `A-201`, `M-301`) |
| `params.py` | Every dimension, its source, and the lot's surveyed footprints |
| `materials.py` | The palette: 4K CC0 kit finishes, `gas-uv-*` UV0 materials, emitters, dark Fresnel glass |
| `gas_common.py` | Helpers over `market_common.py`: UV0 preservation/panels, placement, splines, export, provenance |
| `parts_site.py` | Two-surface forecourt, caulk/wear decals, UST pad, organic hedges, Air/Water/Vac, canopy, islands, dispenser placement |
| `asset_fuel_dispenser.py` | Standalone/reusable 1:1 commercial multi-product fuel dispenser hero asset (`--export`) |
| `tex_dispenser.py` | Deterministic Pillow UV0 generator (`4` sets: `gas-uv-pump-{lcd,crind,decals,valance}`) |
| `parts_carwash.py` | Attached drive-through car wash shell, modular sedum roof, portals, pay kiosk, menu board, clearance gantry |
| `asset_carwash_machine.py` | Standalone/reusable industrial tunnel car-wash machinery hero asset (`--export`) |
| `tex_carwash.py` | Deterministic Pillow UV0 generator (`4` sets: `gas-uv-wash-{menu,kiosk,signs,floor}`) |
| `parts_buildings.py` | Convenience store exterior & interior, EV fast chargers, ice/propane stations, backlit price pylon, props |
| `props/` | Standalone 4K photoreal Blender Hero Prop Library (`8` modular assets + `build_props_library.py` Cycles lookdev exporter) |
| `tex_props.py` | Deterministic 4K (4096×4096) scan-backed UV0 PBR generator (`2` sets: `gas-uv-props-{litter,service}`) |
| `parts_aging.py` | Hyper-detail aging & storytelling instancing `props/*` and 4K `gas-uv-station-aging` decals |
| `tex_station.py` | Deterministic Pillow UV0 generator (`7` sets: `gas-uv-{shop-posters,shop-posters-lit,shop-retail,ev-air,pylon,forecourt-wear}` at 512 px + 4K `gas-uv-station-aging`) |
| `preview.py` | Cycles preview renders from the built scene |
| `build_gas_station.py` | Entry point: run `tex_*.py` via `mc.pillow_python()`, build, join, export, provenance, previews |
| `tools/site_report.py` | Prints a fuel record's surroundings from the city data |

## Materials & UV0 Textures

- **4K CC0 architectural & machinery finishes**: Every exterior architectural surface,
  pavement, sheet metal, stainless, diamond plate, rubber, cloth, tile, and solar panel
  is named after a kit finish in `native/eo-assets/data/kit-material-specs.json` or an
  opt-in station finish registered in `eo_app::gas_station::extend_kit()` (`solar-panel`,
  `brushed-stainless`, `diamond-plate`, `enamel-metal`, `molded-rubber`, `wash-cloth`,
  `forecourt-asphalt`, `wet-concrete`, `wet-wash-tile`), routed through
  `eo_render::cc0::kit_class()` only when `--gas-station` is active.
- **Deterministic UV0 PBR texture sets (`17` sets, including `3` native 4K 4096×4096 hero sheets)**:
  `build_gas_station.py` invokes `tex_station.py`, `tex_dispenser.py`, `tex_carwash.py`,
  and `tex_props.py` under `mc.pillow_python()`. Fourteen signage/graphic sets write 512×512
  RGBA8 PNG triplets; three hero aging & prop sets (`gas-uv-props-litter`, `gas-uv-props-service`,
  and `gas-uv-station-aging`) composite verified 4K CC0-1.0 photographic scans (`Cardboard004`,
  `Plastic006`, `Plastic018B`, `Paper003`, `Foil003`, `Metal049A`, `forest_leaves_04`,
  `ChewingGum001`, `SurfaceImperfections002/008`, `TireTracks001`, `Leaking008`, `gravel_floor_03`)
  at native 4096×4096 resolution and upload through the opt-in 4K BC7/BC5 CC0 GPU pipeline
  (`eo_render::cc0::set_uv4k_materials`, falling back to 512×512 when `--no-cc0` is set).
  Every texture file is recorded with SHA-256/byte digests in `gas-station.provenance.json`
  and hash-verified at load by `eo_app::gas_station`.
- **Glazing & emitters**: Glass is `glass-station-*` (low dark diffuse base, blended
  with Fresnel clearcoat so the modelled interior shows through instead of a synthetic
  kit room box); kit-named materials never emit, so direct light fixtures and 7-segment
  LEDs use `gas-*` factor emitters.

## Dimensions

`params.py` reads every value a California standard fixes from
`scripts/world-data/sources/california-street-standards.json` and the approved
deviation `lot-stall-line-width` from `native/eo-data/src/standards.rs`; a
missing value stops the build. Accessibility dimensions the federal ADA
Standards fix and the California table does not carry are cited in
`params.SOURCES`. Everything else is a design value, labelled as such.

The kerb, the sidewalk, the driveway aprons and every street marking are not in
this asset: `eo-street` builds them from the same table.
