# Playground kinds: how to add a new kind of challenge

The Playground (`waterfront/playground/`) has challenges of several kinds: stunt jump, time trial,
delivery, drift zone, speed trap, photo hunt, smooth cargo, hill spill, curb your wheels, search & park. A kind is one module in this directory: its
name and look, its rules, its challenges, its run, its score. The Playground's own code (`index.js`,
`map.js`, `view.js`) knows nothing about any one kind; it asks the kind. To add a kind you write one
module, its spec, perhaps a view file, and add one line to two or three shared lists.

| File | What it is |
|---|---|
| `index.mjs` | The registry: `KIND_LIST` (the map legend's order), `KINDS` by id, `RULES`, `KIND_CHALLENGES`, `resolveChallenge`, `createRun` (it puts the people-first rule in front of every run). |
| `shared.mjs` | What every kind uses: `local`, `forward`, `frame`, `wrap`, `medalFor`, `clock`, `makeRun`, `guard`, `MEDALS`, `MPH`, `DEG`. A leaf: it imports nothing from the Playground. |
| `<id>.mjs` | One kind. Pure: no DOM, no three.js, no clock, no `Math.random`. Node specs import it. |
| `<id>.view.js` | Optional: the kind's own three.js objects during a run. Listed in `views.js`. |
| `<id>.spec-node.mjs` | The kind's own specs. |
| `kinds.spec-node.mjs` | Checks every registered kind and every challenge against this README (ids, glyphs, colors, districts, icons, people first). Runs in a fraction of a second. |

Small examples to copy from: `trap.mjs` (the shortest), `drift.mjs` with `drift.view.js` (a view part),
`trial.mjs` (a route along the streets), `photo.mjs` (`notify` with toasts, album photos and events).
`park.mjs` (search & park) with `park.view.js` reads the city's own parking and street-cleaning rules for
one block at a set hour, and `park.derive.mjs` (Node only) works its bays out from the kerb cars' gaps so the
spec can check the committed data. `cargo.mjs` (smooth cargo) builds its own routes in the west and south, fills a gauge in the run box,
shows toasts, and its spec drives the game's car on its routes and replays drives recorded in the game.

## Add a kind: the checklist

1. Choose an **id** (lowercase letters and digits: `oranges`, `curb`), a **label** of one or two words
   (16 characters at most; the legend has room for about 12), a **colour** unlike the others, a **glyph**
   (one capital letter) and a **map icon**. Taken: `J` `#ff8a3d` jump, `T` `#62b8ff` trial, `D` `#7ee8c3`
   delivery, `Z` `#ff5fb4` drift, `S` `#f7c774` trap, `P` `#b99bff` photo, `C` `#c3e86b` cargo, `O` `#e070ff` oranges,
   `W` `#4fd36b` curb, `B` `#d9d9d9` park.
2. Write `kinds/<id>.mjs`: a frozen object with the fields in "The kind object" below. Copy a small kind.
3. Put the kind's challenges in its own `challenges: [...]` (see "A challenge"). Never change a
   challenge id once it ships: the personal bests are stored under it.
4. A challenge outside the Playground's eleven districts needs its district in `MORE_DISTRICTS` in
   `../challenges.mjs` (see "Districts"), or it is missing from the map's list.
5. Register it: in `index.mjs`, one import and the id appended to `KIND_LIST`; with a view, one import and
   one entry in `VIEWS` in `views.js`. Append at the end of each list; other branches add theirs there too.
6. Write `kinds/<id>.spec-node.mjs` (see "Test it"). Then run every Playground spec:
   `node --test 'waterfront/playground/**/*.spec-node.mjs'` (about 10 s; keep your file under about 20 s).
7. Look at the line at the marker, the countdown, the run box, the toasts, the result card and the map legend in the light
   Playground page (desktop, phone landscape, phone portrait), then check in the full game only what needs
   the real car on the real street.

## The kind object

```js
export const trap = Object.freeze({
  id: 'trap', label: 'Speed trap', colour: '#f7c774', glyph: 'S',
  rules: RULES,                         // frozen; lands in RULES under the id (RULES.trap)
  placed: true,                         // the car is put on the start line, standing
  icon(g) { ... },                      // the map icon
  resolve(c, env) { return { ...c, start: { x, z, heading } }; },
  goal: () => 'Gold: 72 mph',           // a short line at the marker and on the map
  task: () => 'Full speed past the camera!', // what to do, under the countdown
  createRun(ch, extra) { return makeRun(init, body); },
  notify: (e, ch) => null,              // optional: what a run's event shows
  challenges: [ ... ],                  // optional: the kind's own challenges
});
```

| Field | Needed | Read by | What it is |
|---|---|---|---|
| `id` | yes | everything | The kind's id; challenges name it in `kind`. Not one of `markerReach`, `markerSpeed`, `rearm`, `countdown` (the Playground's own keys in `RULES`). |
| `label` | yes | the line at the marker, run box, map, marker badge | "Speed trap". 16 characters at most: it is the name on the line while the car rolls past. |
| `colour` | yes | the line's icon, run box, marker column, map pin | `#rrggbb`. (The field is spelled as the code has it; text on screen is US English.) |
| `glyph` | yes | marker badge, small map pins | One capital letter, used by no other kind. |
| `icon(g)` | yes | map pins, legend, list | Draws on a 2D canvas in a box from -1 to 1. Fill and stroke are already dark ink, `lineWidth` 0.2, round caps: draw with `beginPath`/`stroke`/`fill`, set nothing else. |
| `rules` | yes | the kind, `RULES[id]` | Numbers the kind runs by (seconds, metres, m/s). Frozen. |
| `resolve(c, env)` | yes | `index.js` at attach, the specs | Turns challenge data into points in the game's frame. See below. |
| `goal(c, where)` | yes | the line at the marker (`where` = `'card'`), map selection (`'map'`) | One short line: "Par 1:05 · 1.4 mi". Gets the resolved challenge. At the marker it shows only while the car stands. |
| `task(c)` | yes | under the countdown | What to do, for the three seconds that the player waits: five words and 28 characters at most ("Slide inside the ring!"). A `snaps` kind gets its key beside it. |
| `createRun(ch, extra)` | yes | `index.js` at Start | Returns `{ step(sample), state }`, normally from `makeRun`. See "The run". |
| `placed` | no | `index.js` `begin` | `true`: at Start the car is put at `start` (needs `start.heading`), standing, before the countdown. Without it the run starts where the car is. |
| `countsUp` | no | run box | `true`: the clock shows time gone (a trial) and never turns red. Without it the clock is time left, red under 10 s. |
| `snaps` | no | `index.js` | `true`: the photo key K and the album's shutter count in a run (`sample.snap`). |
| `notify(e, ch)` | no | `index.js` | Turns one of the run's events into `{ toast?, seconds?, album?, emit? }`. See "Events". |
| `plural` | no | map legend tooltip | "Show or hide <plural>"; default: the label in lower case plus "s". |
| `challenges` | no | `challenges.mjs` `ALL_CHALLENGES` | The kind's own challenges, after the first 43 (which stay in `challenges.mjs`). |

## A challenge

Plain data, frozen: `{ id, kind, district, name, line, ...what your resolve reads }`.

- `id`: lowercase words with dashes, unique among all challenges, unchanged forever (`cargo-california`).
- `district`: a Playground district (`embarcadero`, `wharf`, `telegraph`, `russian`, `marina`, `presidio`,
  `ggp`, `soma`, `civic`, `alamo`, `nob`) or one of `MORE_DISTRICTS`.
- `name`: its title on the city map and the marker's badge (40 characters at most; the badge cuts long ones).
- `line`: one line on the city map that says what it is, in the game's dry voice (100 characters at most).
  "Catch the oranges before they reach Leavenworth." Invented names only, no real brands or people. Nobody reads it at the
  wheel: what a driver has to know is in `label`, `goal` and `task`.

## resolve(c, env)

Called once per challenge when the Playground attaches (in the game) and by the specs. `env` holds what
the caller has: `{ trucks, roads, world, ground }` (the stunt course's ramp trucks, the road graph as the
game corrected it, the collider world, `ground(x, z)` the height). A spec may pass its own.

Return a new object `{ ...c, start: { x, z, heading? }, ...your points }`: `start` is where the marker
stands and, for a `placed` kind, where the car is put (heading a compass bearing in radians). Return `null`
when it cannot be placed (the challenge is left out); a throw leaves it out too, with a console warning.
Keep it cheap: it runs for every challenge at start-up.

## The run

`createRun(ch, extra)` gets the resolved challenge and `extra` = `{ roads, world, ground, trucks }`. Write it
with `makeRun(init, body)` from `shared.mjs`: `init` is the kind's own state, `body(sample, state, events,
hud)` runs once per drawn frame from "GO!" until it returns a finished step.

The sample:

| Field | What it is |
|---|---|
| `t` | Seconds since "GO!". Wall time of drawn frames, not sim ticks (see "Mistakes"). |
| `dt` | Seconds since the last frame, at most 0.2. |
| `car` | The game's car this frame: `x, y, z, heading, speed, steer, lateral, yawRate, vy, grounded, airTicks, grip, pitch, roll, sinceContact, impactSpeed, landingSpeed, hits, personBumps, nearMisses` (`src/sim/car.ts`). `hits` and `personBumps` only go up; `landingSpeed` and `impactSpeed` keep their last value. |
| `onFoot` | `{ x, z }` when the player is walking, else `null`. |
| `view` | The camera: `{ x, z, fx, fz }` (position and flat forward direction). |
| `snap` | `true` on the frame a photo was taken (`snaps` kinds only). |

The body calls `hud({ clock, lines, target, progress, meter })` to fill the run box, pushes events, and
returns one of:
- nothing: the run goes on (the run box keeps the last `hud`);
- `{ status: 'done', result: { score, medal, detail, ...more }, hud: state.hud, events }`;
- `{ status: 'failed', reason, hud: state.hud, events }` (the card shows the reason, its first sentence big: `whyEnded` in
  `brief.mjs`).

The run box (`hud`):

| Field | Shown as |
|---|---|
| `clock` | Seconds, as `m:ss.s` (time left, or time gone with `countsUp`). |
| `lines` | Text lines under the clock: one short one, two at most (the box is 230 px wide on a phone). Say what to do or what to beat; the speed is on the dash and the distance on the arrow, so not here. |
| `target` | `{ x, z, label, way? }` or `null`: the arrow at the top with the label and the distance, a gold light column in the world, a pin on the small map. `way: true`: the point is only the way on along a course; its distance is not shown (put what is left in the label: "0.6 mi to go"). |
| `progress` | 0 to 1: the thin bar at the bottom of the box. |
| `meter` | Optional gauge under the lines: `{ label, value (0..1), tone?, warn? }`, a labeled bar in `tone` (mint when left out), red from `warn` (0.75 when left out). For a cargo's slosh, a pallet's heat, the oranges still rolling. |

People first, for every kind: `createRun` in `index.mjs` checks the sample before your body sees it; when
`car.personBumps` goes up the run fails ("People first: you touched someone. No score."). The registry
check tries it on every kind whose runs need no real streets; a kind that needs them checks it in its own spec.
A run that is played to its end (done or failed) has a result card. It goes by itself once the player drives on. The player
ends a run at any time, and then there is no card and no penalty: Stop, the key X, the controller's X, or driving 400 m
farther from the target than they had come. A race, a mission, or leaving the driver mode ends it the same way (`index.js`
`quit`).

## Events and toasts

Push plain objects to `events` (`{ type: 'drop', n: 2, street: 'Bay St' }`). After each step the
Playground hands each one to `notify(e, ch)`, which returns `null` or:
- `toast`: a short line in the middle of the screen, `seconds` long (2.2 when left out). One at a time: a
  new one replaces the last, so keep them rare.
- `album`: a photo for the postcard album (photo hunt).
- `emit`: `{ type, ... }` sent to `__fogPlayground.on` listeners with the challenge's `id` and `kind` added.

## Score, medals and the personal best

`result.score` is points, a higher score is better (that is the personal-best rule for every kind; a time
becomes points, as `trialScore` does: 1,000 at par, more when faster). `result.medal` is `'bronze'`,
`'silver'`, `'gold'` or `null` (`medalFor(value, [b, s, g], lowerIsBetter)`). `result.detail` is one line
for the result card ("1:08.2 · par 1:05.0 · slosh peak 41%"). The bests (`../bests.mjs`,
`localStorage['fog-city-playground.v1']`) keep the best score and the best medal ever won, by challenge id.
The `result` event (read by the loops, `game-events` `challenge`) carries `id, kind, district, score, medal,
previousMedal, medalUp, isNew`.

## The view part (three.js during a run)

`kinds/<id>.view.js` exports `create(ctx) -> { update(runState, dt), dispose() }`, listed by kind id in
`VIEWS` in `views.js`. It is created at Start (the countdown begins), `update` runs every drawn frame
(also during the countdown) with the run's state (your `init` fields as the body left them, plus `hud`),
and `dispose` runs when the run ends in any way. `ctx` = `{ challenge, scene, ground, camera, view, get }`:
`view.setZone(center, radius, colour)` draws a ring on the road (the drift zone), `get()` is the game this
frame (`{ mode, car, walking, fare, menuOpen, cameraMode, ... }`).

Rules (the owner's first rule is no dropped frames): unlit `MeshBasicMaterial` (`toneMapped: false`;
`fog: false` only when it must glow through fog); geometry and materials made once in `create` and shared;
a small pool, never a mesh made during the run; nothing allocated in `update` (reuse vectors); dispose
every geometry and material you made. There is no renderer in `ctx` to precompile with, so a new shader
(an `InstancedMesh`, a texture) compiles on its first frame: that frame is in the countdown, while the car
stands. Heights come from `ctx.ground(x, z)`. Keep the rules in the pure module; the view only draws them.

## Districts

The map's side list groups the challenges by `ALL_DISTRICTS` (the Playground's eleven, then
`MORE_DISTRICTS`). For a district outside the eleven, add one line to `MORE_DISTRICTS`, kept in id order,
with the city's own id and name from `public/tiles/sf/districts.json`. So that two branches that add the
same district write the same line, print it with this (from the worktree's root):

```bash
node --input-type=module -e "
import { readFileSync } from 'node:fs';
import { toLatLon } from './src/geo/project.ts';
const d = JSON.parse(readFileSync('public/tiles/sf/districts.json')).districts.find((d) => d.id === process.argv[1]);
const [x0, z0, x1, z1] = d.bbox, p = toLatLon((x0 + x1) / 2, (z0 + z1) / 2);
console.log(\`  { id: '\${d.id}', name: '\${d.name}', lat: \${p.lat.toFixed(4)}, lon: \${p.lon.toFixed(4)} },\`);
" potrero-hill
```

`placement.spec-node.mjs` asks three things to do within 300 m of a main sight of the first eleven only;
a new district may start with one challenge.

## Test it

**Your spec**, `kinds/<id>.spec-node.mjs` (`node:test`, `node:assert/strict`), in three parts:
1. The rules on made-up cars: `const car = (o = {}) => ({ x: 0, z: 0, y: 0, heading: 0, speed: 0, lateral: 0,
   grounded: true, airTicks: 0, landingSpeed: 0, roll: 0, pitch: 0, personBumps: 0, hits: 0, ...o })`; step a
   run with samples `{ t, dt, car, onFoot: null, view }` and check the hud, the events, done and failed.
2. The challenges on the real city, built once per file (the world takes about 2 s):
   ```js
   import { readFileSync } from 'node:fs';
   import { meshGroundHeight } from '../../../src/sim/world.ts';
   import { prepareWorld } from '../../world.mjs';
   const source = (name) => readFileSync(new URL('../../../public/tiles/sf/' + name, import.meta.url));
   const { world, roads } = prepareWorld(source('world.colliders.bin'), JSON.parse(source('roads.json')), JSON.parse(source('boundary.json')));
   const ground = (x, z) => meshGroundHeight(world, x, z);
   ```
   Then `resolve` each challenge with `{ roads, world, ground }`: it places, the start stands on a street
   of the right name, the heading points the way the run goes.
3. The game's own car where it matters: `../../race/feel.mjs` `createRig({ world, car })` steps the game's
   car pipeline in Node (`rig.step({ throttle, steer, brake })`, 60 ticks a second), the same as the real
   game's car until it touches something the rig lacks (traffic, parked cars, people; curbs are flat in
   it). `placement.spec-node.mjs` flies every hill jump with it. `cargo.spec-node.mjs` has a keyboard driver
   that follows a line of points (`pilot`, the keys `main.js` maps; copy it) and drives every cargo run.
   A recorded drive from the real game as a fixture: under 50 KB (`cargo.fixture.json` packs 55 s of
   drives, 30 rows a second, into 27 KB as whole-number steps).

No network, no clock, no `Math.random` in a spec. Every spec runs in the lead's full suite, so build the
heavy things once per file.

**The registry check**, `kinds.spec-node.mjs`, runs over every kind: run it after you register yours.

**Look at it: the light Playground page** (`/tmp/fogcity/scripts/kinds/pg-sandbox.mjs`): the real Playground
of your worktree in the swarm's sandbox page, the real city loaded in the page, a fake game, no GPU, no lock,
a few seconds. With `virtual: true` the frames and the clocks only move when you step them, so a run is
the same every time. The fake car is `__sandbox.game.car`: move it yourself.

```js
import { openPlayground } from '/tmp/fogcity/scripts/kinds/pg-sandbox.mjs';
const pg = await openPlayground({ root: '/home/claude/wt/<you>', view: 'desktop', virtual: true }); // 'phone-landscape', 'phone-portrait'
const id = 'trap-king';                          // a placed kind: Start puts the car on its line
await pg.page.evaluate((id) => {
  const sb = window.__sandbox, c = window.__fogPlayground.list().find((o) => o.id === id);
  Object.assign(sb.game.car, { x: c.start.x, z: c.start.z, heading: c.start.heading ?? 0, speed: 0, personBumps: 0, hits: 0 });
  sb.vstep(3);                                   // frames at 30 a second: the line at the marker shows
}, id);
await pg.shot('/tmp/fogcity/shots/<you>-offer.png');
await pg.key('y');                               // Start (Y), then the countdown
await pg.step(100);                              // 3.3 s of frames: past "GO!"
await pg.page.evaluate(() => {                   // drive: each frame, move the car the way your run reads it
  const sb = window.__sandbox, car = sb.game.car;
  sb.vstep(60, 1000 / 30, () => { car.x += Math.sin(car.heading) * 0.5; car.z -= Math.cos(car.heading) * 0.5; car.speed = 15; });
});
await pg.shot('/tmp/fogcity/shots/<you>-run.png');
console.log(await pg.page.evaluate(() => window.__fogPlayground.state()), pg.errors);
await pg.close();
```

`window.__fogPlayground` has `list()`, `state()` (`phase`, `id`, `t`, `hud`, `last`), `start(id)`, `stop()`,
`openMap()`, `route(id, s)` (a point of a challenge's `course`); `pg.key('l')` opens the map. Then look at
every picture with the Read tool. `/tmp/fogcity/sandbox.mjs`'s header has the page's other tools.

**The full game** (`/tmp/fogcity/browser-session.sh <worktree> <port> <script>`, one browser for the whole
swarm: keep to your brief's number of sessions, batch your checks into one script, run it in the
background). Use it for what the light page cannot show: the real car on the real street (a start pose the
game accepts, curbs, traffic), your three.js view, a whole run at the game's speed. `/tmp/fogcity/lib.mjs`
has `openGame`, `takeWheel`, `placeCar`, `advance`, `drive`, `frames`, `shot`; `__fogPlayground.start(id)`
starts a run from anywhere (a `placed` kind puts the car on its start line). The game draws about one
frame a second on this machine, and the Playground runs once per drawn frame: `advance(n)` moves the car
`n` ticks but the run's clock only by one frame.

## Mistakes made on the way (so you need not make them)

- **Import cycles.** A kind module must not import `../challenges.mjs` or `./index.mjs`: `challenges.mjs`
  imports the registry, which imports your kind. Import `shared.mjs`, other leaves (`../drops.mjs` keeps
  the delivery's counts for this reason), `../../race/`, `../../../src/`.
- **Routes in the west and south.** `race/courses.mjs` `buildCourse` only routes inside
  `COURSE_RULES.bounds` (x -9,000 to 2,000, z -2,500 to 4,000): Ocean Beach, the Sunset, Bernal Heights,
  Bayview are outside. Build your own with `../../route.mjs` `buildItinerary(roads, stops, bounds)` and
  `makeRoute`, with bounds round your stops (smooth cargo does this); small bounds also keep start-up fast.
- **Wall time, not ticks.** The run's `t` and `dt` are frame time; in the full game `advance(n)` moves the
  car without moving `t`, and a slow frame covers several ticks. A rule that needs the sim's time (an
  acceleration from two samples) can take it from the car's travel (smooth cargo does).
- **Samples are frames, not ticks.** A one-tick event (a hop, a hit) can fall between two frames. Use the
  car's latched fields (`landingSpeed`, `impactSpeed` change, `hits` goes up) instead of `airTicks`.
- **A placed kind needs `start.heading`.** Without it the car is not moved at Start.
- **A crooked street's nearest point.** On a hairpin the route's nearest point can be the other leg. Give
  `nearest` the car's counted metre as a hint: `race/courses.mjs` `windowedRoute` looks only from 40 m
  behind it to 160 m ahead (smooth cargo does this on Lombard St and Vermont St).
- **A tall run box.** On a phone the run box stands in the street card's place, at the left under the money. Held
  upright the arrow is right under it: two lines and a meter reach it. With a meter, keep to one line.
- **Points, not times.** The personal best keeps the higher score; turn a time into points.
- **Districts.** A challenge in a district that is not listed is missing from the map's list ("All places").
  `kinds.spec-node.mjs` catches it.
- **Ids are forever.** Renaming a challenge id orphans every player's best for it.
- **Glyphs.** The marker badge and the small map show only the letter: two kinds with one letter look alike.
- **The countdown.** Your body does not run during the 3 s countdown (the view's `update` does): the car is
  standing there, and `t` starts at 0 at "GO!".
- **The map's "Start now"** starts a run from wherever the car is; only a `placed` kind moves the car to its
  start. A kind that is not placed must work from afar or say where to go (the target arrow).

## Changes to this interface

Kept stable from cfdfb09 on: anything added is optional, and a kind written for cfdfb09 still works.
- f8a5d84: the six kinds as plug-ins (no change in behavior).
- cfdfb09: `hud.meter`, a gauge in the run box.
- This README and `kinds.spec-node.mjs` (the registry check): no change to the interface.
- 22fe32e: smooth cargo, a kind like any other: no change to the interface.
- `target.way`: a point on the way, whose distance is not shown (time trial, smooth cargo).
- `task(c)`: the order under the countdown. The start card is gone: a challenge is one line at the edge of the screen.
