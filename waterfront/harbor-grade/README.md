# Marina harbor grade

The harbor edge of Marina Boulevard and Gashouse Cove, built as one flat cast-concrete grade:

- the **West Harbor promenade** along Marina Blvd, from the route's raised sidewalk to a vertical
  sea wall, and the 4 m walkway along the inner basin's east wall;
- the **Gashouse Cove walkway** along the East Harbor's west wall and the north lot wall;
- a coping, a vertical wall face down past the water, a steel railing with gangway gates, and a cast
  landing where a photographed gangway top falls short of the wall;
- the two harbor lots behind the walkways, paved at street level with painted stalls, and their
  driveway entrances (the raised strip of Marina Green Dr is cut there).

Little Marina Green, Marina Green and the lawn west of Gashouse Cove stay lawn. Streets stay street.

## One grade for every consumer

| Consumer | What it reads |
| --- | --- |
| Drawn deck, coping, wall, lots | `harborSurfaces().deckTop` / `lotTop` (geometry.mjs) |
| Tyres and walkers | `contact(x, z)`: 0.16 m on a deck (the curb convention, curbs.mjs) |
| Cab road plane and gravity | the sim lattice, graded by `gradeHarborWorld` so it is flat under the decks |
| Cab collision | `nearby(car)`: railing circles; no sim shore wall stands across a deck |
| Boats, docks, gangways | `drawnGround`, `drawnWater`, `landing` (the harbor reads them by default on a graded world) |
| City drawn ground | `trimCityGround(tile)`: the bank in front of a wall sinks under the water |

A deck stands `DECK_LIFT` (0.385 m) above the collider ground, like the top of the route's raised
strip, and never sags below its land level K: `deckTop = max(ground, K) + 0.385`. K is the kerb ground
(Marina Blvd) or the lot plateau (walkways). The grade raises the sim lattice under and just in front
of each deck to K (never lowers it), so the deck meets the route's strip exactly, the cab's road
plane is flat to the railing, and the tyre contact equals the drawn surface.

## Use

```js
// world.mjs prepareWorldSteps(), right after the world is built (all at once: gradeHarborWorld(world, roads)):
yield* harborGradeSteps(world, roads);

// main.js
const harborGrade = createHarborGrade(scene, { world, roads, routeCurbs, shadows: !low, streamed: true });
const curbs = harborGrade.wrapCurbs(await pieces(createCurbView(...))); // contact for tires and walkers
const street = harborGrade.wrapRoadside(createRoadside(...));      // railing collision
createCity(scene, car, ground, { ..., onTilePrepared: harborGrade.trimCityGround });
createHarbor(scene, { world, ground: harborGrade.drawnGround, ... });
// applyWeather(): harborGrade.setWeather(weather);   frame(): harborGrade.update(car, dt);
```

`neighborhood-curbs.mjs` imports `cuts.mjs` (`harborCurbCut`) to stop the raised strip at the lot
entrances. `info()` reports sites, lots, meshes, triangles, railing posts and city trim counts.

## Files

| File | What it is |
| --- | --- |
| `sites.mjs` | Traced walls, land edges, lots, entrances and stall rows, with sources |
| `grade.mjs` | The model, `gradeHarborWorld`, `harborSurfaces`, railing circles (pure) |
| `geometry.mjs` | Deck, coping, wall, returns, landings, lots and railing as typed arrays (pure) |
| `concrete.js` | The procedural cast-concrete material and the railing steel |
| `cuts.mjs` | Lot driveway test for the curb builders |
| `index.js` | `createHarborGrade`: meshes, contact, collision, city ground trim, weather |
| `harbor-grade.spec-node.mjs` | Node tests on the shipped SF world |

## Budget

12 meshes (about 35,000 triangles), one concrete and one steel material, no textures, no lights.
The model and meshes build in about 25 ms. `streamed: true` tells the grade that createCity's
`onTilePrepared` trims each new tile, so `update()` does not scan the city itself.

## Sources

The water's edge was traced on the USDA FSA NAIP orthophoto the harbor set uses (`../harbor/layout.mjs`
`PHOTO`, public domain). SF Recreation and Parks lists Little Marina Green as a 2.2-acre lawn
([Marina Green West](https://sfrecpark.org/890/Marina-Green---West-Little-Marina)). Streets come from
the game's roads.json (DataSF). No Google, OpenStreetMap or commercial map data is used. The photo
shows a rock band along parts of both basins; the vertical walls follow the brief. On Gashouse Cove the
wall stands at the photographed gangway tops, so every gangway lands on the coping.

## Check

```sh
node --test waterfront/harbor-grade/harbor-grade.spec-node.mjs
```
