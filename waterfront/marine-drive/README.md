# Marine Drive: Torpedo Wharf to Fort Point

Free driving on Marine Dr below the Golden Gate Bridge. The sim ground, the drawn ground, the
road ribbons and the hillside trees use one graded road bench. The Golden Gate towers and truss use the shore-visible bridge model.

## The defects

- **Sawtooth grade.** The shipped ground is a 10 m lattice of a 4 by 5 m DEM sample. The bluff
  runs onto the south half of Marine Dr. Along the centre line the grade reached 19.6 %. Across
  the 11 m carriageway the ground fell up to 5.4 m. The cab pitched up to 11.6° and left the
  ground. Long Ave had grades up to 29 % and cross slopes up to 46 %.
- **White blowouts.** The free-roam sidewalk strips and the drawn road follow that ground. They
  climbed over the bluff toe as light wedges.
- **Wet-plane flashes.** The wet-pavement mirror is fitted to the drawn road 8 m ahead. On the
  tilted ribbons its fitted grade jumped to 8 %. Its height fade cut the image to hard-edged
  wedges, and the pass gate switched off and on.
- **Tower panels and solid side apron.** The recovered bridge placed 32 emissive quads on
  the leg faces and a continuous solid strip alongside the deck. Both were conspicuous
  from the Warming Hut and Marine Drive.

## The sources

- **Road profile:** USGS 3DEP bare-earth DEM, `3DEPElevation` ImageServer `exportImage`, about
  0.9 by 1.1 m pixels, public domain. The two requests and their SHA-256 values are in
  `make-profile.mjs` (`DEM_SOURCES`). The median of seven samples across ±3 m, every 2 m, is in
  `dem-centerline.json`.
- **Cross-section check:** USDA NAIP 2022 orthophoto (0.6 m, USGS, public domain). The paved road
  is 6.4 to 6.8 m wide on the bluff stretch. The bluff rises within 1 m of its south edge. The
  bay side has a 1 to 1.5 m sea-wall cap, then riprap.
- **Trees:** San Francisco Planning urban tree canopy survey (DataSF `ni2e-vpbg`, ODC PDDL 1.0),
  checked against live vegetation in NAIP 2022.
- **Lines:** DataSF `3psu-pn9h` edges `c15184000`, `c19507000` and `c19490000`, unchanged.
- No OpenStreetMap data is used.

## What changes

| Part | File | Change |
| --- | --- | --- |
| Profile | `make-profile.mjs`, `profile.json` | The 3DEP centre line, smoothed (Whittaker, λ 4000), max grade 1.5 %. Both ends meet the shipped ground. Long Ave shares Marine Dr's height for 14 m, then follows its 3DEP climb (max 9.5 %) to Lincoln Blvd. |
| Ground | `field.mjs` | Tiles `t-14_-3`, `t-14_-4`, `t-15_-3` and `t-15_-4` go to a 2.5 m lattice. It samples the shipped surface exactly where nothing changes. The road bench is flat across: 11 m road, then a 2 m shoulder and a 7 m bluff toe on the south side. The bay side has a 3 m walk and a 6 m bank. Kept footprints and open water keep their ground. |
| Sim | `index.mjs` `marineDriveTileSteps` | The graded fields go to `buildWorld`, so collision, tyres and props use them. |
| Drawn tiles | `index.mjs` `correctMarineDriveCollider`, `render.js` `correctMarineDriveGltf` | The city's colliders take the same grade. Before the streamer admits a glb, the changed 10 m ground cells are redrawn on the graded lattice. Ground-level road and freeway vertices move by the grade under them, so `drapePavement` lays them on it. |
| Trees | `make-trees.mjs`, `trees.json` | 365 crowns (177 conifer, 188 broadleaf) as street-tree records `810000000` and up. Their height follows the measured crown. |
| Bridge | [Generator](../../assets/blender/models/golden_gate_span.py) | Twin open stiffening trusses, a braced Fort Point Arch, stepped tower portals and two rows of discrete roadway lamps. A generated elevation texture feathers the orange uplight along the tower steel. |

## Wiring

The exact hooks and their order are in the QA `API.md`. In short:

- `waterfront/world.mjs`: `marineDriveTileSteps` (or, all at once, `correctMarineDriveTiles`) runs
  on the tiles that go to `buildWorld`. `MARINE_DRIVE_TREES` joins the street trees.
- `waterfront/city.js`: `correctMarineDriveCollider(...)` runs last in the `TerrainCache`
  transform. `correctMarineDriveGltf(id, gltf.scene, terrain.map.get(id)?.ground)` runs in
  `loadTile` before it returns. `correctMarineDriveLandmark(model)` runs in the landmark
  `onModel` callback.

The sim and the city must both run the grade, or the drawn ground and collision differ.

## Limits

- The bay edge still follows the shipped 10 m water flags and `boundary.json` shore walls. The
  water line between the bank and the sea stays stepped.
- The road ribbon keeps the DataSF width (11 m) and line. NAIP puts the real centre 1 to 2.5 m
  toward the bay on the bluff stretch.
- Beside the Coast Guard sheds (metres 265 to 284) and the Fort Point lot building, the kept
  footprint ground leaves up to 2.3 % cross slope on the road edge.
- Tree classes come from crown colour (cypress or pine against eucalyptus) and are a plausible
  mix. Heights are representative, not measured.
- Far-LOD cells are not changed. They are masked under the streamed tiles near the drive.

## Check

```sh
node waterfront/marine-drive/make-profile.mjs            # prints shipped, DEM and graded grades
node --test waterfront/marine-drive/marine-drive.spec-node.mjs
```

The spec checks the source records, that `profile.json` can be rebuilt, and the grade and cross
slope limits. It checks the unchanged surface outside the grade, identical sim and city fields,
and that footprints and water keep their ground. It drives the cab both ways with the game's
physics, checks tree placement, the drawn-tile regrade and the bridge material.
