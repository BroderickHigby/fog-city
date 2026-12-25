# Level streets

The ground of the city is a survey with one height every 10 m. On a hillside its triangles carry the hill over the lanes, so a
street tilts, folds and bumps. Here a street gets a height every 5 m along its middle and lies level from curb to curb.

- `bake.mjs` finds the streets that are not level, `solve.mjs` gives each one its own profile, `stations.mjs` is the result.
- `surface.mjs` lays a tile's ground on the stations, on a 2.5 m lattice; `index.mjs` does that when a tile is first asked for.
  The driven ground (`../world.mjs`) and the drawn ground (`../city.js`) use the same heights.
- `keeps.mjs` holds what must stay as it is: the hill jumps, Lombard's crooked block, places that lay their own ground. A new
  jump or hill race belongs there.

## Only the west, so far

`inWest` in `keeps.mjs` names the streets that are laid level: the Presidio up to Lyon Street and Pacific Avenue, and everything
from Arguello Boulevard to the ocean. The finer ground of the whole city cost frame rate downtown. `bake.mjs --all` lays every
street, for work on the rest. The solver holds the streets outside on the old ground and lets the level ones run into them;
`../city-surfaces/road-border.spec-node.mjs` looks for a step, a crack or a bump where a street crosses the border.

## After a change to the roads, their widths or the ground

In this order (each step reads the one before):

    node waterfront/street-fixes/street-widths-make.mjs
    node scripts/assets/street-fit-widths.mjs
    node waterfront/road-level/bake.mjs
    node waterfront/highway/bake.mjs
    node scripts/assets/phone-route.mjs
    FC_COURSE=gate node scripts/assets/phone-route.mjs
    node waterfront/patio-plan.mjs
    node waterfront/city-surfaces/road-level.mjs --write
    node waterfront/city-surfaces/road-folds.mjs --write

The last two renew the lists of places that are still uneven. A list may only get shorter.

Bay Street has its real, narrower line on surveyed ground. `NARROWED_CRESTS` in `../street-fixes/street-widths.mjs` smooths its
crests there, so that they do not throw race cars (`../race/courses.spec-node.mjs`). When its ground is level, look at them again.
