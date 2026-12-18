# Promenade

People on the real sidewalks of the waterfront drive, the fare's passenger, and a few
pedestrian-scale details. `index.js` is the whole API:

```js
const promenade=await createPromenade(scene,{route,world,curbs,assetRoot:CITY_ASSET_ROOT,roadside:street});
promenade.update(car,dt,fare,fareTarget(fare),camera); // every frame, after the cab's fixed steps
promenade.passenger()?.state;                          // waiting, hailing, approaching, boarding, boarded, alighting, walking-off, leaving, gone
promenade.holdCab();                                   // true while the passenger walks to the stopped cab
promenade.dispose();
```

## Where people are

The main crowd follows the route's raised curbs and plaza in front of the Ferry Building.

- **Ferry Building, The Embarcadero** (route 18 to 700 m, bay side): the strip and the plaza. A row
  of farmers market canopies stands in front of the arcade, as the Ferry Plaza Farmers Market does
  on Tuesday, Thursday and Saturday ([Foodwise visitor info](https://foodwise.org/markets/ferry-plaza-farmers-market/visitor-info)).
  Sellers face shoppers across the tables. Friends chat beside the stalls and then move on.
- **Fisherman's Wharf, Beach St** (2250 to 2680 m), both sides.
- **Marina Green, Marina Blvd** (4730 to 5845 m), Green side: joggers and dog walkers.

On other streets, `neighborhood-walks.mjs` assigns up to two residents to each 64 m
square of visible sidewalk. It checks continuous paths against solid buildings and
street fixtures. The simulation plans at most one new square each tick. A seeded
schedule sets each walking position when a square loads. Distant residents need
no models, collision checks or per-frame updates. The four hand-picked shopping
streets keep their existing longer routes.

## Behaviour

`crowd.mjs` is a deterministic simulation at the game's `DT` (seeded per person, no clock or
`Math.random`). People keep right, step around the world's street props, the route owner's lamps
and palms, the stalls and each other; pause; walk in pairs; wait at a junction mouth while the cab
could reach the crossing. The cab is watched with the game's dodge prediction (`src/sim/dodge.ts`):
people get out of its way on foot (`advanceDodge`), and a last-resort shove keeps anyone clear of its
body. People are not obstacles to the cab and never score.

## Drawing and cost

`view.js` draws the nearest 14 people within 64 m (7 within 43 m on Low) as Rocketbox
skinned bodies through `CrowdHumans`, with foot contact from `HumanFeet`. They stay skinned
for an extra 6 m to avoid flicker. Other walkers share the baked adult walk in
`assets/blender/lib/humanoid_clips.py`, one instanced draw per LOD. The contact shadows,
dogs, pigeons and stalls each take one instanced draw.

## Assets and licences

- `public/models/crowd/*.glb`: Microsoft Rocketbox, MIT (`assets/imports/rocketbox-crowd/LICENSE.md`).
- `public/models/humanoid-crowd.glb`, `humanoid-vat*`, `dog.glb`, `pigeon.glb`: the repository's own
  Blender assets (`assets/blender/README.md`).
- Stalls: procedural geometry in `view.js`.

## Test

`node --test waterfront/promenade/*.spec-node.mjs`
