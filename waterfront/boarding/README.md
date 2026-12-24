# Curbside boarding

The fare gets into and out of the waterfront cab through the curbside rear door, one continuous
motion on one body. This folder is render-only, plus a pure timeline the passenger's state
machine can read. It owns `waterfront/boarding/`.

## Open cars: through the door

The game's taxi is open, and so are the two-seat cars. Their fare gets in and out through the real door on the curb
side: the rear one of a four-seat car (`door_RR`), the front one of a two-seat car (`door_FR`, when the cabin has
`frontRight`). One continuous move at the speed of a person: 3.4 s in, 3.1 s out (`door-times.mjs`).

- In: the hand takes the handle and pulls, the door swings out on its hinge, the rider walks into the opening, turns
  the back to the seat, sits, takes one leg in and then the other over the sill, and pulls the door shut by its card.
- Out: a push on the door, the legs out over the sill, up, out past the door's rear edge with a hand on its top, which
  brings it round and shuts it, and a turn toward the curb.

`door-move.mjs` makes the points and the key poses from the car itself: the hinge, the swing, the door's length, the
sill (`driver-door/script.mjs` `layout()`, read by `readDoors()`) and the seat's hip. So a new car needs no numbers here,
only a `door_*` node with `hingeAxis`, `openAngle` and `sillY`, as the driver's door does. `cab.doorMove` holds the
stance, the exit and the headings for the walker; after a change of the fare car call `promenade.setDoorMove()`.

The chase view goes to the curb side during the approach. With a parked car in the way (`occupied` in `cameraHint`) it
looks over that car. Players can still turn the camera.

At the door, the walking body stays visible until the matching seated rig has finished loading. If its asset fails, the pickup clears and the rider walks away. A later fare can request the model again. A car with a roof (`cab.glb`) uses the longer sequence below, which ducks under it.

## What the rider does

Getting in (4.73 seconds at the curb, 7.8 animation seconds):

1. The walker stops at `BOARD.stance`, beside the shut door, and faces its rear part.
2. The right hand goes down to the real pull bar of `door_RR`. The knees bend and the back leans
   over it. The door does not move until the palm is on the bar and the fingers close.
3. The hand pulls the door open 12 degrees and lets go. The door swings on to 68 degrees while the
   rider steps back out of its sweep, then walks round its rear edge into the gap between the body
   and the door.
4. The rider turns the back to the seat, bends the knees, ducks the head under the roof rail and
   sits on the cushion's edge, one hand behind on the cushion and one on the thigh.
5. The rider scoots back, pivots, and lifts the legs over the sill behind the open door's card
   into the footwell. Then the rider slides across, pulls the door round by its armrest and lets
   it swing shut.
6. The pose settles into the occupants' exact seated pose. From then on the occupants module
   shows the same body with the same vertices.

Getting out (4.12 seconds at the curb, 6.8 animation seconds) is the same path in reverse: the inside release lever, a
push on the armrest, the legs out over the sill, stand up, two steps out past the door's rear
edge, the left hand pulls the door shut by its rear edge, and a turn to walk away. The walker
takes over at `ALIGHT.exit` and blends out of the rider's last pose.

## Files

| File | What | three.js |
|---|---|---|
| `script.mjs` | The timeline: stance and exit points, times, the door fraction, events, the grip points on the door | no |
| `choreography.mjs` | Key poses (hips, facing, spine, head, feet, hands) and their monotone cubic interpolation | no |
| `pose.mjs` | The solver on the Rocketbox skeleton: pose snapshots, two-bone IK for the legs and arms, the reach and headroom assists | yes |
| `door-times.mjs`, `door-move.mjs` | The move of an open car: times and door angle; points and key poses made from the car | no |
| `index.js` | `readDoorMove(model, cabin)` and `createBoarding({occupants, door, move})`, which `vehicle.js` exposes as `cab.boarding` | yes |
| `handoff.mjs` | The walker's pose into the boarding and the alighting's pose back to the walker (`promenade/view.js`) | yes |
| `boarding.spec-node.mjs` | The test, on the real `cab.glb` and the eight real rider GLBs | yes |

The integration API for the passenger state machine and `main.js` is in the session's
`API.md`. In short: the state machine walks to `BOARD.stance`, then counts `t` through the new
states `boarding` and `exiting`. `main.js` takes the door fraction from `boardDoor(t)` and
`alightDoor(t)` and calls `cab.boarding.update(dt, {id, mode, t, groundY, handoff})` before
`cab.occupants.update(...)`.

## How the pose is built

Each frame, in the occupants group's frame (the cab frame under the sprung body):

1. The base is the character's standing idle, blended toward the occupants' seated pose by `seat`.
2. The root turns to the key's facing. It moves so the hip joints land on the key's hips. A
   standing key is on the ground frame (the cab's position and heading at the curb height, kept
   upright), so the feet stay planted while the body bobs on its springs.
3. The spine bends, sideways and forward, and twists. The head ducks and turns.
4. Reach assist: if a door grip is beyond the arm (each character's own arm length), the knees bend
   first, up to 14 cm, then the torso bends, up to 0.45 rad. It scales with the reach's weight.
5. Headroom assist: the head's outline (13 points of its hair, per character) stays under the roof
   over the opening (cab.glb: the headliner at 1.398 m and the cant rail's lip at 1.245 m) while
   sitting. Standing, it stays off the cab's side glass, pillars and roof edge. It is one smooth
   function of the keyed pose.
6. Two-bone IK puts each ankle on its target, with the knee toward the facing and the sole flat.
7. Two-bone IK puts each palm on its grip. The target moves from where the base pose holds the
   hand to the grip, so the arm never flips between two far-apart poses.
8. `exact` blends to the occupants' exact seated pose (the end of boarding and the start of
   alighting). The walker's last pose blends out over the first 0.3 s.

The grips, in the door's own frame, from the door's meshes in `cab.glb`: the exterior pull bar
(brightwork, centre y 0.515, z 0.50), the rear shut face (z 0.79), the armrest (upholstery, inner
face x -0.209) and the inside release lever (brightwork, x -0.153, y 0.47, z 0.09). The door's
hinge (0.945, 0.27, 0.34) and open angle (1.1868 rad) are its node's. The test fails if the GLB
moves any of them.

## Cost

- No new mesh, texture, clip, file or network fetch. The rider is the occupants' rider body,
  which loads while the fare waits at the curb.
- While boarding or alighting the body casts a shadow, as the walker does, and is not
  frustum-culled (it moves out of its seated culling sphere). Otherwise the occupants' settings
  apply.
- Per frame while active: a pose blend over the skeleton's 81 bones and IK on about 30. Nothing
  runs when idle.

## Test

`node --test waterfront/boarding/boarding.spec-node.mjs`

The test runs the whole boarding and alighting for each of the eight rider characters at 30 steps
a second, on a 15 cm curb, in `vehicle.js`'s tree with the real door turning by the script. It
checks these points:
- The door, its handle, lever and armrest are where `cab.glb` has them.
- The door is exactly shut until the latch, has no jumps, and ends shut.
- The palm is within 1 cm of the handle from contact through the pull, and the door does not
  move before that.
- One rider body is visible on every frame, never two.
- The walker's last pose is the first boarding frame (joints within 1 mm).
- The last boarding frame and the occupants' seated rider have the same vertices (within 1 mm),
  and the alighting starts from them.
- The alighting ends standing on the curb at `ALIGHT.exit` and leaves its pose for the walker.
- No limb segment (the spine, thighs, shins, feet, upper arms and forearms) goes through the cab
  or the swinging door by more than 3 cm. Exceptions are the cushion, the seat back and the
  armrest, which may take a press of up to 12 cm.
- No vertex moves more than 16 cm in one 1/30 s step (an open car: 21.5 cm, a hand that lets go of the door).
- An open car's move passes the same checks on the taxi and on two two-seat cars.
- The same time gives the same pose.

## Limits

- The motion is keyed IK. The local Mixamo library has no stand-to-sit or car-entry clip:
  `Sitting.fbx` and `Sitting Idle.fbx` are seated idles (their hips stay at 0.60 m and 0.56 m for
  the whole clip).
- The skin can touch the cab by a few centimetres where the limb segments do not: the shoes at the
  sill and the open door's front edge while the legs swing, and the fingers on the cushion.
- The tallest rider (1.86 m) ducks more than the others under the cant rail, and the hair can
  brush it.
- A boarding cut short (the cab drives off mid-boarding) returns the walker to its own pose at once.
- The fare's tote bag (`promenade/market-bags.js`) is not carried into the cab.

## Sources and licences

- Bodies: Microsoft Rocketbox, MIT (`assets/imports/rocketbox-crowd/LICENSE.md`), the files in
  `public/models/crowd/`, through the occupants module. This folder adds no asset.
- The cab: `waterfront/assets/cab/cab.glb`, original, MIT (`waterfront/assets/cab/LICENSE.txt`).
- The Mixamo library in `assets/mixamo/` was inspected (`Sitting.fbx`, `Sitting Idle.fbx`) and is
  not used.
- Code: original, this repository.
