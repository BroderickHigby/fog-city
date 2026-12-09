# Earth Online (833 Mission St Garage) — Real-World + 1:1 Reference Visual Audit

- **Date:** 2026-12-08
- **Commit:** `64da6ba2` (plus uncommitted opt-in `--ref-lookdev` / `EO_*` / lobby geometry workspace pass)
- **Switch name:** this pass was `--photoreal` (`SF_PHOTOREAL`, `// sf:PHOTOREAL_CITY`) when the rounds below ran; it became `--ref-lookdev` (`SF_REF_LOOKDEV`, `// sf:REF_LOOKDEV_CITY`) on 2026-12-08, when PR #94's own `--photoreal` look took the name.
- **Capture settings (locked across all runs):**
  `./native/target/release/eo-app --shots <scratch>/cards-4.json --out <dir> --play-look --no-structures --no-tunnels --no-traffic-street-plan --no-shop-light --garage-structures --garage-lights --lot-cars --width 1600 --height 900`
- **Out-of-repo scratch directory:** `/Users/ziwenxu/.t3/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/antigravity-acp/brain/c8d36db7-3b7d-4df9-b0a2-9f0eb3b7dfba/ref-audit` *(never committed)*
- **Visual-gate note:** Automated tone/contrast metrics (`ref_audit.py`) and dual-conditioned AI targets are lookdev guides and regression signals only; they never substitute for an independent blind human review under `Docs/VISUAL_QUALITY_GATE.md` (whose recorded verdict remains **REJECT** for the AAA-level claim).

---

## 1. Matched Spots & Reference Provenance

| Card | Lighting / Weather | Game Pose / Location | Real-World Photo Source & License (Wikimedia Commons) | 1:1 AI Target Lock Check |
|---|---|---|---|---|
| `card1-exterior-portal` | Clear afternoon (14:30) | Mission St portal, 833 Mission St (`37.7836, -122.4046`, hdg `135.2°`) | `File:5th & Mission Garage from Moscone West, SF.jpg` — Bob Linsdell, **CC BY 3.0** (`https://commons.wikimedia.org/wiki/File:5th_%26_Mission_Garage_from_Moscone_West,_SF.jpg`) | **PASS** (100% locked camera, facade grid, cars, tree, poles, pedestrians, cracks) |
| `card2-interior-aisle-day` | Clear afternoon (14:30) | Deck 1 interior drive aisle (`1224.3, 13.0, -561.5`, hdg `46.0°`) | `File:Interior of Alewife garage during repairs, September 2022.jpg` — Pi.1415926535, **CC BY-SA 4.0** (`https://commons.wikimedia.org/wiki/File:Interior_of_Alewife_garage_during_repairs,_September_2022.jpg`) | **PASS** (100% locked camera, ceiling grid, columns `1E`, corner guards, cars) |
| `card3-lobby-closeup` | Clear afternoon (14:30) | Deck 1 lift lobby close-up (`1267.1, 12.2, -577.5`, hdg `65.4°`) | `File:Ochsner parking garage, Old Jefferson Louisiana, May 2023 - 03.jpg` — Infrogmation of New Orleans, **CC BY-SA 4.0** (`https://commons.wikimedia.org/wiki/File:Ochsner_parking_garage,_Old_Jefferson_Louisiana,_May_2023_-_03.jpg`) | **PASS** (100% locked apron, curb, cone, bollards, CMU wall, bin, coffee cup, fire cabinets) |
| `card4-aisle-night` | Clear night (22:00) | Deck 1 interior drive aisle (`1224.3, 13.0, -561.5`, hdg `46.0°`) | `File:Champions Square Garage, New Orleans 2019 - Interior 2.jpg` — Jeff Hitchcock, **CC BY 2.0** (`https://commons.wikimedia.org/wiki/File:Champions_Square_Garage,_New_Orleans_2019_-_Interior_2.jpg`) | **PASS** (100% locked camera, LEDs, beams, columns, parked cars) |

---

## 2. Quantitative Regression Profile (Baseline vs Existing-OptIn vs 1:1 Target vs Real Photo)

| Card | Baseline `p01/p05/p50/p95` (CR) | Existing-OptIn (`--cinematic-shaders --grade-retune --camera-hue`) | 1:1 AI Target `p01/p05/p50/p95` (CR) | Real-World Photo `p01/p05/p50/p95` (CR) | Headline Signal |
|---|---|---|---|---|---|
| `card1-exterior-portal` | `5/12/90/143` (11.92) · `<25%` 32.4% | `6/12/90/144` (12.00) · Sat `21.7` | `2/5/142/198` (39.60) · Warm `[1.16,1.13,0.71]` | `12/25/135/244` (9.76) · Warm `[1.09,0.94,0.97]` | **Exterior ~0.65 EV dim & cold-grey** vs both real 5th & Mission (`p50=135`) and target (`p50=142, p95=198`). |
| `card2-interior-aisle-day` | `2/9/50/108` (12.00) · `<25%` 66.3% | `2/8/48/108` (13.50) · `<25%` 68.5% | `2/7/56/144` (20.57) · `<25%` 57.0% | `17/37/108/188` (5.08) · Micro `15.87` | **Missing lustrous grazing floor specular runway** (`p95=108` vs target `144`, real `188`) and cool-grey floor tone. |
| `card3-lobby-closeup` | `5/20/89/163` (8.15) · `<25%` 34.8% | `6/21/90/166` (7.90) · `<25%` 34.5% | `6/17/101/175` (10.29) · Warm `[1.07,1.00,0.93]` | `22/50/116/213` (4.26) · Micro `13.39` | **Stainless doors & bin render as rough blotchy grey paint** instead of brushed metallic stainless; softer curb/prop contact creases; slightly dim lobby bounce (`p50=89` vs `101`). |
| `card4-aisle-night` | `2/10/79/182` (18.20) · `<25%` 33.0% | `2/10/76/182` (18.20) · `<25%` 35.9% | `0/3/29/155` (51.67) · `<25%` 74.0% | `3/7/28/114` (16.29) · `<25%` 85.0% | **Night interior 2.7× over-bright & uniformly lit** (`p50=79, <25%=33%` vs target `29/74%` and real `28/85%`); flat ceiling fill erases LED pool falloff; weak night floor specular runway. |

### Existing Opt-In A/B Findings (`--cinematic-shaders --grade-retune --camera-hue`)
- **What helped:** `--cinematic-shaders` added subtle crisp diffraction highlights on the linear ceiling LED lens (`card2`) and marginally tightened dark shadow floors (`card2` CR `12.0 -> 13.5`).
- **What failed / regressed:**
  - `card1-exterior-portal`: `p50` stayed `90`, `p95` stayed `144` (still ~0.65 EV dim vs real `p50=135, p95=244`), and saturation slightly dropped (`23.7 -> 21.7`).
  - `card3-lobby-closeup`: contrast ratio slightly *decreased* (`8.15 -> 7.90`) and stainless elevator doors / trash bin stayed flat rough grey paint.
  - `card4-aisle-night`: `p50` barely moved (`79 -> 76`, `<25%` still `35.9%` vs target `74%` / real `85%`).
- **Decision:** Do **not** blindly bundle `--cinematic-shaders`/`--grade-retune` into the new `--ref-lookdev` switch; fix the physical shader and exposure root causes cleanly behind a dedicated opt-in `--ref-lookdev` (`SF_REF_LOOKDEV` / `// sf:REF_LOOKDEV_CITY+`) contract.

---

## 3. Forensic Pixel-to-Shader Gap Table

| Card | Lane | Visual Gap (Baseline vs 1:1 Target & Real Photo) | Root Cause (`file:line`) | Severity | Switch-Gated Fix (`--ref-lookdev`) |
|---|---|---|---|---|---|
| `card4` | A (Light) | Night garage ceiling & distant bays uniformly grey-bright (`p50=79, <25%=33%`) instead of deep dark shadowed bays around bright localized LED pools (`p50~34-44, <25%~65-75%`). | `native/eo-render/src/sky_light.wgsl:973-975` (`gl_deck_e` applies `gl_gain=2.10` uniformly to ceiling soffits `GL_DECK_ALBEDO * 0.5 * (1 - n.y)` at night) & `sky_light.wgsl:686-709` (broad flat Lambertian cone). | **Critical** | Cut unlocalized night ceiling `gl_deck_e` bounce (`0.22×` at night) while keeping crisp radial localized `gl_soffit_wash` halos (`exp(-h2 * 0.65)`) and directional night downlight falloff (`pow(max(ca,0), 1.35)`) so alternating bright/dark bays match real night garage photography. |
| `card4` | C (Post) | Night indoor auto-exposure lifts dark parking decks to daytime-like mid-grey (`p50=79`), flattening LED contrast. | `native/eo-render/src/cine_post.rs:241-261` (`apply_garage_indoor` uses `t = w * day`, leaving night `cam1[2]` compensation untouched at outdoor street-night boost). | **Critical** | Under `--ref-lookdev`, apply night indoor exposure restraint (`-1.05 EV` compensation + moderated `shadow_contrast` at night inside covered decks) so unlit soffits anchor to rich dark charcoal while LED cores and floor reflections hit crisp `p95 ~ 160-185` without crushing detail (`crush < 4%`). |
| `card2`, `card4` | A (Light) + B (Surface) | Center drive-aisle floor looks matte/flat (`card2 p95=108` vs target `144`, real `188`), missing the broad continuous grazing specular reflection runway of overhead LED tubes and open perimeter skylight. | `native/eo-render/src/sky_light.wgsl:909-919` (gated strictly on `rough < 0.46` with isotropic point GGX lobe) & `native/eo-render/src/cc0.wgsl:2808-2817` (broad aisle concrete stays rough `0.50-0.78` outside narrow tire strips) & `look_light.wgsl:1141-1152` (no directional open-bay floor grazing reflection). | **Critical** | Add power-troweled concrete aisle satin sheen (`rough 0.24-0.44` along worn drive lanes vs `0.85+` dusty edges), anisotropic view-elongated linear-LED grazing streak (`sky_light.wgsl`) matching 4-ft batten geometry, and subtle open-perimeter horizon grazing Fresnel reflection (`look_light.wgsl`). |
| `card3` | B (Surface) | Elevator doors (`lift-door`) and spun-stainless lobby trash bin (`bin`) look like matte blotchy grey paint instead of brushed stainless steel with vertical specular reflections. | `native/eo-render/src/cc0.rs:360` (`painted-steel-light` routes through `blue_metal_plate` with `metal=0.0` & patchy rust albedo) & `native/eo-render/src/cc0.wgsl:1111-1128` (leaves `out_metal` near `0.0` and `out_rough ~ 0.60`). | **High** | Under `SF_REF_LOOKDEV`, detect bright neutral garage metal (`CC0_L_BLUE_METAL_PLATE` with `lum > 0.62 && sat < 0.08`), clean blotchy plate albedo to brushed stainless grain, set `out_metal = 0.88` and `out_rough = 0.22..0.34`, and add vertical open-bay directional specular sheen; also set glossy enamel roughness (`0.22..0.30`) on crimson fire extinguisher cabinets. |
| `card1` | C (Post) + B (Surface) | Exterior 833 Mission St daylight facade & street are `~0.65 EV` too dim (`p50=90, p95=143` vs real `135/244`, target `142/198`), and precast concrete reads dingy olive-grey instead of warm California sand-beige. | `native/eo-render/src/cine_post.rs:271-275,535` (outdoor clear-day exposure sits below real California midday photography) & `native/eo-render/src/cc0.wgsl:629-657` (`CC0_L_CONCRETE_WALL_008` exterior precast carries cool-grey tint and heavy grime darkening). | **High** | Under `--ref-lookdev`, open clear-day outdoor exposure key (`+0.42 EV` with generous highlight headroom keeping clip `< 0.5%`), warm exterior architectural precast concrete (`CC0_L_CONCRETE_WALL_008` outside covered decks) gently toward warm California buff sand-beige (`vec3(1.09, 1.03, 0.91)`), and sharpen warm/cool concrete & foliage contrast. |
| `card2`, `card3`, `card4` | B (Surface) + A (Light) | Interior concrete decks & lobby aprons carry sterile cool-grey cast (`[0.99, 0.99, 1.02]`), and small hero props (curb step, cone base, bollards, bin plinth, coffee cup, car tires) show slightly soft contact grounding. | `native/eo-render/src/cc0.wgsl:919-926,885-911` (neutral/cool concrete concrete deck & apron tint) & `native/eo-render/src/surfaces_ao.wgsl:135-143` (`tan_bias = 0.004` and moderate close-range macro AO). | **Medium** | Add subtle warm Portland-cement concrete deck & bounce balance (`vec3(1.05, 1.01, 0.93)`), deepen split-face CMU mortar groove relief (`CC0_L_CONCRETE_BLOCK_WALL`), and tighten close-range `surfaces_ao.wgsl` contact bias (`0.0025` inside `vd < 10 m`) + modest near-field contact contrast for curbs, bollards, cones, cups, and tires. |

---

## 4. Real-World Visual Truth Notes (From Verified Photos)

- **Card 1 (`5th & Mission Garage from Moscone West, SF.jpg`):** Real 833 Mission St precast concrete is bright **warm California sand-beige** (`p50=135, p95=244`) with crisp rectangular panel lines, strongly contrasted against **deep dark horizontal deck slits** where tiny interior ceiling LED fixtures gleam through the shadow.
- **Card 2 (`Interior of Alewife garage during repairs`):** Real weathered concrete decks are **warm sand-taupe** (never cold slate-blue) with broad **satin-glossy grazing specular sheen** reflecting overhead linear fluorescent tubes and bright open perimeter light; ceiling soffits carry localized warm-white bounce hugging each luminaire contrasted against dark drop-beam crevices.
- **Card 3 (`Ochsner parking garage elevator lobby`):** Real garage lift lobbies show **crisp specular reflections on brushed stainless elevator doors and frames**, deeply scuffed safety-yellow curb paint, dusty warm concrete aprons, and **razor-tight near-black contact shadows** directly beneath curb lips, trash bin plinths, and small objects.
- **Card 4 (`Champions Square Garage Interior 2`):** Real night garage interiors have **dramatic light-to-dark falloff** (`p50=28`, `<25%=85%`): unlit ceiling bays and far corners fall into rich dark charcoal while overhead practical fixtures throw localized ceiling rings and **long, lustrous grazing specular streaks** across the oil-burnished concrete aisle.

---

## 5. Experimental vs Pure Taste Decisions

- **Settled physically / via matched A/B rounds (Rounds 1–3):**
  - Night unlocalized `gl_deck_e` soffit bounce cut + localized `gl_soffit_wash` contrast (radiometric fix).
  - Anisotropic linear-LED grazing floor reflection + open-bay horizon Fresnel sheen (physical PBR fix).
  - Brushed metallic stainless steel (`metal = 0.88`, `rough = 0.22..0.34`) on garage elevator doors & lobby bin (physical PBR fix).
  - Outdoor California daylight headroom & warm exterior precast concrete calibration + night indoor exposure restraint.
  - Tighter near-field contact AO under curbs, tires, cones, bollards, and cups.
- **Left for owner taste sign-off:**
  - Exact night garage shadow mood (`p50 ~ 34-44` balanced readable vs `p50 ~ 28` ultra-moody target/real photo).
  - Warmth strength of interior aged concrete dust/bounce (`4200K` warm-neutral vs `5000K` cooler institutional LED).
  - Glossiness of aisle concrete grazing runway (subtle satin trowel sheen vs higher wet/oil-burnished reflection).

## 7. Implementation & Iterative Visual Convergence (Rounds 1–Final)

All changes ship behind strictly opt-in controls (`--ref-lookdev` / `--no-ref-lookdev`, default `false`; and global `EO_LIGHT_*` / `EO_FLOOR_*` / `EO_SURFACE_*` / `EO_EXPOSURE_EV` environment variables in `eo_render::light_env`, default neutral `1.0`/`0.0` with `EO_LIGHT_ENV_ACTIVE = false` compiled out).

### Iteration progression (visual critique -> fix)

1. **Round 1 -> Round 2 (`v1`):** Fixed night ceiling soffit falloff (`card4` `p50: 79->45`, `CR: 18.2->32.8`), prevented over-bright `gl_env` from lifting rough CMU walls or overhead conduits (`h_dm >= 2.25`), deepened crimson fire extinguisher cabinets, and calibrated outdoor midday headroom + warm California buff precast concrete (`card1`).
2. **Round 2 -> Round 4 (`v2`–`v4`):** Replaced faceted 12-sided trash bin, 12-sided bollards, and stepped safety cone rings with smooth 32-segment curved cylinders, 5-ring smooth rolled stainless domes, 24-segment smooth pipe bollards (`native/eo-kit/src/mesh.rs`, `native/eo-kit/src/archetypes/parking_structure.rs`), and 5 smooth continuous 20-sided tapered cone frustums (`native/eo-render/src/garage_clutter.rs`). Added 11 global `EO_*` lighting/bounce/surface environment variables (`native/eo-render/src/light_env.rs`), neutral (`1.0`/`0.0`, `EO_LIGHT_ENV_ACTIVE = false`) by default.
3. **Round 5 -> Final (`v5`–`v12`, four pipeline root causes resolved):**
   - **Root Cause 1 (`dry_flat_roof` in `look_light.wgsl`):** Covered interior kit garage decks (`rk == 5u && ng.y > 0.65`) were misclassified as outdoor tar-and-gravel flat roofs (`s.rough = max(s.rough, 0.90)`, `f0 = 0.014`). Evaluating `gl_e` before `dry_flat_roof` preserves outdoor flat roofs at matte `0.90` while letting covered garage decks (`gl_e < 0.99`) keep real concrete PBR roughness & `F0 = 0.04`.
   - **Root Cause 2 (`facade_age.wgsl:555-566` & `:734`):** `fa_apply` (called 965 lines after `cc0_surface`) unconditionally applied `bldg_roof` (`rough = max(rough, 0.78)`) and rooftop solar/zinc capping (`ng.y > 0.85`: `metal <= 0.16, rough >= 0.82`) to covered garage floors, lobby concrete aprons, and the rolled stainless dome top of the lobby trash bin, while line 734 clamped `fire-cab-glass` (`0.075`) up to `>= 0.24` (disabling `is_cab_glass`). Hoisting `fa_gl_indoor` and exempting `gl_indoor_pbr` unlocked true power-troweled concrete floor SSR, satin lobby apron reflections, metallic rolled stainless bin domes, and dark tempered fire-cabinet glass while keeping `--no-ref-lookdev` bit-identical.
   - **Root Cause 3 (5 reversed WGSL `smoothstep(hi, lo, x)` calls):** Undefined behavior returning `0.0` on Apple Metal silently disabled `burn_r`, `near_occ`, `dark_bot`, and `ceil_w_b`; replaced with strictly ordered `1.0 - smoothstep(lo, hi, x)`.
   - **Root Cause 4 (Indoor bounce & reflection calibration):** Upgraded covered-garage GTAO from 2 to 4 slices with outdoor sun-bounce suppression (`surfaces_ao.wgsl`) and depth-aware 5-tap cross-bilateral bounce smoothing (`surfaces_ao_use.wgsl`); anchored indoor bounce & reflection domes strictly to real deck light units (`open_col * gl_e`, `led_rad`); switched brushed #4 stainless steel (`lift-door`, `bin` + rolled dome) to two-scale depth-aware pre-filtered `sky_sr_brushed` gathers; keeping `CAR_RT_SSR_AT` and `CAR_RT_BASE_AT` splice markers intact.
4. **Global Vehicles, Concrete Floor & Wheel Tire Tracks, and Elevator/Lobby Overhaul (`v13`–`v22 Final`):**
   - **Global vehicle shading (`native/eo-render/src/look_light.wgsl`, `sky_light.wgsl`, `agents_draw.wgsl`):** `agents.rs` compiles with `GL_ENCLOSURE = false`, `GL_ENCLOSURE_EYE = true`, and `REF_LOOKDEV_CITY = false`, which previously caused indoor garage cars to bypass covered-deck irradiance attenuation, interior SSR protection, indoor reflection domes, indoor screen-space bounce, and 4-ft LED clearcoat reflections. Moved lean vehicle-only indoor blocks into `// sf:GARAGE_LIGHTS+` gated by `SF_REF_LOOKDEV && GL_ENCLOSURE_EYE` (stripping cleanly for `car-rt` and folding out under `--no-ref-lookdev`): covered-deck `gl_irr`, `sky_sr_interior` & `gl_rt_skip`, indoor base-coat (`rad_e`) and clearcoat (`rad_ce`) domes anchored to `gl_indoor_ref`, indoor screen-space multi-bounce (`indoor_bv`), real 4-ft linear LED tube clearcoat reflections (`gl_tube_rep` + `sky_coat_lights`), and outdoor vehicle urban-canyon horizon split + warm sunlit asphalt multi-bounce (`!gl_in_env`). Eliminated night vehicle dark self-glow (`card4 right_brown p50 = 16.0` vs baseline `47.9`) while delivering crisp clearcoat LED highlights and bumper bounce (`card4 right_blue p95 = 84.2`, `left_silver p95 = 111.1`).
   - **Real-world concrete parking floor, tire-rubber wear & full-aisle reflectivity (`native/eo-render/src/cc0.wgsl`, `look_light.wgsl`, `sky_light.wgsl`):** Swapped garage `deck-concrete` under `SF_REF_LOOKDEV` from board-formed wall concrete (`dirty_concrete`) to dual-rotated-scale 4K worn industrial concrete floor (`CC0_L_CONCRETE_FLOOR_WORN_001`) normalized to weathered warm-neutral concrete; suppressed synthetic puddle halos (`garage_wet_puddle`) and 4 m patchy roughness blotches (`swirl_lo`); fixed two reversed `smoothstep` calls in `cc0_garage_floor_decals` (`end_fade`, `turn_fade`) and added curved front-tire pull-in / back-out rubber scuff arcs swinging from the drive aisle into parking stalls; wired `tire_polish` + `dust_m` directly into floor roughness (`0.16..0.42`) with a sealer roughness gate (`sealer_r = 1.0 - smoothstep(0.38, 0.45, rough)`) keeping the raised matte lobby apron clean while giving `card2` and `card4` drive aisles a continuous foreground-to-horizon satin LED & open-bay reflection (`card4 fg_floor p95 = 147.2` vs target `149.2`).
   - **Elevator & lobby geometry, architecture & brushed-stainless shaders (`native/eo-kit/src/archetypes/parking_structure.rs`, `native/eo-render/src/garage_stalls.rs`, `garage_lights.rs`, `cc0.wgsl`, `sky_light.wgsl`, `look_light.wgsl`):**
     - *Geometry fixes:* Extended `lobby-apron` through the core wall thickness (`w0 + t`), wrapped an L-shaped safety-yellow `lobby-curb` around both front and side return edges, added a flush brushed-stainless threshold sill plate across every door opening (eliminating the floating door / glowing white slit underneath), shortened the door reveal to `5.5 cm` with non-overlapping bright brushed-stainless wrap-around jambs (`lift-trim`: `"painted-steel-light@d8dce0"`) and clean CMU `core-face` stops (zero z-fighting speckles), and replaced the single flat door + protruding black bar with two flush center-parting sliding stainless leaves (`core-door` + `core-door-r`, preserving the `core-door == 3` per-deck invariant in `eo-kit/tests/garages.rs:525` and `is_opening_part == false`) separated by a `10 mm` recessed dark reveal (`lift-reveal`).
     - *Real-world lobby hardware & lighting (matched to `card3-lobby-closeup-real.jpg`):* Painted `core-level-*` CMU walls warm off-white/cream-grey (`garage_stalls.rs`), added a glowing opal wall sconce (`lobby-sconce` + `lobby-sconce-lens`) paired with a dedicated local warm-white lobby wash light (`165 cd`, `[1.0, 0.965, 0.90]`) emitted in `garage_lights.rs::shop_entries` under `ref_lookdev()`, plus illuminated hall lanterns, brushed-stainless hall call station with up/down buttons, red enameled emergency intercom phone box, royal-blue `"ELEVATORS"` fascia, and blue validation + directory wall placards.
     - *Brushed stainless shader fixes:* Removed the `cb_k = mix(0.16, 1.65)` dark crush & `sky_sr_hit = 0.0` in `sky_light.wgsl`, removed the 90% `beam_dark` + `pow(spec_occ, 1.52)` crush in `look_light.wgsl`, and removed the `bow_x`/`bow_y` funhouse-mirror normal warp, coarse `streak_v`/`brush` barcode striping, and `lintel_sh`/`thresh_sh` `micro_ao` darkening in `cc0.wgsl`, replacing them with flat warm #4 satin brushed stainless (`metal = 0.92`, `rough = 0.21..0.28`, fine sub-mm grain). Result: `card3` near door `avg = 126.2`, top `136.0`, far door `125.1` (evenly lit warm satin stainless top-to-bottom vs `v16`'s crushed black `avg 37.8`, top `18.8`).

### Final 4-Card Diagnostics (Matched Same-Build `--no-ref-lookdev` Baseline vs Final `--ref-lookdev` v22)

| Card | Baseline `avg / p05 / p50 / p95` | Final `--ref-lookdev` v22 `avg / p05 / p50 / p95` | Target `avg / p05 / p50 / p95` | Region Highlights (v22 Final vs Target / Real Ref) |
| --- | --- | --- | --- | --- |
| `card1-exterior-portal` | `84.0 / 11.9 / 91.2 / 143.3` | `100.9 / 12.9 / 105.7 / 178.3` | `115.7 / 5.2 / 141.7 / 198.3` | Warm sunlit precast facade + deep shadowed garage bays; outdoor sedan body `avg 151.5 / p95 184.2` (base `120.7 / 149.3`) with crisp sky-over-horizon gradient & road bounce. |
| `card2-interior-aisle-day` | `55.6 / 8.6 / 49.9 / 108.0` | `63.0 / 11.8 / 54.8 / 142.9` | `65.1 / 7.3 / 55.6 / 143.9` | Mid floor `avg 91.0 / p95 138.0` (base `77.1 / 102.7`) with 4K worn concrete + tire tracks; left silver car `avg 54.7` (tgt `54.9`); right brown car `avg 30.7 / p50 22.3` (tgt `31.3`). |
| `card3-lobby-closeup` | `94.1 / 32.7 / 95.3 / 161.8` | `96.9 / 30.8 / 95.0 / 170.8` | `97.9 / 16.8 / 101.4 / 175.4` | Evenly lit warm #4 satin stainless near door `126.2` (top `136.0`) & far door `125.1`, crisp two-leaf seam, flush sill, off-white CMU (`101.6`), glowing wall sconce, blue placards, red intercom, L-curb, smooth stainless bin (`103.4`). |
| `card4-aisle-night` | `87.3 / 9.9 / 79.1 / 182.4` | `48.6 / 5.6 / 31.9 / 142.5` | `47.7 / 2.8 / 28.9 / 155.1` | Foreground floor `avg 89.9 / p95 147.2` vs tgt `77.3 / 149.2` (base `154.2 / 191.6`); right brown car `avg 24.7 / p50 16.0 / p95 63.4` (tgt `19.4 / 66.3`, base `47.9 / 141.4`); right blue `p95 84.2`, left silver `p95 111.1`. |

### Matched 1920×1080 Benchmark Delta (`--bench --check-max`, Medium, `--no-ref-lookdev` vs `--ref-lookdev` v22)

Measured on Apple M5 Ultra (Metal), 720 frames after 60 warm-up per segment (`ref-audit/bench-base-v22/bench-default-1796714399.json` vs idle `ref-audit/bench-photoreal-v22-idle/bench-default-1796715179.json`, neutral `EO_*`):

| Segment | Base Frame p50 (ms) | PR Frame p50 (ms) | Δ p50 (ms) | Base Frame p95 (ms) | PR Frame p95 (ms) | Base GPU p50 (ms) | PR GPU p50 (ms) | Δ GPU p50 (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `street_walk` *(core)* | `7.508` | `6.501` | `-1.007` | `8.896` | `7.954` | `4.611` | `4.604` | `-0.006` |
| `elevated_sweep` *(core)* | `8.147` | `7.388` | `-0.759` | `9.777` | `8.852` | `4.585` | `4.527` | `-0.058` |
| `city_overview` | `8.525` | `7.207` | `-1.318` | `9.769` | `7.653` | `4.567` | `4.263` | `-0.304` |
| `authored_street` *(core)* | `7.237` | `6.625` | `-0.612` | `8.185` | `8.164` | `4.496` | `4.515` | `+0.019` |
| `kit_street` *(core)* | `7.617` | `6.960` | `-0.656` | `10.685` | `9.991` | `4.947` | `5.065` | `+0.118` |
| `drive` | `7.175` | `6.844` | `-0.332` | `9.985` | `8.019` | `4.754` | `4.687` | `-0.067` |
| `sidewalk_walk` *(core)* | `8.520` | `8.093` | `-0.427` | `11.888` | `9.431` | `5.914` | `5.778` | `-0.135` |
| `waterfront` | `7.877` | `8.161` | `+0.284` | `8.941` | `9.264` | `5.570` | `5.576` | `+0.005` |
| `bay` | `11.128` | `9.675` | `-1.453` | `14.052` | `10.932` | `8.585` | `6.774` | `-1.811` |
| `bay_dive` | `6.690` | `7.774` | `+1.084` | `10.550` | `9.378` | `4.384` | `4.555` | `+0.172` |
| `bay_bridge` | `8.917` | `9.028` | `+0.111` | `16.597` | `10.261` | `6.574` | `5.739` | `-0.835` |
| `golden_gate` | `9.883` | `8.411` | `-1.472` | `17.412` | `9.199` | `7.322` | `5.408` | `-1.914` |
| `park` | `8.559` | `6.617` | `-1.942` | `9.779` | `7.840` | `6.323` | `4.269` | `-2.053` |
| `turn_around` | `8.910` | `7.331` | `-1.579` | `10.732` | `8.287` | `7.040` | `4.872` | `-2.168` |
| `turn_around_authored` | `7.953` | `6.134` | `-1.819` | `9.216` | `8.643` | `5.980` | `3.691` | `-2.289` |
| `rain_street_walk` | `7.607` | `7.860` | `+0.253` | `9.129` | `9.401` | `5.556` | `5.616` | `+0.060` |
| `fog_elevated_sweep` | `11.462` | `9.700` | `-1.762` | `13.055` | `11.119` | `8.400` | `6.476` | `-1.924` |
| `night_kit_street` | `10.570` | `7.445` | `-3.124` | `14.421` | `10.545` | `8.196` | `5.351` | `-2.845` |
| `night_waterfront` | `10.731` | `8.702` | `-2.029` | `12.984` | `9.722` | `8.429` | `6.386` | `-2.043` |

- Core 5-path median budget check (`< 10 ms`, CPU pump+encode+submit + GPU): **PASS** on both baseline (`7.24–8.52 ms`) and `--ref-lookdev` (`6.50–8.09 ms`, GPU delta `-0.14` to `+0.12 ms` across the 5 core paths); all 19 segments stay under `10.0 ms` median on `--ref-lookdev` (`6.13–9.70 ms`).
- Worst-frame `--check-max`: fails the documented Metal worst-frame hitch check (`native/README.md#known-failing-tests`) on both baseline (19 segments) and `--ref-lookdev` (16 segments).
- When `--ref-lookdev` is off and all `EO_*` env vars are unset, `SF_REF_LOOKDEV = false` and `EO_LIGHT_ENV_ACTIVE = false` constant-fold out of all shader passes (`0.000 ms` shader cost).

### Visual-Gate Status

Per `AGENTS.md` and `Docs/VISUAL_QUALITY_GATE.md`, automated diagnostics and 1:1 synthetic targets are regression/direction signals only — **the visual gate's recorded verdict remains `REJECT` for the AAA-level claim** until a blind human review round passes. `--ref-lookdev` remains opt-in (`false` by default).

---

## 8. 833 Mission Street Architectural Rebuild & `$aged-sign` PBR Weathering Pass

### Scope & Real-World Sources
- **Subject:** Fifth & Mission / Yerba Buena Garage, 833 Mission St, San Francisco (`OSM 156123224`).
- **Real-world references used:**
  - `File:5th & Mission Garage from Moscone West, SF.jpg` — Bob Linsdell, CC BY 3.0 (`real-833-mission-facade-zoom.png` outside the repository) for the 1958 fluted precast spandrel ribs, c. 2000 Level 6 stepped pilasters & teal crown fins, Minna St louver core lanterns, and Mission/4th St ground-floor retail storefronts.
  - SFMTA Fifth & Mission / Yerba Buena Garage facts & signage specs (`833 Mission St`, `7'-2"` Mission clearance, `6'-8"` Minna clearance, Pay-on-Foot lobbies, 6 colour-coded covered levels + open-air Level 7 rooftop deck).
  - Cahill Contractors renovation records, OSM `156123224` footprint, and California Building Code (CBC §1011 stair geometry, CBC §1008 egress lighting).
- **Generated 2D sign art (NOT real-world references):** Three orthographic aged sign plates + aligned `_albedo`, `_roughness`, `_normal`, `_metallic` maps (`sign-833-mission-main`, `sign-833-minna-exit`, `sign-833-lobby-directory`) saved outside the repository under `<artifact-dir>/aged-signs/`.

### Architectural & Shader Changes
- **Real-world 7-level geometry (`native/eo-kit/src/archetypes/parking_structure.rs`, `native/eo-kit/src/garages.rs`, `scripts/world-data/sources/sf-garage-survey.json`):**
  - 6 covered decks × `3.00 m` = `+18.00 m` open-air Level 7 rooftop deck + `1.07 m` precast parapet + `0.65 m` guardrail fence (`+19.72 m`; lift headhouses `+22.2 m`); `VERSION = 9`, `CORES_VERSION = 7`, `PARKING_STRUCTURE_VERSION = 6`.
  - Separated Mission St ramp wall (`Edge 4`) from Minna St core wall (`Edge 1`) on large garages (`length > 90 m`) so all 5 `10.4 × 3.6 m` cores fit cleanly; cut both ramp and all 5 stair shafts cleanly out of `deck-slab`, `soffit`, and `roof-slab` via `cut_band_holes()` + `core_stair_shaft()`.
  - Added drivable Level 6→7 `roof-ramp` with 3-sided concrete guards, unobstructed `"ROOF LEVEL 7  DOWN TO EXIT"` gantry sign, perimeter steel `roof-fence`, and twin-head rooftop light poles kept ≥12 m clear of the ramp mouth.
  - Built walkable CBC §1011 dogleg switchback stairs inside all 5 cores (`core-stair-tread` + `core-stair-landing` on `slot = "deck"`, safety-yellow anti-slip nosings, galvanized handrails, Minna-side landing windows, bulkhead LEDs, swung-inward 85° fire doors).
  - Added 833 Mission-specific 2-era facade (1958 fluted precast ribs, c. 2000 Level 6 crown & Minna lantern towers), Mission/4th St ground-floor retail storefront wrap, Pay-on-Foot kiosks, authentic 6-level lobby colour band (`ground-slate`, `magenta`, `purple`, `blue`, `teal`, `expansion-slate`), and flat sheet-metal (`painted-steel-light@<hex>`) exterior/interior address & clearance signs (`native/eo-render/src/garage_stalls.rs`, `garage_clutter.rs`).
- **Street excavation clipping (`native/eo-player/src/street_ground.rs`):** Clipped `eo-street` `drawn_mesh` triangles entering `extra_cuts` garage excavations so elevated 4th & Mission sidewalk/curb strips do not overhang inside the ground deck or ramp.
- **Collision & parked-car obstacles (`native/eo-app/src/garage_cars.rs`, `native/eo-app/src/garage_decks.rs`):** Registered `roof-lamp-pole`, `roof-ramp-guard`, and `pay-kiosk` OBBs and excluded decorative sign slots from drive collision.
- **Substrate-accurate `$aged-sign` PBR weathering (`native/eo-render/src/cc0.wgsl`, `native/eo-render/src/props_draw.wgsl`):** Strictly gated behind `SF_REF_LOOKDEV` (`--ref-lookdev`, default off) — per-sign hash seed, oxidized matte light-gray aluminum edge wear & flaking, discrete fastener iron-oxide vertical rust streaks, rainwater grime, sun UV chalking, roughness-first PBR contrast (`0.24` vs `0.86`), and wear-coupled night retroreflection on global street signs.

### Matched 9-Shot Captures (`--no-ref-lookdev` vs `--ref-lookdev`)
- **Command:** `./native/target/release/eo-app --shots <artifact-dir>/ref-audit/cards-8-rebuilt.json --out <dir> --play-look --no-structures --no-tunnels --no-traffic-street-plan --no-shop-light --garage-structures --garage-lights --lot-cars --width 1600 --height 900` (with `--no-ref-lookdev` vs `--ref-lookdev`).
- **Capture dirs:** `<artifact-dir>/ref-audit/rebuilt-final-baseline/` and `<artifact-dir>/ref-audit/rebuilt-final-photoreal/`.
- **Contact sheets:** `<artifact-dir>/ref-audit/rebuilt-833-mission-tour.png` and `<artifact-dir>/ref-audit/rebuilt-aged-sign-ab.png`.

| Shot | Baseline `avg / p05 / p50 / p95` | `--ref-lookdev` `avg / p05 / p50 / p95` |
| --- | --- | --- |
| `card1-exterior-mission` | `84.6 / 12 / 93 / 144` | `100.3 / 13 / 106 / 178` |
| `card1b-exterior-minna` | `89.5 / 13 / 86 / 181` | `110.3 / 15 / 107 / 200` |
| `card2-interior-aisle-day` | `55.4 / 9 / 50 / 107` | `62.9 / 12 / 55 / 141` |
| `card3-lobby-closeup` | `86.0 / 23 / 83 / 149` | `88.0 / 16 / 88 / 147` |
| `card4-aisle-night` | `86.8 / 10 / 79 / 182` | `48.5 / 6 / 31 / 142` |
| `card5-stairwell-interior` | `79.8 / 31 / 76 / 144` | `81.5 / 29 / 77 / 154` |
| `card6-rooftop-upstairs` | `101.6 / 13 / 116 / 164` | `136.0 / 26 / 153 / 203` |
| `card6b-rooftop-canopy` | `102.5 / 17 / 114 / 165` | `134.9 / 33 / 151 / 197` |
| `card7-aged-sign-closeup` | `64.1 / 11 / 59 / 121` | `91.2 / 11 / 82 / 174` |

### Matched Idle 1920×1080 Benchmark Delta (`--bench --check-max`, Medium, Rebuilt Release Binary)

Measured on Apple M5 Ultra (Metal), 720 frames after 60 warm-up per segment (`ref-audit/bench-rebuilt-base/bench-default-1796730517.json` vs `ref-audit/bench-rebuilt-photoreal/bench-default-1796730831.json`, neutral `EO_*`):

| Segment | Base Frame p50 (ms) | PR Frame p50 (ms) | Δ p50 (ms) | Base Frame p95 (ms) | PR Frame p95 (ms) | Base Max (ms) | PR Max (ms) | Base GPU p50 (ms) | PR GPU p50 (ms) | Δ GPU p50 (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `street_walk` *(core)* | `6.992` | `6.699` | `-0.293` | `8.427` | `7.871` | `11.831` | `8.787` | `4.575` | `4.638` | `+0.063` |
| `elevated_sweep` *(core)* | `8.083` | `7.281` | `-0.802` | `9.437` | `9.068` | `10.569` | `10.746` | `4.564` | `4.496` | `-0.068` |
| `city_overview` | `7.076` | `7.162` | `+0.086` | `9.057` | `8.634` | `16.311` | `13.738` | `4.224` | `4.254` | `+0.030` |
| `authored_street` *(core)* | `6.964` | `6.331` | `-0.633` | `7.937` | `7.733` | `13.130` | `8.911` | `4.462` | `4.524` | `+0.062` |
| `kit_street` *(core)* | `6.763` | `7.336` | `+0.573` | `9.909` | `10.275` | `18.526` | `12.981` | `4.909` | `5.047` | `+0.138` |
| `drive` | `6.490` | `6.498` | `+0.008` | `7.768` | `7.690` | `13.783` | `16.135` | `4.585` | `4.665` | `+0.080` |
| `sidewalk_walk` *(core)* | `7.818` | `8.052` | `+0.234` | `9.019` | `9.105` | `13.586` | `16.099` | `5.564` | `5.761` | `+0.197` |
| `waterfront` | `7.900` | `7.834` | `-0.066` | `9.115` | `9.156` | `26.595` | `13.606` | `5.523` | `5.520` | `-0.004` |
| `bay` | `9.184` | `8.743` | `-0.441` | `10.639` | `9.520` | `12.455` | `10.055` | `6.678` | `6.620` | `-0.057` |
| `bay_dive` | `6.562` | `6.640` | `+0.078` | `8.716` | `7.725` | `13.479` | `9.078` | `4.302` | `4.406` | `+0.104` |
| `bay_bridge` | `7.994` | `7.501` | `-0.493` | `8.840` | `8.333` | `9.457` | `9.013` | `5.670` | `5.695` | `+0.025` |
| `golden_gate` | `7.552` | `7.345` | `-0.207` | `8.341` | `8.253` | `11.565` | `9.031` | `5.316` | `5.383` | `+0.066` |
| `park` | `6.548` | `5.996` | `-0.552` | `8.088` | `7.131` | `14.292` | `12.804` | `4.192` | `4.228` | `+0.035` |
| `turn_around` | `6.583` | `6.517` | `-0.066` | `7.445` | `7.525` | `9.998` | `13.674` | `4.708` | `4.856` | `+0.148` |
| `turn_around_authored` | `6.191` | `5.403` | `-0.787` | `8.094` | `8.016` | `15.976` | `13.877` | `3.587` | `3.656` | `+0.069` |
| `rain_street_walk` | `8.073` | `7.401` | `-0.672` | `9.645` | `8.907` | `11.217` | `9.920` | `5.455` | `5.570` | `+0.115` |
| `fog_elevated_sweep` | `9.945` | `9.193` | `-0.752` | `11.286` | `10.343` | `16.887` | `11.552` | `6.373` | `6.402` | `+0.029` |
| `night_kit_street` | `7.501` | `7.133` | `-0.368` | `10.666` | `10.662` | `12.339` | `12.136` | `5.137` | `5.314` | `+0.177` |
| `night_waterfront` | `8.936` | `8.434` | `-0.502` | `9.997` | `9.942` | `11.018` | `11.113` | `6.327` | `6.297` | `-0.030` |

- Core 5-path median budget check (`< 10 ms`): **PASS** on both baseline (`6.763–8.083 ms`) and `--ref-lookdev` (`6.331–8.052 ms`); GPU `p50` delta is `-0.068` to `+0.197 ms` across the 5 core paths, and all 19 segments stay under `10.0 ms` median (`6.191–9.945 ms` baseline, `5.403–9.193 ms` `--ref-lookdev`).
- Worst-frame `--check-max`: fails the documented Metal worst-frame hitch check (`native/README.md#known-failing-tests`) on 17/19 segments in baseline vs 13/19 segments in `--ref-lookdev`.
- **Visual-Gate Status:** Remains **REJECT** for the AAA-level claim pending an independent blind human review round per `Docs/VISUAL_QUALITY_GATE.md`; `--ref-lookdev` remains opt-in (`false` by default).
