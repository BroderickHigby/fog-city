# City parks

Alta Plaza, Lafayette, Dolores, McLaren, Balboa, Holly (Bernal), Hamilton, Jefferson Square, Duboce, McCoppin and
Crocker Amazon: the parks that have no module of their own. `?cityParks=0` turns them off.

| Part | File |
|---|---|
| Lawn color and standing blades (every mapped lawn in the city) | `../landscape/mown-lawn.mjs`, `../landscape/park-turf.mjs` `cityGrass` |
| Paths, beds, courts and play areas on the ground | `plans/<id>.png`, `ground.js` |
| Low ground cover in the beds, grass on small lawns | `cover.mjs` |
| Walls, stairs, courts, fences, playground, lamps, benches | `plans.json`, `build.js` |
| Trees: rows of the street tree table | `trees.json`, read by `../world.mjs` |
| Build near the viewer (600 m), drop far away (950 m) | `index.js` |

## The plans

`make-parks.py <buildings.json>` bakes everything from the mapped lawns (`public/tiles/sf/street-grass.json`, DataSF)
and `parks.config.json`. The gaps between two mapped lawns are the paths; wider gaps are planted beds.
`buildings.json` is a list of footprints from the collider pack, so no path runs into a house.

Plan picture: red = distance to the path edge (128 = edge, 24 a meter), green = bed, blue = 255 paved, 100 extra lawn.
Pixels are 0.5 m. Nothing is drawn under a stair, because its treads lie on the slope there.

Alta Plaza and Lafayette are drawn by hand in the block's own frame: `[meters west of the east street, meters south of
the north street]`.

## What is known and what is a guess

The layouts follow the pages below: walls, stairs, terraces, courts, playgrounds and tree kinds with their numbers.
Exact places were not surveyed. The other nine parks have paths, beds, lamps and trees by rule.
Walls and stairs have no collision of their own.

- Alta Plaza: recpark.sf.gov/DocumentCenter/View/1398, en.wikipedia.org/wiki/Alta_Plaza_Park
- Lafayette: recpark.sf.gov/DocumentCenter/View/1399, newfillmore.com/?p=11419
- Lawns: DataSF, see `docs/data-sources.md`

No picture or text of these pages is in the repository.
