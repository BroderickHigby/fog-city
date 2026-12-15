# Marina small craft harbors

The two San Francisco Marina harbors beside Marina Green, as you pass them on Marina Boulevard:
the West Harbor (between Yacht Road and Marina Boulevard) and the East Harbor at Gashouse Cove
beside Fort Mason. Floating walkways and arms, guide piles, gangways and the moored boats that
the photo shows, on Fog City's drawn bay water.

## Use

```js
import {createHarbor} from './harbor/index.js';

// After loadWorld() and createCity(). Synchronous; it loads no files.
const harbor=createHarbor(scene,{world,ground,roads,quality:low?'low':'high'});

// In applyWeather():
harbor.setWeather(weather);

// Each frame, after city.update():
harbor.update(car,seconds);   // car {x,z}; seconds: the drive's clock (main.js `seconds`)
```

`harbor.info()` gives counts, triangles, draws and timings. `harbor.plan` is the placed layout.
`harbor.dispose()` removes everything and frees its GPU memory.

| Option | Meaning |
| --- | --- |
| `world` | The sim world from `loadWorld()`: drawn ground and its water mask |
| `ground` | `(x,z) => height` of the drawn ground (default `meshGroundHeight(world,x,z)`) |
| `roads` | `roads.json`; every hull and deck stays clear of streets |
| `waterY` | The drawn water plane (0) |
| `shadows` | Near boats cast shadows (default `true`) |
| `quality` | `'low'` shortens the near radius and drops boat shadows |

## Budget

- 7 draw calls: near and far boat meshes for sloops and motor boats (instanced), one dock mesh
  per harbor, one instanced pile mesh. Near boats add 2 shadow draws.
- Boat motion and surface shading run in the boat shader (one program, `harbor-boat`); no textures.
  On Medium and High the hulls also take the sunlight the water reflects onto them (below); Low
  leaves that out. High quality reflects the boats, docks and Fort Mason buildings into a 448 × 256 water reflection target near the harbor. Low quality animates two wave slopes and shades the water from the current sky and sun.
- The CPU re-sorts boats between near and far meshes only after the car moves 6 m (about 0.3 ms).
- Near boats: within 115 m, at most 110. About 420 to 480 triangles each; far boats about 80.
- The whole set is under 120,000 triangles from any point on Marina Boulevard.

## Motion

Each boat heaves with a swell that crosses the harbor from the north-west, rolls, pitches and
yaws a little on its lines. Heave stays under 7 cm, roll under 2.5°, pitch under 1°, yaw under 2°.
The swell follows the weather's wave strength. `motion.mjs` holds the function and the matching
shader code.

## Surfaces and light from the water

Each vertex of the code-built boats carries its surface's roughness and metalness (`aSurface`,
`SURFACES` in `models.js`): gloss gelcoat hulls (each boat a little newer or chalkier), smooth
glass windows that mirror the sky, anodised aluminium masts and stainless rails, matte canvas,
bottom paint and teak. Gloss gives way with distance so far hulls do not sparkle.

`hull-light.mjs` lights the hull sides that face the sun's image in the water. Its strength is the
water's Fresnel reflectance at the sun's elevation (2 % with a high sun, about 20 % in the
morning, 80 % at dusk), it fades with height above the water as the reflecting water lies farther
off (low at dusk, tall in the morning), it follows the sun's shadow on the hull, and ripples focus
it into moving caustic lines that fade to their mean beyond 40 m. The test checks its energy,
bounds and wrap, and that the shader mirrors the JavaScript.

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
node --test waterfront/harbor/harbor.spec-node.mjs waterfront/harbor/hull-light.spec-node.mjs
```
