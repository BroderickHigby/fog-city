# Public art on the Embarcadero

Three real works stand beside the drive from the Ferry Building to Broadway. This module draws them
at their verified places and published sizes:

- the **Promenade Ribbon**, a white paving strip with a glass centre down the bay-side promenade;
- **Coralee**, a mermaid of recycled metal and glass at Pier ½;
- **Got Framed**, a golden picture frame at the landward end of Pier 7.

The figure, metalwork, glass and other installations are built in code. The near mask uses simplified anatomical geometry from the project’s [MIT-licensed Rocketbox crowd](../../assets/imports/rocketbox-crowd/LICENSE.md), with original bronze shading. The [mask builder](../../scripts/qa/asset-reviews/build-coralee-mask.mjs) reproduces it from the shipped character mesh.
Status and placements were checked on 2026-11-26 (`catalog.mjs` `VERIFIED`).

## Use

```js
import {createPublicArt} from './public-art/index.js';

// After loadWorld(). Synchronous; it loads no files.
const art=createPublicArt(scene,{world,quality:low?'low':'high',shadows:!low});

// In applyWeather():
art.setWeather(weather);

// Each frame:
art.update(camera.position);          // or the car: anything with x and z

// Optional: the cab meets the sculptures' solid parts.
[...street.nearby(car), ...art.nearby(car), ...parked.nearby(car)]
```

| Option | Meaning |
| --- | --- |
| `world` | The sim world from `loadWorld()`, for the drawn ground |
| `ground` | `(x,z) => height` of the drawn ground (default `meshGroundHeight(world,x,z)`) |
| `quality` | `'low'` shortens the detail and cull radii and drops shadows |
| `shadows` | Near models cast shadows (default `true`) |
| `include` | Installation ids to place (default all three). Unknown ids throw. |
| `ribbonLight` | Lights the ribbon's glass at dusk and in fog (default `false`, see Status) |

`art.nearby(p,reach)` gives solid circles in the cab's contact form `{x,z,r,person:false}`.
`art.obstacles()` gives the same circles as `{kind:'fixture'}` for walkers. `art.anchors()` and
`art.views()` give each sculpture's world position and a viewing pose. `art.info()` reports level
of detail, draws, weather and triangles. `art.dispose()` removes everything and frees GPU memory.

## The works

| Work | Artists | Status | Where | Form and size |
| --- | --- | --- | --- | --- |
| Promenade Ribbon (1996) | Vito Acconci, Stanley Saitowitz, Barbara Stauffacher Solomon (the Port lists "Barbara Solomon") | Permanent, Port of San Francisco | The Embarcadero promenade, North Point to Townsend St. Drawn from the Ferry Building to Broadway. | A 5 ft (1.524 m) strip of white paving with an 8 in (0.203 m) glass strip in its centre |
| Coralee (2022) | Dana Albany | Temporary, Big Art Loop Portside | Pier ½, between the Ferry Building and Pier 1 | An 18 ft (5.49 m) mermaid of recycled metals with fused recycled-glass scales, on a dark steel plate |
| Got Framed | NiNo Alicea (El NiNo) | Temporary, Big Art Loop Portside | Landward end of Pier 7, foot of Broadway | A 12 ft (3.66 m) golden ornamental frame, deep enough to step into, lit inside at night |

### Sources

- [Port of San Francisco, Art at the Port](https://www.sfport.com/visit/art-port): the Promenade
  Ribbon as permanent art, its extent, size and materials.
- [Port news, 2026-09-08, Waterfront Walkabout](https://www.sfport.com/about/news/new-waterfront-walkabout-event-series-brings-san-franciscos-big-art-loop-portside):
  Coralee at Pier 1/2 and Got Framed at Pier 7, with walkabout evenings to 2026-11-19.
- [Port news, 2025-10-20, Big Art Loop Portside](https://www.sfport.com/about/news/big-art-loop-portside-port-san-francisco-partners-big-art-loop):
  the 12 ft frame and Coralee's materials.
- [Stanley Saitowitz | Natoma Architects, Embarcadero Ribbon](https://www.saitowitz.com/embarcadero-ribbon):
  the 5 ft strip, the 8 in glass and its fibre optic light.
- [Big Art Loop, Coralee](https://www.bigartloop.org/coralee) and
  [Got Framed](https://www.bigartloop.org/got-framed): "ON DISPLAY NOW", installation months.
- [KQED, 2025-09-30](https://www.kqed.org/arts/13981940/big-art-loop-burning-man-san-francisco-sijbrandij-foundation),
  [SFist, 2025-09-30](https://sfist.com/2025/09/30/mermaid-sculpture-unveiled-next-to-sfs-ferry-building),
  [Maker Faire entry](https://makerfaire.com/maker/entry/77012/): Coralee's size, materials and history.
- [Big Art Loop route map](https://www.google.com/maps/d/u/0/viewer?mid=1kDqQMcpTsD7Sbgz4hJCAWOx-B5lytZE):
  the organizer's pins. Only the pin coordinates were read; no map imagery or basemap data is used.

### Checked and not placed

| Work | Why not |
| --- | --- |
| Echoes (Mathias Gmachl), WETA Plaza | The citywide gallery places this work on the open stepped plaza south of the Ferry Building. |
| Corpus (Michael Christian), Pier 14 | South of the Ferry Building, outside this stretch |
| Barnacles (Surface Design), Piers 9 to 15 | North of Broadway |
| Mareas (Ana Teresa Fernández), Pier 27 | North of Broadway |
| Cupid's Span (van Bruggen, Oldenburg), Rincon Park | South of the drive start |
| R-Evolution (Marco Cochrane) | Already shipped as a landmark (`content/landmarks.json`) |

## Status

- **Coralee and Got Framed are loans.** No end date is published. KQED gave Coralee "through
  September 2026"; the Port still listed both for the 2026-11-19 walkabout, and bigartloop.org
  shows both "ON DISPLAY NOW". Recheck both before each release. Remove one with `include`.
- **The ribbon's light is not confirmed.** The design lit the glass with fibre optic cable. No
  2026 source confirms that it works; reports describe it as dark. The glass is drawn unlit unless
  `ribbonLight` is set.
- **Raised parts of the ribbon are not drawn.** The design rises in places into walls, benches and
  bollards. No source places one on this stretch, so only the flush strip is drawn.

## Calibration

Coordinates are Fog City metres (`src/geo/project.ts`). Route metres below are on the corrected
route of 2026-11-26 and are for reading only; the module places by world position.

| Work | World x, z | Facing | Route metre, metres right | How placed | Accuracy |
| --- | --- | --- | --- | --- | --- |
| Coralee | -85.71, -103.46 | 234° (toward the road) | 353.7, 21.3 | Organizer pin as published. Facing and long axis from organizer photos: she faces the road, tail to the north. | ±5 m, ±20° |
| Got Framed | -266.15, -358.04 | 233.78° (along Pier 7) | 666.0, 24.0 | On the Pier 7 centreline, 5 m landward of the pier end in the DataSF footprint `201006.0000855`. 7.3 m and 4.9 m from the two organizer pins. | ±5 m, ±5° |
| Ribbon | `ribbon-trace.mjs` | – | 110 to 760, 12.7 to 16.4 | Traced on the orthophoto below | ±0.6 m |

**Ribbon trace.** USDA FSA NAIP orthophoto tile `m_3712213_se_10_060_20220518` (acquired
2022-05-18, 0.6 m), from the USGS The National Map ImageServer `USGSNAIPImagery`. Public domain
(US Government work). The request box and the file's SHA-256 are in `RIBBON_PHOTO`. The photo was
sampled across the promenade every 5 m with a matched filter for a 1.5 m bright strip. A continuity
pass picked one line, which was smoothed and simplified to 25 points. In front of the Ferry Building
the strip runs 15.2 to 16.4 m right of the route. Past the building's north corner it steps in to
12.7 to 14.0 m. The photo predates both loans, so it was used only for the ribbon and the pier.

**Heights.** Each sculpture stands at the mean drawn ground under its solid circles. The ground
varies less than 0.3 m under each. The ribbon follows the drawn ground at 2 cm (the glass at
2.4 cm) with skirts 5 cm below it.

**Sizes.** Published: the ribbon's 5 ft and 8 in, Coralee's 18 ft length, the frame's 12 ft
height. Estimated from organizer photo proportions against those figures (`dims` and `estimated`
in `catalog.mjs`): Coralee's 3.5 m height and 2.2 m head top, and the frame's 4.3 m width, 0.9 m
depth and 3.0 by 2.7 m opening.

## Models

`models.js` builds each work from swept tubes, extrusions and simple solids:

- **Ribbon:** two draped meshes, paving and glass, 1.5 m stations (about 4,300 triangles).
- **Coralee:** bronze mask, welded curls, chased plates and root fingers. Brass-bordered glass inlays
  follow the tail into two pierced flukes. Near model about 11,100
  triangles in two draws, far model about 1,400 in one.
- **Got Framed:** an extruded frame with original scrollwork and a bead row on both faces, and a
  separate lit inner return. Near about 8,400 triangles, far 40; two draws each.

The organizer photos (credits: Masaki Omori, @iromo_, Building 180) were viewed for pose, proportion
and colour only. They were not traced, sampled, projected or shipped. The scrollwork, mosaic layout
and ornaments are authored here. The base face topology comes from the project's Rocketbox mesh.

**Rights.** The ribbon and both sculptures are works of art under copyright. US freedom of
panorama covers buildings, not sculpture. These are simplified depictions in a game, but a
recognisable copy may still need each artist's permission before public release. That decision is
the owner's. `include` can drop any work.

## Budget

- At most 6 draw calls (ribbon 2, Coralee 1 or 2, frame 2), plus shadow passes for near models.
- About 23,800 triangles with everything near; about 5,800 with both sculptures far.
- Near model within 110 m of the viewer (leaves at 125 m), far model within 700 m (leaves at
  760 m), hidden beyond. The ribbon is hidden 960 m from its nearest point. Low quality: 70, 450
  and 650 m.
- No textures, lights, render targets or per-frame allocation. Building everything takes about
  35 ms once.

## Known limits

- The figure is a stylised depiction. The face has no features beyond the nose.
- Got Framed's surface is gold paint or plate; the material is not published.

## Check

```sh
node --test waterfront/public-art/public-art.spec-node.mjs
```

## Citywide Big Art Loop

The waterfront game registers all 29 distinct installations listed as current in the [organizer’s gallery](https://www.bigartloop.org/art) and [published map](https://www.bigartloop.org/map) on November 26, 2026. Golden Gate Park and Sunset Dunes works have pedestrian viewpoints and nearby driving starts. A direct link can open any entry with its catalog ID, for example `?sight=launch-intention`. **Next view** advances the gallery, while **Take the wheel** starts on the corresponding street.

[The catalog](loop-catalog.mjs) supplies the organizer’s map pin, maker credit and primary installation reference for each sculpture. The [Portside and Marina forms](port-models.js) and [park forms](park-models.js) are original game geometry based on the reference images. The Marina Green [Launch Intention](https://www.bigartloop.org/griffin-loop-launch-intention) is the 25-foot installation. The [WETA Plaza site plan](https://www.sfport.com/media/9504/download) and [Echoes installation photos](https://www.bigartloop.org/echoes-a-voice-from-uncharted-waters) informed the open stepped seating at the ferry terminal. Sculpture angles, small details and unpublished dimensions are visual estimates. Each of the 27 newly modeled sculptures uses one draw call. The game builds its near and distant meshes on demand and uses the low mesh for bumper contacts.

Naga’s map marker denotes the approach. Its in-game body extends through Rainbow Falls Pond, behind JFK Promenade. The surface follows [OpenStreetMap contributors’ pond outline](https://www.openstreetmap.org/way/367762681) and [the organizer’s on-site photographs](https://www.bigartloop.org/naga). Pond outline data © OpenStreetMap contributors, licensed under the [Open Database License](https://www.openstreetmap.org/copyright).
