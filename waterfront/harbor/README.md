# Marina small craft harbors

The two San Francisco Marina harbors beside Marina Green, as you pass them on Marina Boulevard:
the West Harbor (between Yacht Road and Marina Boulevard) and the East Harbor at Gashouse Cove
beside Fort Mason. Floating walkways and arms, guide piles, gangways and the moored boats that
the photo shows, on Fog City's drawn bay water.

## Use

```js
import {createHarbor} from './harbor/index.js';

// Synchronous; it loads no files.
const harbor=createHarbor(scene,{quality:low?'low':'high'});

// In applyWeather():
harbor.setWeather(weather);

// Each frame, after city.update():
harbor.update(car,seconds);   // car {x,z}; seconds: the drive's clock (main.js `seconds`)
```

`harbor.info()` gives counts, triangles, draws and timings. `harbor.plan` is the placed layout.
`harbor.dispose()` removes everything and frees its GPU memory.

| Option | Meaning |
| --- | --- |
| `plan` | Decks, boats, piles and gangways (default: the ready-made plan, `placed-plan.mjs`) |
| `waterY` | The drawn water plane (0) |
| `shadows` | Near boats cast shadows (default `true`) |
| `quality` | `'low'` shortens the near radius and drops boat shadows |

## The ready-made plan

`planHarbor()` (`plan.mjs`) places every hull and deck on the shipped city. That is about 0.85 s of
work and some 450 MB of short-lived data, so the game does not run it. `make-placed.mjs` runs it once
and writes the result to `placed.mjs`, and the game reads that. After a change to `plan.mjs`,
`traced.mjs`, `layout.mjs`, the harbor's ground or the city data, make it again (a test fails until
you do):

```
node waterfront/harbor/make-placed.mjs
```

## Budget

- 7 draw calls: near and far boat meshes for sloops and motor boats (instanced), one dock mesh
  per harbor, one instanced pile mesh. Near boats add 2 shadow draws.
- Boat motion runs in the vertex shader. High quality reflects the boats, docks and Fort Mason buildings into a 448 × 256 water reflection target near the harbor. Low quality animates two wave slopes and shades the water from the current sky and sun.
- The CPU re-sorts boats between near and far meshes only after the car moves 6 m (about 0.3 ms).
- Near boats: within 115 m, at most 110. About 420 to 480 triangles each; far boats about 80.
- The whole set is under 120,000 triangles from any point on Marina Boulevard.

## Motion

Each boat heaves with a swell that crosses the harbor from the north-west, rolls, pitches and
yaws a little on its lines. Heave stays under 7 cm, roll under 2.5°, pitch under 1°, yaw under 2°.
The swell follows the weather's wave strength. `motion.mjs` holds the function and the matching
shader code.

## How the layout was made

- **Photo.** USDA Farm Service Agency NAIP natural-colour orthophoto, from the USGS The National
  Map ImageServer `USGSNAIPImagery`. Public domain (US Government work). 0.75 m pixels over the
  world box `[-4840, -1650, -3180, -920]`. `layout.mjs` `PHOTO` holds the request envelope and
  the file's SHA-256. The box is the project frame (`src/geo/project.ts`) projected to Web
  Mercator; a test checks this to a centimetre.
- **Walkways.** Placed by hand on labelled crops of the photo, then fitted sideways onto the
  photographed deck. They are in `traced.mjs`, which a tracing script outside the repo generates.
- **Boats.** Each hull's position, beam and length is measured from the photographed boats beside
  each walkway. Two rows (the east part of E-1 and E-4) lie under sun glint in the photo. Their
  slips are filled at the 66% occupancy measured in the clear rows, and those hulls carry
  `glint: true`.
- **Arms.** One arm in each photographed gap between neighbouring hulls. Across empty water, the
  photographed arms are used where the photo shows them, else the row's pitch.
- **Gangways.** Traced from the photo; each ramp lands where it first meets the drawn bank.
- **Fit to Fog City's world.** `planHarbor()` keeps only what can be there. A boat needs drawn
  water under its hull and a 0.6 m margin, and must clear streets by 6 m. Hulls never overlap.
  Decks float at 0.42 m (arms at 0.38 m) and stay 0.14 m above the drawn ground. Ends that run
  onto the game's coarser bank are trimmed. Two rows along a sea wall (W-S, E-3) sit up to 2.5 m
  off their photographed line, toward open water, because the game's bank reaches into the real
  berths. `plan.stats` reports every drop and move.
- **Kinds and colours.** The photo cannot tell a sloop from a motor boat at 0.75 m. The kind
  comes from a seeded hash weighted by hull length; colours and covers come from a seeded hash too.

## Models

All geometry is original and built in code (`models.js`): a masthead sloop, a cabin cruiser with
an optional flybridge, floating docks with power pedestals, guide piles and gangways. There are
no brands, names or markings. No external model, map or texture is used. Google, OpenStreetMap
and commercial map data are not used.

## Check

```sh
node --test waterfront/harbor/harbor.spec-node.mjs
```
