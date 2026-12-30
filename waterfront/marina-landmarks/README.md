# Marina landmarks

Five places beside the Marina drive, placed from public maps at their real heights:

- **Fort Mason Center.** Piers 1, 2 and 3 as long waterfront sheds on pile-supported concrete
  decks. Each shed has a steel-truss gable roof with its parapet, a clerestory monitor along the
  ridge (in three runs on Pier 1), a segmental arch of windows under the south gable, the insignia
  medallion, roll-up doors and factory sash in the bays the 1991 report counts. Pier 2 carries its
  roof solar arrays, Pier 3 its copper vents, Pier 1 its old radar mast. Storehouses B to E have
  three storeys, hipped tile roofs with a roof monitor, loading docks and awnings, and the elevated
  passages between each pair. Building A is the tile-roofed former repair shop that steps down
  toward Pier 1. Between them lies the paved yard (`fort-mason-yard.mjs`): a parking lot behind a
  straight seawall, with painted stalls and about 70 of the game's own parked cars.
- **The grocery store at 15 Marina Blvd** (1959). A barrel roof whose glazed arch faces the lot,
  a storefront under a flat canopy, stone-faced walls and mosaic panels by the east door. The
  parking lot has stall lines in the photographed rows, accessible stalls, planters with trees,
  lamp poles, cart corrals, driveway markings and about 100 parked cars from the game's vehicle
  models. The sign slot in the arch is empty: the game names no real business.
- **Moscone Recreation Center**, between Laguna, Bay, Webster and Chestnut. The Tudor Revival
  clubhouse with its half-timbered gables and chimney, the field house with bleachers, four
  diamonds (turf, skinned infield, bases, mound, foul lines, backstops), four tennis courts, six
  pickleball courts, two basketball courts with hoops, the pump track and the playground, the dog
  play area, putting greens and driving cages, dugouts, bleachers and the paths.
- **Marina Green fitness.** The square outdoor fitness court in the east triangle, with its bar
  rig, rings, dip bars, boxes, sit-up bench and blank feature wall, the parallel bars beside it,
  and the numbered par-course stations.
- **Marina and Crissy Field shore** (`shore.js`). The St. Francis and Golden Gate yacht clubs,
  the East Beach restrooms, the Crissy Field Center building, the Little Marina Green and Marina
  Green restrooms and the East Beach picnic building, each on its DataSF footprint, with the
  tiles' two false LiDAR "towers" removed. Sites `yacht-clubs`, `east-beach`, `green-restrooms`;
  windows and lamps light at night through the `light_marina_shore_window` material
  (`setWeather(lamps, weather)`).
- **Harbor additions.** The Gashouse Cove sea wall and wave fence along the East Harbor's open
  side, the gangways the city's survey maps but `../harbor` does not draw, and a dock gate at the
  head of every gangway. Floats, finger piers, guide piles and boats stay with `../harbor`.

## Use

```js
import { createMarinaLandmarks } from './marina-landmarks/index.js';

// After createCity() and createHarbor(). Synchronous; parked cars load afterwards.
const marina = createMarinaLandmarks(scene, {
  world, roads, ground,
  harborPlan: harbor.plan,
  waterY: sky.waterY,
  hideBuildings: (ids, records) => city.hideBuildings(ids, records),
  quality: low ? 'low' : 'high',
});

// In applyWeather():
marina.setWeather(weather);

// Each frame, after city.update():
marina.update(car, seconds);
```

`hideBuildings` must hide the DataSF records each landmark replaces, or their footprint boxes
show through the new buildings. `createCity()` does not expose its tile streamer, so the
integration adds this method to the object it returns (`landmarkSources` is the list the far
skyline already masks with):

```js
hideBuildings(ids, records = []) { streamer.hideBuildings(ids); landmarkSources.push(...records); },
```

`marina.info()` reports triangles, draws, build time, the per-site layout
report and the cars. `marina.dispose()` removes everything and frees its GPU memory.

| Option | Meaning |
| --- | --- |
| `world` | The sim world from `loadWorld()` (ground heights; required unless `ground` is given) |
| `ground` | `(x, z) => height` of the drawn ground (default `meshGroundHeight(world, x, z)`) |
| `roads` | The prepared `roads.json` from `loadWorld()`; keeps the old fitness pad off Marina Green Dr |
| `harborPlan` | `harbor.plan`; the ready-made plan (`../harbor/placed-plan.mjs`) when absent (then `ready` resolves after it) |
| `hideBuildings` | `(ids, records) => void`: hides the replaced buildings; `records` are their colliders for the far skyline's mask |
| `waterY` | The drawn water plane (0) |
| `quality` | `'low'` shortens the draw distances and drops shadows |
| `shadows` | Buildings cast shadows (default `true`) |
| `cars` | Park cars in the lot (default `true`); `loadVehicle(id)` replaces the model loader |
| `lotTrees` | `'own'` draws the lot's trees here; `'city'` leaves them to the city tree layer (append `marina.lotTrees` to the trees `world.mjs` loads) |
| `sites` | Which of `fort-mason`, `grocery`, `moscone`, `fitness`, `harbor` to build (default all) |

## Budget

- One merged mesh per material per site (matte, metal, glass, ground cover, paint, fence) for the
  large forms and another set for the near detail: 27 draw calls with everything in range, plus 10
  for the parked cars (each vehicle model is merged into a paint and a parts mesh, instanced).
- About 105,000 triangles in all; no textures, lights or render targets. Building it takes about
  0.1 s.
- Large forms draw within 3.6 km of each site's edge, detail within 420 m, cars within 260 m
  (`quality: 'low'`: 2.6 km, 260 m, 170 m). `update()` re-checks after the car moves 8 m.

## Placement

- Each building stands on the DataSF footprint it replaces; `sites.mjs` lists the ids and the test
  checks every corner against the shipped record.
- The piers share one deck level, the median drawn ground of the Lower Fort Mason lot they open
  onto, and run south to the seawall. The seawall is the line through the north end of Building A's
  lean-to, square to the storehouses; all three sheds stand 5 to 7 m off it. The city's 10 m ground
  slopes into the bay under this edge, so `main.js` asks the yard for the height of shoes and
  tires. The stall rows are an estimate. The elevation data shows Pier 1 itself as a 2.2 m strip; its deck clears it.
- Ground covers (lot, fields, courts, paths) follow the drawn ground vertex by vertex, a few
  centimetres up, with polygon offset. Lawns are not redrawn: the city's street-detail layer
  already draws Moscone's and Marina Green's.
- The lot's paved edge and every stall stay behind the four streets' sidewalks; stalls never
  overlap each other or the store. The harbor additions only stand on drawn water, at least 0.6 m
  from any float, and add a gangway only where the plan has none within 7 m and the drawn ground
  has water at one end and land at the other. Six surveyed gangways fail that last test on the
  game's coarser bank; `info().report.harbor.skippedGangways` names them with the reason.

## Check

```sh
node --test waterfront/marina-landmarks/marina-landmarks.spec-node.mjs
```

The sources, licences and the survey's regeneration command are in [SOURCES.md](./SOURCES.md).
