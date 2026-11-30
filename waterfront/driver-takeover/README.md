# Taking an occupied sports car

Some parked sports cars have a driver in the seat. On foot beside one, the notice says
"Take the <name> · E". On E the player walks to the driver's door, opens it, takes the driver by
the arm, and pulls the driver out onto the pavement. The player then gets in, shuts the door and
drives. The driver gets up, shakes one arm at the car and runs off. It is a driving-game move:
no blood, no injury, no real person.

This folder owns `waterfront/driver-takeover/`. The player's own motion is the driver-door
module's (`waterfront/driver-door/`): the walk to the door, the door's swing, the get-in and the
springs' kick. This folder adds the seated civilian and that body's motion.

## What the player sees

Times are real seconds from the start of the door sequence. To the crest, and for the player's
own get-in after the wait, the sequence plays at 1.5x (`TAKE.rate`); a held move key makes that
1.6x. From the crest the driver's clock is real time, so the arc is a true fall.

| Time | What |
|---|---|
| 0.20 s | The player's car-side hand pulls the door. It unlatches. |
| 0.28 s | The same hand starts toward the driver. The driver's door-side arm comes up to it. |
| 0.43 s | The player's own motion waits here, behind the door's sweep. The door settles on its stop. |
| 0.52 s | The hand has the arm. The driver leans to the door (a lean, not a turn). The legs start to straighten toward the footwell. |
| 0.64 s | The hips leave the seat. They rise first and then go out. The legs trail inside the door opening. |
| 0.71 s | The driver's weight is off the seat: the body of the car rises on its springs. |
| 0.84 s | The hips are over the sill, 0.32 m above it. The hand lets go. |
| 0.84 to about 1.21 s | A ballistic arc (g = 9.81 m/s2) to a point 1.24 m outside the body's side, behind the door's rear edge. |
| to about 1.55 s | A slide of 0.26 m. The body ends on hands, knees and one side. |
| 0.92 s | The player moves on: sits (the springs dip at about 1.36 s), shuts the door (about 1.87 s). |
| 2.03 s | The player has control. |
| about 2.71 s | The driver pushes up and stands (0.62 s): the arms and back take the standing pose first, then the legs straighten. |
| about 3.33 s | One arm up at the car, shaken (0.95 s). |
| about 4.28 s | The driver runs off: round the rear of the car to the sidewalk side, then along it. The figure goes 45 m from the viewer, 70 m from the car, or after 16 s. |

## Space

The driver-door module chooses the door and its swing with the game's walking test. This folder
tests the landing with the same test (`pullPath`, four candidates). `takeover.canPull(v, car, plan,
space)` is asked when E is pressed. When the plan uses the far door, or no landing is clear, the
car is not taken: the notice says "No room to pull the driver out" and the driver stays in the
seat. There is no version that moves the driver with no motion.

## Ground

The body is the seated pose turned about its hips (yaw to the door, tilt forward, roll to one
side), blended to the standing pose as it gets up. After each pose the lowest of 17 points
(hands, elbows, shoulders, toes, ankles, knees, hips, chest, head) is found. In the air no point
may be below the ground. At rest the lowest point is put on the ground. The ground is
`footSupportHeight`, the height the walking player stands on, so a sidewalk counts.

## Files

| File | What | three.js |
|---|---|---|
| `script.mjs` | Times, the occupied rule, the wait, the path (`pullPath`, `bodyAt`), the run | no |
| `index.js` | `createDriverTakeover({scene, renderer, assetRoot, groundAt})` | yes |
| `driver-takeover.spec-node.mjs` | `node --test waterfront/driver-takeover/driver-takeover.spec-node.mjs` | no |

Hooks in other files: `driver-door/index.js` (`tick(dt, fast, hold)`, `setReach(r)`),
`occupants/index.js` (`driverBody().clips`), `vehicle.js` (`body`, `cabin` on the cab view),
`sports-cars.mjs` (`occupied` on show cars), `main.js` (the staged car, the walk, the ticks).

## API

```js
const takeover = createDriverTakeover({ scene, renderer, assetRoot, groundAt });
takeover.seat(v, view.cabin);                    // a civilian in parked car v
takeover.stage(v, view);                         // the ride view draws the car now
takeover.canPull(v, car, plan, space);           // E: is there room? (before stage())
takeover.begin(v, { view, car, plan, space });   // the door sequence starts
const { events, hold } = takeover.tick(DT, fast);    // each sim tick: 'weight-off'; hold the get-in
driverDoor.tick(DT * takeRate(fast), false, hold);   // the player's own motion at the takeover's rate
driverDoor.setReach(takeover.reach());           // each frame, before driverDoor.update()
takeover.frame(dt, { fast, camera });            // each frame, after it
takeover.release();                              // the player has control
takeover.info();                                 // phase, t, hips, lowAbove, ground, sillClear
```

## Limits

- The run goes round the end of the car (the rear first) to the sidewalk side. The curb stone data (`curbTop`, `curbs.stream.stoneTop`) says which side that is. On a street with no such data (the Marina show car's street) the sidewalk is taken to be on the side away from the driver's door. With no clear way round, the run stays beside the parked row on the door's side.
- Each stride of the run is tested with the game's walking test (walls, vehicles, street furniture, people). The player's own car is not in that test.
- The pulled body is a turned pose with two blended poses, not a ragdoll. The legs are aimed (toward the footwell, then in line with the body) so the shoes go out through the door opening; they are not tested against the sill.
- An occupied car with no room at the driver's own door cannot be taken.
- The seated figure of a parked car does not move (no idle motion).

## Sources and licences

- Bodies and the `run` clip: Microsoft Rocketbox, MIT, through the occupants module. No new asset.
- Code: original, this repository.
