# Playthroughs

Bots that play the waterfront game from the start menu on, as players do, and write down what they hit:
a car that stands with the gas down, a reset with R, a fare that ends without pay, a race that cannot be
finished, a step of the game that never comes.

```sh
pnpm dev                                   # the game on http://127.0.0.1:5173/waterfront/
node scripts/qa/waterfront/playthrough/run.mjs --url http://127.0.0.1:5173/waterfront/ --scenario golden-path --seed 1
node scripts/qa/waterfront/playthrough/run.mjs --dist ./dist-waterfront --seeds 4 --out /tmp/playthrough   # a built game, every scenario, 4 seeds
node scripts/qa/waterfront/playthrough/run.mjs --list
```

The report is `REPORT.md` in the output directory (with `report.json`, one file for each run in `runs/`
with its trace of the car's position, and the pictures in `pictures/`). The exit code is 1 when a step of
a scenario failed, 2 when the runner itself failed. `plan.json` names the runs a machine owes, before it
plays: `--merge` counts a run of a plan that did not come back, and a machine of the workflow that sent no
plan, as a failed run, so a machine that stopped early does not make a shorter list that passed.
`--merge` loads no scenario: the scenarios import the game's code, and the workflow's Report job installs no
packages.

The [Waterfront playthrough](../../../../.github/workflows/waterfront-playthrough.yml) workflow plays every
scenario on GitHub's runners each night, on 22 machines (6 at once), and puts the report in the run's summary. It
plays one seed for each scenario: seed 1 or seed 2 by the date, so two nights play both. A run by hand takes the
seeds and the scenarios as inputs.

A pull request that changes this folder plays 24 runs with seed 1 on 3 machines, because the whole list is
17 hours of machine time and every other check waits behind it. [pull-request.mjs](pull-request.mjs) picks them:
some of each scenario file the pull request changes, and one of each kind of play (`EACH_KIND`). For more, start a
run by hand on the branch.

**Before you merge a game change**, play the first visit and two fare shifts on your own machine. With a GPU
the game can play at the runner's top speed (4 times real time), so this takes 10 to 15 minutes:

```sh
node scripts/qa/waterfront/playthrough/run.mjs --url http://127.0.0.1:5173/waterfront/ --gpu \
  --scenario golden-path,fares-marina,fares-north-beach,ride-ferry,shift-last-fare --seed 1 --out /tmp/pt-$(date +%s)
```

## How a bot plays

The bot is a player with a gamepad. The game does not know it is there.

- **Gamepad.** `navigator.getGamepads()` gives the bot's pad. The game polls it on every simulation step, as
  it polls a real controller, and the pad goes through the game's own input code (dead zones, the signed
  trigger pedal, the race tune's drift and boost buttons). Keys that act once (R, T, L, Escape) are real
  key events. Menu buttons are clicked.
- **Driver** ([bot-core.mjs](bot-core.mjs)). It follows the arrows: the race course, or the route of the
  booked fare. It plans its speed from the bends ahead, goes to the side of a parked car that stands in
  its lane, waits behind a queue at a light for as long as its patience lasts, follows or passes a slower
  car (in a race every driver passes), and lets a car that crosses go first. Three skills (`novice`,
  `average`, `expert`) set its top speed, its side grip in a bend, its reaction time and its patience. The
  seed changes each skill by a few percent, so two bots never drive the same line. In a race the average and the
  expert driver fire a rocket at a rival 24 to 60 m ahead, with the button, the key or the phone's button that a
  player has. The opening race has no rockets.
- **Stuck.** When the gas is down and the car stands for 1.5 s, that is a `stuck` finding. The bot backs
  off and tries again. After three tries in 30 s it presses R (`reset-pressed`). A third R in 90 s is a
  `softlock`.
- **Watch** ([page.js](page.js)). Every look at the game is a sample. A jump across the map, water, a
  roll, 6 s in the air, a fare that ends without pay, a fare that pays $0, the shift's card coming up over
  a fare (`card-over-fare`), 75 s at one traffic control, 60 s behind traffic that does not move, a rocket
  button held for a second that fired nothing (`rocket-lost`) and a race that counts while the loading photo
  still stands in front of the game (`race-behind-photo`: this one fails the run) are findings, each with the
  place, the step of the scenario and (for the worst ones) a picture.
  The watch also keeps the last shift total that came as a short note (`s.view().sticky.total`).
- **Covered words** ([screen.page.js](screen.page.js)). Once a second of game time the page says which
  words another panel lies on, so that a player cannot read them. The report lists each pair of panels
  with its seconds, the share of the words and a picture (four a run, of pairs that stay for 3 s), and the
  log has a `COVERED` line for the worst five of a run. A window that the player opened and a results card
  are left out. They are no findings: only the ten-minute loop fails on them, for the reward of the race and
  the lines of the tutorial. The page looks only in a window of a phone's size or larger. The pad and keyboard
  scenarios play in 480 by 300 pixels to save memory, where panels crowd as they do for no player:
  `PT_WINDOW=1280x720` in the runner's environment gives them a player's window.

## How it runs fast enough

Under the software renderer (SwiftShader: the cloud containers and GitHub's runners) a drawn frame takes
about one second. Two things make a run take about its game time:

- **No drawing.** The WebGL draw calls do nothing unless a picture is taken. The game's frame still runs
  in full (streaming, HUD, the modules with their own frame loops). A frame then costs about 0.1 s.
  `--film 15` takes a picture every 15 seconds of game time, to look at a whole run by eye.
- **One clock.** `performance.now`, `Date`, timers and `requestAnimationFrame` run on one virtual clock.
  Each frame takes `--slice` seconds of game time (0.1 by default: the game at 10 frames a second), and
  the game's `?perf` film clock steps the simulation by exactly that. Every timer in the game agrees with
  the simulation, however long a frame takes to make. Game time never runs faster than `--max-speed`
  times real time (4), so a load that takes two real seconds is at most eight game seconds.

One game needs 6 to 9 GB of memory under the software renderer, so a 16 GB machine runs one browser at a
time (`--workers 1`). On a machine with a GPU use `--gpu --draw` to play with every frame drawn.

The browser is Playwright's Chromium. `PLAYTHROUGH_CHANNEL=chrome` plays in the Google Chrome of the machine, the
browser most players have: the runs on GitHub do that, and the report names the browser and its version.
`PLAYTHROUGH_CHROMIUM=FILE` names another browser file.

**Safari.** `PLAYTHROUGH_BROWSER=safari` plays in the real Safari of a Mac, `PLAYTHROUGH_BROWSER=webkitgtk` in Safari's
engine (WebKit) on Linux. [webdriver.mjs](webdriver.mjs) says how, what to install, and what is different. The same
scenarios play there, but not those with touches and `long-mix`. One game needs up to 10 GB in WebKitGTK, so nothing else
plays beside it: WebKit itself ends a page at 8 GB, and [webkit-window.py](webkit-window.py), the window of these runs, lets
it grow further. That window keeps its data until the run ends, as a normal one does (a private one has no photo album after
a reload), and it can really be hidden, which `background-tab` uses. The night plays the 22 scenarios of
[safari.mjs](safari.mjs) there on four of GitHub's machines (every race, the ten-minute loop, the menus, the sound, the
garage and the album), and a pull request that changes the bots plays three.

```sh
PLAYTHROUGH_BROWSER=webkitgtk LIBGL_ALWAYS_SOFTWARE=1 xvfb-run -a -s "-screen 0 1600x1200x24" \
  node scripts/qa/waterfront/playthrough/run.mjs --dist ./dist-waterfront --scenario keys-golden-path --seed 1 --out /tmp/pt-webkit
```

## The keep list

The owner likes some things as they are: the drift, the turning, the fog, the kites, the robots (issue 529, seventeen lines).
[keep-list.mjs](keep-list.mjs) says which robot measures each line and what may change from one copy of the game to the
next, and [keep.mjs](keep.mjs) compares two copies:

```sh
node scripts/qa/waterfront/playthrough/keep.mjs list                          # the lines, their robots, who repairs them
S=$(node scripts/qa/waterfront/playthrough/keep.mjs robots)                    # or: robots quick, robots looks
PT_WINDOW=1280x720 node scripts/qa/waterfront/playthrough/run.mjs --dist BEFORE --scenario "$S" --seed 1 --out /tmp/before
PT_WINDOW=1280x720 node scripts/qa/waterfront/playthrough/run.mjs --dist AFTER --scenario "$S" --seed 1 --out /tmp/after
node scripts/qa/waterfront/playthrough/keep.mjs compare /tmp/before /tmp/after --out /tmp/keep
```

It prints each number of the two copies, names the lines that got worse with the thread that repairs them, and ends with
exit code 1 if there is one. For the lines that are judged by eye it writes a picture each, the same places side by side,
the copy before on the left: look at them, a number cannot say whether a fog is good. "255 changed" is how far two
pictures are apart, only to point at the ones to look at first. Line 17 (Dax wins about 7 of 10) has no robot: a unit
test runs forty races. The robots that take pictures boot with `quality: 'high'`, the look of a fast computer: a machine
without a graphics card gets Low by itself, which has no kites, no shadows and fewer people.

## What a run is not

- It is not a frame rate test (see `frame-test.mjs` for that) and not a picture test.
- The page has `?perf=1` for the test hooks, with `?readyHold=1` to keep the wait for the city that
  players have. `quality=low` and `mute=1` are set. `raceCars=8` races eight cars, as the place and prize
  checks were first made: without it the game sizes the field by its frames (24 cars, 20 on a phone, 10 on a
  slow machine, PR 334) and the bot's sliced clock reads as a slow machine. A scenario sets `raceCars` for
  another field (the Presidio run races the field a player has: 24 by pad and keys, 20 by touch).
  `PT_RACE_CARS=24` in the runner's environment gives every scenario that field.
- A bot never writes to a hosted service: no bot time on the leaderboard, no bot in a multiplayer room, no
  bot in the analytics. The browser reaches the game's own host and this machine only (`hostGuard` in
  [session.mjs](session.mjs)), and the page has `mp=0` and `analytics=off`. The run's file lists the other
  hosts the game asked for (`blockedHosts`).
- The bot reads the game's state (`__waterfront.info()`), not the screen: it does not find a button that
  is on the page but hidden behind another element, and it does not see a wall that is drawn but has no
  collider. It finds what stops the car, the money and the steps of the game.
- A `stuck` finding at a place in one run can be the bot's own driving. The same place in many runs with
  other seeds and skills is the game.

## Scenarios

A scenario is a module in [scenarios/](scenarios/) that exports `scenario` (or a list, `scenarios`):

```js
export const scenario = {
  id: 'golden-path', title: 'First visit: ...', minutes: 45,   // the real time one run may take
  async run(s) {                                                 // s: a Session (session.mjs)
    await s.step('Open the game', async () => { await s.boot({ opening: '1' }); });
    await s.step('Press "Start race"', async () => { await s.click(START_RACE); ... });
    await s.step('Race', () => s.drive('the finish line', { kind: 'race' }, (v) => v.race.phase !== 'racing', { sim: 900, progress: (v) => v.race.s }));
  },
};
```

- `s.step(name, fn)`: one named step. A step that throws is a failed step with a picture; the scenario
  decides whether to go on.
- `s.boot(query)`: a new browser profile (a first visit) on the game with these URL parameters.
- `s.visit(query, { scripts })`: the plain address as a player opens it, without the robot in the page. The scenario looks at the page
  itself (`s.call`, `s.picture`, `s.click`); `s.view()` and all that waits by it need `s.boot`.
- `s.view()`: the game now (`page.js` `pt.view`): mode, car, route, fare, earnings, race, shift, memory.
- `s.goal(goal)`: what the bot does: `{ kind: 'idle' | 'brake' | 'race' | 'route' | 'points' | 'walk' }`.
  `route` follows the game's current route (`{ stop }` pulls up there); `race` follows the course.
- `s.drive(what, goal, done, { sim, progress, stall })`: set the goal and wait for `done(view)`; fails when
  `progress(view)` has not grown for `stall` game seconds.
- `s.until(what, done, { sim, wall })`: wait in game time (and at most `wall` real seconds).
- `s.click(selector)`, `s.key('r')`, `s.tap(button)`: a menu button, a key, a pad button.
- `s.step(name, fn, { task: '#502' })`, or `task: '#416'` in the scenario: the GitHub issue whose pass or fail test this step
  plays ([tasks.mjs](tasks.mjs)). A failed step prints the issue and the thread that repairs it, in the log and in the report.

A scenario can bring its own browser and page parts, so a new kind of play needs no change to `page.js`:

- `viewport: { width, height }` and `context: { hasTouch: true, isMobile: true, userAgent }` (Playwright's
  context options) for a phone or a tablet.
- `page: new URL('./touch.page.js', import.meta.url)` (a file, or a list): run in the page after the bot,
  with `pt` (`window.__pt`) in reach. It adds `pt.goals.<kind> = (info, game, bot) => input` for a goal of
  its own (`{ throttle, brake, steer }` as the driver's, `{ pad: { axes, buttons } }` for the pad as it is,
  `{ pad: null }` when it plays by keys or touches of its own) and `pt.views.<name> = (info, game) => ...`
  for `view.extra.<name>`.

Now there are:

| Scenario | What it plays |
|---|---|
| `golden-path` | A first visit: Start race, the opening race to Marina Boulevard, the $1,000, the Marina Boulevard pickup, the drive through the Presidio to Fort Point, the fare on the meter, the next fare. |
| `presidio-run`, `keys-presidio-run`, `touch-presidio-run-<phone-landscape \| phone-portrait \| android-landscape>` | The owner's ten-minute loop (waterfront/sticky/presidio-run.mjs) with one input each, the Xbox-style pad, the keyboard, an iPhone or an Android phone by touch: Start race, the opening race, the Marina Boulevard pickup, the drive to Fort Point, the results card (loop time, stars, best loop) and "Race again" back to the grid, the menu and the card worked with that input only. When damage takes the whole fare and the rider gets out on the way: the notice, no card, no best time, then the race again as the notice says and a second loop, which must reach Fort Point. A picture at each stop (the pad and the keyboard in a window of a Mac's size), each box of the screen that lay over the road while the player drove, words that another panel covered, and what held the player up in each slow second of the race ([road.page.js](scenarios/road.page.js)). Fails when a panel lies on the reward of the race or on a line of the tutorial, and when a rocket control or word shows: the loop teaches driving, so the races' rockets stay out of it. |
| `touch-presidio-run-phone-landscape-twice` | The loop on an iPhone, and after "Race again" the whole loop a second time. Fails when the second results card does not come, or when its best loop is not the quicker of the two. |
| `presidio-run-crash`, `keys-presidio-run-crash`, `touch-presidio-run-phone-landscape-crash` | The same loop until the rider is in the cab; then the taxi hits parked cars until damage has taken the whole fare. Fails when the loop then shows a results card or saves a best time, when the notice "Your rider got out" is missing or gone within 3 seconds, or when the input the notice names (View, T, a tap on Race) does not bring back the loop's race. |
| `race-<course>`, `touch-race-<course>` | One race on each of the twelve courses, with the pad, and by touch on an Android phone (`touch-race-*` with 20 cars, a phone's field): the race button of the start menu, the course in the list, the race to the line, the result card and back to the city. |
| `touch-golden-path-<device>`, `touch-layout-<device>` | The first visit by touch, and the thumb rules on every screen of the game (each control 44 px, none on another, none off the screen). The devices are iPhones, iPads and Android phones, on their side and upright (`DEVICES` in `touch-core.mjs`; `--list` names them). A device is its screen, its touches and its browser's name, played in Chrome: not the phone's own graphics or memory. |
| `fares-<start>` | Drive from one of the 17 starts of the menu: fares one after the other until the shift ends (5 fares or 5 minutes), "Drive free" on its card, and a free drive after it. On the move, with a fare ahead or in Ride along the shift ends with a short note instead of the card, and that is right too. Fails when the total is not the money the meter got in the shift. |
| `shift-last-fare` | A fare shift from Marina Green in which the taxi is still on its way to a booked rider when the 5 minutes end (the bot stands 30 m short of the pickup until then). Fails when the shift ends (its card or its note) before that pickup, and when its total does not count every paid fare. |
| `ride-<start>` | "More", then "Ride along" from the same 17 starts: the game's own driver takes fares for ten game minutes with the pad at rest. Fails when the taxi stands for two minutes with nothing to wait for, when no fare is paid, or when the ride ends by itself. Counts the game's rescues of its own driver. Then the player takes the wheel. |
| `keys-bindings`, `pad-bindings` | Every key, and every button of a controller, that the game's help screen names, pressed once, with proof that it does what its row says. `pad-bindings` takes the button from the words of the row and touches no key; a row on the help screen that it does not know fails in `pad-bindings.spec-node.mjs` already. |
| `pad-car` | The controller's buttons where a wrong one would hurt: five presses of A are five boosts and no honk, in the street and in a race; B on a straight road goes straight on, stops the car when it is held, and never opens the door; Y is the door at a stop and at 30 mph, and in a race the rocket; a click of the right stick is the horn and nothing else; the gun is on the D-pad, and with the gas held at the door it does not fire by itself; the card of an activity takes A only from a car at rest, so a boost starts nothing; in the city map's list "Where to?" the D-pad moves in the list and does not put the car back; and on the card at the end of a shift up on the D-pad moves the mark and puts no car back. |
| `whole-game` | The first evening in one page with a controller: the start menu, the first race, five rides, a race from the list, a fight with the robots from the driver's seat and on foot, the gun away, and one more ride. It finds what shows only when one part follows the other. Play it on every copy in which several pull requests are joined, before that copy goes in. The seed names the district of the first race. |
| `touch-bindings` | The same for the buttons on a phone: the horn, the race button and its list, Boost, Rocket and Drift in a race, the Menu, Get out, Run, Jump, and the fare button. |
| `background-tab` | Five minutes behind another tab, on the start menu, in a race and with a rider booked. Nothing may happen in that time, and the game goes on. A page of Playwright's Chrome cannot be hidden, so `pt.background` in `page.js` plays it: hidden, no frame, slow timers. In Safari's engine the window is really hidden, for five real minutes in the race and one at the two other places. |
| `car-numbers` | The player's car on 2.2 km of straight road (the Great Highway): 0 to 60 mph, the top speed on gas and with boost, 100 mph to a stop, and steering under the brakes, each against the number that the owner asked for. |
| `car-turns` | The player's car in a turn on a wide, level street (South Van Ness Avenue): the same full turn at 30, 40, 60 and 80 mph before a race, in it, after it and after a crash (less than 2 percent apart), no drift under 25 mph, in a drift the rear slides three times as far as the front, and out of it within a second. |
| `frame-rate` | On request only, for `../frame-pair.mjs` on a real computer: frames a second on six rides with the real clock and every picture drawn. The Embarcadero right after the start, while the rest of the city arrives; Bay Street, Marina Boulevard and Irving Street by car; a run along Jefferson Street and back on foot; and, on a new page, a race with 24 cars. It writes each frame's time, how far the ride went, and for each stop of about 0.1 s or more where it was and what ran in it. A start that fails ends the play: no ride is measured in half a city. |
| `boost-bottles` | Bottles picked up in a race until the display shows eight, eight boosts from them that each add 15 mph or more to the top speed on gas and burn for two seconds, and no speed and no flame from an empty meter (a boost that a crash cut short is done again with one more bottle, three times at most); then the same for the bottles that the car has outside a race. |
| `bumped-cars` | Cars of the street that the player bumps, beside the light of Marina Boulevard at Buchanan Street: four that wait as the first of their line (at 17 mph, `PT_BUMP_MPH`; for each one it looks up to 120 s of the game for a car with somebody on foot right before it), then four that drive along (15 mph faster than they are). Fails when the car that was hit runs into somebody on foot, and when any car near there stands at one place for more than 150 seconds: longer than two rounds of the light, so a queue that does not go away. `PT_BUMPS` sets how many. It plays on a site too: `--url https://fogcity.fun/`. |
| `highway-out-of-the-car` | The driver jumps out of a car at 40 mph in every tunnel of the highway, on its long bridges and in a street. There the city has two heights at one place, and a rule that asks for "the ground" gets the hill over the tunnel. Fails when the driver ends more than two feet over or under the road, or was in the air above it on the way. Then the empty car hits the wall of a bridge at 45 degrees, on three bridges in turn and faster each time, until it has turned over once: it must stand on its wheels on the bridge again within twelve seconds. `PT_HIGHWAY_MPH=20,40,60` plays more speeds. |
| `ride-pay` | Two rides to their end, one drawn frame at a time. Fails when a text of money (a new rank, a gig, a big tip, the ride's own fare) lies under the pay of the ride or its stars, and when the cash at the top never hops. |
| `dax-chase`, `dax-chase-keys` | Dax's chase after a race that was left without paying, as the one who runs (controller) and as the one who hunts (keys). Fails when the box of the chase lies on the row of controls or on any other words at the bottom of the screen, and when its button cannot be pressed. |
| `rocket-name` | The start of a race with a controller. The tip about the rockets, the row of controls and the rocket box must name the same button, and that button must fire a rocket. |
| `trainer-ride` | A rider on a smart trainer (the game's own simulated one, `?trainer=sim`) with nobody at the wheel, in a window of 1280 x 720: the legs start the drive and drive the car, a race steers itself to the finish, the next race begins by itself while the legs go on, still legs stop the car, and key K brings the bike. Fails when the car gains no ground in a race for 45 seconds, and when a thing on the screen (the result of the race, its button, the word for a move that paid, the speed) lies under the ride card for two seconds or more. |
| `bike-fall`, `bike-fall-race` | A rider on the bike of a smart trainer crashes into a wall at 50 and 60 mph in a free drive, and (a play of its own) in a race, and nobody touches a key. Fails when the rider does not sit on the bike again within six seconds, when the bike becomes a car while the rider lies in the street, and when wheels, doors or panels of a car come off it. In the free drive the rider first gets off with the door's key and must stay on foot, and the same wall is met once in the car: there the driver must be back at the wheel of the car. |
| `touch-gnome-count-sideways`, `touch-gnome-count-upright` | Three groups of garden gnomes on a phone while a mission calls. Fails when the count of gnomes hit lies on the call, the money, the map or a button. |
| `touch-menu-more` | A phone held upright and then sideways: the Menu, its "More", and the Menu once more. Fails when a button is lower than 44 px, when the rows that More opens stand below the edge, and when the Menu comes back with More open but out of sight. |
| `touch-district-name` | A phone held upright and then sideways is taken to three new districts. Fails when a district's name lies on the small map or on the time to the drop-off, or reaches over the edge of the screen. |
| `surprises-35`, `surprises-60`, `surprises-fares` | The surprises in the street (`waterfront/street-events/`): ten minutes of free driving from sight to sight at 35 and at 60 mph, and three riders with a walk at the end. The robot notes when each thing begins and ends that a player would react to: a surprise, a silly thing beside the road, a mission that calls. Fails when nothing new came for more than 60 seconds, when half of the waits are 40 seconds or longer, when a surprise writes more than five words or comes with a rider aboard, in a race, in a mission or on foot, and at once when the game has no surprises at all. |
| `signals` | The traffic lights on mast arms at five large junctions, seen from the curb 45 m before them. Fails when no light hangs over the lanes, when a light does not go from green through yellow to red with one lamp on at a time (the colors are read from the drawing), when a car drives into the junction more than six seconds after its light turned red, and when no car came on green; also when a red light there lasts longer than 24 seconds. |
| `guns-keys`, `guns-pad` | The guns, and the people who turn into robots, at the Ferry Building: by keys and mouse, and by controller. The screen offers a gun; each gun comes with its key, and the ray gun shoots each of its ways; the people nearby change and come, and the screen counts the robots and the wave; the whole first wave is beaten from the driver's seat, the gun goes away in the pause after it, and everyone is a person again; three robots are beaten on foot with the ray gun, with the sight moved by the mouse or the right stick; then the player only stands there until the robots win: each fall, the card with the count and the best, no money lost, and the drive goes on. |
| `guns-waves` | Robot night on foot, five waves one after the other with the ray gun, and another gun while that one is empty, measured picture by picture: the gun is in the player's hands a second after he gets out, and a short hint names its key; each wave has more robots than the one before it, and the screen counts every one; the pause between two waves; how long the robots stand and stare before they run, and that nobody hits him before that; how near to him a robot puts itself together; how long a wave is announced; three battery packs within 300 feet, and one that fills the gun. Then he only stands there, and each fall is measured. He moves only to run to a blue pack when his shots run low, so from the second wave on he gets help when he needs it (well again, the robots 30 metres back); the record says how often, and how far he ran for each pack. |
| `openings-first-look`, `opening-from-<start>` | The first race of a visit from every start that the page may draw (`waterfront/sticky/opening-starts.mjs`; a page that a test tool drives opens at the Ferry Building, so no other robot sees them; a game without that list has no such plays). `openings-first-look`: each start for its first twelve seconds: the menu names the place, the car stands on its wheels, the race starts and the car drives away. `opening-from-<start>`: the whole race to the line, the $1,000 and the drive after it, with the share of the first minute over 40 mph and the longest time held under 25 mph. `PT_QUALITY=high` takes their pictures as a good computer shows them (that page plays alone). |
| `first-visit` | The first page as a player gets it: the plain address, with no robot in the page and without `?perf=1`, which skips all of it. Enter on Start race at the game's first picture, which the photo behind the menu still hides: the loading photo stands until the city is complete, on a slow machine too (there the game's own clock would let it go after 40 to 90 s, over an unfinished city), and only then the race counts. Then the same in a browser that makes its graphics programs beside the game, as Chrome does on a real computer: none may be read or drawn before it was sent to the browser, and when the race counts, the towers, the trees and the walls look as in the first visit, whose browser makes each program at once. Both are at High. A third player, at Low, looks at the menu until the city is complete (at most five minutes): then no photo may come. |
| `flow-first-visit` | What the screen tells a new player in the first ten minutes: the play of `keys-golden-path`, and every text that comes and goes with its time (`words.page.js`), the most words at one time, and the texts that go before they can be read. |
| `story-chapters`, `keys-story-chapters` | The story from its first chapter to its end, by controller and by keyboard, with only the one button that is offered each time: the first chapter is left twice, the second lost twice, Robot night is walked through, the others end as won, then the last race against Dax is driven to its end, at his full pace and with the rocket that the game names at Go (one that strikes him takes him out of the race), and the end card gives his car. `PT_CHAPTER=last-race` begins at that chapter, with all before it counted as won. |
| `story-voices` | Ten minutes of free driving with every spoken line of the story and its time: at least nine lines, never two at once, none twice, quiet between them. |
| `right-stick` | The right stick of a controller, one direction at a time: behind the car, from the hood and from the driver's seat, on foot from behind and from the player's own eyes, with a gun up, and after the controller was unplugged. Right looks right and down looks down in all of them. Then each choice of the menu's setting "Right stick", changed with the controller. |
| `online-two` | Online play, with the game's own room server on this machine: another player's car goes round without a jump of 3 feet over a line as uneven as one at home; two real pages of the game meet, and each sees the other's car within 5 seconds with the name above it; standing side by side they are put into one race with no press, and each leaves it by the pause menu; the first player's line goes quiet and then breaks, the game drives on, and the two meet again. |
| `online-race` | Another driver of the room stops beside the car, and the game puts the two into a race by itself. Fails when the screen does not know that race: a button for a rider, a challenge or "Get out" is offered, the door lets the player out, the pause menu has no "Leave race" or it does not leave, or the key E, held, does not leave the next one. |
| `wall-crash` | The player's car into a wall at 45, 60, 80 and 100 mph, one drawn picture after the other: it stays in the picture from the hit until it stands whole on the road again, within 6.5 seconds. Then Y at 33 and 60 mph: the driver falls out of the moving car and gets up. Pictures of every crash and every fall, for a person to look at. |
| `food-carts` | A crab counter of Jefferson Street (700 lb) hit at 15 and 40 mph, with the player's own car and with a car taken from the street: it must move at least 3 and 10 feet. |
| `sound` | The only scenario with the sound on: silence before the first click, then the song without a hole, the next track, the car's own sound, and the Menu's sound button. It listens to what goes to the loudspeaker. |
| `keep-looks`, `keep-cars`, `keep-drive`, `keep-smoke`, `keep-guns` | The keep list (its own section above): pictures from fixed places (fog, the grass of Crissy Field, City Hall in December, the smile sculpture, the Cliff House, three cars from ten feet); ten kinds of car taken at the first press, a street car pushed aside at 30 mph, a scrape along a wall whose scratches stay; a two-minute drive past people and kites, and three streets at night; the smoke of a drift; the ray gun, the robots close up, and the one robot that burns and bursts. `PT_LOOKS=smile,cliff-house` takes only these places. |

The bot's pure parts have a spec: `node --test scripts/qa/waterfront/playthrough/bot-core.spec-node.mjs`
(part of `pnpm test:waterfront`).
