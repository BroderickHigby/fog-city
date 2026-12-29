# Waterfront hero cab (`cab.glb`)

The current [closed sedan](cab.glb) is built by [generate_executive.py](generate_executive.py) in Blender. It keeps the original rig and uses reshaped rear pillars, new lamps, a sculpted bumper and alloy wheels. Run the commands at the top of that script, followed by `node --test waterfront/assets/cab/executive.spec-node.mjs`. The updated model has 38,486 triangles and occupies 1,130,464 bytes. The playable electric convertible has a separate generator below.

## Original closed sedan and rig

The following sedan description, measurements and export instructions document the [original model](https://github.com/BroderickHigby/fog-city/tree/c39fc2ba1ef0e5f5932f218b4c66f411f478c95b/waterfront/assets/cab) used as the basis for the executive car.

An original four-door taxi sedan for the waterfront prototype. It has a three-box body with a
retro American influence: a long flat deck, a formal six-light greenhouse, a shoulder crease,
brightwork drip rails and belt mouldings, and graphite rubber bumpers. It has no make, badge,
livery or real registration. `waterfront/vehicle.js` loads it as `./assets/cab/cab.glb` and
adds the roof sign itself, so the model has none. The curbside (right) rear door is a real
hinged part, `door_RR`, so a fare can get in through an open door (see
[Curbside rear door](#curbside-rear-door-door_rr)). The steering wheel turns on its own pivot,
`steering_wheel` (see [Steering wheel](#steering-wheel-steering_wheel)), and the root carries a
seat contract for the occupants' pose (see [Cabin contract](#cabin-contract-extrascabin)).

## Electric crossover convertible

The web player and garage use [the compressed crossover](./cab-cross-open-web.glb). The [source crossover](./cab-cross-open.glb) stays uncompressed for authoring and the iOS conversion. After exporting the source, run `node scripts/assets/compress-glb.mjs waterfront/assets/cab/cab-cross-open.glb waterfront/assets/cab/cab-cross-open-web.glb` from the repository root with cwebp available. The compressor checks vertex and index data after decoding. It preserves the map dimensions and encodes the eight textures as WebP.

The browser starts the opening race with the same geometry, lettering, exterior paint and interior colour. The [cab packer](../../load-time/cab-pack.mjs) uses six 512 px [mipmaps](mips/) for the wheels and surface detail until the [full maps arrive](../../load-time/cab-detail.js). The garage and direct starts use the complete GLB. If the grid file fails to load, the game retries with that GLB.

After recompressing the crossover, run `node waterfront/load-time/cab-pack.mjs --regenerate` from the repository root with `dwebp` and `cwebp` installed. Check in the new mipmaps and remove superseded versions. Each name includes a hash of its source map. The release build reads the checked-in mipmaps and copies the original 2048 px images directly out of the GLB. The [cab asset licence](LICENSE.txt) also covers these derivatives.

The yellow Fog City taxi has teal and vermilion bridge artwork and [original lettering](fog-city-lettering.svg) on both sides. The Blender generator uses its transparent [print texture](fog-city-lettering.png). The playable convertible uses [cab-cross-open.glb](cab-cross-open.glb). Its four doors and wheels have independent pivots. The curbside rear door serves the fare. The central scanner is recessed into the front windshield header. The two smaller fender pods and grille camera stay on the body. The model uses metres, glTF +Y up and −Z forward. It measures 4.88 m long, 2.14 m across the pods and 1.54 m to the header.

Run [generate_crossover.py](generate_crossover.py) with Blender to regenerate it. Set `CAB_OUT_DIR` for the GLB directory and `CAB_BLEND` to a full .blend filename to save the editable scene. Both include the seat metadata. The following sedan measurements predate the executive restyle.

## Rebuild and check

Blender runs headless only (`-b`). The Blender UI is never opened. From the repository root:

```sh
BLENDER=/Applications/Blender.app/Contents/MacOS/Blender
"$BLENDER" -b --factory-startup -noaudio --python-exit-code 1 --python waterfront/assets/cab/generate_cab.py
node waterfront/assets/cab/check-cab.mjs
# optional look-dev renders, written outside the repository
# (views, then the door angle in degrees, then `reverse` to light the reverse lamps):
"$BLENDER" -b --factory-startup -noaudio --python-exit-code 1 --python waterfront/assets/cab/render_cab.py -- <out-dir>
"$BLENDER" -b --factory-startup -noaudio --python-exit-code 1 --python waterfront/assets/cab/render_cab.py -- <out-dir> "" roadside,doorway,top 68
```

The build is deterministic. Four runs on Blender 5.2.2 LTS wrote byte-identical files
(sha256 `d60f326d…068e`). The generator needs no network. It imports the repository's own
helpers from `assets/blender/lib/` (`fc.py`, `vehicle.py`) and does not change them.
`CAB_OUT_DIR=<dir>` makes it write the GLB to another folder for an experiment.

## Contract

| Item | Value |
|---|---|
| File | `cab.glb`, 1.10 MB, 40,242 triangles, 0 textures, no required extensions (plain `GLTFLoader`) |
| Frame | metres, glTF +Y up, front -Z, right +X, floor at y = 0 |
| Size | 4.72 m overall (body 4.58 m plus bumpers), 1.85 m body (1.87 m at the door handles, 1.90 m at the bumpers, 2.18 m at the mirrors), 1.47 m to the roof crown |
| Nodes | `cab` > `body`, `door_RR`, `steering_wheel`, `wheel_FL`, `wheel_FR`, `wheel_RL`, `wheel_RR` |
| Wheels | origin at the hub (x ±0.80, y 0.34, z ∓1.35; wheelbase 2.70 m to match the waterfront physics), identity rest rotation, spin about local +X; extras `wheel`, `spinAxis`, `radius` 0.34, `steer` (front only) |
| `body` | the shell, glass, interior and trim; `vehicle.js` reads its bounds for the roof-sign height (unchanged by the door: 1.473 m) |
| `door_RR` | the curbside rear door; origin on the hinge axis, identity rest pose, yaw about local +Y (below) |
| `steering_wheel` | rim, hub and two spokes; origin at the rim centre; rest rotation a tilt about X so local +Z is the column; turn it with `rotation.z` (below). The only node with a rest rotation |
| Materials kept | `paint` (warm ochre, clear coat), `glass`, `light_taillight`, `light_headlight`, `brightwork`, `rim` |
| Other materials | `light_reverse`, `trim_black`, `underbody`, `graphite`, `rubber`, `interior`, `upholstery`, `lens_clear`, `indicator_lens`, `lamp_red_dark`, `plate`, `plate_ink`, `defroster` |
| Root extras | `fcModel: "waterfront-cab"`, `license: "MIT"`, `plateText: "FOG CITY"`, dimensions, `cabin` (the seat contract) |

Notes for the runtime:

- `glass` is `alphaMode BLEND` at alpha 0.52, so the interior shows through. This differs
  from the `assets/blender` rule for `public/models/` (MASK or opaque only). That rule does
  not cover this waterfront-only asset, and the brief asks for real rear glass.
- The `light_taillight` emissive factor is about 0.5. `vehicle.js` drives it at ×0.48 (tail)
  and ×2.1 (brake). A full factor at ×2.1 tone-maps to orange, but half of it stays red. The
  same lamp material lights the high-mounted stop lamp on the parcel shelf.
- Only `light_*` materials are emissive. The reverse-lamp lenses use their own material,
  `light_reverse`: the look of `lens_clear` plus a warm white emissive colour that ships
  switched off (`KHR_materials_emissive_strength` 0, so three.js loads it with
  `emissiveIntensity` 0). To light them in reverse, set that material's `emissiveIntensity`
  (about 1.5) and back to 0, the same way `vehicle.js` drives the other lamps. No geometry
  changed. Indicators and reflectors do not glow.

## Curbside rear door (`door_RR`)

| Item | Value |
|---|---|
| Node | `door_RR`, a child of `cab` (a sibling of `body` and the wheels), so it moves with the sprung body group in `vehicle.js` |
| Hinge | the node origin: glTF (0.945, 0.270, 0.340), on the door's front shut line, 2 cm outboard of the skin and clear of the rub strip and handle |
| Axis | local +Y (glTF up), `extras.hingeAxis` `[0, 1, 0]`; set `rotation.y` |
| Closed | `extras.closedAngle` 0 (the identity rest pose; the shut door is the original body) |
| Open | `extras.openAngle` 1.1868 rad, `extras.openAngleDeg` 68; positive swings the rear edge outward |
| Clearance | no triangle of the door meets the body or the wheels from 1° to 90°; at 68° the nearest gap is 3 mm, between the door's bottom edge and the sill next to the hinge. Under 1° only the dark shut-line beads touch along the rear edge (under a millimetre, as a seal does) |
| Swing | at 68° the door reaches 0.75 m past the body side (0.81 m at 90°); its lowest edge stays 0.27 m above the tyre contact plane, so it clears a 15 cm curb |
| `extras.boardPoint` | glTF (1.185, 0, 0.957): where a walker of radius 0.26 m (the crowd's) stands to get in, between the body side and the open door |
| `extras.seatPoint` | glTF (0.43, 0.4478, 0.7596): the hip of a fare on the curbside rear seat, the same point as `extras.cabin.rearRight.hip` |

The door is cut from the same lofted body along the shut lines the closed body draws, so it
carries the exact paint, glass, window frame and seal, B-pillar trim half, quarter glass,
belt moulding, rub strip, handle and shut-line beads. Nothing of the panel stays on the body.
Inside it has an inner glass face, frame shut faces, painted door shut faces, a window ledge
with a lock knob, and a door card with an upholstered insert, an armrest and a release lever.

The body gets painted jambs and a sill round the opening, and a real rear footwell behind it
(the bench and footwell are described under [Cabin contract](#cabin-contract-extrascabin)).
The rear shut faces lean forward inboard, so their radius from the hinge
only grows toward the skin, and the frame stops a few millimetres short of the post and the
C-pillar. That is why the swing is clean. With the door shut the outside is unchanged; only
the view through the rear side glass now looks down into the footwell instead of onto a floor
at belt height.

The runtime reads all of this by name: `vehicle.js` sets `door_RR.rotation.y` to
`extras.openAngle` times the door fraction and drives `light_reverse`, and the fare walks to
`extras.boardPoint` (`passenger-door.mjs`). The door shares the body's material objects.

## Steering wheel (`steering_wheel`)

The rim is the first builds' rim, vertex for vertex: the same 0.18 m polyline with a 14 mm
tube, at the same place (checked against the old file to 0.1 µm). It is now its own node, with
a hub and two spokes at 4 and 8 o'clock (the old wheel had only the rim and the column end, so
a turn could not be seen). The column stays in `body` and never moves.

| Item | Value |
|---|---|
| Node | `steering_wheel`, a child of `cab` (a sibling of `body` and `door_RR`), so it moves with the sprung body group |
| Pivot | the node origin, the rim centre: glTF (-0.37, 1.00, -0.50), `extras.pivot` (the occupants' `WHEEL.center`) |
| Rest rotation | quaternion (x, y, z, w) = (-0.29907, 0, 0, 0.95423): a tilt of -0.6074 rad (-34.8°) about X, `extras.restTiltX`. three.js loads it as `rotation` (-0.6074, 0, 0), order `XYZ` |
| Local axes | +Z = the column axis toward the driver, glTF (0, 0.5708, 0.8211) in the cab frame (`extras.steerAxisModel`, the occupants' `WHEEL.normal`); +X = 3 o'clock (the cab's +X); +Y = 12 o'clock (`WHEEL.up`) |
| Axis | local +Z, `extras.steerAxis` `[0, 0, 1]`; set `rotation.z` only |
| Sign | a positive `rotation.z` turns the rim counter-clockwise as the driver sees it (a left turn). A right turn (`car.steer` > 0) needs a negative angle |
| Rule | `rotation.z = extras.radPerSteer * car.steer`, `radPerSteer` -0.75 (the occupants' `HANDS_PER_STEER`, with the sign), so the rim turns with the hands |
| Range | `extras.maxSteer` 0.6 rad of `car.steer` gives `extras.maxTurnRad` 0.45 rad (25.8°) each way |
| Other extras | `rimRadius` 0.18, `rimTube` 0.014, `spokesDeg` [-40, 220] (0 = 3 o'clock), `columnInBody` (the fixed column's two ends), `rule` (the text above) |

Runtime, two lines (in `vehicle.js` terms; `model` is the loaded scene, `c` the car state):

```js
const steeringWheel = model.getObjectByName('steering_wheel');               // once, in createCab
steeringWheel.rotation.z = steeringWheel.userData.radPerSteer * c.steer;     // each frame, in update
```

Because the rest rotation is a pure X tilt and three.js uses Euler order `XYZ`, setting
`rotation.z` turns the node about its own column axis and keeps the tilt. The pivot does not
move; the rim's radius and plane stay within 4 nm at every angle.

## Cabin contract (`extras.cabin`)

The root node carries `extras.cabin`: the fare's seat (`rearRight`) and the driver's seat back
as numbers, for the occupants' seated pose. Everything is in the glTF model frame (metres,
+X right, +Y up, +Z rear, floor at y 0): the frame the occupants group uses when it sits at
identity under the sprung body. 2D points on the seat's centre plane are `[y, z]`.
`check-cab.mjs` casts 21 rays and fails if any value is more than 3 mm from the mesh.

| Key (`rearRight`) | Value | What it is |
|---|---|---|
| `seatX` | 0.43 | the fare's centre line |
| `cushion.bight` | [0.356, 0.8831] | where the cushion top meets the seat back |
| `cushion.flatTo` | [0.42, 0.52] | the flat top runs to here; then a 41 mm round nose to the front edge, `frontEdge` [0.4288, 0.47] |
| `cushion.angleDeg` | 10 | the top rises toward the front: y = 0.356 + (0.8831 - z) tan 10° |
| `hip` | [0.43, 0.4478, 0.7596] | the hip joint (Bip01 thigh roots) of a seated 1.8 m Rocketbox rider, buttocks `sinkM` 0.025 m into the cushion |
| `back.line` | [0.356, 0.8831] to [0.9618, 0.9921] | the back's front face, reclined `angleDeg` 10.2° |
| `back.topRollFront` | [1.0024, 0.9711] | the top roll's front (radius 0.05) above the back |
| `back.headrest.front` | [1.1371, 1.0706] | the rear headrest's front face centre (0.25 m wide, 0.13 m tall) |
| `head.headlinerY` | 1.4319 | the headliner over the seat, flat to z 0.90 |
| `head.ceiling` | [z, y] at x 0.43 | the headliner, then the backlight glass behind z 0.90 (1.4016 at z 0.95, 1.3551 at z 1.00) |
| `floor.y`, `floor.matTopY` | 0.27, 0.2715 | the footwell floor and its mats (mats x 0.13 to 0.67, z -0.208 to 0.465) |
| `feet.toeSpace` | z -0.02 to 0.21, roof 0.60 | behind the front seat back the partition is open from the floor to 0.60 |
| `feet.toePocket` | x 0 to 0.80, z -0.22 to -0.02, roof 0.43 | under the empty front seat: toes go here |
| `feet.kneeRecess` | z 0.21 (trim 0.222), y 0.60 to 0.86 | the partition's knee recess on the fare's side; above 0.86 the partition is at z 0.25 |

`driver.back.line` is [0.9484, 0.0703] to [1.2007, 0.1332] (14° recline, the front face above
the belt; the driver's seat below the belt is not modelled), with the headrest centre at
(-0.37, 1.255, 0.21) and the headliner at 1.4364.

What the bench is: a cushion that rises 10° to its front edge on a recessed plinth, and a back
reclined 10.2° from inside the cushion up to the top roll. The back is 45 mm thin at its foot,
where the floor pan rises over the rear axle behind it, and its ends stay clear of the wheel
tubs. The footwell floor runs from the rear tub forward under the front seat. Behind the driver
(x < 0) the toe space keeps the door work's size, clear of the driver's seat. On the fare's
side the partition opens to 0.60 m, steps forward 4 cm at knee height, and a toe pocket runs on
under the empty front seat. The front seat backs, the rear top roll and the rear headrests now
recline (the first builds tilted them forward).

A trial seating of all eight rider characters with the occupants' own solver, using these
numbers, put every one on the cushion (buttocks 2.5 cm in), with shoes on the mats, toes in the
pocket, knees 5.8 to 8.3 cm behind the recess trim and hair 1.9 to 18.5 cm under the ceiling.
The tallest (1.87 m) has the least headroom.

## What is modelled

- Rear: wrap-round tail lamps in inset dark housings, each with a brightwork divider rib and
  a clear reverse section (`light_reverse`). The lamps are split at the trunk-lid shut line. A ribbed
  red-reflector centre panel joins them. There is a recessed plate pocket with a lamp hood, a
  graphite bumper with a brightwork top edge and a rubber rub strip, and a recessed dark
  valance.
- Rear glass: see-through, with a black frit border, a brightwork reveal and 11 defroster
  lines with bus bars inside the glass. Rear headrests, front seats, the dash, the steering
  wheel and the rear-view mirror show through it. The roof has a headliner, so no view through
  the glass ends in a missing face.
- Body: lofted sections with a crisp shoulder crease and round wheel openings with dark
  liners. There are door, bonnet, trunk and fuel-door shut lines, a rear-door dogleg, pull
  handles, door rub strips and square graphite mirrors. The curbside rear door opens onto
  painted jambs and the rear bench.
- Wheels: 0.34 m tyres with tread grooves, slotted retro wheel covers, a brightwork lip,
  lug nuts and a centre cap.
- Front: quad sealed-beam headlamps, a brightwork grille, wrap-round amber indicators, side
  markers, a bumper, wipers and a front plate.
- Plates: 305 × 152 mm. They read **FOG CITY** in embossed strokes drawn by the generator
  (an original condensed face, not a font file), with an amber band and two bolts.

## Foschia Spider, the player's sports car

`foschia-spider.glb` is the player's other car: an open two-seater for one fare, chosen in the garage
([player-car.mjs](../../player-car.mjs)). [build_foschia.py](foschia/build_foschia.py) makes it from
`riptide-spider.glb`: an open deck with two fairings and a louvred engine cover, a black tail panel with one
light bar, a diffuser with centre exhausts, black vents in the doors and the tail corners, a new mouth and
splitter, a black windscreen frame, graphite wheels, its own paint and a baked shade map.
[pack.mjs](foschia/pack.mjs) compresses it, and [one-wheel.mjs](foschia/one-wheel.mjs) stores one wheel for all
four: the right ones mirror the left ones, the rear ones are 29 % wider and 6 % taller, so the wheel nodes carry a
scale (only the tire of the right side has its own picture coordinates, for its words). [The carbon finish](foschia/carbon.mjs) is applied offline after the wheel pack. It uses the original front-corner weave on
the rocker, exposed fender bands and nose, and fairs the rocker normals along the length of the car. To reproduce
only this step from a stock, uncorrected packed Foschia, run `node waterfront/assets/cab/foschia/carbon.mjs input.glb output.glb`.
It keeps the two-seat contract (doors, seats, wheels, steering
wheel, lamps) and adds `sillY` to the doors. The paint's `ownPaint` extra tells the garage that its map holds
shade only. It is under half the web taxi's download, with fewer triangles and smaller pictures.

## Sources and licences

- `foschia-spider.glb`: adapted from `riptide-spider.glb` below, so from "Car Concept" by Eric Chadwick,
  CC BY 4.0, with the changes named above. The credit in the app names both cars.

- `riptide-spider.glb` (and `public/models/waterfront-fleet/riptide-spider{,.lod0,.lod2}.glb`): the body is
  adapted from "Car Concept" by Eric Chadwick, Darmstadt Graphics Group GmbH (© 2024), Khronos glTF Sample
  Assets, CC BY 4.0 (https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept).
  Changes were made: open two-seat body, family record size, new materials and textures, no source logos.
  The credit line is in the app under Settings, "Sources and credits". Seats, steering wheel, node names
  and extras are this repository's own (MIT).

- `longshore-roadster.glb` (and `public/models/waterfront-fleet/longshore-roadster{,.lod0,.lod2}.glb`): the body
  is adapted from the "BMW" benchmark mesh by Mike Pan (made for a Blender 2.7 demo scene), OBJ edition by
  Morgan McGuire in the McGuire Computer Graphics Archive (https://casual-effects.com/data/), licence
  "CC0/Public Domain". No credit is required; one is given in the app under Settings, "Sources and credits".
  Changes were made: every maker badge and the twin grille are removed, the roof is off, the car is
  re-proportioned to the Longshore record (long bonnet, cabin moved back), new grille, deck, cabin, stripes,
  materials and textures. Seats, steering wheel, node names and extras are this repository's own (MIT).

- Geometry, materials and plate lettering: original, generated by `generate_cab.py`, MIT
  (`LICENSE.txt`). No external mesh, texture, font or photograph is in the file.
- Helper code: `assets/blender/lib/fc.py` and `vehicle.py` (this repository). The station
  interpolation `smooth_table` is adapted from `assets/imports/civilian-car/generate.py`
  (this repository, MIT).
- Look-dev renders light the scene with `waterfront/assets/venice_sunset_1k.hdr`, the
  waterfront's existing reflection map. The HDR is not in the GLB.
- Design references were general: the retro American three-box sedan and taxi type. No
  real make, model, badge, livery or registration was copied.

## Sanity checks (`check-cab.mjs`)

The script reads everything back from the GLB. It checks:

- the size is under 2 MB and the triangle count is under 45,000;
- there are no required extensions and no textures;
- the floor is at y = 0;
- the overall length is 4.6 to 4.8 m, and the shell width is 1.80 to 1.90 m;
- the bumpers are within 1.92 m;
- the roof is 1.40 to 1.52 m and has no sign or bar;
- the four kept materials are present, and the glass is see-through;
- only `light_*` materials are emissive;
- the front is at -Z;
- the `body` node exists;
- each wheel is named, with its pivot at the hub, identity rest rotation, radius 0.34, the
  correct side and end, and spin about X;
- no real make or brand names appear;
- the plate text is recorded;
- `door_RR` is a mesh node under `cab` with an identity rest pose;
- its hinge is at the front outboard edge: every door vertex is inboard of and behind the axis;
- its extras give the yaw axis, the closed and open angles, the board point and the seat point;
- it carries paint, glass, brightwork, trim and a card;
- the body has no faces in the door panel (no duplicated body behind the open door);
- the door stays under the roof crown the runtime reads from `body`;
- `light_reverse` has its emissive colour baked and ships dark (emissive strength 0);
- `steering_wheel` is a mesh node under `cab` with a pure X tilt, its origin on the pivot and
  its local +Z on the recorded column axis;
- its rim is round about local Z, and nothing reaches past the rim;
- its extras give the steering rule, and the column stays in `body` with no rim left there;
- `extras.cabin` exists, the door's `seatPoint` is its hip, and 21 rays find the cushion, back,
  headliner, backlight, mats, toe pocket, toe space, knee recess, partition, rear headrest and
  driver's seat back where the contract says (within 3 mm);
- the seat backs recline, and the contract hip sits on the cushion.

The first 25 checks are the original contract and are unchanged. The script now applies each
node's full transform (translation, rotation, scale) to its vertices. The swing clearance above
comes from a separate sweep that tests the door against the body every few degrees.
