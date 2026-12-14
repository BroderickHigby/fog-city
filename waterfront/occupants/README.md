# Cab occupants

A driver sits behind the wheel of the waterfront cab. While a fare is aboard, the rider sits in
the rear right seat. The rider is the same Rocketbox person who walked to the door. This folder
is render-only and owns only `waterfront/occupants/`.

## API

```js
import {createOccupants} from './occupants/index.js';

const occupants=createOccupants({assetRoot:CITY_ASSET_ROOT,renderer}); // starts loading, never blocks
body.add(occupants.group);   // vehicle.js `body`: the group the suspension moves, beside cab.glb

// every frame, after cab.update(...) and promenade.update(...):
const rider=promenade?.passenger();
occupants.update(dt,{steer:car.steer,riderId:rider?.id,riderSeated:rider?.state==='boarded'});

await occupants.ready;        // optional: true once the driver is seated
await occupants.prepare(id);  // optional: load a rider ahead of time (update() also does this)
occupants.info();             // files, load state and time, visible meshes, draw calls, triangles, grip
occupants.dispose();
```

- `group` sits at the identity of the `cab.glb` frame. Do not move it. The frame is metres,
  +Y up, -Z forward, +X right, floor at y = 0 (`generate_cab.py`; Blender (x, y, z) is glTF
  (x, z, -y)).
- `steer` is `car.steer`, the front-wheel angle: + is right, up to 0.6. It is the same value
  `vehicle.js` turns the `steering_wheel` node with.
- `riderId` is the fare passenger's id (`promenade.passenger().id`). The body loads as soon as the
  id appears, while the passenger waits at the curb.
- `riderSeated` must be true only in the `boarded` state. The rider shows on the same frame that the
  walker hides, and hides on the same frame that the walker reappears to get out. Call `update()`
  after `promenade.update()`, or the two can overlap for one frame.
- `info().driver.grip` measures each palm against the rim of the `steering_wheel` node as drawn
  (`palmGapM`), with the node's `rotation.z` (`rimTurn`). `info().visibleMeshes` counts the
  meshes the group draws: 1 for the driver, 2 with a seated rider.
- `compact` is an option for tests without a DOM. The game uses the default.

## The cab contract

The pose reads the numbers `cab.glb` exports. `seat-pose.mjs` holds them as `CABIN` (root
`extras.cabin`) and `STEERING_WHEEL` (node `steering_wheel` extras). The test fails if the GLB
gives other values.

- The fare's cushion (it rises 10° to the front), the seat-back line (10.2° recline), the
  headliner and the backlight glass over the seat.
- The footwell: mats at y 0.2715, the toe pocket under the front seat (z -0.22 to -0.02, roof
  0.43), the knee recess trim at z 0.222 and the partition at z 0.25.
- The driver's seat-back line (14° recline) and headliner.
- The rim: pivot (-0.37, 1.00, -0.50), rest tilt -0.607445 rad about X, radius 0.18 m,
  `radPerSteer` -0.75.

## Steering wheel sign convention

One rule drives the rim and the hands.

- A rim angle is measured in the wheel's own plane. 0 is 3 o'clock (node local +X). π/2 is
  12 o'clock (local +Y). The angle grows counter-clockwise as the driver sees the wheel.
- The node turns about its local +Z, the column, which points at the driver. A positive
  `rotation.z` turns the rim counter-clockwise as the driver sees it: a left turn.
- `vehicle.js` sets `rotation.z = radPerSteer * car.steer = -0.75 * car.steer`. So a right turn
  (`car.steer` > 0) gives a negative `rotation.z`, and the rim turns clockwise.
- Each hand holds its rest angle on the rim (`GRIP`: π - 0.18 and 0.18, "ten past nine").
  After a turn it is at `GRIP + radPerSteer * car.steer` (`gripAngles`). That is the same
  point of the rim, so the palms ride the rim and do not slip.
- Full lock (`car.steer` 0.6) turns the rim and the hands 0.45 rad (25.8°).

## Seats

| | Driver | Rider |
|---|---|---|
| Seat centre x | -0.37 (on the wheel) | +0.43 (`extras.cabin.rearRight.seatX`) |
| Height | the top of the hair at 1.385 m (headliner 1.436 m; the seat below the belt is not modelled) | the buttocks 2.5 cm into the cushion; the hair stays at least 1 cm under the ceiling |
| Back | against the front seat back (14° recline): 4.2 cm into it at the lower back, 2.5 cm clear at the shoulder blades, because the reach to the rim sets the fore-aft place | 1.2 cm into the rear seat back at y 0.78; nothing more than 3 cm into it (the squab is 45 mm thick) |
| Feet | ankles at y 0.37, z -0.70, inside the closed lower body | shoes flat on the mats, ankles at z 0.07, toes in the pocket under the front seat |
| Arms | IK onto the rim | hands on the thighs |

Every character is solved from its own standing idle, at its own scale. Nobody is scaled. The
rider's seat height follows each build: short riders sit as low as tall ones, on the same
cushion. The driver moves forward when the arms cannot reach the rim at full lock. All of this
is computed once, when the body loads.

The eight fare characters on the real cab (the test checks each value):

| Rider | Standing | Buttocks in cushion | Back in seat back | Hair under ceiling | Shoes over mats | Toes (z) | Knees behind trim |
|---|---|---|---|---|---|---|---|
| Female_Adult_01 | 1.74 m | 2.5 cm | 3.0 cm | 18.7 cm | 8.2 mm | -0.122 | 6.6 cm |
| Female_Adult_05 | 1.73 m | 2.5 cm | 2.7 cm | 18.5 cm | 6.0 mm | -0.121 | 6.9 cm |
| Female_Adult_07 | 1.72 m | 2.5 cm | 3.0 cm | 18.8 cm | 6.1 mm | -0.121 | 5.4 cm |
| Female_Adult_11 | 1.74 m | 2.5 cm | 2.2 cm | 10.1 cm | 4.4 mm | -0.124 | 6.3 cm |
| Male_Adult_02 | 1.82 m | 2.5 cm | 1.2 cm | 6.4 cm | 2.2 mm | -0.151 | 8.0 cm |
| Male_Adult_04 | 1.86 m | 2.5 cm | 2.0 cm | 1.9 cm | 0.9 mm | -0.140 | 6.7 cm |
| Male_Adult_08 | 1.82 m | 2.5 cm | 3.0 cm | 7.2 cm | 0.3 mm | -0.152 | 8.2 cm |
| Male_Adult_12 | 1.80 m | 2.5 cm | 2.7 cm | 8.9 cm | 2.0 mm | -0.151 | 7.1 cm |

The hair values are the least over 20 s of the rider's look about.

## Motion

- The driver's hands start at "ten past nine" and turn with the rim (above). The two-bone IK
  keeps both palms on the rim at every angle.
- The driver turns the head into a turn, up to 19°.
- The rider looks slowly about, mostly out of the right window.

## Bodies and cost

- The driver uses `models/crowd/driver.glb`, a higher-resolution version of `Male_Adult_10.glb`. The promenade never draws this character, so no
  walker looks like the driver.
- Street walkers and seated passengers use the same eleven-character roster and ID lookup. The twelfth character drives the cab.
- The bodies are compacted with `src/render/crowd-avatar-compact.ts`, as the promenade does. The
  material and the hair cut-out are the same as the walker's.
- Each body is one mesh and one draw call. The driver has 6,732 triangles; a rider has 6,722 to
  8,896. A body receives shadows and casts none. It is culled as one sphere.
- Each body uses about 8 MB of GPU textures (a colour atlas of 544 × 1632 and a normal atlas of
  544 × 1121, with mipmaps). There is the driver and at most one rider.
- The public release loads the [1.22 MB web driver](../assets/driver-web.glb) at the same URL
  for driving and walking. It keeps the [source driver's](../../public/models/crowd/driver.glb)
  rig and texture dimensions ([Microsoft Rocketbox, MIT](../../assets/imports/rocketbox-crowd/LICENSE.md)).
  To regenerate it with `cwebp` installed, run
  `node scripts/assets/compress-glb.mjs public/models/crowd/driver.glb waterfront/assets/driver-web.glb` from the repository root.
- The rider shares a model with the promenade. The seat solve takes 4 to 12 ms for a body in Node (Apple M5 Max).
  Nothing waits for it. With `renderer`, the textures upload at load time, not on the first
  frame that shows the body.
- `update()` takes less than 0.01 ms for each frame.

## Limits

- The driver's seat below the belt is not modelled. The driver's legs are posed inside the closed
  lower body, under the floor at the window line. Only the curbside rear door opens.
- The fingers close through the 14 mm rim tube (up to 13 mm deep), as a grip does at this
  scale. The palms stay on the rim and nothing touches the hub or the spokes.
- The rider has no getting-in motion. The walker at the open door becomes the seated rider in one
  frame, and back again at the drop-off.
- The tallest rider (1.86 m) has the least headroom: 1.9 cm under the headliner.

## Test

`node --test waterfront/occupants/occupants.spec-node.mjs`

It reads `cab.glb` and fails if `CABIN` or `STEERING_WHEEL` differ from its extras, or if the
node's pivot and axes differ from `WHEEL`. It seats the driver and all eight rider characters
with the real GLBs and checks every vertex against the triangles of `cab.glb`: nothing goes
through the roof, glass, pillars, doors, dash or partition, nothing goes out of the back of a seat
and nothing goes under the floor pan or the mats. For each rider it checks the cushion, the seat
back, the headroom, the shoes on the mats, the toes in the pocket, the knees and the door card.
It turns the `steering_wheel` node by the `vehicle.js` rule and checks that the palms stay on it at
five steering angles. It runs `createOccupants()` in that tree: the hands follow `car.steer`, and
the rider shows only while seated. It also checks that the pose is deterministic and that the
rider list matches `promenade/view.js`.

## Sources and licences

- Bodies: Microsoft Rocketbox, MIT (`assets/imports/rocketbox-crowd/LICENSE.md`), the files in
  `public/models/crowd/`. This folder adds no mesh, texture or other asset, and no runtime
  dependency.
- Code: original, this repository.
