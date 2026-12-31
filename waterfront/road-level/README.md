# Level streets

The ground of the city is a survey with one height every 10 m. On a hillside its triangles carry the hill over the lanes, so a
street tilts, folds and bumps. Here a street gets a height every 5 m along its middle and lies level from curb to curb.

- `bake.mjs` finds the streets that are not level, `solve.mjs` gives each one its own profile, `stations.mjs` is the result.
- `surface.mjs` lays a tile's ground on the stations, on a 2.5 m lattice; `index.mjs` does that when a tile is first asked for.
  The driven ground (`../world.mjs`) and the drawn ground (`../city.js`) use the same heights.
- `keeps.mjs` holds what must stay as it is: the hill jumps, Lombard's crooked block, places that lay their own ground. A new
  jump or hill race belongs there. The raised places of a race (`tables` with a `lift`) are kept by themselves, after a new bake.

## Which streets

All that lie on the ground. A street that `inLevel` in `keeps.mjs` leaves out keeps the ground of the survey, and the solver lets the
level ones run into it; `../city-surfaces/road-border.spec-node.mjs` then looks for a step, a crack or a bump where the two meet.

## After a change to the roads, their widths or the ground

In this order (each step reads the one before):

    node waterfront/road-level/bake.mjs
    node waterfront/highway/bake.mjs
    FC_COURSE=gate node scripts/assets/phone-route.mjs
    node waterfront/city-surfaces/road-level.mjs --write
    node waterfront/city-surfaces/road-folds.mjs --write

The last two renew the lists of places that are still uneven. A list may only get shorter.

`BAY_WAITS` in `../street-fixes/street-widths.mjs` keeps Bay Street at the survey's width: the corrected, narrower street throws
race cars off the surveyed ground, so it comes together with level ground there.
