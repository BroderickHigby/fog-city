# Fog City waterfront

Start on The Embarcadero at the Ferry Building. Press **W**, **↑**, **Enter**, **Space** or **Start race** for the 4.8 km run past Pier 39 to Marina Boulevard. Hold **W** or **↑** through the countdown to accelerate. On a touchscreen, tap **Start race** once to accelerate automatically at Go. Steer with the left stick and pull the right stick down to brake. Finish in any place to earn $1,000, then brake at the green marker ahead to collect a passenger. Follow the floating arrows through the Marina Gate, past Crissy Field and along Marine Dr to Fort Point under the Golden Gate Bridge, and stop at the gold marker before the clock runs out. The opening drive has no stake. Choosing a wager from the in-game race list still risks $1,000. Bay FM starts on the first input unless you switched music off. **B** toggles music, **M** opens the city map and **0** mutes the game. The northbound course keeps times and ghosts locally, separate from the previous southbound records.

**Free drive** starts without a race. At the opening grid, drive as soon as the nearby road is ready while the rest of the scenery loads. Choose **Menu → Free race · Ferry Building** to start the opening race from free drive. Choose **Options** for neighborhoods, garage and other modes. On touchscreens use the left stick to steer and the right stick to accelerate or brake. **Ride along** books successive local passengers, and **Find a fare** books from the street you are driving on. Each trip follows connected surface streets to a different curb. The dispatch considers one-way directions, room to board, and recent destinations. It uses city geography for the minimap and checks distant sidewalks before sending the cab there. The Ferry Building, Marina, Presidio, Crissy Field and Oracle Park remain available as starting views. The [city fare planner](./city-dispatch.mjs) excludes the Taylor Street stair approaches recorded in the [Macondray Lane historic district survey](https://npgallery.nps.gov/GetAsset/9987094d-30e8-40b0-ac9e-4c8a1701d1b4).

## Play locally

From the checkout root, run `pnpm install` and `pnpm dev`. Open the **/waterfront/** path on the Vite server. To create the portable public game with redistributable music and game textures, use a new output directory.

```sh
pnpm build:waterfront ./dist-waterfront
python3 -m http.server 8080 --bind 127.0.0.1 --directory ./dist-waterfront
```

Open the [standalone waterfront](http://localhost:8080/). Its public assets are regular files, and the output can also be mounted at a nested URL. The [checked public asset inventory](./public-assets.txt) names the files that may be copied from the shared public directory. Add a file there when it becomes a shipped game dependency. For local photo-study archives, `node waterfront/build.mjs ./dist-waterfront-local` builds the optional local preview and links the checkout’s public directory.

| Control | Action |
| --- | --- |
| W / ↑ | Accelerate |
| S / ↓ | Brake while moving forward, then reverse |
| A, D / ←, → | Steer |
| Space / gamepad B or the right bumper | Apply the handbrake for a deliberate drift |
| Shift / gamepad A | Boost: one bottle a press |
| F / gamepad Y | Get out, also of a moving car, or in. In a race gamepad Y fires a rocket |
| J / touch Jump / gamepad A | Jump while grounded |
| Drag the view / right stick | Look around, then release to recenter. The stick looks where it is pushed, with and without a gun; **Menu → Settings → Right stick** (there with a controller) swaps the sides or the heights. |
| Hold Q / click the left stick | Look behind the cab |
| H / click the right stick | Sound the cab horn; on foot that click runs |
| C | Cycle through chase, bonnet and cabin views in the cab. On foot, switch between follow and first-person views. Both first-person views hide floating challenge markers. |
| V / 0 | Change the weather / toggle sound |
| R | Recover the cab on the nearest section of the route, facing the way it went |
| Y / a tap on it / gamepad X | Take the offer on the screen: a mission, a challenge, a delivery. Only one shows at a time |
| X / the × / gamepad X held down | End the mission, challenge or delivery that is on: no fee and no card, and for a minute nothing offers itself |
| M / L / a click on the small map | Open the city map: drag to move it, scroll or pinch to zoom, click anywhere or on an icon to set your goal, double-click to jump there |
| Escape | Open or close the drive menu |
| K | Ride the road bike, or back to the car (on the controller: Start → Trainer → Ride the bike). A smart trainer's watts drive either one: **Menu → Trainer** ([trainer/README.md](./trainer/README.md)) |

A quick steering-key press makes a small correction. Holding the key winds on lock, and releasing recenters the wheel. Touch steering starts at the thumb’s landing point and centers when released. Drag a little to change lanes or farther for a tight turn. The touch brake uses the service brakes. On a gamepad, steer with the left stick. The right trigger accelerates. The left trigger brakes, then reverses. The right bumper applies the handbrake. Controllers with dual rumble give a short pulse on curb strikes and landings. **Ride along** drives the same simulated cab using throttle, brake and steering. A driving input takes the wheel. Start a taxi fare from the menu and stop at the curb for the rider to board, then let them out at the destination. Restart and recovery are available in the menu.

**The map.** M, L or a click on the small map opens a full-screen map of the city drawn from the game's own streets, blocks, parks and shoreline, with district names, landmarks, an icon for each of the Playground's things to do and a legend that filters them. The white arrow is your car and turns with it. A click makes the nearest street, or a thing to do, your goal, and the [route finder](./playground/waypoint.mjs) lays the shortest way along the streets, one-way streets the right way. Purple arrows over the street, a band of purple chevrons on it and a purple line on the small map lead there, the box under the small map says the place and how far it is, and the way is found again after a missed turn. Your goal goes before all else: a booked pickup is called off at once, and with a rider in the car the goal leads and the ride's clock runs on. Right-click the map, or use Clear, to remove it.

The picked place has a card with its buttons, the same for every place: **Start now** (only where there is something to start: it takes you there and begins), **Jump there** and **Drive there**. None of them ever refuses. What holds you (a race, a ride, a pickup, a walk, the fly view) ends by itself with no card and no fee, a loading picture covers a jump until the streets there stand, and the car stands on the road and faces along it. The rules are in [playground/travel.mjs](./playground/travel.mjs), the change of place in [playground/hop.mjs](./playground/hop.mjs) and what ends in `letGo()` in [main.js](./main.js). The code is in [playground/map.js](./playground/map.js) and [playground/guide.js](./playground/guide.js).

**Missions.** Short things to do, one to three minutes each: lose four black cars as a **Getaway driver**, catch a **Runaway robotaxi**, keep a **Bomb on board** above 50 mph. A glowing ring in the street starts one: drive into it slowly, or drive through it and press the button of its offer. So do its sign on the city map, a call on Bay FM and "Next" on the last result; after the first race the Getaway driver begins by itself. Being far away never ends one, **X** (the × on a touch screen) ends it at once and costs nothing, and "Retry" begins with the part that was lost. How they work and how to add one: [missions/README.md](./missions/README.md).

**Ghost races.** Every race is recorded. Your best run on each course is kept on this device, and from your second race on a course a see-through car drives that run beside you while a pill under the race clock shows the gap in seconds. With the [leaderboard](../server/leaderboard/README.md) on, a new best sends its run to the board, and the Leaderboard panel in the start menu chooses whose ghost you race: the next driver ahead of you (the default), the course leader, your own best, or none. A ghost has no body: nothing hits it. The code is in [ghost](./ghost/index.js).

Add `?perf=1` for frame timings and read-only `window.__waterfront.info()` telemetry. Set the initial `weather` to `morning`, `clear`, `dusk`, `blue-hour`, `night` or `fog`. Switch between **Early morning** and **Night** using the time-of-day selector while a fare is underway. Use `quality=low` for the lighter sky and water. For repeatable starts, try `view=marina`, `view=ballpark`, `view=mission` or `view=hayes-valley`. All seven inland starting streets are listed in the [dispatch planner](./city-dispatch.mjs).

On High and Ultra the street blurs along its own movement from about 35 mph. Turn it off with **Speed blur** in the drive menu or `?speedBlur=0`; the system's reduced-motion setting also turns it off. Car paint reflects the street on every quality above Low (`?shine=0` compares without it). Hard hits leave scuffs in your cab's paint until it is recovered or restarted.

On every quality but Low, headlamps light the road at night, at dusk and in fog: the taxi's and those of the five nearest street cars (`night-lights/head-pools.mjs`, added in the road's own shader, with no extra light or draw). Tires raise dust off sand and grass (`car-finish/dust.mjs`), drawn with the tire smoke.

Also not on Low: every car near the camera shades the road under and around it (`car-finish/sky-shade.mjs`, one soft quad per car; the quad of the taxi and of the parked cars was there before, the one of moving cars is new and takes one draw for all). `?skyShade=0` turns it off.

Also not on Low: the paint, glass and wheels of the player's car mirror the real street around it (`car-finish/street-capture.js`). One side of a small cube picture is drawn every fifth frame (Medium: every ninth), and for a parked car one round every 3 seconds. It draws less often when frames take longer than 20 ms and stops when they take longer than 34 ms. `?carMirror=0` turns it off, `?carMirror=1` keeps the full pace. The car's recesses have soft shade, worked out once when the car is loaded (`car-finish/body-shade.js`; `?bodyShade=0` turns it off).

## Driving and art

**Streets cut into a hill.** The ground is a 10 m survey, so a steep hill beside a street can run over its lanes. `node waterfront/city-surfaces/road-folds.mjs` lists such streets, worst first. To repair one, add its id to `city-surfaces/road-bench-streets.mjs`, run `node waterfront/city-surfaces/bake-road-bench.mjs`, then `road-folds.mjs --write`. The test in `city-surfaces/road-bench.spec-node.mjs` fails when a street folds more than the list in `road-folds.json` allows.

The cab uses the shared fixed-step vehicle model for steering, wheel slip, weight transfer, grade, walls and vehicle collisions. Four additional unsprung wheel masses meet the waterfront’s 16 cm sidewalk faces. Braking transfers load to the front tires. Cornering loads the outside tires. Turf, sand and soft marsh change grip and rolling resistance under individual tires. If only one side runs onto a soft shoulder, the drag on that side pulls the nose toward it. Each spring supports the chassis and pushes against its wheel. The side of the car that climbs the curb rises first. Under hard braking the left and right wheels can deliver different impulses. With one side on grass, the wheel on pavement can pull the nose toward that side. A front wheel needs contact to turn the car. Rolling tires leave impressions on soft ground and displace surface water on wet pavement.

At the Ferry Building, stop and press **F** to get out. Walk under the clock tower through the middle arch and straight through the open doors to explore the market hall. Press **C** to see it at eye level. The hall is an imagined interior.

Open the map with **M**, pick a street and choose **Drive there**. Steer, accelerate or brake to take over. Clearing or replacing the waypoint also returns control.

The chase camera sits 2.06 m above the ground at rest. Speed changes its following distance and field of view. The [cab model](./assets/cab/README.md) includes a hinged curbside rear door. The [driver and rider](./occupants/README.md) follow chassis motion. The same rider walks up, vaults the closed rear door of the convertible or boards the sedan through its open door, settles in the rear seat and gets out at the destination.

Two [historic F-line streetcars](./streetcar/README.md) share the median block in front of the Ferry Building. Their local service uses the city's published alignment and stops. The cars reverse at modeled crossovers on this short section, which lets them stay within the street geometry verified for this build.

Two articulated N Judah trains share the [surface alignment](./metro/route.mjs) from the Embarcadero portal to 4th and King. They stop at Folsom, Brannan, and 2nd and King. The portal is the northern endpoint of the game's surface service. Open the Brannan lookout with `?sight=n-judah`. The real service continues underground and across the city. [SFMTA N Judah](https://www.sfmta.com/routes/n-judah)

The two stunt lots have parked trucks with driveable rear decks. Enter from the low end under power to launch. Use `?view=stunt-lot` for Old Mason Street or `?view=stunt-beach` for Crissy Field East Beach.

The countdown plays three rising chimes and a short flourish on Go. Bay FM opens with a random song, never the last visit’s, and rotates 20 vocal tracks during the race, manual driving and Ride Along. The music and the engine step back while the city guide speaks. `mix.mjs` holds every level; `node scripts/qa/waterfront/sound-mix.mjs --steady 30,70,120` measures them, and the music must stay louder than the engine at each speed. The in-game Menu includes the [music credits](./assets/radio/credits.html). The [art catalog](./public-art/loop-catalog.mjs) records each sculpture’s artist and mapped location.

Crossings, traffic control locations, street names, buildings, ground and trees come from the SF snapshot. Traffic-light timings, taxi fares, ambient traffic, weather and sound are simulated locally. Asphalt, glass and cab paint use [Poly Haven’s CC0 Venice Sunset HDR](https://polyhaven.com/a/venice_sunset). On wet roads, puddles reflect nearby buildings and lamps. The reflection reduces its resolution and draw distance when frames run long. High and low quality settings share the same street and vehicle physics.

The [Marina cycling path](./marina-trail/README.md) follows SFMTA’s alignment along Marina Boulevard and Mason Street. The [harbor](./harbor/README.md) follows dock traces from public aerial imagery. Use `?sight=gashouse-dock` for a close view of the pedestrian gangway and fuel dock beside Lower Fort Mason. The [coastal ground source notes](./landscape/SOURCES.md) describe the grass, sand and canopy data. The [Presidio source notes](./presidio/README.md) document Mason Street. Other existing data and asset sources are listed in the [project source notes](../docs/data-sources.md).

## Usage analytics

The hosted game can count unique visitors, sessions and a few game events in [PostHog](https://posthog.com/docs/libraries/js). The PostHog project API key (`phc_…`, public by design) is in the `fog-city-analytics` meta tag in [index.html](./index.html). Requests go through the [analytics relay](../server/analytics-relay/README.md), a Cloudflare Worker that forwards them to PostHog, so ad blockers that block posthog.com still let the counts through. [analytics.mjs](./analytics.mjs) loads the client as a separate chunk only after the start menu is usable and the browser is idle, so it does not delay the city load. Nothing is sent from this machine, automated browsers, visitors with Do Not Track or Global Privacy Control, or `?analytics=off`. The id is anonymous and kept in localStorage (no cookies). Autocapture, session recording, surveys and feature flags are off.

| Event | Properties |
| --- | --- |
| `$pageview`, `$pageleave` | Sent by PostHog; every event also carries `platform` (`web-desktop`, `web-touch`, `mac-app`, `ios-app`), `quality` (`high`, `low`) and the release `revision` |
| `game_start` | `mode` (`drive`, `ride_along`, `flight`), `area`, `picked` (chosen in the menu or the URL) |
| `time_played` | `seconds` in sight since the first `game_start` of the visit: each minute, and when the page is hidden or left. The largest one of a session is its time played ([play-clock.mjs](./play-clock.mjs)) |
| `fare_complete` | `mode`, `cents`, `metres` |
| `race_start` | `course`, `rematch` |
| `race_finish` | `course`, `rematch`, `won`, `how`, `position`, `field`, `seconds` |
| `race_frames` | Sent once at the line beside `race_finish`, from the green light on ([race/frame-summary.mjs](./race/frame-summary.mjs)): `avg_fps`, `worst_fps` (the slowest 1% of frames), both by the clock and not by the game's step, `graphics` (`low`, `medium`, `high`, `cinema`), `rivals_in_view_avg`, `rivals_in_view_most` (rivals inside the camera's picture within 420 m). Gaps over five seconds (a computer that slept) are left out; a race under 60 frames, or a race left before the line, sends nothing |

## How the game starts

The menu paints first. Then the whole game loads behind it, and the photo of the start stands there until the city is complete ([curtain.mjs](./menu-starts/curtain.mjs)). **Start race** before that brings the same photo with its bar to the front, and the race begins by itself. So the menu must answer while the city is built behind it. For a new part of the game:

- **Long work goes in steps.** A part that takes more than 8 ms is a generator, `export function* thingSteps(...)` ([steps.mjs](./air-perf/steps.mjs)), and `main.js` runs it with `await pieces(thingSteps(...))`. After a `yield`, take a new shape builder: the lists of the old one are gone.
- **A place far from the ten starts comes after the photo.** Give it a site in `LATE_SITES` and hand it to `startQueue.later(...)` ([start-queue.js](./air-perf/start-queue.js)).
- **A picture that only a shader names** (its own uniform, no `map`) is missed by nobody while it is on its way: no draw asks for it. Tell the loader where it is seen, and let the photo wait for it, as the ground of Golden Gate Park does ([dressed.mjs](./ggp-ground/dressed.mjs)). A phone opens it 256 pixels long, or 512 when it says that it has colors: a map of thin lines says in `userData.mostPx` how long it has to stay. Or give it a small copy ([scripts/assets/small-pictures.mjs](../scripts/assets/small-pictures.mjs)), as the grass and the sand have: that is there from the first frame on.
- **Before the press the game is silent.** It plays no sound, answers no key and asks no server. (What goes out all the same: the count of visitors with the first picture, a start that failed, faults of the parts that are built, five at most, and, where the browser knows Bluetooth, one question of the button "Connect your Strava": which app it signs in with. A browser lets a press open a window only when that is known by then.) `whenAsked`, `whenThrough` and `whenStands` ([asked.mjs](./menu-starts/asked.mjs)) say when a part may begin.
- **A record may be read long before the press.** Somebody can have the game open twice and play in the other tab meanwhile. A page that still waits on its menu then loads again when the player comes back to it ([other-tab.mjs](./menu-starts/other-tab.mjs)). For the same reason a part of the game that writes its record when the page is left does so only when something has changed in this page.
- **The press is answered first.** What goes at full speed after the press (building, pictures and graphics programs for the graphics chip) asks `isAnswered`, not `isAsked`: then the photo with its bar is on the screen.
- **A model of the street or of a tree says where it stands.** Before a part asks for a file of `models/street/` or `models/vegetation/` it tells its places, `usedAt([files], [[x, z], ...])` ([used-at.mjs](./load-time/used-at.mjs)). Else the file counts as one of the near street everywhere, and the photo waits for it a mile away. A part that draws the same file round the camera tells 0 metres for it.
- **What the photo waits for must come while it stands.** Below 40 megabits a second only the files near the start go until the photo has gone (`lets` in [near-first.mjs](./load-time/near-first.mjs)). A photo that waits for anything else there stands until its time limit, for nothing.
- **The menu does not move.** What a part adds to the menu stays hidden until the press. Its styles for `#intro` leave the first page (`.choosing`) alone.
- **Many new shaders?** Record the lists of graphics programs again with `node scripts/qa/waterfront/program-list.mjs <built site>`, then compare the joined ones with `node scripts/qa/waterfront/joined-programs.mjs`. An old list makes the start slower, not wrong. (The joined programs are in the lists, but no player gets them yet: `ON_APPLE` in [early-programs.mjs](./load-time/early-programs.mjs) waits for a pair of first visits on a Mac, with and without `?joinedPrograms=1`.)

Check it on a built site with `scripts/qa/waterfront/first-page.mjs` (the menu), `scripts/qa/waterfront/reveal.mjs` (nothing unfinished shows) and `scripts/qa/waterfront/first-look.mjs` (nothing near is without its pictures, also on a phone).

## Check the drive

```sh
node --test 'waterfront/**/*.spec-node.mjs' scripts/qa/road-audit.spec-node.mjs
node waterfront/assets/cab/check-cab.mjs
pnpm verify
```

The focused drive includes traffic, signals, a passenger pickup, a drop-off and arrival. Separate cases exercise a diagonal curb strike, a fast landing, momentum transfer into a cone and braking through a turn. The browser remains the check for camera framing, sound and road visibility. Investigate road and building candidates with `node scripts/qa/road-audit.mjs 450`.
