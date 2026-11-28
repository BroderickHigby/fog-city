# Fort Point

Fort Point National Historic Site (Fort Winfield Scott, 1853–1861) stands under the south arch of the Golden Gate Bridge. This directory replaces its GIS records with the fort's own walls, in the city renderer and in the sim world.

## What was wrong

The shipped pack had two records for the fort, both in tile `t-15_-4`:

| Record | Footprint | Height over its street level | What it is |
| --- | --- | --- | --- |
| `201006.0000856` | the fort's 17-sided outline | 15.7 m | the fort, drawn as a beige office podium |
| `201006.0000856-tower` | a 33 m square inside it | 64.6 m | not a structure |

The pipeline's two-tier split (`pipeline/lib/buildings.ts`) found a LiDAR maximum of 64.18 m inside the fort's footprint, over a 15.28 m median. That maximum is the bridge deck over the fort's west half. The split turned it into a "tower", and the tower reached the deck. The light (Fort Point Light) is about 8 m tall on a stair tower and has no record of its own. The south anchorage and the arch pylons have no building records near the fort. Only these two records change; other buildings, the bridge model and its deck stay as shipped.

## What replaces them

- **Collision** (`replace.mjs`): four parts that cover the surveyed footprint exactly: the gorge block (21.75 m above sea level), the east and west casemate wings (20.05 m) and a low parade slab. They stand on the podium's street level, `baseY` 4.71 m.
- **Drawing** (`model.js`, `render.js`): a generated model, about 20,000 triangles in 8 draws. It has Flemish-bond red brick, a granite foundation, quoins, cordon and coping, 90 embrasures (30 per tier), 46 gorge windows and the sally port. Inside there is a three-tier arcaded parade with the iron gallery, three octagonal stair towers, two wooden penthouses, 23 gun platforms and the barbette railings. Fort Point Light (1864) stands on stair #2, and the flagpole stands on the third tier.
- The baked near meshes and near building detail of both records are hidden through the streamer. The far skyline drops them through the landmark hull filter.

## Sources

- Footprint: DataSF Building Footprints record `201006.0000856`, unchanged. Its 17 edges match the face lengths in the NPS Historic Structure Report to about 1 m. The report gives the east face as 70 ft, the north face as 43 ft, the northwest face as 140 ft and the west face as about 130 ft.
- Plan inside the walls: the NPS site plan in the same report (p. 130), fitted to the footprint corners. It shows the parade, gallery, colonnade, stair towers and shot furnace.
- Heights: the report's section I-J (p. 132), scaled by the stair counts (19 and 20 granite steps of 8 in. per tier). The result is tier floors at 0, 3.96 m and 7.98 m, the seaward barbette at 13.4 m and the parapet at 14.9 m. The gorge is 16.6 m, from HABS photos 13 and 16 and the LiDAR podium median.
- Detail and colour: [HABS CA-1239](https://www.loc.gov/pictures/item/ca0649/) (65 photographs, data pages, caption pages), the [NPS image gallery](https://www.nps.gov/goga/learn/photosmultimedia/fort-point-images.htm), and the [2006 Historic Structure Report](https://home.nps.gov/goga/learn/historyculture/upload/2006-fopo-hsr.pdf) "Physical Description" and "Barbette Tier".

Known differences from the sources:

- The report gives the gorge as 110 ft. The surveyed edge is 231 ft, and the HABS card gives the fort as 250 ft long. The footprint is kept.
- The report gives the parade as about 50 × 100 ft. Its own plan, scaled to the footprint, gives about 77 × 159 ft. The plan is used.
- The real lot in front of the gorge is paved. The tile ground there is drawn as grass; that ground is not changed here.

## API

`index.mjs` has no three.js; the sim world and the node spec import it. `render.js` adds the model.

| Export | Use |
| --- | --- |
| `replaceFortPointTiles(tiles, world = 'sf')` | the sim world: `{ tiles, replacement }` |
| `replaceFortPointCollider(tile, world = 'sf')` | one streamed city collider; the same object if untouched |
| `attachFortPoint({ parent, hide, farSources, onModel })` | the city: model, near-mesh hiding, far filter; returns `{ group, info(), dispose() }` |
| `isInsideFortPoint(x, z, marginM)`, `fortPointDistance(x, z)` | footprint tests for roads, lamps and props |
| `fortPointTopAt(x, z)` | highest drawn surface over a point, or `null` |
| `fortPointFootprint()`, `fortPointBounds()`, `FORT_POINT_SOURCE_IDS`, `FORT_POINT_SOURCE_RECORDS` | the surveyed ring and the replaced records |
| `FORT_POINT`, `FORT_POINT_SPOTS` | names, heights, and world points of the light, flagpole, sally port and parade |

The QA folder's `API.md` lists the exact integration lines.

## Check

```sh
node --test waterfront/fort-point/fort-point.spec-node.mjs
```
