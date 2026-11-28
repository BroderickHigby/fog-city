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

Only where the route's raised curb strip exists in the data (`curbs.mjs`), plus the plaza in
front of the Ferry Building (`places.mjs` `AREAS`):

- **Ferry Building, The Embarcadero** (route 18 to 700 m, bay side): the strip and the plaza. A row
  of farmers market canopies stands in front of the arcade, as the Ferry Plaza Farmers Market does
  on Tuesday, Thursday and Saturday ([Foodwise visitor info](https://foodwise.org/markets/ferry-plaza-farmers-market/visitor-info)).
  Pigeons on the plaza.
- **Fisherman's Wharf, Beach St** (2250 to 2680 m), both sides.
- **Marina Green, Marina Blvd** (4730 to 5845 m), Green side: joggers and dog walkers.

Nothing is a storefront, sign or brand. No children.

## Behaviour

`crowd.mjs` is a deterministic simulation at the game's `DT` (seeded per person, no clock or
`Math.random`). People keep right, step around the world's street props, the route owner's lamps
and palms, the stalls and each other; pause; walk in pairs; wait at a junction mouth while the cab
could reach the crossing. The cab is watched with the game's dodge prediction (`src/sim/dodge.ts`):
people get out of its way on foot (`advanceDodge`), and a last-resort shove keeps anyone clear of its
body. People are not obstacles to the cab and never score.

## Drawing and cost

`view.js`: the nearest (at most 9) as Rocketbox skinned bodies through the game's `CrowdHumans`,
with foot contact from `HumanFeet`; the rest as the instanced humanoid VAT crowd (one draw per LOD);
one instanced contact-shadow draw. Dogs, pigeons and stalls are one instanced draw each.

## Assets and licences

- `public/models/crowd/*.glb`: Microsoft Rocketbox, MIT (`assets/imports/rocketbox-crowd/LICENSE.md`).
- `public/models/humanoid-crowd.glb`, `humanoid-vat*`, `dog.glb`, `pigeon.glb`: the repository's own
  Blender assets (`assets/blender/README.md`).
- Stalls: procedural geometry in `view.js`.

## Test

`node --test waterfront/promenade/promenade.spec-node.mjs`
