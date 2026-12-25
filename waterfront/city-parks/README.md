# City parks

Alta Plaza, Lafayette, Dolores, McLaren, Balboa, Holly (Bernal), Hamilton, Jefferson Square, Duboce, McCoppin,
Crocker Amazon, George Sterling, Buena Vista, Precita, Jackson Playground, India Basin Shoreline and Union Square: the parks that have no module of their own. `?cityParks=0` turns them off.

| Part | File |
|---|---|
| Lawn color and standing blades (every mapped lawn in the city) | `../landscape/mown-lawn.mjs`, `../landscape/park-turf.mjs` `cityGrass` |
| Paths, beds, courts and play areas on the ground | `plans/<id>.png`, `ground.js` |
| Low ground cover in the beds, grass on small lawns | `cover.mjs` |
| Union Square's column and glass kiosks | `square.js` |
| Walls, stairs, courts, fences, playground, lamps, benches | `plans.json`, `build.js` |
| Shrubs in the beds and along the walls, near the viewer only | `shrubs.js`, `../landscape/bush.js` |
| Solid walls, and small houses the survey read as towers | `site.mjs`, read by `../world.mjs` |
| Trees: rows of the street tree table | `trees.json`, read by `../world.mjs` |
| Build near the viewer (600 m), drop far away (950 m) | `index.js` |

## The plans

`make-parks.py <buildings.json>` bakes everything from the mapped lawns (`public/tiles/sf/street-grass.json`, DataSF)
and `parks.config.json`. The gaps between two mapped lawns are the paths; wider gaps are planted beds.
`buildings.json` is a list of footprints from the collider pack, so no path runs into a house.

Plan picture: red = distance to the path edge (128 = edge, 24 a meter), green = bed, blue = 255 paved, 100 extra lawn.
Pixels are 0.5 m. Nothing is drawn under a stair, because its treads lie on the slope there.

Alta Plaza, Lafayette and George Sterling are drawn by hand in the block's own frame: `[meters west of the east street, meters south of
the north street]`.

## What is known and what is a guess

The layouts follow the pages below: walls, stairs, terraces, courts, playgrounds and tree kinds with their numbers.
Exact places were not surveyed. Ten parks have paths, beds, lamps and trees by rule.
Precita: rows of trees along both sides and the play area at its east end. Jackson: the two ball fields (`dirt`), the
court, the play area and the paths are laid out by us in the real block; its clubhouse is the survey's.
A wild hill is not a city park: see `wild-hill/` with `twin-peaks/` and `corona-heights/`.
Buena Vista: its paths follow our own terrain's contour lines (101, 122, 142, 156 m) with stairs straight up between
them; the real park has more of both. Its woods are `woods` in the config: stands of oak, pine or cypress, eucalyptus
and one redwood grove. A new park goes at the end of the list: its number seeds its trees and their ids.
Union Square is paved from edge to edge (`granite`): the lawns, the column's place and size on the ground and the kiosks are
the survey's; the paving's pattern, the planted beds (`beds`), the palms and the stairs' widths are ours.
Walls are solid; stairs are not (a car drives up them on the slope below).

- Alta Plaza: recpark.sf.gov/DocumentCenter/View/1398, en.wikipedia.org/wiki/Alta_Plaza_Park
- Lafayette: recpark.sf.gov/DocumentCenter/View/1399, newfillmore.com/?p=11419
- Buena Vista: recpark.sf.gov/DocumentCenter/View/8529 and /14542, thefrisc.com on its gutters
- George Sterling: its courts and slopes are read from the terrain
- Lawns: DataSF, see `docs/data-sources.md`

No picture or text of these pages is in the repository.
