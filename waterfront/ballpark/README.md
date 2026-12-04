# The ballpark at King St and 3rd St

Oracle Park and its waterfront edge on McCovey Cove, as you reach it on the south drive. The
geometry is original and built in code from a traced site plan:

- the field and an open seating bowl that wraps from the left-field pole round home plate to the
  right-field corner;
- brick street halls on King St, Willie Mays Plaza and 3rd St, with tall green steel window bays;
- the two 122 ft clock towers and the two 47 ft towers;
- the 24 ft right-field brick wall with five arches, and the cream arcade on the cove;
- the exposed steel of the upper deck, five light standards and the centre-field videoboard;
- Willie Mays Plaza with 24 palms, the statue's granite block and the gate marquee;
- the O’Doul Gate, the Portwalk deck, concrete quay and timber fenders, with riprap along the opposite shore.

## Use

```js
import { createBallpark } from './ballpark/index.js';
import { BALLPARK_TREES, replaceBallparkTiles, replaceBallparkCollider } from './ballpark/records.mjs';

// world.mjs prepareWorld: swap the baked records for the drawn parts; keep `sources` for the city.
const { tiles, sources } = replaceBallparkTiles(landmarkTiles);
// world.mjs loadWorld: the plaza and Seals Plaza palms join the street trees (drawn and hittable).
trees: [...streetTrees.trees, ...canopy, ...BALLPARK_TREES];
// city.js TerrainCache transform: replaceBallparkCollider(collider).
// main.js: createCity(..., { replacedBuildings: [...others, ...sources] }) hides the baked mesh.
const ballpark = createBallpark(scene, { ground, quality, shadows: !low }); // after createCity
ballpark.update(camera);                                                // each frame, after city.update
```

`ballpark.info()` reports triangles, meshes, the field level and build time. `ballpark.dispose()`
frees the GPU objects. `BALLPARK_TOUR` in `records.mjs` lists seven reachable viewpoints, each with a
position and a heading, for tour navigation.

| Option | Meaning |
| --- | --- |
| `ground` | `(x, z) => height` of the drawn ground (required) |
| `quality` | `'low'` uses a 1024 px field texture and drops shadows from small parts |
| `shadows` | Large parts cast and receive shadows (default `true`) |
| `signText` | The marquee lettering (default `CARPOOL PARK`) |

## What it replaces

The DataSF record `201006.0000003` drew the whole ballpark as a 12 m block, field included.
Its LiDAR part `201006.0000003-tower` put a 55 m box over the infield, which the light standards
left behind. `replaceBallparkTiles` removes both records from the sim. The city then hides their
baked meshes near and far through `replacedBuildings`.

The authored colliders are a closed ring: the street hall, the cove arcade, the north-east and
east walls, the corner joints, the towers and the videoboard. A Node spec samples the ring every
1.5 m. The field, bowl and outfield stay open above the walls, so cameras do not catch on an
invisible roof.

The sim ground under the Portwalk is graded flat to the drawn deck, at 3.76 m. A rail collider
at the water's edge keeps the cab out of the cove. Willie Mays Plaza and the Portwalk are free to
drive or walk. Each palm is a street tree, so the cab can hit it.

## Budget

- 85,005 triangles in 24 meshes, including 8,288 near-only triangles for chair backs, handrails, lamps, bollards and plaza details.
- The field uses a registered aerial texture. Canvas textures supply the marquee lettering, ticket-bay signs and scoreboard. The brick uses an albedo and normal map from [Poly Haven’s CC0 Red Bricks 04 scan](https://polyhaven.com/a/red_bricks_04).
- No lights or render targets. At dusk the lamps, the videoboard, the marquee and the field
  glow by emissive colour only.
- The build takes about 120 to 450 ms on the main thread, once.

## How the plan was made

- **Outline.** DataSF Building Footprints (`ynuv-fyni`), record `201006.0000003`, as baked in
  `public/tiles/sf/t0_3.collider.json`.
- **Photo.** USDA NAIP natural-colour orthophoto from the USGS National Map ImageServer
  `USGSNAIPImagery`. It is public domain and registered to the project frame by the same Web
  Mercator transform as the harbor. A 10 m grid overlay checks the footprint and the street
  centrelines against it.
- **Playing surface and dugouts.** The clipped grass and clay in [the field texture](textures/playing-surface.webp) come from [the USGS NAIP service](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer). The crop was transformed into field coordinates, color-corrected, and cleaned around the plate cover and a groundskeeper. Chalk and mowing bands are authored. The 2025 San Francisco aerial locates the two dugout roofs, Fan Lot terraces, bullpen lanes, center-field bleachers and garden.
- **Fan Lot and center field.** The [Giants' guide](https://www.mlb.com/giants/ballpark/information/guide), [park history](https://www.mlb.com/giants/ballpark/history), [2025 display update](https://giantsenterprises.com/news/whats-new-at-oracle-park/) and [bullpen plans](https://www.mlb.com/giants/fans/construction/bullpens) document the attractions and layout. [The left-field reference photograph](https://commons.wikimedia.org/wiki/File:Coca_Cola_and_Glove_at_Oracle_Park.jpg) informed the open bottle silhouette and mitt. Deck heights and the mitt profile are estimates.
- **Traces from the photo.** Home plate (the centre of the plate circle) and the centre-field
  bearing of 85.9°. The outfield wall, the seat front and the upper-deck rim. The cove's water
  edge and China Basin Park's rock edge. The plaza, the statue base and the Seals Plaza palms.
  The site plan in `plan.mjs` holds them all.
- **Dimensions.** These are the official field distances: 339, 391, 415 and 309 ft. The
  right-field wall is 24 ft and the clock towers are 122 ft and 47 ft. The light standard is
  178 ft and the videoboard is 153 × 72 ft. There are 24 plaza palms and the Portwalk is
  24 ft wide. The sources are the MLB Giants ballpark guide, SABR's Oracle Park history and
  Wikipedia.
- **Style.** These Commons photos were used as reference only:
  - the King St bays (BrokenSphere, CC BY-SA 3.0);
  - Willie Mays Plaza (CC0);
  - the [cove elevation from China Basin Park](https://commons.wikimedia.org/wiki/File:Oracle_Park_2_2024-04-23.jpg) (Fastily, CC BY-SA 4.0).

  The Portwalk atlas uses rectified, cropped and color-balanced details from [Sarah Stierch’s August 2025 McCovey Cove photograph](https://commons.wikimedia.org/wiki/File:McCovey_Cove_-_August_2025_-_Sarah_Stierch.jpg) ([CC0](https://creativecommons.org/publicdomain/zero/1.0/)). It contains ticket-window glazing, precast and quay surfaces. The [Giants’ ballpark guide](https://www.mlb.com/giants/ballpark/information/guide) describes the screened right-field viewing portals. Outer bay dimensions and pier widths are estimated from the two photographs.

  The stadium geometry and printed graphics are authored locally. The plaza palm rows follow the registered USDA orthophoto and mapped locations. [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) · [Plaza tree map](https://www.openstreetmap.org/#map=20/37.77812/-122.39120)
- **Estimates.** These have no published value: the King St facade height (21 m to the
  cornice), the upper-deck rim (35 m), the row counts (24 lower, 6 club and 22 upper), the
  positions of the roof light frames (from OSM parts) and the videoboard's height above the
  plaza.

## What the landmark model adds

Since 2026-11-30 the park carries its real names and marks (owner's ruling of that day). They are in the
landmark model `public/models/oracle-park.glb` (`content/landmarks.json` "oracle-park", drawn by
`assets/blender/models/oracle_park.py`), not in this folder:
- the bronze statue of Willie Mays on the plaza's granite block, with its tablet;
- the ORACLE PARK roof sign over the north-east wall and the letters above the clocks of both towers;
- the "HOME OF THE SAN FRANCISCO GIANTS" band on the gate marquee, the King Street and Third Street banners;
- the Coca-Cola script on the bottle's red label, the scoreboard clock, its arc of letters and the flags;
- kayaks and paddleboards off the right-field wall, and the lights on the plaza palms at night.

`waterfront/oracle-park/` lines the model up with the field and, past 2,200 m, shows one far tier
(`oracle-park_far.glb`, under 3,000 triangles) in place of this ballpark and the model.

This folder still leaves out: individual award honoree portraits, the cable car and ferries. The gate
marquee letters (`sign.js`) and the scoreboard picture (`graphics.js`) name the park and the team.

The plaza palms share one slender-trunk and pleated-leaf model. The palms along the Embarcadero have broader crowns with feather-shaped leaves.

## Check

```sh
node --test waterfront/ballpark/ballpark.spec-node.mjs
```

The spec checks these things:
- the orientation and the foul-pole distances;
- the plaza and the palms stay off the roads;
- the triangle budget, and every vertex inside the site;
- the replaced records and the closed collision ring;
- the graded Portwalk and its rail;
- the tour viewpoints.
