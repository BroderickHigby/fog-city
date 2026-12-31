# Testing Fog City

Everything here runs without a GPU and without the network. Browsers render with
SwiftShader (software WebGL), so browser tests check behaviour through
`window.__fogcity` and never assert frame rate.

## Run it

```sh
pnpm install
E2E_PORT=4196 pnpm verify     # typecheck + unit tests + e2e: the bar for "done"

pnpm typecheck                # tsc --noEmit
pnpm test                     # Vitest: tests/**/*.test.ts
E2E_PORT=4196 pnpm e2e        # Playwright: tests/e2e/*.spec.ts
E2E_PORT=4196 pnpm shots      # screenshots -> test-results/shots/index.html
E2E_REQUIRE=all E2E_PORT=4196 pnpm e2e   # after integration: absent prerequisites fail, not skip
pnpm build                    # the static web build for hosting -> dist/ (see "Static web build")
```

One file or one test: `pnpm exec vitest run tests/sim`, `E2E_PORT=4196 pnpm e2e dev-world`,
`E2E_PORT=4196 pnpm e2e -g "wall"`, `E2E_PORT=4196 pnpm e2e --project chromium`.

`pnpm shots` is the `package.json` script `playwright test --config tests/e2e/shots.config.ts`;
if a checkout lacks the script line, run `E2E_PORT=4196 pnpm exec playwright test --config
tests/e2e/shots.config.ts` instead.

### The E2E_PORT rule

Every Playwright run starts its **own** Vite dev server on `E2E_PORT` (default 4173) with
`--strictPort` and `reuseExistingServer: false`. Several checkouts (one per track) share
this machine, so **each checkout uses its own port, every time**: pass `E2E_PORT=<your
port>` to `pnpm e2e`, `pnpm verify`, `pnpm shots` and any script that starts Vite. If two
runs ask for the same port, the second fails at once ("port is already in use") rather than
quietly testing another checkout's code. If that happens, a run is still going or a stale
`vite` holds the port: wait or stop it, never switch to `reuseExistingServer`.

### Memory

The agent machines have 16 GB of RAM, no swap, and several checkouts at once; the whole
city costs real memory in every process that holds it. The configs keep a plain
`pnpm verify` safe without flags:

- `vitest.config.ts` caps Vitest at `maxWorkers: 3`. Peak RSS per worker, one whole-city file
  at a time (2026-10-21): `tests/sim/agent-budget.test.ts` 1.64 GB, `pack` 0.96,
  `sf-agents` 0.94, `tests/pipeline/sf-world` 0.71, `world-colliders` 0.65, `boundary` 0.60,
  `citywide` 0.52, `sf-glb` 0.44, every other file under 0.25; pnpm and Vitest's main process
  add 0.4. The whole suite peaks at 2.9 GB with three workers (47 s) and 2.5 GB with two
  (59 s); 3.9 GB if the three biggest files ever ran together. Vitest's own default (cores - 1)
  would load 15 cities at once on a 16-core machine.
- `playwright.config.ts` runs one worker locally (CI passes `--workers=1` to each of its
  shards). With one worker the e2e suite peaks at 3.0 GB (runner, Vite server and one
  SwiftShader Chromium on the city) and takes about 9 minutes.
- A Node script that builds the whole city's sim world (`buildWorld` over the collider pack
  and the road graph, as `agent-budget` does) peaks at about 1.6 GB; the pipeline and
  `pnpm build` are heavy too. On a shared machine, run heavy jobs one at a time
  (`flock <lockfile> pnpm verify`), and stop dev servers and browsers when done.

Override for one run with `pnpm exec vitest run --maxWorkers=N` or
`pnpm exec playwright test --workers=N`.

### Browsers

`pnpm e2e` needs Chromium (every test) and, for the cross-engine tests, Firefox and WebKit:

```sh
pnpm exec playwright install --with-deps chromium firefox webkit
```

A missing Firefox or WebKit is not a failure: those tests skip and say why (unless
`E2E_REQUIRE` names `engines`). Chromium is required. `PLAYWRIGHT_BROWSERS_PATH` decides
where browsers live (`/opt/pw-browsers` on the agent machines, `~/.cache/ms-playwright` by
default).

Live-game replays use `E2E_GAME_WAVE` (default `2`) to match the page's enabled gameplay
systems. A combined wave-4 build should run them with `E2E_GAME_WAVE=4`. Pure cross-engine
fixtures keep their explicit wave-2 scenario independently of the live page.

## Prerequisites, skips and E2E_REQUIRE

Tracks build in parallel, so a test that needs something another track delivers checks for it
and **skips with a reason** when it is absent: each branch is green alone, and the test starts
running, unchanged, when the prerequisite lands. A skipped test is not a pass: read the skip
reasons in the report.

After integration a skip can hide a regression (tiles that left plain git, a renamed debug
method). `E2E_REQUIRE` lists prerequisites that must be present; their tests then **fail**
instead of skipping. Names are separated by commas or spaces; `all` means every one; an
unknown name fails the run at load time, so a typo cannot require nothing.

| Name | Present when |
|---|---|
| `sf` | `public/tiles/sf/manifest.json` exists (pipeline track) |
| `dev-city` | `public/tiles/dev-city/manifest.json` exists (render track) |
| `foot` | the sim state has `PlayerState.foot` (sim contract v2) |
| `render-debug` | `window.__fogcity` has the render track's extras: `renderInfo()`, `setNight()`, `setCameraMode()`, `flyTo()`, `tilesSettled()` |
| `landmarks` | `content/landmarks.json` exists with a Ferry Building entry (assets track) |
| `landmark-ids` | `window.__fogcity.landmarks()` reports each landmark's id, position and whether its model is in the scene (asserted unconditionally since the wave-1 integration; the name stays valid) |
| `roads` | the game builds its sim world with the road graph its manifest names (asserted unconditionally since the wave-1 integration; the name stays valid) |
| `engines` | Firefox and WebKit are installed |
| `step-frames` | `window.__fogcity.stepFrames(frames, events)` exists (asserted unconditionally since the wave-1 integration; the name stays valid) |

CI reads `E2E_REQUIRE` from the repository variable of the same name (GitHub: Settings,
Secrets and variables, Actions, Variables). Leave it empty while tracks are separate; set it
to `all` (or the delivered subset) once they are merged.

### Known gaps: expected failures

A test that finds a **known** cross-track gap marks itself `test.fail()` with a "known gap"
annotation and then makes the strict assertion, so the run stays green, the gap stays
visible, and the test turns into an ordinary pass by itself when the gap is fixed (and fails
if the game matches neither construction). The list reporter draws these with a ✘, but the
summary counts them as passed ("expected"); the HTML report shows the annotation.
`E2E_REQUIRE` can name a gap's prerequisite to make it a hard failure.

There is no known gap at the moment. The last one (the game built its sim world without the
road graph its manifest names, so sim v2 traffic never ran in the game) was closed by the
wave-1 integration: `src/main.ts` passes the roads to `buildWorld()`, and the running-game
determinism tests now assert the "colliders + road graph" construction as an ordinary
expectation.

## What each suite proves

### Unit tests (Vitest, `tests/**/*.test.ts`)

Owned by each track: `tests/sim`, `tests/render`, `tests/pipeline`, `tests/content`,
`tests/assets`, `tests/schemas`, plus `tests/io` for the asset layer and the web build.

The city runtime has its own suites:

- `tests/sim/pack.test.ts`: the sim's reader for the citywide collider pack
  (`src/sim/pack.ts`) round-trips everything the pipeline's encoder writes and decodes exactly
  what the pipeline's reference reader (`pipeline/lib/world-colliders.ts`) gives, on synthetic
  packs and on the whole committed city; the reader that keeps the houses packed until somebody
  asks for them (`openColliderPack`) gives the same tiles, and makes only the houses that were
  asked for; it refuses a foreign, newer, truncated or lying file;
  it matches the per-tile JSON (minus `meta`) and builds the same world. The tile index:
  `groundHeight` looks pipeline tiles up by `floor(x / 500)`, `floor(z / 500)` and returns
  exactly the old scan's heights at 170,000 points of a synthetic 2 x 2 pack including every
  border and corner, and at 20,000 seeded points over the whole city (half on tile borders and
  corners); hand-made worlds keep the scan.
- `tests/sim/house-cells.test.ts`: the building index over packed houses (`src/sim/house-cells.ts`)
  answers cell for cell, and in the same order, what the index of plain tiles answers.
  `waterfront/load-time/start-area.spec-node.mjs` compares the whole prepared city, packed and
  plain, and holds the number of houses that a load makes (under 12,000 of 181,000). What makes
  houses later, in play, is not held by a test: a new pass over all tiles asks by id
  (`housesIn`, `eachHouseIn`) or for boxes and counts, and never reads `tile.buildings` of the
  whole city.
- `tests/sim/boundary.test.ts`: `boundary.json` walls (`src/sim/boundary.ts`), two-sided. A
  car at full throttle (and at 50 m/s) into a wall stops at it from any angle and counts the
  hit; a walker stops; nobody gets out onto the water side; a wall never reaches a point well
  behind it; a car on the water side a few metres from the wall stays there and never lifts
  off the bank; a car pressed into a pier's corner at any angle never ends a tick across a
  wall; walls reach past free ends and outward corners only. Roads over water: a synthetic
  bridge's corridor cuts the shore only between its kerbs, a car drives across it untouched,
  one steered off it stays on it, a dead-end pier road is capped, a divided road's corridors
  merge, a freeway gets none. On the city: the spawn and every surface lane are clear of walls,
  a car driven at the southern land edge stops there instead of dropping off the world, one
  driven at Ocean Beach stops above the sea (without the walls it ends on the water), the 3rd
  St bridge over Mission Creek can be driven end to end but not driven off, a car on Mission
  Creek stays on it, and 60 seeded drives along the creek's banks never reach open water and
  never rise 10 m above the ground.
- `tests/sim/agent-budget.test.ts`: on the whole city, agents exist only in the seeded budgets
  of the areas around the player (a few dozen of ~1,900 areas), deterministically; a second
  player across town gets their own traffic (each player at most `MAX_AGENTS`, the state at
  most `MAX_AGENTS_TOTAL`); robotaxis never route onto a freeway, a ramp joining one (directly
  or through other ramps), or a pedestrian street, no drivable ramp dead-ends, and walkers never
  onto a freeway.
- `tests/io/assets.test.ts`: the web build's packer and `src/io/assets.ts`. Files packed and
  gzip + base64 encoded come back byte for byte through the index (file -> pack, offset,
  length) from a loopback server under a sub-path, a pack is fetched once however many files
  it holds, packs split before they pass the size cap (a file alone over it is a pack of its
  own), the host-limit check flags `.glb` and `.bin`, every `manifest.layers.<name>` the game
  reads is in `RUNTIME_LAYERS` (the only layers the build ships), and the dev world still loads
  from its collider JSON. Files in parts: a synthetic 30 kB binary under a 12 kB limit is cut
  into 4 even parts of whole base64 quanta, named `.part0.txt` on, that join back to the exact
  bytes, fetched concurrently (all in flight at once) and each once; a missing part, a part cut
  short on the host, two parts listed out of order, and an index length the decoded bytes miss
  (by one either way) each fail with an error naming the file and the part, never a truncated
  decode, and a part's error names it by the number in its file's name (`part 1 of parts 0..3
  (….part1.txt)`); a version 1 index (no parts) still loads and version 3 is refused. On the
  real SF world: built twice with a 5 MB part limit (the collider pack in 3 parts), every part
  on disk at its listed size and under the limit, the host check clean, the two builds
  byte-identical, and the world loads back over HTTP from the parts (the collider pack byte for
  byte, the sim world from the pack, a tile and a model; about 6 s, 1 GB). The out directory:
  the build clears one that is new, empty or an earlier build's (whole or half-written), and
  refuses anything else (a stray `notes.txt`, a raw `.glb`, a source tree) unless forced; the
  checkout, the `public/` it reads and any directory holding either are refused even forced;
  and a refused build, or one whose world is missing, deletes nothing.
- `tests/render/far-seams.test.ts`: the far layer finds its terrain lattice among the hulls;
  at the city's outer edge it finds the far quads just outside, hides them and stitches in
  strips whose inner side follows the streamed tile's ground every 10 m and whose outer side
  meets the far lattice, facing up; and it carries the land on past the far terrain's north and
  south ends as an apron that eases down and faces up.

In `tests/render`, the agent renderer's pure parts have
their own suites: `agent-lod.test.ts` (interpolation between ticks, tier selection and
hysteresis, tier capacities and instance budgets, wheel/steer/gait helpers, brake and hazard
cues, with slowing measured over distance so an agent the sim steps every 4th tick reads like
one it steps every tick, and the brake hold that keeps its lights from flashing, model scale,
the step windows that let an agent the sim steps every 4th tick glide at constant speed, the
proxy simplifier, which keeps cells on the ground plane on the ground), `lights.test.ts`
(night scaling of every `light_*` material, and the channel ratio that keeps each agent light
at its own night level) and `agent-models.test.ts` (the committed GLBs split at their joints
with every triangle kept, proxy budgets, every box proxy lengthwise at `AGENT_SPEC` size and
within 15% of its model's footprint, every mid and far proxy on the ground, the procedural
person's size, the instance capacity `AgentLayer` allocates for every part mesh, checked
against the budget rule, with no more drawn than that, a far agent drawn gliding, and the
errand robot's bag contents hidden by `setBags(false)`, which the debug handle exposes as
`setAgentBags()`). `hud-clock-actors.test.ts`
covers the HUD, the game clock, the exit hint, and player car colours (a slot per player id,
the GLB's `paint` cloned per car). The harness adds `tests/e2e/harness.test.ts`, which tests
the harness itself: the PNG decoder used for blank-frame checks (every PNG filter type), the
geometry helpers, that the determinism scenario really exercises several players, joins and
leaves, steering and collisions (so the cross-engine test cannot silently become weak), that
the recorded multiplayer session and the Node replay used against the running game behave,
`E2E_REQUIRE` parsing, and that CI and this document keep up with the specs. The test
timeout is 20 s: whole-world sim tests take ~5 s on a loaded machine; a test that needs more
sets its own (`it(name, fn, 60_000)`).

### End-to-end tests (Playwright, `tests/e2e/*.spec.ts`)

| Spec | Proves | Prerequisites (skips without) |
|---|---|---|
| `waterfront-floor.spec.ts` | Renders an unobstructed plane through Waterfront’s half-resolution ambient occlusion pass. To catch horizontal shadow bands, the darkest of 100 sampled rows must average above 245 out of 255 in the occlusion mask. | Chromium |
| `waterfront-start-menu-keys.spec.ts` | Walks through the shipping start menu with the arrow keys, with only the 3D part replaced: after typing a name the down arrow goes on and the name is kept, an accent that is still being typed keeps its keys, and the arrows go through More with the card of today's shift and the leaderboard and round again. A controller goes the same way, one press of A starts one shift, and B closes only the board. No key reaches the game behind the menu. |
| `waterfront-touch-layout.spec.ts` | Checks the shipped Waterfront HUD at phone sizes in both orientations, including simulated display cutouts. Verifies that menus, steering, pedals and vehicle actions are reachable, checks touch target sizes, spacing and map clearance, that a phone player can close the list of races without a race, and that the result of a race and Dax’s chase stand clear of the sticks. | Chromium |
| `waterfront-loops-cards.spec.ts` | Opens the shipped Waterfront page with the real game loops (`waterfront/loops`) and a stand-in for the 3D game, on a computer, a phone held sideways and a phone held upright. Checks that one card shows at a time, in the order of `loops/front.mjs`; that the cards and the notes wait while the list after a race is up, and that its tip stands clear of them and goes while a gun is in hand; that every page of the Career panel stays under 110 words, fits its panel and names no key on a phone; that the card of a happening or a lost item far away makes its offer for a few seconds, goes, and is back when the player takes it or comes near; that each thing is told once: on its card, or in a note while the card can not show; that the menu opens above them; that the cards of the deliveries and the mixer are one short line; and that on seven phone sizes, with the notch and the home line of an iPhone, no card, no note and no guest's pitch leaves the safe part of the screen, stands on the game's own buttons or cuts its words off; and that on phones and tablets the points of a chain and the name of the next chapter never lie on each other. | Chromium |
| `waterfront-trap-result.spec.ts` | Crosses the Embarcadero speed trap at 109.99 and 110 mph using the Playground scene. Checks the visible speed, medal and score, then verifies each saved result after reload. |
| `waterfront-playground.spec.ts` | Opens the shipped Waterfront page with the real Playground (`waterfront/playground`) on the real city's streets and a stand-in for the 3D game (`waterfront-playground.scene.js`), on a computer, a phone held sideways and a phone held upright. Checks that a challenge's cards and its run box are short and, on a phone, big enough for a finger; that a press on Stop ends the run; that a drive that begins beside a challenge leaves the controller's X to the rider until the player has left its marker and comes back, or picks it on the map (issue 904); that the city map opens with few words and still lists every challenge; that a place picked on the map or in its list shows its buttons at once, one big one and two equal smaller ones; that each of the three works from a booked pickup, a ride, a race, a walk and a challenge; that M, L and a press on the small map open it, and that a point set there becomes the player's goal and ends a booked pickup; and that on seven phone sizes, with the notch and the home line of an iPhone, no part of a challenge leaves the safe part of the screen or stands on the game's own buttons. | Chromium |
| `waterfront-trial-countdown.spec.ts` | Holds keyboard, touch and controller inputs in the running game. Checks that the car, clock and boost wait for GO, cancelling restores control, and held acceleration and boost work at the next start. | Chromium |
| `waterfront-trial-par.spec.ts` | Finishes the Ferry Building to Pier 39 Time trial at par on the real street graph using controlled 30 and 60 fps frames and a stand-in car. Checks gold, 1,000 points and the clock on the result card, then reloads to verify the saved result and one attempt. |
| `waterfront-missions-screen.spec.ts` | Opens the shipped Waterfront page with the missions' own screen (`waterfront/missions/hud.js`) and a stand-in for the 3D game, on a computer and on seven phone sizes with the notch and the home line of an iPhone. Checks that the start card, the goal box with its arrow and the result stay in the safe part of the screen, are not cut off and stand on none of the game's controls; that a goal has eight words at most and a button is big enough for a finger; that on a computer the result stands beside the car; that Bomb on board turns the speed red and shows it largest when the car is too slow; that in a race on a computer the line with the prizes and the rocket box stand beside each other; that in a race a rocket's hit and the warning of a rocket cover neither what Dax says nor the next turn and the way back to the course (on a computer, seven phones and five tablets); that the name of a district goes when a start card comes, or waits for its end; that with the directions to a sight on it stands clear of the box with the next turn (on a computer and on seven phones); and that the buttons do what they say. | Chromium |
| `waterfront-bump-meter.spec.ts` | Opens the shipped Waterfront page with the real bump meter (`waterfront/bumps`) and a stand-in for the ride. Checks that each bump changes the number, the passenger's face and the tip, that the meter leaves the page alone on foot, in Ride along and while nothing happens, and that on two computer sizes, seven phone sizes and a tablet it stands beside the money, says at most three words and covers nothing. | Chromium |
| `waterfront-few-words.spec.ts` | Drives the Waterfront game through the Marina, on a computer and on a phone held sideways, and counts the words that can be read on the road. The middle one of five looks has at most twelve. The names of the street and the district, the money and the key of the gun do not count. | Chromium |
| `waterfront-turn-sideways.spec.ts` | Opens Waterfront as an iPhone held upright and checks that the “Turn your phone sideways” screen covers the game, goes away when the phone turns, and comes back when it turns upright again. “Play upright” closes it, also after a reload of the same tab. With `?portrait=1` (the upright touch tests), on an iPad and on a computer the screen never shows. | Chromium |
| `waterfront-touch-fare.spec.ts` | Leaves and re-enters the taxi in the Marina. Checks that the first fare button appears after the driver door closes and that a single tap starts the fare. | Chromium |
| `waterfront-junctions.spec.ts` | Places the Waterfront cab beside five junctions across the city and runs the game for about a minute at each. Fails if a kerb or parked car sits within 6 m of a junction node or more than 2 m inside another road's carriageway, or if a traffic car stands on a junction for 10 s without a signal, stop sign, person or the player holding it. | Chromium |
| `waterfront-fare.spec.ts` | Plays one whole taxi fare in the shipped Waterfront game: books it from the menu, puts the cab at the booked pickup (`window.__waterfront.placeCar`), waits for the rider to board, puts it at the drop-off. Checks the quote against the booked route, and that the fare is paid into the wallet under the booking's id as one ride, once. Requires an active sky before booking and after payment, and empty ground and sky encounter lists with the rider aboard. | Chromium |
| `waterfront-race.spec.ts` | Plays two whole races in the shipped Waterfront game. The race's test driver wins Ferry Building to Marina Boulevard from the grid to the line: the $1,000 stake and the purse for the place are paid, one line each. Then the taxi is left on the grid of the Fisherman's Wharf sprint: last place, the stake is taken once, no purse. Checks the banner, the result card and the wallet after each. | Chromium |
| `flame-shots.spec.ts` | Draws the shots and the fire of the guns alone, without the game, by day and at night, and measures them: the ray gun's rounds are separate blue streaks with a white core and clear air between them, a robot that is hit is wrapped in moving orange flames, the robots' own shots are ragged flames and no two stills are the same, light falls on the road, and few draws. | Chromium |
| `waterfront-guns.spec.ts` | Starts the Waterfront drive with a real key press of 3: the gun box comes and the hint says how to put the ray gun away, people nearby turn into robots and come for the car, shots break some, and with no health left one big word shows, and three seconds later the player is whole, the gun is away, every person is back and the hint is gone from the road. Another test is beaten on foot: he is back on his feet within 100 ft of his car and can walk, and then whoever he shoots at on the street turns out to be a robot that blows up within half a second. A second test begins Robot night with the button on the map: the sky goes dark, robots come though no gun is out, each one beaten puts $50 in the wallet, and after three minutes "You made it" shows and the player's own sky is back. The next gives the page a controller: the hint names the D-pad, which pulls, changes and puts away the gun, and Y does not. The last opens `?guns=0`: no hint and no gun. | Chromium |
| `waterfront-rockets.spec.ts` | Starts a Waterfront race with rockets on and sets off a rocket blast beside one rival through the `__waterfront.rockets` hook. The rival must be released to the physics engine, settle off the race as a wreck ("out"), and all cars of the field must still be placed. The race runs on Race Dax's course. A second test runs the opening race (Ferry Building to Marina Boulevard), which has no rockets: the fire key launches nothing, the physics engine is not fetched and the Rocket button stays hidden. A third test opens a race with `?rockets=0`: the physics engine is never fetched, `rockets.info()` is null and the Rocket touch button stays hidden. | Chromium |
| `waterfront-ride-along.spec.ts` | Ride Along's own driver takes its first fare from the Marina start in the shipped Waterfront game, the sim run by `window.__waterfront.advance`. Checks that it meets no parked car (the stops are booked clear of the kerb cars, `waterfront/fare-kerb.mjs`) and nobody on foot, that no kerb car standing within 120 m of the cab is taken away or hidden during the ride, and that a ride with nothing hit is inside its deadline and pays the quote into the wallet. Every contact fails the test, including moving traffic. The failure records the stop, cab pose and nearby parked car IDs and poses. | Chromium |
| `waterfront-first-race.spec.ts` | Opens Waterfront as a first visit, checks that it starts in golden hour with the taxi on the opening race's grid and no kerb car beside it, clicks Race on the start menu and drives the opening race (Ferry Building to Marina Boulevard) with real W, A, S and D key presses, stepping the sim on the test's own clock. Fails if the taxi jumps between the menu and the grid, if a rival is not drawn as its full model on the grid, if the turn boards or gates draw anything but their two floating meshes, if a parked car, kerb car or street traffic stands within 6.5 m of the course's centre line ahead at any look, if the taxi is stopped or needs a reset, if it is not still daylight at the finish, or if the keyboard driver exceeds the course time limit. | Chromium |
| `waterfront-autopilot.spec.ts` | Sets a waypoint ahead of the cab and selects “Drive there” on the Waterfront map. Checks that the cab starts driving and that pressing the accelerator returns control to the player. On a second trip, the cab stops at the destination, returns control and clears the waypoint. On a third trip the cab starts with its nose at a wall: the game puts it on a clear lane and it drives itself to the destination. | Chromium |
| `waterfront-map-jump.spec.ts` | Opens Waterfront at the Ferry Building, takes the wheel, and checks the city map's Jump there: with no waypoint the cab stays put; with a pickup booked and a waypoint set at Bay St and The Embarcadero, about 2 km away, the pickup ends, the cab lands within 40 m of the waypoint, still at the wheel, and the reached waypoint is cleared. There the car's speed is made "not a number": the game must go on, with the car standing where it was, and W must drive it on. Then it opens the map and double-clicks Jackson St at Front St with the real mouse: the cab lands within 60 m of it and the map closes. Then single clicks: one sets a waypoint, one on the waypoint clears it, and a right-click clears it too. Last, the cab is driven off the seawall into the bay and, during the crash's splash, jumped to a stunt jump's waypoint: 1.5 s of game time later (past the crash's 1.05 s respawn) it still stands on that jump's own start line. | Chromium |
| `waterfront-directions.spec.ts` | Directions to the sights (issue 716). Opens Waterfront at the Ferry Building and takes the wheel. The city map's "Where to?" list (folded when the map opens with M, open when it opens from "Directions to a sight") has more than 15 famous places, the Ferry Building first (nearest), with Fisherman's Wharf, Golden Gate Park and the Golden Gate Bridge among them, and the foot of the map names the keys that move in it. A click on Fisherman's Wharf sets the goal there and the map's card lists the turns, ending "Arrive at Fisherman's Wharf". With the map closed the next turn shows in `#pg-turn` under the arrow; placing the car on the goal clears it and says "You have arrived". A point set on the map has no turns (the arrow alone, owner 2026-12-25). Then the controller's path: the Menu's "Directions to a sight" opens the list on its nearest row, two d-pad downs move the choice, A sets the goal there and closes the map; ArrowDown and Enter do the same. | Chromium |
| `waterfront-player-car.spec.ts` | Opens the first race with the Foschia Spider chosen and the phone's small field. Checks that the scene draws one player car in the menu and in the race, that it is the Foschia, and that no taxi model is downloaded. |
| `waterfront-moving-exit.spec.ts` | Out of a moving car in the shipped Waterfront game (`waterfront/bail/`). F at 30 mph at the top of Hyde Street: the driver tumbles after the car with its speed and stands again, and the empty car rolls on and comes to rest. F while the car jumps over the first crossing: a leap out, on with the car's speed, on the feet again. | Chromium |
| `waterfront-won-car.spec.ts` | Gives the player two won cars (`fogCityProgress.grant`) in the shipped Waterfront game and presses the garage's “Park it by your car” for each. Checks through `window.__waterfront.vehiclesNear` that the car stands in the street 8 m or 14 m from the taxi as a car that came after the start (not a car of the parked fleet), for a street pickup and for a sports car, and that only one won car is out at a time. | Chromium |
| `camera.spec.ts` | With the real mouse on the dev world, game paused: click-hold-drag 150 px right on the view swings the chase camera round the car (the compass bearing turns 35–70 degrees clockwise), and `hash()` is unchanged: the camera never reaches the sim. | — |
| `graphics-recovery.spec.ts` | On the dev world in a 600 × 400 viewport, pauses the sim and feeds sustained render-overload timings with a simulation catch-up hint through the renderer exposed by `?debug=1`. The automatic governor takes both pixel-reduction steps, the actual drawing buffer shrinks while respecting the minimum pixel ratio, and the paused simulation hash stays unchanged. Requires no browser errors; does not measure or assert frame rate. | — |
| `dev-world.spec.ts` | With its road graph answering 404, the game refuses to start (HUD "Failed to start: road graph ...", no debug handle) instead of running a roadless world. The dev world boots with no console error, uncaught exception, HTTP error or failed request, and draws a frame that is not blank. Real keys reach the sim (W moves the car north, D turns it clockwise). Stepping `stepN(1)` 600 times at full throttle ends against the wall: the car centre is never inside it or past its face, and `hits` counts the impact. **KeyC never changes the sim**: with the car moving and turning, C is pressed (and once held) while paused, the paused sim must not move, then the game's own loop runs ~36 ticks consuming input and Node replays the snapshot with neutral input for as many ticks: the states must be identical. KeyC also cycles `renderInfo().cameraMode` and comes back, with the same check after every press. | `render-debug` (camera-mode test only) |
| `demo-day.spec.ts` | Wave-4 Demo Day in the SF page, previewed with `?wave=4`. Progress through Demoed Correctly is loaded through the game's own save panel (Import save, then Load progress). The mission is then played with real inputs planned in Node (`demo-day-driver.ts`): walking the sidewalk graph to the convention-center plaza; standing off, looking away, until the staged update pusher begins its forced update; spraying it to interrupt; melting the ad sticker and the pusher; walking to the Powell & Market turntable; and ringing the bell duel with interact. The page replays every frame and must end in the identical state, with Demo Day completed and zero protected contacts. | `sf`, `step-frames` |
| `determinism.spec.ts` | **Cross-engine determinism**, below. | `dev-city`, `sf` (per world); `engines` (Firefox, WebKit). `stepFrames()` is asserted present, not a skip |
| `campaign.spec.ts` | Physical Hot Desk arrival, held Watch, water melt, the hydrant water swap (unlimited water: the stream never runs dry), and the authored walking route to FiDi; real signup and Counter/Buy controls; exact purchase accounting, inventory idempotency, save restoration and recorded-command replay; physical hood cone, tutorial reward/unlocks, then Spill waits for an actual acknowledgement. Captures first- and third-person screenshots. No player pose, wallet or mission outcome is assigned by the test. | `sf`, `step-frames` |
| `sf-world.spec.ts` | Data: the spawn is within 400 m of the Ferry Building, on a road carriageway and pointing along it; at least 10 buildings within 300 m and a tower over 100 m within 1 km. Browser: SF boots clean with the car at the spawn and draws; it boots from the citywide collider pack (`world.colliders.bin` fetched once, **not one `*.collider.json` request** in the page's log, `simInfo().colliders === "pack"`, more than 1,000 edge and shore wall segments); from Twin Peaks every far-LOD cell is loaded, more than three are drawn in the last frame (`renderInfo().farCells`, `farCellsDrawn`), and the camera sees at least 15 km; from the Embarcadero, tiles load, none fail, and more than 10 000 triangles are on screen; 10 s of full throttle along the spawn heading covers more than 30 m (20 m along the heading) and never ends inside a building; parked at the southern city limit facing out, the far terrain is stitched to the tiles' ground (`renderInfo().farSeamEdges`) and no sea-coloured pixels show below the horizon (the crack showed about 11,000). Landmarks: the Ferry Building entry is within 150 m of the clock tower and its model exists; the renderer fetched that model (HTTP 200); `renderInfo().landmarks` (models actually placed) reaches the number of `landmarks.json` entries whose model file exists, so another landmark cannot stand in for it; `landmarks()` (asserted present) has one entry per `landmarks.json` entry, `ferry-building` and `r-evolution` are reported loaded, every one with a model is in the scene, and the Ferry Building is placed within 150 m of the origin. Traffic: after 120 ticks `state.ext.agents` holds robotaxis, errand robots, sidewalk bots and people, a quarter of them have moved, `simInfo()` says the road graph was built; the renderer draws them (`renderInfo().agents`, with full models near the chase camera, the three robot kinds from their model files) in at most 27 agent draw calls, and the player car is `models/civilian-car.glb`. | `sf`; `landmarks`; `render-debug` (browser half of the landmark test, traffic test) |
| `realism.spec.ts` | SF high-quality rendering compiles without errors, uses the requested lighting preset, loads the licensed scanned surfaces, draws bounded leaf foliage, and preserves the paused simulation hash across night toggles; captures real daylight and night frames. | `sf`, `render-debug` |
| `render-budget.spec.ts` | On SF at `gfx=default&radius=300&pr=0.75`, once the spawn's tiles have settled, the frame draws at most 450k triangles (236k before release #67, 1.17M with it, about 330k after the far-tree fix). After a warm-up that draws every material once and toggles night on and off, driving and two more night toggles create or release no shader program (a first-seen crowd character's program aside): no per-frame material, changing light count or unstable `customProgramCacheKey`. Does not measure frame rate. | `sf`, `render-debug` |
| `avatar.spec.ts` | In normal SF play, F exits into the actual skinned human model (`walkersFromFile === 1`). Captures front and third-person views, verifies first-person hides the local avatar, and proves camera changes preserve the paused simulation hash. | `sf`, `foot`, `render-debug` |
| `sprint.spec.ts` | With real keys on the dev world: F gets out, W jogs (over 2.8 m/s, not sprinting) and `hint()` reads "Hold Shift to sprint", Shift+W sprints (over 6.5 m/s, `foot.sprint`), and letting go of Shift drops back to the jog. | — |
| `on-foot.spec.ts` | With real keys: F gets out of the stopped car, the walker is drawn (`renderInfo().walkers`), W jogs while the car stays parked exactly where it was and the HUD shows the jog speed "on foot", S walks back, F next to the car gets back in (no walker drawn), and W drives again. Boxed in by four other players' cars (joined through `stepFrames()` events, 2 m to each side and 5.2 m ahead and behind), F leaves the player in the car and `hint()` reads "No room to get out" on screen; once they leave, F gets out with no hint. | `foot` |
| `multiplayer.spec.ts` | Online Bot Sweep against the real relay (`node server/main.ts`, as `pnpm relay` runs it, on loopback port `E2E_PORT + 1101` or `E2E_RELAY_PORT`) with two browser contexts on SF, through the lobby UI only: re-roll the guest name and pick a look (the relay shows both to the other player), create a private room, open the invitation link (code prefilled), join, ready, host-only start; each player's held W moves their car in the *other* browser; the other player's nametag shows over them and your own never does; the free-roam city does not step during the match; a mid-match reload rejoins the same seat (`p2`) and both browsers and the relay report zero hash mismatches; the host ends the match, both pages credit the payout to the city once (`settledIds` holds the settlement id, XP rises by exactly the payout); a reload in the results restores the city's autosave and reports the payout as already paid with XP unchanged; Back to city leaves the room and free roam steps again, and the finished match shows on this week's leaderboard by name with the player's own totals. A quick-play test: the second browser sees the first's public room in the room list, Play online puts both in it, the host adds a bot teammate (only the host has the control), the match holds `bot-1,p1,p2`, the bot gets out of its car, zero mismatches, end and payout. A Clean Streets test: only the host can pick the mode, everyone sees it, the match has two teams (`p1` team 0, `p2` team 1) and the team-score HUD, a held B (flower lob) keeps both browsers in agreement with zero mismatches, and the end pays once. A social test: the second browser watches the first's running public match from the room list (no body in the match), stops, joins it in progress as `p2` (both browsers' match then holds `p1,p2`), presses 1 and the first browser's chat log shows the preset phrase with that player's name, then the host ends and rematches and both are back in the lobby, not ready. A last test boots with no relay: no lobby, single-player runs. The relay's abuse limits, metrics, drain and running-match cap are unit tests (`tests/server/net/relay.test.ts`); capacity is measured with `pnpm relay:load` (`server/README.md`, Capacity), not a test. | `sf` |
| `impacts.spec.ts` | With real keys (W, A, D held, steered closed loop on `state()`), the player drives the car into the nearest robotaxi on the dev world: an `ext.impacts` event `car-taxi` from the player is recorded with a velocity change, the robotaxi carries dents (and is knocked off its lane), the player's car is dented, and the renderer's impact layer burst sparks for it (`window.__fogcityImpacts.bursts`, with `debug=1`). Then into the nearest robot: a `car-robot` event, the robot topples (its pitch past 1 rad) and is later back on its feet with its knock cleared. Then, aimed at the nearest breakable street tree (from `props.ts` in Node), it drives into it until `ext.impacts.props` records a break and the renderer's prop-damage layer draws one down (`window.__fogcityProps.info().knocked`). No console error. | none |
| `player-feel.spec.ts` | The owner's playtest notes through real controls in SF: H sounds the synthesized horn (Web Audio tones counted by an init script) and people within earshot leave `idle` with the player as their reaction source. | `sf` |
| `weather.spec.ts` | Wave-3 weather in the running SF game: the page registers the weather reducer in its real step (`state.ext.fog` present), 240 ticks of real driving input stepped in the browser match Node replaying the same snapshot and recorded commands hash for hash, and the browser's fog density, daily weather and traction agree with `src/sim/fog` at the final tick. Rain and King-tide rules themselves are covered by `tests/sim/fog.test.ts`. | `sf`, `step-frames` |
| `robotaxi.spec.ts` | In real SF, stepped walking inputs reach a hailed robotaxi and F boards it; a phone-map waypoint sends it driving. The real H key takes control of that same ambient taxi, the real W key accelerates it, and stepped steering changes its heading while the player's own car stays parked. H remains the horn while driving; the real F key stops it and lets the player out with zero dodge contacts. | `sf` |
| `city-life.spec.ts` | On real SF, plans the player getting out of the car at the Embarcadero spawn and walking to the pavement from the browser's snapshot, then replays those recorded inputs through `stepFrames()`. The parked car stays within 1 cm of its original position, at least one robotaxi goes round it in Node and in the browser, every browser batch records zero dodge contacts, and the final browser state equals Node's canonical state. Requires no browser errors and captures the final street view. | `sf`, `step-frames` |
| `dynamics.spec.ts` | The v15 vehicle dynamics through real keys on the dev world: held W from rest pulls at 5 to 7 m/s² on average up to 12 m/s (an EV's launch; the old car pulled 9.5), and S brakes from there to a stop at 7.5 to 12.5 m/s² (about 1 g, ABS at the tyres' grip). Rates are measured against sim ticks. No hit on the way, no console error. | none |
| `perf.spec.ts` | Nothing: it **reports**. See the perf probe below. | never (absent worlds are listed as skipped in the report) |
| `web-build.spec.ts` | The static web build (`scripts/build-web.ts`, the same code as `pnpm build`), built into `test-results/web-build/site/fog/city/` and served by a loopback server from the sub-path `/fog/city/` the way Vercel serves it (a `.gz` as `application/gzip`, no `Content-Encoding`): it fits `BINARY_LIMITS` (15 MB a file), its index is version 3 with `encoding: "gzip"`, every binary a content-named `bin/<name>.<hash>.gz`, the collider pack listed as byte-shuffled, no per-tile collider, every file written in parts listed at its size on disk and at most 14 MB, and it agrees with the build's report; the page boots SF by default with `simInfo().assets === "packed"` and the collider pack, each of the pack's files fetched exactly once; every request stays under the sub-path, none fails, none is a raw `.glb`, `.bin`, a base64 `.txt` binary or `*.collider.json`; the skinned people (the crowd's files and `generic-player.glb`) are asked for only after `readyMs`; 10 s of throttle drives more than 30 m; tiles stream from several packs with none failed, every far cell loads, the player car comes from its packed model, and the frame is drawn (`test-results/web-build/hosted-chase.png`). A second build (`test-results/web-build/split-site/`) is the `--text` layout for a text-only host with the part size lowered to 5 MB, so every run boots the split path in Chromium: it fits the text host (allowed extensions only, at most 450 files, 240 MB, 15 MB a file), the pack is written in parts (version 2 index, each part at its size on disk) that join and decode to `world.colliders.bin` byte for byte, the page boots SF from them and drives more than 30 m, fetching every part once and never the whole file, and with one part missing on the host the boot stops with `Failed to start: … part 1 of parts 0..N (….part1.txt): HTTP 404`. `WEB_BUILD_PUBLIC=<dir>` builds both from another `public/` directory. | `sf` |

### Cross-engine determinism

The sim is the source of truth for replays, saves and netcode, so the same world, seed,
inputs and events must give bit-identical states on every JavaScript engine.

1. **Pure sim** (tests tagged `@engines`, run in Chromium, Firefox and WebKit):
   `tests/e2e/determinism-scenario.ts` runs a scripted multiplayer session: three players,
   then joins and leaves on fixed ticks (five players in all), p1 ramming the dev wall,
   random steering, braking and reversing, enter/exit presses (on foot when the sim has it),
   out-of-range and NaN controls the sim must clamp, and ambient traffic when the sim and
   world have a road graph. Node runs it in the test process; the browser runs the same file
   in `tests/e2e/sim-lab.html` (no renderer, no game loop) with the world fetched over HTTP
   exactly as the game loads it (`src/io/world-load.ts`: the collider pack, so its decoder
   runs in every engine, the road graph and the boundary).
   Every 15th tick's `hashState` must match, and so must the whole final state (compared as
   canonical JSON, so a hash collision cannot hide a difference). A companion test hashes the
   exact bits of `dsin`, `dcos`, `dtan`, `datan`, `datan2`, `wrapAngle`, `Math.sqrt` and
   `hashState` over 20 000 inputs, so a divergence names the function. The scenario's own
   inputs come from integer arithmetic only, never `Math.sin` or `Math.random`. Worlds: dev
   (3600 ticks), dev-city (1200) and sf (900) when present. A 1e-12 rad change to the spawn
   heading fails it at the first checkpoint.
2. **The running game** (Chromium, dev and sf): the real game is paused, snapshotted, and p1
   is stepped through `stepN()` segments (straight, turning, into the wall, reversing,
   braking, out and back in). Between segments come render-only pokes: C, V and N pressed or
   held, `setNight`, `flyTo`, `setCameraMode`. After each poke the paused sim must not have
   moved, and then the **game's own loop runs ~36 ticks**, sampling the keyboard as it does
   for a player, before it is paused again (`pokeThenRun` in `fixtures.ts`). Node replays the
   snapshot with the same `stepN` inputs and neutral input for each loop run
   (`tests/e2e/replay.ts`): every chunk's hash and the final state must match. A key that
   leaks into the sim (an action bit latched on press, an axis while held) shows up as a
   divergence; mapping C to the enter/exit action, or to throttle while held, fails both
   this test and the dev-world KeyC test. A leak on a press that switches **to** the fly
   camera cannot show, by design (the fly camera feeds the player neutral input), so V is
   checked on the press that leaves it. The world must be built as its manifest says (with
   the road graph and the boundary when it names them, so ambient traffic runs and the edge
   walls stand in the game and in Node).
3. **The running game, multiplayer** (Chromium, dev and sf, through `stepFrames()`): the
   scenario's session recorded in Node (`recordSession`: p2 and p3 join on the first tick,
   then the same drivers, joins, leaves and junk input) is fed to the game 60 frames at a time
   and compared with Node chunk by chunk, with the game's world built as its manifest says.

### Perf probe (`tests/e2e/perf.spec.ts` -> `test-results/perf.json`)

For dev, dev-city and sf (those present): boot time, time for tiles to settle, per-frame wall
time (median, p95, max, mean over up to 60 frames or 4 s), draw calls and triangles per frame,
`renderInfo()`, sim cost per tick, and the JS heap (Chrome rounds it), at the spawn and from
fixed viewpoints. Draw calls and triangles are counted twice: from `renderInfo()` and by
wrapping WebGL's draw functions, which works with any renderer and cross-checks it. The file
records the GL renderer string (SwiftShader), CPU and viewport.

It never fails on a number: software rendering times say little about a GPU, and the agent
machines are shared. Compare runs on the same machine for direction (draw calls doubling,
sim ticks getting slower). It fails only if it cannot measure the dev world at all.

### Screenshots (`pnpm shots` -> `test-results/shots/`)

For people and reviewers, not a test of correctness. Boots each world present and saves
1280x720 PNGs, `index.json` (camera, timings, render stats, blank-frame flag) and
`index.html`, a contact sheet. Views:

- **dev**: spawn (chase camera), overview.
- **dev-city**: spawn, street level, overview.
- **sf**: spawn; the Ferry Building from the Embarcadero; Market Street at Montgomery
  looking to the Ferry Building; the Salesforce Tower base from Mission Street; Columbus
  Avenue in North Beach; the Marina Green; Market Street at night; downtown from over the bay.

Street views snap to the named street in `roads.json`, and the Salesforce Tower view aims at
the tallest collider near its address, so they stay framed when the data moves a little.
Views other than the spawn need `window.__fogcity.flyTo()`; without it they are listed as
skipped. An absent world is skipped (shots ignore `E2E_REQUIRE`). Each run starts from an
empty `test-results/shots/`.

```sh
E2E_PORT=4196 pnpm shots --grep sf                                  # one world
SHOT="sf -669 677 45 -2 3" E2E_PORT=4196 pnpm shots --grep custom   # world x z yaw pitch [up]
```

`x`, `z` are local metres (`src/geo/project.ts`), yaw a compass bearing in degrees, pitch in
degrees (+ up), `up` metres above the ground there.

## Writing browser tests

- Use `tests/e2e/fixtures.ts`: `bootWorld()` (fails fast with the HUD's "Failed to start"
  text and returns the live list of console errors, uncaught exceptions and HTTP errors:
  assert it is empty at the end), `settle()`, `frames()`, `features()`, `simState()`.
- Drive the sim deterministically: `pause()`, then `stepN(n, input)`. Real keys are for
  proving input reaches the sim, not for measuring it.
- To prove something does **not** reach the sim, let the game's loop consume input after it
  (`pokeThenRun()`) and compare with a Node replay (`tests/e2e/replay.ts`). Checking the hash
  while paused proves nothing: the paused loop never samples the keyboard, and `stepN()`
  ignores it.
- Behaviour tests use `FAST_VIEWPORT` and `FAST_QUERY` (a small viewport and `?pr=0.5`).
  Under SwiftShader a full-size frame can take a second, and the game loop catches up at most
  0.25 s of sim per frame, so slow frames slow the sim itself. Visual tests keep the defaults.
- Never assert frame rate, frame time or wall-clock durations.
- **Load-proof.** Under SwiftShader on a loaded 4-core machine the game runs at about one frame
  a second, and each frame catches up at most 0.25 s of sim. Drive anything that is about the
  sim through `pause()`, `stepN()` or `stepFrames()`; when a test must use the game's own
  loop (real keys, render-only pokes), every real-time wait allows at least 60 s, and the test
  sets a timeout that covers all of them (the default is 180 s). Never skip or weaken an
  assertion to make a slow machine pass.
- Need something another track has not delivered? Check for it (`features(page)`, the file's
  existence, a contract field) and call `gate(prerequisite, present, "what is missing")`
  (or `gateWorld(name)`), which skips with the reason or fails under `E2E_REQUIRE`. A new
  kind of prerequisite goes in `tests/e2e/prereq.ts` and the table above.
- Tests never touch the network: worlds come from `public/tiles/<world>/`, read in Node with
  `tests/helpers.ts` (`worldExists`, `loadWorldFiles`, `loadWorld`), which reads the collider
  pack, road graph and boundary exactly as the game does. Tiles live in plain git; a Git LFS
  pointer file in place of one fails with a message that says so.
- Playwright runs only `*.spec.ts`; Vitest runs only `*.test.ts`. Both may live in
  `tests/e2e/`.

## Seeing the game without a GPU

`pnpm shots` covers most needs. For anything else, write a throwaway script outside the repo
(or in an untracked directory) using the SwiftShader launch flags exported by
`playwright.config.ts` (`SWIFTSHADER_ARGS`), start Vite on your `E2E_PORT`, drive
`window.__fogcity` (`flyTo`, `setNight`, `setCameraMode`, `stepN`) and take
`page.screenshot()`.

## Continuous integration (`.github/workflows/ci.yml`)

On every pull request and every push to main, on Ubuntu with Node 22 and pnpm (version from
`package.json`), with the pnpm store and Playwright browsers cached: check out (tiles are in
plain git), `pnpm install --frozen-lockfile`, typecheck, unit tests, `pnpm build` (the static
web build; it fails if the build breaks the host's limits), Playwright browsers with system
dependencies. A second job runs `pnpm e2e` (with `E2E_REQUIRE` from the repository variable)
split by spec file over six runners, three at a time, one browser per runner (`tests/e2e/shards.ts` deals
the files out by the minutes they take, about half an hour each; `--workers=1`,
`fail-fast: false`): as one job the browser suite outgrew a 90-minute limit on 2026-12-04, and two
workers on one runner starved each other's real-time waits. The first shard then runs `pnpm shots`
(informational: it never fails CI. Playwright's 9-minute `--global-timeout` stops it before
the step's 12-minute backstop, because a step that reaches its own `timeout-minutes` fails
the job even under `continue-on-error`). Each check runs whenever install succeeded, so one
failure does not hide another. `test-results/` (Playwright artefacts and HTML report,
`perf.json`, `shots/`) is uploaded as one artifact per shard for 14 days. With `CI` set, `test.only` fails the run. The workflow has passed `actionlint` and
its commands have run locally with `CI=true`; its first run on GitHub's runners happens on
the first push.

## Static web build (`pnpm build`)

`pnpm build` (also `pnpm build:web`) runs `scripts/build-web.ts`: `vite build` with `base: "./"`
(every URL relative, so `dist/` works from any sub-path; `public/` is not copied), then the
world and the models in the layout `src/io/assets.ts` reads in a production build:

- tile glbs are concatenated into packs, one per 3 x 3 block of tiles (`tiles-NNN`), the
  far-LOD cells into `far-NN` packs; a pack is fetched whole the first time a file in it is
  needed, cached (packs only: a model passing through never pushes one out), and sliced by
  offset; `world.colliders.bin` and each model are stored on their own;
- every binary is stored one of two ways (the index's `encoding`):
  - **binary, the default** (Vercel; index `version: 3`, `encoding: "gzip"`): gzip-compressed
    and written as `bin/<name>.<hash>.gz`, the hash the first 12 hex digits of the stored
    file's sha256, so a name changes whenever its bytes do and the host may cache `bin/` for
    good (`vercel.json`). The page decodes them with `DecompressionStream("gzip")`; a host that
    answers a `.gz` with `Content-Encoding: gzip` (vite preview does) hands over the decoded
    bytes, which are taken as they are. The collider pack is byte-shuffled by 4 before
    compression (its int16 and int32 records gzip to 7.8 MB instead of 9.2 MB) and listed under
    `filters`; the page unshuffles it;
  - **text, with `--text`** (index `version: 1`, or `2` with parts), for a host that serves only
    text-like types (`.html .css .js .mjs .wasm .json .map .geojson .webmanifest .txt .md .csv
    .xml .svg .png .jpg .jpeg .gif .webp .avif .ico .woff .woff2 .ttf .otf .mp3 .wav .ogg .mp4
    .webm .pdf`; no `.glb`, `.bin` or `.gz`): gzip-compressed, base64-encoded and written as
    `<name>.gz.b64.txt` beside the world's JSON (`tiles/sf/packs/tiles-NNN.pack.gz.b64.txt`),
    decoded with `atob` and `DecompressionStream("gzip")`. Base64 costs a third more bytes,
    and a host that compresses text wins most of it back only on the wire;
- an encoded file over the build's 14 MB margin (`PACK_MAX_BYTES`, under the text host's 15 MB)
  is written as parts instead, as few as fit, sizes as even as possible: binary parts are
  `<src>.part0`, `.part1`, ... (no `.gz` ending, so no host takes a part for a whole gzip
  file); text parts are `<name>.gz.b64.part0.txt`, ..., every cut on a multiple of 4
  characters, so each part is valid base64 on its own. The page fetches a file's parts
  concurrently, checks each against the size the index lists, joins them in order and decodes
  once; a missing or wrong-sized part fails the load naming the file and the part, and the
  decoded length must equal the index's. The text collider pack needs this from the 2026-10-21
  QA world on (14.87 MB raw, 14.26 MB encoded: two parts of 7.13 MB);
- the world's JSON the game reads is copied as is: the manifest, the road graph and the data
  layers in `RUNTIME_LAYERS` (`src/io/world-load.ts`); the other layers (hydrants, ...) stay
  out until a feature reads them, and per-tile collider JSON is not shipped;
- the bundle's source map ships by default (useful on a private page); `node
  scripts/build-web.ts --no-sourcemap` leaves it out;
- `assets.index.json` maps each binary's logical path to `{src, offset, length}`; a src written
  in parts is listed under `parts[src]` as `[{src, bytes}, ...]` in join order (`src` in the
  entry then names the whole encoded file, which is not a file on the host). Its
  `defaultWorld` (`sf`) opens when the page has no `?world=`.

The build checks the host's limits and fails if one is broken (text: at most 450 files, 240 MB
in all, 15 MB a file, the extensions above; binary, `BINARY_LIMITS`: any extension, 15 MB a
file; every part is a file of its own); its summary names each file written in parts.
`--public <dir>` builds the world and models from another `public/` directory, e.g. a pipeline
branch's world before it merges. `--out <dir>` (relative to the checkout, or absolute) is
deleted before the build writes it, so the build takes only a directory that is new, empty or
holds nothing but an earlier build's files (`index.html`, `assets/`, `assets.index.json`, `bin/`
of `.gz` files and their parts, `tiles/` and `models/` of `.json` and `.txt`), and checks the
world's manifest is there before it deletes anything; anything else stops the build, naming
what it found, unless `--force-clean`. The checkout, the `public/` it reads and any directory
holding either are refused even then. On 2026-10-27, from the committed world (`pnpm build`):
194 files, 155.6 MB (binaries 189.2 MB raw, 88.2 MB gzip; the `--text` build is 186.8 MB with
119.4 MB of base64), the collider pack 7.8 MB in one file, 81 packs.

The page fetches less before it is ready than the build holds: `src/main.ts` holds back the
skinned people (the crowd's twelve Rocketbox files and the player's body and motions; procedural
people stand in, and every game starts in a car) and the sound effects until the game is
ready, and fetches each JSON file once however many readers ask for it during the boot
(`bootAssets`, `src/io/assets.ts`). On 2026-10-27 (real Chrome, WebGPU, 1440 x 900 at DPR 2,
cache off) the page asked for 22.0 MB in 35 requests before it was ready, from 52.3 MB in 138.

Republishing a text build to a page that already holds an earlier one: the host keeps every
file an update leaves out, so remove each path the earlier build had and this one lacks, e.g.
the whole `tiles/sf/world.colliders.bin.gz.b64.txt` once the pack is written in parts, or a pack
name that is gone. The page never reads them, but they count against the host's file and size
totals. (Vercel serves each deployment's files only, so a binary build needs none of this.) To
look at it from a sub-path:

```sh
pnpm build
python3 -m http.server 4299 --bind 127.0.0.1    # from the repo root, then open
# http://127.0.0.1:4299/dist/
```

`pnpm dev` keeps serving loose files from `public/`. `tests/e2e/web-build.spec.ts` builds and
boots its own copies from a sub-path on every e2e run (one as `pnpm build` writes it, binary;
one `--text` with a 5 MB part size, so the collider pack is always in parts);
`WEB_BUILD_PUBLIC=<dir>` points it at another `public/` directory, to prove a world that has not
merged yet builds, fits the host and boots
(`WEB_BUILD_PUBLIC=/path/to/public E2E_PORT=4298 pnpm exec playwright test web-build`).

## Output layout

| Path | Written by | Notes |
|---|---|---|
| `test-results/playwright/` | `pnpm e2e` | traces and screenshots of failed tests; cleared at the start of each run |
| `test-results/html-report/` | `pnpm e2e` on CI | `pnpm exec playwright show-report test-results/html-report` |
| `test-results/perf.json` | `perf.spec.ts` | overwritten each run |
| `test-results/shots/` | `pnpm shots` | cleared at the start of each shots run |
| `test-results/playwright-shots/` | `pnpm shots` | artefacts of failed shots |
| `test-results/web-build/` | `web-build.spec.ts` | the static builds it serves from `/fog/city/` (`site/`, and `split-site/` with the collider pack in parts), and `hosted-chase.png` |
| `dist/` | `pnpm build` | the static web build (gitignored) |

## Tests kept: no test goes missing without a reason

`.github/scripts/tests-kept.mjs` reads the test files that a pull request changes, on main and on the
change, and compares them test by test. It runs twice in CI: early in the first job as a warning, and in
`CI gate`, where it stops the merge. The Mac script below runs it too. By hand:
`node .github/scripts/tests-kept.mjs --base origin/main --head HEAD`.

It stops a change when a test

- is skipped (`skip`, `skipIf`, `runIf`, `fixme`, `{ skip }`, `t.skip()`), or marked `only`;
- is deleted, or rewritten so much under a new title that it is no longer the same test;
- may fail without a word (`todo`, `fails`), has no check left, or runs fewer cases of a written-out list.

It lists for the reviewer, without a stop: easier limits, changed numbers, fewer or other checks, new names,
and changes to the files that decide which tests run. The list is in the job's summary and beside the lines.

The one way past is a reason in the pull request's text, one line for each file, with its name:

```
## Tests changed on purpose

- `map.test.ts`: Escape opens the menu now, menu.test.ts checks that
```

The check prints the reason. It reads the text when it runs, so after writing a reason start only the failed
job again. A line that names no file, or gives no reason, does not count.

It reads code and does not run it: a list of cases that comes from another file or from data can shrink unseen.

## The work of a frame: no change makes the game slower unseen

GitHub's machines have no graphics chip, so `scripts/qa/waterfront/frame-work.mjs` counts what a frame asks for:
draw calls, triangles, shader programs, texture memory and script time. It opens main's build and the change's build
on the same machine, puts the car at five fixed places (Ferry Building, Pier 39, Marina Boulevard, Market Street,
Golden Gate Park) and at the start of a race with its full field, holds the game's clock while the city loads, and
counts 60 frames at each. Before the first place it waits until the street around the start is complete, so that both builds
have drawn the same shops there. The draw calls are counted and left out, so a frame takes 50 ms and not seconds. Two runs of
the same build give the same draw calls and triangles; texture memory differs by up to 2 percent.

It runs in the "Waterfront release" check of a pull request that changes something drawn; for others it says that
nothing drawn has changed. It stops a change when a count grows by more than 5 percent at one place (script time:
over all places), when a shader program is compiled after a place has settled, or when a new page error appears. What
it finds it measures a second time, and only what shows again counts.

A grown count passes with a reason in the pull request's text, one line for each count:

```
## Slower on purpose

- triangles: the piers have real roofs now, 60 fps on the Mac as before
```

The frame rate itself comes from a Mac: write the numbers before and after under `## Frame rate on the Mac`.

One command makes them, on a computer with a graphics chip and Google Chrome:

```
node scripts/qa/waterfront/frame-pair.mjs --main BUILT_MAIN --change BUILT_CHANGE --out NEW_FOLDER
```

Write each build's commit into it first (`node scripts/qa/waterfront/stamp-pages.mjs FOLDER COMMIT`): the table then names both.
A robot (`frame-rate`) plays six rides in both built games in turn: first both once with short rides that nobody counts (the
computer keeps the graphics programs that the first one had to make), then main, change, change, main. That takes about an hour.
Nothing else runs meanwhile, and nobody uses the computer. Rides that are not certain, or that main did not finish, are ridden
again by themselves, up to four rounds. The table for the pull request is in `NEW_FOLDER/frame-pair.md`. It compares frames a
second (in percent), the time that jerks take, stops, and errors of the page, for each ride and for all together:

- a loss is there in three rounds or more. Two equal builds were called a loss in 0 to 4 of 100 made-up pairs, the more the wilder the rides were;
- "no loss" says how much it can be at most;
- a new stop is never called a loss: the browser cleans its memory at another moment each time. The row says how long it was and where,
  and the ride is not certain. Ride that one again with `--rides NAME --rounds 4 --out ANOTHER_FOLDER`: there again is a loss;
- "not certain" and "not measured" are not "no loss": find out why, then ride again with `--rounds 4 --most 8`.


## Merging: the tests-passed status

Main's branch protection requires one status, `tests-passed`. Two things post it, and either
one unblocks a merge:

- GitHub: the `CI gate` job in `.github/workflows/ci.yml`, after every CI job passes.
- Broderick's Mac, when it is on (his rule, 2026-12-04): `.github/scripts/mac-checks.sh <PR number>`
  runs the same suites on a clean worktree of the PR's head commit and records a pass; then
  `.github/scripts/mac-checks.sh --post <PR number>` posts the status, and only if the PR's
  current head is the commit that passed. Never post `tests-passed` by hand or after a partial run.
