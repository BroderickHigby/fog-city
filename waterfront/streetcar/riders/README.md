# Streetcar riders

People who wait for, board, ride and leave the two F line streetcars at the Ferry Building
and Washington St. The simulation is pure and deterministic. It draws nothing. It publishes
plain people for the promenade's existing near (Rocketbox) and VAT body draws, so it loads no
asset of its own.

| File | Part |
| --- | --- |
| `platforms.mjs` | Platform geometry in the streetcar frame, door table, stone-top lookup |
| `riders.mjs` | `createRiderModel`, `initialRiders`, `stepRiders`, `publishRiders`, `hiddenFrom`, `ridersDigest` |
| `index.mjs` | `createStreetcarRiders(streetcars, {ground, curbs})`: the wrapper for the game loop |
| `riders.spec-node.mjs` | The regressions |

## Use

```js
import {createStreetcarRiders} from './streetcar/riders/index.mjs';

const riders=createStreetcarRiders(streetcars,{ground:(x,z)=>meshGroundHeight(world,x,z),curbs});
// every fixed tick, after streetcars.update(contacts,car,traffic.vehicles):
riders.step(car,{x:camera.position.x,z:camera.position.z,fx:viewDir.x,fz:viewDir.z});
// every frame:
for(const p of riders.people())if(p.visible)/* draw p */;
// restart:
riders.reset();
```

`curbs` is the route's drawn curbs after `trimJunctionCurbs` (the object `main.js` already has).
It gives the exact strip top. Without it the strip top is the ground plus 0.385 m, within 3 cm.

The second `step` argument is the viewer. Pass the camera's world position and its horizontal
forward. Without it, the cab stands in for the viewer. New riders appear, and leaving riders
vanish, only at points that the viewer cannot see.

Each published person:

| Field | Meaning |
| --- | --- |
| `id` | Unique and stable for the person's life, 810000 to 899999 |
| `x`, `z` | World metres (Ferry Building frame) |
| `y` | Absolute foot height: the drawn stone, the island top, or the door step and car floor |
| `heading`, `fx`, `fz` | Compass heading; `fx = sin(h)`, `fz = -cos(h)` |
| `v` | Walking speed, m/s |
| `role` | `boarder`, `alighter` or `rider` (aboard) |
| `activity` | `arriving`, `waiting`, `watching`, `queueing`, `boarding`, `aboard`, `alighting`, `leaving`, `crossing-wait` |
| `chat` | True while the person stands and talks with their group (use the VAT `talk` clip) |
| `visible` | False when the body is entirely inside a car body |
| `platform`, `car` | `south` (Ferry Building) or `north` (Washington St); the car id while aboard |

## Feeding the promenade draws

`waterfront/promenade/view.js` already draws any object with `id`, `x`, `z`, `heading`, `v` and
`chat`, and its `consider()` already uses `w.y` when present (checked 2026-11-26). Two small
changes there would add the riders. This folder does not make them.

1. Add the visible riders to the people list each frame. Skip entries with `visible:false`.
2. `NEAR_CAP` (14 skinned bodies) and the `ContactShadows` capacity are shared. Raise both by
   about 6, or the riders take skinned bodies from the promenade crowd. A rider's body comes
   from `characterFor(id)`, so each new rider gets a new look.

The promenade crowd walks only the bay-side sidewalk and the plaza (`places.mjs` `AREAS`,
ferry `sides:[1]`). It never uses the median strip, so the two never share space.

## Where riders are

Both platforms are in the streetcar frame (`../alignment.mjs`): `a` metres along the
northbound Embarcadero centreline, `d` metres to its right.

- **Ferry Building (`south`).** The northbound median curb strip: kerb line at d = -7.35,
  stone to d = -9.70, top 0.385 m above the collider ground. A body centre stays between
  d = -7.80 (0.45 m from the traffic face) and d = -9.30 (0.40 m from the track edge). The car
  body stands 0.33 m beyond the edge. Riders board at the front door and leave by the centre
  door. Waiting slots are north of the front door, so boarders and alighters never cross.
- **Washington St (`north`).** The boarding island, a = 363 to 383, d = -16.25 to -18.75, 0.16 m
  above the slab. A body centre stays 0.40 m inside each edge and off the 0.12 m end ramps. The
  car body stands 0.08 m east of the edge. West of the island is median paving; the
  southbound carriageway starts near d = -23. Riders board at the centre door and leave by the
  front door.

Each platform has one-way lanes that never cross, waiting slots for small groups, a door queue
and a waiting area at the access end. Under all-door boarding (Muni policy since 2012) any door
may be used, so the door pairs are a choice that keeps the flows apart.

## Behaviour

- **Opening.** The Ferry Building has five small groups (1 to 3 people), two riders at the
  open front door and two riders who just got off. Washington St has three groups, one rider at
  the door and one leaving. Both cars carry riders. Some groups let one or two cars go.
- **Waiting.** Groups face each other and chat. A single rider looks up the line, with a
  glance at the track now and then. A car within 170 m of the stop turns everyone toward it.
- **Doors.** Riders move only while the car stands with its doors at least 98 % open. Riders
  get off by one door, one at a time, 0.95 s apart, while boarders use the other door. A rider commits to the door only when the dwell has time
  for the whole crossing (1.9 s plus a margin). A rider late for the door waits in the queue
  for the next car. In the corridor the foot height rises to the step (rail + 0.42 m) and the
  floor (rail + 0.85 m). A boarder becomes `visible:false` once its centre is 0.32 m inside the
  wall, which is the body radius plus a margin.
- **Spacing.** Walkers give way to anyone straight ahead and to walkers with a lower id. A
  walker blocked for 0.5 s steps aside. A last pass keeps every pair of bodies 0.42 m apart.
- **The cab.** A cab within 0.7 m of a rider (more at speed) pushes the rider away, on the
  platform. If the cab is on the strip itself, the rider steps away along it.
- **Arrivals and departures.** New groups start at an access end only while every member's
  start point is out of sight. Leavers walk to the access end. If the viewer can see it, they
  wait there for the crossing until it is out of sight. "Out of sight" is more than 190 m
  away (past the promenade's 175 m draw range), or more than 35 m away and more than 112
  degrees from the view direction.

## Limits

- **Inside the cars.** The car model has no interior, and its glass is an opaque metallic
  material (`model.js`). Riders aboard are published with seat positions and
  `visible:false`. They cannot be seen through the windows until the model has an interior and
  see-through glass.
- **Door openings.** `model.js` draws each door opening as a dark panel on the closed body, with
  the leaves folding inward. A boarder steps into that panel and is hidden by it. The body is
  never drawn passing through solid paint or the cab: the corridor is the door aperture less
  0.25 m each side.
- **Access ends.** Riders do not cross the street. The Ferry Building's access end is the
  strip's south end at route metre 96, toward the Market St crossing. Washington St's is the
  island's north end, toward the Washington St crossing. A second access point 75 m up the
  strip (route metre 230) feeds the Ferry Building while the cab sits at its start, where the
  south end is in view. Riders there walk 60 to 70 m along the strip. A crosswalk walk could
  link to the promenade's crossing logic later.
- **Frame distortion.** Riders move in the streetcar frame. Near the 120 m fillet at route
  metre 117, a metre of `a` on the strip is up to 7.5 % longer than a metre on the ground.
  Only the access walk passes there.
- **Not verified here.** No browser run: the look from the low chase camera, body picks,
  clip blending and frame cost are unchecked until the promenade draws them.

## Check

```sh
node --test waterfront/streetcar/riders/riders.spec-node.mjs
```

The checks run the real streetcar service against the shipped SF data:

- the door table matches `model.js`; every lane, slot and queue point is on the drawn stone or island
- the opening has at least nine people and four groups at the Ferry Building
- five minutes of service: at least ten boardings and ten alightings at each terminal; both
  platforms stay occupied; riders watch arriving cars
- no visible rider leaves the band except in an open door's corridor; none is in a traffic lane;
  none is within 0.45 m of a moving or closing car; feet are within 1.2 cm of the drawn surface
- unique ids; visible bodies at least 0.36 m apart; visibility changes only inside a car wall;
  no rider appears or vanishes in sight, from the parked cab or from a cab driving north
- riders keep 0.25 m clear of a cab parked on the strip
- two runs give the same digests; frozen inputs are never mutated; no clock, random numbers or three.js

Cost in Node: 0.11 ms per tick at p50 and 0.25 ms at p99 with about 33 riders; publishing
takes 0.012 ms.
