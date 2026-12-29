# The Embarcadero at Washington St and Broadway

One sourced correction of the two junctions where DataSF joins The Embarcadero's divided
carriageways on a single median node. The road graph, the route, the junction paint, the signal
poles, the street-name posts, the route curbs and the lane stripes use the same corrected
geometry. The waterfront entry point applies the corrections when it loads the SF snapshot.

## The defect

DataSF street centrelines (`3psu-pn9h`) end all four Embarcadero carriageway edges on one node in
the median: Washington St `n24572000` and Broadway `n24570000`. Each carriageway leaves its lanes
about 20 m before the junction, swings 12 to 15 m into the median to the node, and swings back.

| Where | Route metre (shipped) | Swing into the median | Heading change |
|---|---|---|---|
| Washington St, northbound | 397 to 439 | 14.5 m | over 45° per metre |
| Broadway, northbound | 759 to 795 | 12.9 m | over 45° per metre |

The route, the cab's guide line, the median curb strip, the lane stripes, the junction patch,
the crosswalks and stop bars, two signal poles, a corner post, the signal phases and the traffic
all followed the swing. The shipped northbound signal pole at Broadway stood on the straight lane's
centre line. The shipped junction phases grouped Washington St with the southbound Embarcadero.

## The source

- Lines: DataSF Streets (`3psu-pn9h`) as shipped in `public/tiles/sf/roads.json`. ODC PDDL 1.0.
- Check: USDA NAIP orthophoto, USGS `USGSNAIPImagery` ImageServer, 0.6 m natural colour, public
  domain (17 U.S.C. 105), fetched 2026-11-26. Not shipped. Request boxes (EPSG:3857):
  Washington St `-13625107.70,4550627.73,-13624880.19,4550856.20`; Broadway
  `-13625360.48,4550995.82,-13625132.98,4551224.29`.
- Method: the photo resampled along each DataSF straight, then brightness profiles along and across
  each carriageway. Continental crosswalks and stop bars show as bright bands.
- No OpenStreetMap data is used.

What the photo shows:

- The straight DataSF lines lie on the real carriageways on both sides of both junctions. The
  northbound east kerb is within 0.5 m of the DataSF edge (14.7 m wide). No lane swings into the
  median; lanes, stop bars and crosswalks run straight through each junction.
- Southbound at Washington St the DataSF straights step 3.5 m west. The photo's crosswalk centres
  step 3.0 m west across the same junction. The step is kept.
- Northbound at Broadway the DataSF north straight is 2.0 m east of the south straight. The photo's
  east kerb runs straight, so the drawn north block is about 2 m east of the real one. That block is
  outside this correction; the join takes the 2 m inside the junction.
- Each Embarcadero approach has a stop bar about 3 m before a 6 to 8 m continental crosswalk.

`paint.mjs` `PHOTO` keeps each measured band with the profile frame it was read in.

## What changes

| Part | File | Change |
|---|---|---|
| Road graph | `junctions.mjs` `correctEmbarcaderoRoads` | Six carriageway edges (`c12553201`, `c12554201`, `c12555202`, `c12555102`, `c12554101`, `c12553103`) lose their median jog. Each carriageway is joined straight from its last DataSF vertex before the junction to its first after it, and its two edges meet at the point on that join nearest the node. Only those end points move. Ids, end-node ids, widths, lanes and directions are kept. The nodes keep their ids and positions. Washington St `c13403000` and Broadway `c3142000` are not changed and still end on the node, so every turn joins through it. |
| Junction paint | `paint.mjs` `junctionRecord`, `street-detail.mjs` `REPLACED_JUNCTIONS` | New patch outline, crosswalks and stop bars at both nodes, square across the real carriageways at the photo positions. Each carriageway leg runs on its own DataSF straight (the record's leg offset). |
| Patch drawing | `street-detail.mjs` `patchPieces` | The renderer fans each patch from one centre. Over a 60 m junction its triangles rose up to 10 cm above the ground and hid the crosswalks, which are only 3 cm higher. The outline is drawn as 3 m pieces (records `<node>~p<k>`, no legs); the node record keeps its legs and an empty ring. |
| Signal poles, corner posts | `street-detail.mjs` | The pipeline's own `buildFurniture` and `buildStreetSigns` on the corrected roads. Poles stand on the sidewalks; Embarcadero approaches share phase group 0. Corner ids change (`corner:n24572000:0/:2` become `:4/:1`). |
| Route curbs | `curbs.mjs` `trimJunctionCurbs` | Drops route strips inside the junction patches (the median side across the box). Fills the 16 m east-kerb gap that makeCurbs leaves around each meeting point, where no street meets the east side. |
| Lane stripes | `markings.js` `withJunctionsClear` | Removes route stripes inside the patches, so lane lines stop at the stop bar. |
| Tile road ribbons | none | Checked, no pass needed (see "Old tile ribbons"). |

The route is 22.35 m shorter: 11.73 m at Washington St and 10.62 m at Broadway, exactly the two
median detours. The joints bend by 0.3° (Washington St) and 4.4°/4.7° (Broadway, the 2 m DataSF step).

| Meeting point | lon, lat | Join length | From the node |
|---|---|---|---|
| Washington St northbound | -122.3952726, 37.7967602 | 30.30 m | 14.49 m |
| Washington St southbound | -122.3955273, 37.7966346 | 19.91 m | 12.01 m |
| Broadway northbound | -122.3975445, 37.7992935 | 25.80 m | 12.85 m |
| Broadway southbound | -122.3977859, 37.7991715 | 26.70 m | 12.37 m |

## Runtime integration

The [world loader](../world.mjs) corrects the six road edges before building the route and aligns the street detail before creating the signal rules and solid objects. The [game entry point](../main.js) trims the route curb geometry and clips the lane stripes against the same junction polygons. Navigation, traffic and the moving cab use the corrected road graph. The verified F-line median block ends south of these intersections.

## Stationed content

Places kept as route metres move 11.73 m north of Washington St and 22.35 m north of Broadway.
The game uses the re-stationed values to keep them on the same streets (an old metre's world point projected
onto the new route):

| Location | Original metre | Updated metre | Effect with the original metre |
|---|---|---|---|
| `traffic.mjs` `spacing` | `[64, 305, 715, 1260, 1720, 2330, 3080, 3830, 4800, 5300, 5800]` | `[64, 305, 703.27, 1237.65, 1697.65, 2307.65, 3057.65, 3807.65, 4777.65, 5277.65, 5777.65]` | Side-street cars start 22 m further on. In `journey.spec-node.mjs` one then meets the cab at route metre 2235 (1 hit; the test fails). |
| `promenade/places.mjs` `AREAS` | ferry `s:[18,700]`, wharf `[2250,2680]`, marina `[4730,5845]` | `[18,688.2734]`, `[2227.6514,2657.6514]`, `[4707.6514,5822.6514]` | The wharf area reaches one more junction mouth and the junction-mouth test picks it (fails). The marina boundary is sensitive to 5 cm: use the exact values. |
| `main.js` `startPositions` | piers 650, wharf 2180, bay 3650, fort 4550, marina 5290 | 638.27, 2157.65, 3627.65, 4527.65, 5267.65 | Each view starts 11 to 22 m further on. |
| `presidio/README.md` | route 7,078.1 m; gate metre 6242.47 | 7,055.8 m; 6220.12 | Text only. `presidio.spec-node.mjs` builds its own route and still passes. |
| `streetcar/` | metres up to 390 | unchanged | None: the block ends south of Washington St. |

Districts, fare stops, signal rules, the minimap and the tour stops are computed from the graph and
move by themselves.

## Old tile ribbons

The streamed tiles bake each DataSF edge as a ribbon, jog included. On tile `t-1_-1` (both junctions):

- Before: 202 (Washington St) and 129 (Broadway) samples of real carriageway were bare (no ribbon,
  no patch), about 150 m² and 100 m².
- After: none. The new patch covers every gap.
- The old jog ribbons left outside the new patch and streets: one 1.5 m² sliver at Washington St,
  touching the patch. No tile pass is needed. Far-LOD cells are not changed.

## Checks

```sh
node --test waterfront/embarcadero/embarcadero.spec-node.mjs
```

22 checks on the shipped SF files, all placed by world positions (the DataSF straights and the
nodes), not by route metres: graph changes and loud failure; joins and meeting points; the route
in its lane through both junctions (the shipped one swerved 12 to 15 m); joint bends; metres
removed; the F line untouched; paint against the photo bands; patch pieces; no bare carriageway
and no stray old ribbon (from the real tile glb); poles and posts from the pipeline builders, off
every carriageway; nothing standing in either carriageway; signal phases; stop rules at the painted
bars in the cab's lane; no curb in either box; the east kerb unbroken; four curb-free turn paths
per junction; lane stripes; a ride-along with the game's physics; the lead car's Broadway turn and
the oncoming cars.

## Limits

- The photo is 0.6 m. Crosswalk and stop bar positions carry about ±0.5 m.
- The crosswalks span the drawn 14.7 m carriageway. The real ones are narrower on some legs
  (bike lanes and the trackway).
- The 2 m DataSF step north of Broadway stays in the drawn north block.
- Other shared median nodes on the route (for example `n34014000`) were not checked.
- The F line is not extended past route metre 390.

## Ferry palms

`ferry-palms.mjs` adds nine Canary Island date palms to the tree inventory. They stand in the gaps of the surveyed row on
the plaza side of The Embarcadero, across from the Ferry Building: photographs of August 2026 show one close row there.
They use the loaded palm models, so they add no file. `ferry-palms.spec-node.mjs` checks the row and its distance to the road.
