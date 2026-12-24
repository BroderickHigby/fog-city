# The driver's door

The driver gets out of a parked car to walk, and gets back in, through a hinged front door. It is
one continuous motion on the occupants' own driver body. Nobody is pulled, dragged or moved by a
cut: the body turns, puts one leg out and then the other, stands up, steps clear and shuts the
door. This folder owns `waterfront/driver-door/`. It is render-side code plus a pure timeline that
the simulation step reads.

The module is vehicle-agnostic. It reads the door, the sill and the seat from the vehicle's GLB,
so the four-door cab (`cab-cross-open.glb`) and a two-seat roadster with `door_FL` and `door_FR`
use the same code.

## What the player sees

Getting out (2.4 s; 1.5 s with a move key held):

1. The door-side hand goes from the wheel to the door card. The door unlatches at 0.26 s.
2. The door swings open on its hinge. It passes its stop by 5 % at 0.64 s and settles at 0.88 s.
3. The body turns to the door. The outside leg lifts over the sill to the ground (0.72 s), then
   the other leg (1.10 s).
4. The driver leans over the shoes and stands up between the door and the body (1.42 s). The
   car's body rises on its springs as the weight comes off (1.20 s).
5. The driver steps back out of the door's sweep and turns to it. The car-side hand on the door's
   top leads it round, gives it a last push at about 12 degrees and lets it shut (2.12 s). The
   seal gives a 1.8 % rebound.
6. Walking control begins on the exact point where the body stands. The walking body starts in
   the driver's last pose.

Getting in (2.3 s after the walk to the door) is the reverse: the hand pulls the door open by its
rear edge, the driver walks into the gap, turns the back to the seat, sits (the body dips on its
springs at 1.30 s), takes the inside leg in and then the outside leg, pulls the door shut by its
armrest and puts both hands on the wheel.

The camera is one chase camera for the whole sequence. Its subject moves from the car to the
walker (or back) and arrives 20 % before the end, so there is no cut.

## Space

`choosePlan()` tests the space with the game's own walking test (`on-foot.js` `clearAt` and
`standAt`, the same checks as `src/sim/foot.ts` `exitSpot`). It tries, in order:

1. the driver's own door at 100 %, 80 %, 62 % and 50 % of its swing;
2. the same with the end stance against the car's side, when something stands on the usual one;
3. the far front door, after a slide across the seats (+0.45 s).

When no door has room, `plan()` returns `null` and the caller keeps the old instant switch.

## Files

| File | What | three.js |
|---|---|---|
| `script.mjs` | Times, the door's angle path, stances, `choosePlan`, the springs' kick, the camera subject, the walk to the door | no |
| `choreography.mjs` | The key poses for one door (`exitKeys`, `enterKeys`), the grips on the door, the sampler | no |
| `frame.mjs` | The body's frame beside the car and a key pose set on the body; the fare uses it too (`boarding/`) | yes |
| `index.js` | `readDoors(model, nodes)` and `createDriverDoor({occupants, model, cabin})` | yes |
| `driver-door.spec-node.mjs` | The test: `node --test waterfront/driver-door/driver-door.spec-node.mjs` | yes |

The key format, the monotone interpolation and the skeleton solver are the fare's
(`waterfront/boarding/choreography.mjs`, `pose.mjs`). The body handoff is the fare's
`boarding/handoff.mjs`.

## What a vehicle GLB must provide

| Item | Where | Used for |
|---|---|---|
| `door_FL`, `door_FR` nodes | children of the model, origin on the hinge line, hinge at the front edge | the hinge point; `rotation.y` is set each frame |
| `extras.openAngle` | on each door node, radians, positive for a right door, negative for a left door | the swing |
| `extras.hingeAxis` | optional; must be near `[0, 1, 0]` | doors with another axis are left out |
| `extras.sillY` | optional, on the door node | the sill's top; default is the hinge node's height |
| the door's own meshes | under the door node | length, top (belt line) and thickness come from their bounds |
| `extras.cabin.driver.seatX` | on the root | the driver's side (`< 0` is left) |
| `extras.cabin.frontRight.seatX` or the far door's `extras.seatPoint` | optional | the far seat's centre; default is the mirror of the driver's hip |

The seated hip and ankles come from the driver's own seated pose (`occupants`), so each body sits
where the occupants module put it. A car with one front door (the present `cab-open.glb` has only
`door_FR`) uses that door with the slide across. A door hinged at its rear edge is left out.

## API

```js
import { createDriverDoor } from './driver-door/index.js';

// vehicle.js: after createOccupants(...)
const driverDoor = createDriverDoor({ occupants, model, cabin });   // exposed as cab.driverDoor
// vehicle.js update(): after the fare's door is posed
driverDoor.poseDoors(fareDoorNode, fareDoorFraction);
```

`occupants` must provide `driverBody()`, `claimDriver()` and `releaseDriver(steer)`
(`waterfront/occupants/index.js`).

Getting out, in the simulation step and the frame loop:

```js
const plan = cab.driverDoor.plan('exit', car, walking);          // null: no door has room
if (plan && cab.driverDoor.start('exit', plan, { car })) { /* hold the car: brake, no steer */ }

// each simulation tick while cab.driverDoor.active
const played = cab.driverDoor.tick(DT, moveKeyHeld);             // {events, done, overdue}
suspension = cab.driverDoor.kick(suspension, played.events);     // after stepCurb(...)
if (played.done) { walking.begin(plan.end); cab.driverDoor.finish(walking.handoff); }

// each frame
cab.driverDoor.setAlpha(accumulator / DT);                       // before cab.update(...)
const subject = cab.driverDoor.camera(car, suspension.offset);   // footChase(subject.pose, dt, false, subject.lift, look)
cab.driverDoor.update();                                         // before cab.occupants.update(...)
```

Getting in:

```js
const plan = cab.driverDoor.plan('enter', car, walking, { from: walking.player });
// walk the player along plan.path (car-frame way points) with script.mjs walkToward(), then:
cab.driverDoor.start('enter', plan, { car, foot: walking.player, handoff: walking.handoff });
walking.enter();                                                 // the walking body goes
// ... tick / kick / update as above; when played.done:
cab.driverDoor.finish(null, car.steer);                          // the occupants' exact seated pose
```

| Member | Meaning |
|---|---|
| `plan(kind, car, space, {from, prefer})` | `kind` is `'exit'` or `'enter'`. `space` is `{clearAt(car, x, z, r), standAt(car, x, z, heading)}` in world coordinates. Returns `{side, swing, tight, layout, end, path, seatX, seatZ}` or `null`. `end` is a walker's state. `prefer` is `'L'`, `'R'` or `'far'` |
| `start(kind, plan, {car, groundY, foot, handoff})` | Claims the driver's body and begins. Returns `false` when the body has not loaded |
| `tick(dt, fast, hold)` | Advances the sequence. Events: `'latch'`, `'weight-off'`, `'weight-on'`, `'shut'`. `hold` (optional): the body waits and the door's own time runs on to `HOLD_DOOR_CAP` (`waterfront/driver-takeover`) |
| `setReach(r)` | Takes one hand off the keyed motion to a point of the car frame (`{side, p, x, y, w, lean, twist}`), or gives it back (`null`). Cleared when the sequence ends |
| `kick(suspension, events)` | Adds the weight and door kicks to the `suspension.mjs` state. The springs settle it |
| `setAlpha(a)`, `update()` | Pose the driver at the time of the frame being drawn |
| `poseDoors(fareDoor, fareFraction)` | Sets `rotation.y` of `door_FL` and `door_FR`. A door the fare also uses takes the wider angle |
| `fraction(side)` | The door's fraction of its open angle now |
| `camera(car, carLift, footLift)` | The chase camera's subject `{pose, lift}` |
| `outsideSweep(plan, car, point)` | Is a world point clear of the door's sweep? |
| `finish(handoff, steer)`, `cancel(steer)` | End the sequence, or drop it at once (a reset) |
| `active`, `kind`, `t`, `duration`, `doors`, `driverSide`, `spec()`, `info()` | State |

`script.mjs` also exports `TIMING`, `EXIT`, `ENTER`, `exitDoor(t)`, `enterDoor(t)`, `layout()`,
`choosePlan()`, `suspensionKick()`, `cameraWeight()`, `cameraSubject()`, `approachPath()`,
`walkToward()` and `turnToward()`.

## Car physics

- `weight-on` gives the sprung body a kick of 0.15 m/s down and a roll toward the seat's side.
  The peak is about 10 mm and 0.7 degrees. `weight-off` is 80 % of that, upward.
- `shut` gives a small roll nudge.
- The kicks go into the existing `suspension.mjs` state (`velocity`, `rollRate`, `pitchRate`).
  That model's springs and dampers settle them in about 1 s. The ride height at rest does not
  change, because the spring model has no payload input.
- The steering wheel returns to centre through the simulation: the input is zero steer while the
  sequence plays.

## Cost

- No new mesh, texture, clip or network fetch.
- While the sequence plays: one pose solve for each frame (81 bones, IK on about 30). Nothing
  runs when idle, except two `rotation.y` writes in `poseDoors`.

## Limits

- The motion is keyed IK, as the fare's is. Hands can stop a few centimetres short of a grip
  that is beyond the arm.
- A closed roof is not tested for headroom. The convertible has none. The sedan (`?cab=sedan`,
  `cab.glb`) has no `door_FL` or `door_FR` node, so it keeps the old instant switch.
- On the far seat the arms hold the seated driving pose for about 0.4 s, where there is no wheel.
- The slide across the seats does not test a centre console.
- In the cabin or bonnet view the camera changes to the chase view when the sequence starts.

## Sources and licences

- Body: Microsoft Rocketbox, MIT, through the occupants module. This folder adds no asset.
- Code: original, this repository.
