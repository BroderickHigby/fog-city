# Fog City for Apple Vision Pro

A native visionOS drive: you sit in the open-top taxi at the Ferry Building and drive the web
game's whole opening course in a full immersive space: 4.9 km up The Embarcadero, round the bend
at Pier 39 into Beach St, through Fisherman's Wharf by Mason St, over the hill on Bay St, down
Laguna St and onto Marina Boulevard. You can look anywhere (behind the cab too) while the road
and the city stay level and still. Looking never steers. It opens, as the web game does, on the
grid of the opening race: three chimes and Go, the game's rivals in their own cars, NOS bottles,
drifts, arrows at every turn, a gate at the line and $1,000 for finishing. As in today's game,
the race ends at its line: the place, then the game's note, and the taxi drives on along Marina
Boulevard and through the Presidio toward Fort Point (the game starts its getaway chase there,
which the headset does not carry yet; its old ride to Fort Point, the game's `?loopFare=1`, is
the core's `loopFare`). A sightseeing drive of the same road without the race is the other
choice on the launcher.

## One source of truth

The visionOS app does not carry its own copy of the city, the driving rules or the art.

- **Rules.** `tools/build-core.mjs` bundles the web game's own driving modules (the car body
  step, surface and kerb contact, grounding, suspension, collisions and jolts, knockable props,
  race progress, respawn and stuck help, the Ride Along driver used for assisted driving, the
  cab's render pose and body filter, the electric powertrain, the car's own sound and the NOS's, the impact
  tracker and the plans that pick a recorded kerb or crash clip for each strike) into one plain
  script, `FogCityVision/Resources/DriveCore.js`. The app runs it in JavaScriptCore at the
  game's fixed 60 Hz through `core/bridge.mjs` (flat number arrays, no per-tick JSON).
  A game module's own picture addresses (`new URL('./x.webp', import.meta.url)`) stand in the
  bundle as inert names: JavaScriptCore has no `URL`, the drive reads none of them, and vite
  would otherwise inline each picture (Alamo Square's park ground, 1.1 MB, came in with the
  park's groups). `core/drive-core.mjs` is only glue: it wires those modules together the way
  `waterfront/main.js` and `waterfront/vehicle.js` do and adds no rule of its own.
- **City data.** `tools/export-slice.mjs` loads the full game world (`waterfront/world.mjs`) and
  cuts the strip along the game's own opening course (`sticky/opening-course.mjs`, from its grid
  to 160 m past its own line) and, since Dec 18, along the ride on from its line: the game's
  `marina-fare.mjs` ride, routed by `main.js` reserveParkRide from the race's finish. Since the
  game's Dec 24 change it is the ride to Fort Point (picked up on Marina Blvd, set down on Marine Dr
  short of the Fort Point gate, 4.4 km by the game's own street graph: Marina Blvd, through the
  Marina Gate onto Mason St past Crissy Field and along Marine Dr); before, it went 8.8 km to
  Golden Gate Park, so the park and what the drive met there (its ground, edges, groves, groups)
  are off today's drive. The game books it only with `?loopFare=1`, but the taxi drives that way
  on after the race either way. The slice carries the way's 21 streets (`drive.parkRide`) and the
  strip out to 160 m past the drop's street, and the export checks that the slice's own streets
  give the game's exact ride: path, pickup, drop, quote and allowance. That took the slice from 37 tiles to 89, 1,934 buildings to
  6,004, 2,169 props to 5,774 and 237 kerb cars to 352. The core's `ways` are the course and the
  ride, and every capture that follows the drive (scenery stations, ground cover, far city, the
  walkers' streets, the lane paint, the side streets' kerbs) follows both. The strip holds:
  terrain and water tiles, buildings, kerb
  walls, street props, road graph, lawns, the opening grid pose, landmark placements, gameplay
  constants, audio ids and the game's credits. It writes `FogCityVision/Resources/embarcadero.slice.json` with a
  content hash (`sliceVersion`) and hashes of every source file it read.
- **What you see and hear.** `tools/export-scene.mjs` turns the game's own files into what
  RealityKit draws: the SF tiles (`public/tiles/sf`, ground, roads, buildings in the game's own
  facades, rendered from its building material by `tools/capture-facades.mjs`), the landmark models at the game's placements (and One
  Maritime Plaza, which the game builds in code: its steel frame from the game's own boxes and its curtain wall from its glazing
  shader, `tools/maritime-tower.mjs`), the game's taxi
  (the four-seat crossover, `cab-cross-open.glb`) with its rig (steering wheel, wheels, the
  rider's rear door, the driver's eyes where the game's seated driver has them), the clear-weather sun, water
  and sky in the look's own time of day (the sky drawn by the game's sky shader, `tools/capture-sky.mjs`), the land round the bay (the game's
  landform masses in pictures of its own land material, `tools/capture-landforms.mjs`), Bay FM's playlist and its
  host's lines (each recording put through the game's radio tone, below), and the props grounded
  with the game's `meshGroundHeight`. Output goes to
  `FogCityVision/Resources/Scene/embarcadero/` (about 160 MB, not committed; `scene.json` with
  its `sceneVersion` hash is).
- **The road under the tyres.** The game does not draw its tiles as built: as a tile loads it
  moves the ground and the road ribbons onto the ground the car drives (`waterfront/city.js`
  conform: the course's own grade over the Bay St hill is up to 9 m off the surveyed one), and
  cuts each road triangle on the terrain's cells so the ribbon follows every crest and dip
  (`src/render/pavement-drape.ts`). The exporter does both, calling the game's own drape
  function. A triangle further than 120 m from the route keeps its one flat face unless that
  would sink it to within 4 cm of the ground or leave it hanging half a metre over where the
  game draws it (the game's rule everywhere would be fifteen times the road triangles).
  Where the game levels a street (`road-level/`; since Jan 1 on 26 more of the course's tiles,
  the Marina's, Bay St's and Beach St's among them) or grades a hill on a lattice of its own, it
  also redraws the ground's changed 10 m cells on that tile's 2.5 m lattice as the tile loads
  (`city-surfaces/telegraph-render.js`, calling `marine-drive/render.js` `regradeGround`). The
  exporter and the grass layout call that same function (`tools/ground-cover.mjs` `gameRegrade`)
  on 71 tiles: on every changed cell within 120 m of the drive, and farther off on each one where
  the shipped cell would stand more than 4 cm off the graded ground (three in four do, more than a
  third by over 30 cm). That is some 880,000 more ground triangles in the city file (236 MB, was
  189 MB), about 12,000 a tile, of which a few tiles' worth are drawn at once.
  `tools/capture-drawn-road.mjs` asks the running web game for the height of its own drawn
  ground and road at 1,550 points along the course (ten places, the Bay St climb, crest and
  descent among them), and a test holds the exported road to those: the worst is 0.6 mm off.
- **The side streets' kerbs.** Away from the route the game's tyres also meet the kerbs of
  every street round the cab: `roadside.js` `createCurbView` streams them in 64 m chunks
  (`neighborhood-curbs.mjs`, over `presidio-frontages` `curbRoads`), loading those within 160 m
  ahead and 80 m behind as the cab moves, and the tyres stand on the higher of the route's kerb
  and the stream's. The core runs that stream (`core/side-curbs.mjs`) over the slice's streets,
  which carry for it every street meeting theirs at a corner and the junctions there
  (`kerbs` in the slice: 113 streets and 55 junctions), so a kerb trimmed at a corner is
  trimmed as the game trims it: `export-slice.mjs` builds the game's stream on the whole city
  beside it and fails unless all 202 chunks within 39 m of the line come out the same. Each tick
  it moves the stream as `main.js` step does, first, and streams anew where a car is put down;
  a "curbView" event says which chunks went up and came down. The app draws a chunk while it is
  up, from `side-curbs.fcm`: the game's own kerb stones and slabs of the 373 chunks with kerbs
  the stream can reach from the course, built by the game's stream on the whole city.
- **Aprons, pier floors and decks.** The game's tyres stand on more than road and kerb beside
  this course (`main.js` `tireHeight`, and the kerb contact its car steps on): the Ferry
  Building forecourt's graded apron (`street-fixes/forecourt.mjs`), the floors of the north
  piers' aprons (`embarcadero/pier-*-site.mjs`, Piers 9 to 19), the south waterfront's walkable
  decks by the Ferry Building (`south-waterfront/index.js` `deckHeight`: Pier 1, the ferry
  basins and gates, their gangways and floats, Pier 7) and Pier 39's entrance platforms
  (`pier39/site.js`). The core carries them all (`core/decks.mjs`): the forecourt and the pier
  floors are the game's own pure modules, called as `main.js` calls them; the south
  waterfront's decks are built with the game's page, so `export-slice.mjs` runs the game's own
  `createSouthWaterfront` on the whole city and the slice carries the parts of its plan within
  reach of the course (`decks`: 26 decks, a strip, 8 gangways, 6 floats), which the core makes
  into heights with the lines `index.js` uses, copied under a drift guard; the exporter fails
  unless they equal the game's own at all 1.4 million points it reads. Pier 39's platforms are
  the game's `grounds.json` and its few lines, copied the same way. A test puts the game's whole
  tyre height together on the whole city as `main.js` does, page modules and all, and holds the
  core's to it at 1.13 million points out to 112 m from the line, where the drive turns the cab
  back, and to 4,000 more round Gashouse Cove (`harbor.spec-node.mjs`, below).
  Off the course, the drive's other ways meet two more of `tireHeight`'s surfaces (Dec 30): West
  Bluff's wharf deck and promenade floors (`westBluff.deckAt`, the floor triangles the slice
  already carries for its shop visitor, called where `main.js` calls it, after the north piers'
  floors and before the shore; the water's `deckAt` asks it in the game's order too), and
  Aquatic Park's promenade, steps, stands and sand (`aquatic-park/site.mjs` `shoreContact`).
  `core/shore.mjs` is `site.mjs`'s `shoreSurface` and `shoreContact` word for word under a drift
  guard, with one change of speed: `stands-site.mjs` tries its 190 stand cells one by one, and
  the copy finds the same cells through a 2 m grid, tried in the same order, so the first that
  holds the point is the same (equal to the game's at 2.5 million points every quarter metre
  round the cove; 6.5 µs a call without a JIT where the game's takes 60 to 77, and the cab asks
  about 40 times a tick by the cove). `decks.spec-node.mjs` now holds the core's whole tyre
  height to the game's along every way of the drive (1.95 million points; the course every half
  metre across), the Presidio site's kerbs by the park ride's Lombard Gate among them (187 points;
  see "The Presidio's Lombard Gate site" below).
- **The city by squares.** The city's blocks, junction patches, kerbs and lane stripes are cut
  into 1 km squares, and the app draws the blocks within 2.5 km of the cab and the road layers
  within 600 m (`scene.json` `city.drawM` and `detailM`, written by the exporter).
- **The race.** `core/race-session.mjs` runs the web game's own race modules around the same
  car: the race reducer and its timing (`race/state.mjs`), the field of seven and the grid draw
  (`race/field.mjs`), the rivals' driver (`race/rival-driver.mjs`), the race tune, NOS meter,
  drift, launch, slipstream and near-miss rules, the NOS cells and their respawn
  (`race/pickups.mjs`), car-to-car contact, and the cautious new-player driver that assisted
  racing uses. It is glue only, as `main.js` and `race/index.js` wire them; beside the game's own
  headless race (`race/field-race.mjs`) every car is in the same place tick for tick. The slice
  carries the whole opening course (grid, gates, 38 cells, the field, the reward, the start
  cues) and ends on the course's own line. The dashboard's words are the game's: count labels, "2nd of 4", the
  gaps in seconds, "NOS +25", "Near miss +5", the banner, with the game's own `ordinal` and
  `raceClock`; the start chimes are the samples `race/start-chime.mjs` renders. The rival cars are
  the fleet's models (`public/models/waterfront-fleet`) in their drivers' paint through
  `fleetPaint`, drawn by distance as `race/field-game.js` draws them: the close-up model within
  32 m of the eye, the middle one to 120 m, the far one beyond and none past 420 m (its
  `FIELD_VIEW` and `fieldTier`, on the ground distance). Moss drives the taxi sedan, which the
  game draws as its own hard-top taxi (`main.js` `rivalView`: `vehicle.js` `createCab` with no
  open top), so his is that: `tools/capture-game-cabs.mjs` loads `assets/cab/cab.glb` in
  headless Chromium, runs `createCab`'s own lines from `vehicle.js`'s source text (the paint's
  finish, the glass, the headlamps, the roof sign) and `taxi-lighting`'s `createTaxiLighting`
  (the TAXI and fleet-number faces of the sign, painted on canvases, the fleet number cut as
  decals into the boot lid and both rear quarters, the lamps set for the clear afternoon under
  way), and writes the model out again with three's glTF exporter
  (`Resources/RaceArt/hardtop-cab.glb`, 1.2 MB, with a record); the exporter paints it in his
  colour as `setPaint` does and stands the fleet numbers 2 mm off the paint where the game
  offsets their depth. It keeps one model at every distance, as the game's cab does. Dax is not
  the field's to draw: `race/index.js` draws him apart (the field's views draw `field.slice(1)`)
  in its `createView`, `main.js` `loadCab(true, 'riptide-spider')`, the Riptide Spider as
  `vehicle.js` builds that sports ride (open, no sign or fleet number, its lamps), in
  `DAX_PAINT`; the same tool captures it (`Resources/RaceArt/riptide-spider-ride.glb`, 4.6 MB:
  the game model's eight pictures are not copied but stand in by name, and the exporter takes
  the game's own files for them). It is the game's whole model, 106,000 triangles, at every
  distance, as the game draws it. These two light their stop and reversing lamps as the game's
  cab does: `race/index.js` hands each view `braking` (`phase !== 'racing' || lastBrake > .1`:
  lit on the grid, through the count and after the line, and as the rival's driver brakes), and
  `taxi-lighting/index.js` runs `conditions.mjs` `cabTargets` of the car's speed and that brake
  through the filament (an LED stop bank, Dax's, follows its target at once). The core keeps
  each rival's levels a tick at a time (`rivalLampsPacked`, the bridge's `rivalLamps`); the
  capture reads, in the browser, which lenses light and each one's glow at full (Moss's lens
  2.6, its high stop lamp, which `index.js` splits off the lens, 2.4, the reversing lamp 2.4;
  Dax's LED banks 2.85, 1.84 and 2.65), checks each is dark with no lamp lit and glows its
  full times the level between, and the app lights each lens by its lamp's level as the
  traffic's lenses are lit. Round their lamps the game's cab lighting draws the same soft
  flares as round the traffic's (`glow.js`): the capture reads them from the game's own glow
  points in the browser (Moss's taxi 11: the stop lamps' two pairs and the wing pair, the high
  stop lamp, two reversing pairs; Dax's car 7: the two guide banks, the centre bank, two
  reversing pairs), each where `index.js` put it in the sprung body's frame, its lamp, colour and
  size, and its level dark, at a full brake and while backing; `apply()` sets every flare's level
  as the sum of its lamps' (the capture checks one part of the way up), so the app lights each by
  the levels the core keeps, as the traffic's flares are lit. The street cars of the field light
  none, as their game views (`createTieredView`, which takes no brake) do not. The bottle is `race/pickups-view.js` `bottleGeometry()`, and the gate follows
  `race/index.js` `finishGate`. The bottles move as that view moves them (kit `RaceCellView`, app
  `RaceBottles`): each floats and turns in its own phase, a taken one shoots up 1.4 m, spins and
  shrinks away in 0.3 s, and one that comes back pops to 1.15 of its size and settles in 0.25 s;
  they show from the count to the line's banner, as `race/index.js` shows them from the grid. Seen
  from far, each cell that is there has the game's far cue: a soft beam 6 m high over it (its foot
  brightest, a narrow core laid over the sky inside it), whole from 27 m and gone within 12 m of
  the eye, and a ring 3.6 m across on the road, tilted to its slope, pulsing slowly; the gold
  cell's is 1.2 times the size. `tools/game-race-cells.mjs` runs the game's own
  `createPickupsView` for the course's cells on a stand-in page: export-scene.mjs takes from it the
  beam, core and ring as `glowGeometry` builds them (`race-cell-glow.fcm`), the picture
  `glowTexture` paints (`race-cell-glow.alpha`), each type's colour (the instance colours the view
  sets) and where it stands each ring; the shader's numbers are held to its lines by the drift
  guard. The game adds the beam's and ring's light to what is behind it (blue 2.1 for a boost
  cell); RealityKit blends no added light, so they are drawn as see-through colours, as the
  race's flames are: the colour over its brightest channel, the picture's alpha times that
  channel. The beam turns to the eye, where the game's lies in the camera's plane (which a head
  turn would swing), and fades by its foot's distance, where the game's fades by each corner's.
  `-cellGlow NO` draws the bottles alone. The floating arrows are the game's waypoints: the exporter runs
  the game's own `race/waypoints-view.js` `createWaypoints` over the whole opening course against
  the real buildings (23 arrow gates over the road, and 23 chevron boards in rows at the bend by
  Pier 39 and the five street corners after it); the next gate, the turn
  warning and the way back to the course come from `race/waypoints.mjs` each frame. The pictures
  the game paints on a canvas at run time (the bottle's atlas with its "NOS" label, gauge, chrome
  and brass, its roughness and metal map, the gate's chequered FINISH banner, the board's two
  chevrons and the arrow gate's three, and each driver's name tag) are taken from the game's own
  drawing code in a browser by `tools/capture-race-art.mjs` and committed in
  `FogCityVision/Resources/RaceArt/` (fourteen PNGs, 97 KB) with a record of the source they came
  from and of how the game draws them. The arrows, the banner and the tags are unlit, as the
  game's are (an FCMesh material marked `unlit` becomes a RealityKit `UnlitMaterial`). A
  rival's tag (`race/field-game.js` `nameTag`, run as it stands: the name in white on a dark
  panel with the driver's paint down its edge) stands 2.05 m over the car while it is between
  9 and 70 m of the eye on the ground (`FIELD_VIEW.tagFrom`, `tagTo`), 2.6 by 0.65 m, turned to
  the eye by a `BillboardComponent` where the game draws a sprite. Each rival has a driver at
  the wheel as the game seats one: in the five families with a cabin (`FIELD_CABINS`: hatch,
  sedan, SUV, pickup and the open roadster) `field-game.js` lets `driver-takeover` seat a
  townsperson within 30 m of the eye and stand them down past 37.5 m, and the exporter takes the
  same body (`civilianFile` of the seed `race:<id>`, which gives every one of them, Priya and
  Juno too, a man's body) and seats it as the game's `createOccupants` poses its driver for that
  cabin, run in Node (`tools/game-occupants.mjs` `seatedDriver`), into `rival-<id>-driver.fcm`;
  the app shows it by the same distances (kit `RivalView.seated`). Moss's taxi seats the cab's
  own driver at every distance, as `vehicle.js`'s occupants do. Where a driver sits the glass is
  the fleet's own (a car the game seats no one in would keep its dark glass). Dax sits at his own
  wheel at every distance: his body (`DAX_FILE`) is the one `race/index.js` seats in his car's
  cabin through the takeover while he races, with the ride's own driver hidden. His name tag is
  the race's own too (`race/index.js` `nameTag`: DAX in pale pink on a dark panel over a strip
  of his paint, 1.3 by 0.49 m), standing and shown as the field's are. Drift guards fail
  when those browser-only files change.
- **Input.** The same pad mapping as the web game's `manualInput` (stick dead zone, RT/LT,
  RB handbrake, kickdown on the stick click, eased digital steering). A drift guard test fails
  if `main.js` changes that mapping without this core.
- **Preferences.** Bay FM uses the web game's keys and values (`bayFmOn`, `bayFmVoice`,
  `bayFmHost`, `"1"`/`"0"`, the host's voice on). The music, until the player chooses, is on for
  the opening race and off for a drive or a shift, as the game's first start has it
  (`menu-starts/grid.js` `musicByDefault: opening`: a page with no start of its own opens on the
  opening race's grid). Since Dec 30 the game has one switch for every spoken line
  (`voices/switch.mjs`, `fogcity.voices.v1`, `"on"`/`"off"`, on unless turned off): Bay FM's
  host speaks only while it is on, and turning it off cuts his line (`radio.js`
  `onVoicesChange`). The launcher has the same switch ("Voices on"/"Voices off", the game's own
  label) under the game's key; on the headset only the host speaks, so it is his alone
  (`core/bay-fm.mjs` `on.voices`, the bridge's frame flag; `bay-fm.spec` runs `radio.js` with it
  off and on beside the core).

Only rendering, head tracking, comfort and native input live in Swift.

- **Between two ticks.** The game ticks 60 times a second and the headset draws 90 or more, so
  every drawn frame sits between two ticks. The web game draws there with a straight mix of the
  two ticks (`driving-pose.mjs` `drivingPose` for the cab, `race/rival-driver.mjs` `daxPoseAt`
  for a rival). When the game runs on its own thread (below) the display mixes the two ticks'
  own poses the same way (`DrivePose.between`): a Node check and a Swift test hold that mix to
  the game's own drawing at 90 Hz, to the last digits for the cab, its wheels and every rival,
  and within millimetres for the cab's sprung body, whose filter then runs once a tick.

## Layout

| Path | What |
|---|---|
| `core/` | glue over the game's modules, the bridge, the bundle entry |
| `tools/` | exporters: slice, bundle, scene (`fcmesh.mjs` is the mesh file format, `fcskin.mjs` a seated body's skin), the street scenery captured from the running web game, the reference drive and reference race for Swift, a desk preview (`--race` draws the grid, the bottles and the gate) |
| `tests/` | Node checks (below) |
| `FogCityDriveKit/` | Swift package: JavaScriptCore bridge, fixed-step clock, cockpit rig (steady horizon, recenter, Reduce Motion), comfort vignette, controls, the drive loop (pause, finish, restart, recoveries, Bay FM's host, dashboard) in a game half and a display half, the runner that ticks the game on its own thread, scene and mesh readers, RealityKit mesh builder. Builds and tests on a Mac. |
| `FogCityVision/` | the visionOS app: launcher window, full immersive space, dashboard and pause panels, game controller and keyboard input, ARKit head pose, audio. `project.yml` is its XcodeGen spec. |

## The drive

- **Seat and look.** The player's head is the driver's eye in the taxi at world scale: where
  the game's own driver has their eyes, seated at the wheel of the game's taxi (the driver body
  `waterfront/occupants` seats there, its eye bones, `tools/game-occupants.mjs`
  `seatedDriverEyes`: 1.24 m up, 0.42 m behind the wheel's hub). The
  world moves around the head by the taxi's position and heading only: pitch, roll and the
  suspension move the cab body around you, never the horizon. Head tracking is RealityKit's
  own, so 360° look-around, including over the shoulder behind the cab, costs nothing extra.
  The cockpit recenters on the first head pose and on Recenter.
- **The opening race.** The launcher's default. The count holds the brakes (holding the
  throttle through it is the game's wheelspin start; pressing it just as Go sounds is its launch
  bonus), then the race runs to the gate on Marina Boulevard (the game's test driver takes
  1:54.7). After the line the game's driver brings the taxi to a
  stop and the finish card shows the place, the time, the standings and the reward; nothing
  blocks the view at the line itself, only a banner over the bonnet. One, three (default) or
  all seven rivals. In the race the controller's right bumper drifts and its left bumper or a
  click of the right stick fires NOS; look and pinch gains Drift and NOS buttons; assisted
  racing has the game's careful race driver hold the race line while you choose Easy, Quick or
  Flat out, brake, change lanes and fire NOS. Y (or the panel) puts the car back on the course
  rolling, as the game's R does. Assisted racing's pace is automatic gas to the game's launch
  rule, as its touch panel's gas is: held through the count it is no wheelspin, and setting off
  just as Go sounds still earns the bonus.
- **The arrows.** The game's waypoints, floating with nothing under them: a cyan arrow gate over
  the course every 200 m (the next one bright, the ones after it dimmer, the passed ones gone),
  and at each turn a row of chevron boards on the outside pointing the way round (left at Pier
  39 and into Mason St, right into Bay St and Laguna St, left onto Marina Boulevard, right at
  its end), their lower edge 2.8 m up; a board the eye comes within 11 m of shrinks away, as in
  the game.
  They show from the count to the line. The dashboard carries the game's turn line ("Left ·
  120 m", from four seconds out, red and worded "Brake · 60 m" when a sharp turn needs it) and,
  for a car more than 12 m off the course, "Back to the course · 30 m" with an arrow that points
  the way.
- **The game's own thread.** An app's JavaScriptCore has no JIT on the headset, and a race
  tick is the game's whole race for every car: milliseconds of work, now and then a frame's
  worth or more. So the game does not run inside the frame that draws it. `DriveRunner` gives it
  a thread of its own, which makes the JavaScript context and ticks it every sixtieth of a
  second; the display's thread keeps the last ticks and draws a little behind the newest one,
  between the two ticks around that moment, so a tick that takes long is not seen as long as it
  arrives within that margin. The margin follows how long after their time ticks have come in
  the last five seconds, what they cost and how late the thread woke for them together (4 ms to
  33 ms). The rig, the vignette and the fade stay with the display at its own rate. With no
  frame drawn for a tenth of a second (the app out of sight) the game waits, and a thread that
  comes more than three ticks late drops the time instead of chasing it. The five-second log
  lines say what a tick cost, how many frames had no newer tick to draw toward, the margin, how
  late ticks came, and how often the game waited or dropped time. `-simThread NO` runs the game
  inside the frame instead, to compare.
- **Pausing a race.** The game's own rule (`race/pause.mjs`), run once a drawn frame: a race
  paused after Go counts 3, 2, 1 over the bonnet for a second and a half, with "Get ready" on
  the dashboard, before the cars move again; a race paused during the start count begins that
  count again. Leaving the app's view (the Home view, the headset taken off) pauses the drive,
  and a gap of over a second between frames counts as having been away, as the game treats a
  hidden tab.
- **The NOS hint.** The game's first-race hint (`race/nos-hint.mjs`): "Grab the NOS" 140 m
  before the first row of bottles, "NOS ready" after the first bottle if it is still unused,
  and nothing once a burst has been fired. It names the control last used: "tap Boost" for
  look and pinch (the panel's race buttons are named Boost and Drift, as the game's touch
  buttons), "LB to use it" for a controller, "Shift to use it" for a keyboard. The record is
  kept on the device under the game's own key, so the hint shows once.
- **Racing your best run's ghost.** The game's ghost races (`waterfront/ghost/`) run in the core:
  every race is recorded as the game records it (the car's place every sixth tick from Go,
  packed with the game's codec; JavaScriptCore has no `btoa` or `atob`, so the bundle brings the
  web's own, `core/base64.mjs`), and the best run on the device is kept under the game's key
  (`fogcity.ghost.v1`) with the race's other records. The next race shows it as the game shows
  it: the game's sedan in one see-through pale material (`ghost-car.fcm`, exported from the
  game's model with `ghost/view.js`'s colour, glow and opacity), casting no shadow and drawn
  within 420 m, between ticks a tick ahead of the race's clock as the game draws it; its tag
  ("Your best · 2:18.55", drawn on the device from the game's canvas recipe) between 14 m and
  160 m; and the pill under the race's status, "Ghost: Your best 2:18.55" through the count and
  "Ghost −7.6 s" while racing, green ahead and red behind, in `ghost/index.js`'s colours. The
  launcher's "Race the ghost of my best run" is the game's choice of ghost: off is its "No
  ghost", kept with the runs. The leaderboard's ghosts ("Next driver ahead of me", "Course
  leader") are not here: the game's opening race asks no board either (`sticky/board.mjs`
  `OPENING_RECORD` is not shared), so on this course every choice but off races your best.
- **The fans along the kerbs.** The game's opening race has its crowd: 1,924 fans planned along
  the course's kerbs by the game's own `race/fans-city.mjs`, waving, cheering, clapping, playing
  air guitar, doing the robot, raising the roof and holding up 81 cardboard signs in 16 slogans.
  `tools/export-fans.mjs` writes the cast with each fan's look (`fans-view.js` `member`, the
  game's `lookLike`: the outfit's own colours, or its print's) to `embarcadero.fans.json`; the core (`core/fans.mjs`) picks
  whom the view draws (the 60 nearest within 132 m, none where the street's drawn furniture
  stands), poses each with the game's `fanPose` and `solvePose` on the view's own clock (which
  runs only while they cheer: from the count to the result, and after the opening run's finish
  at its line within 172 m of it, as `race/index.js` `drawFans` has it) and holds each slogan's card where
  `holdCard` holds it. The game's `Figures.person`, which turns a pose into the pieces it draws
  (torso, hips, head, hair, limbs, joints and shoes), runs in the kit (`FanFigure`, a line-for-line
  copy held to the game's own `person` by a fixture and a drift guard), so the headset's
  JavaScriptCore, which has no JIT, only poses: half the fans a tick, by turns, about 1.3 ms
  a race tick in Node without a JIT. The app draws each piece in the game's own shapes
  (`fans.fcm`, from `figures.js`) tinted with the look's colour, and each card from the game's
  canvas recipe. It draws the game's light view by default (the 32 nearest within 83 m, as the
  game draws on a low setting or a touch screen), because every piece is a model of its own
  here: `-fansFull YES` for the full view, `-fans NO` for empty kerbs. The nearest of them wear
  the game's skinned crowd bodies as its view swaps them in (since Jan 1, "The race's nearest fans
  in bodies", below).
- **Controls.** Assisted (default): the game's Ride Along driver steers and keeps to the lane;
  you pick 20/30/40 mph, go/stop and lane changes by look and pinch. Look and pinch: hold the
  dashboard's gas, brake, left and right. Game controller: the web game's pad mapping; Menu
  pauses, Options recenters, Y puts the taxi back, and in a taxi shift X asks for a ride (the
  game's button 2). A keyboard drives as in the browser, E asking for a ride.
- **Comfort.** Reduce Motion (follows the system setting, can be forced) keeps the view level
  even in a crash and removes suspension heave; an optional vignette narrows the view in hard
  turns and braking. A crash fades rather than tumbling the view. Nothing moves your head.
- **VoiceOver.** With VoiceOver on, the race is announced: the count and Go, the 3, 2, 1 after
  a pause, each turn once when its line first shows ("Left, 170 m"), a corner's brake call
  ("Brake, 160 m"; when a turn's first line is the brake call, whose side the dashboard shows
  only by its arrow, the side is said too: "Brake, Left, 230 m"), the way back to the course,
  the NOS hint, and the result at the line ("1st of 4, 114.7 seconds, You earned $1,000"). In a
  taxi shift each of the fare's lines is said when it first shows ("Pick up the waiting rider",
  "Drop off on Bay Street", "Fare paid, $18.53 of $18.53"), and the shift's end ("4 rides this
  shift, $104.62, Shift total $104.62"). The panel's hold buttons carry their names as labels.
- **Pause and exit.** Pause card with Resume, Drive again (New shift in a shift), Recenter and
  End drive; the Digital Crown also leaves the immersive space.
- **Sound.** The taxi's own sound as the game plays it (below): the sound bank's recorded motor
  and asphalt loops, and a race NOS's pressure, at the levels and rates the game's car sound sets
  from the core's powertrain each frame, stepping back under Bay FM's music and its host; the
  NOS's bang, jet, surge, purge and dry click as the game makes them on the fly (below), each bang
  dipping the music;
  Bay FM's playlist at the game's level (no filter: the game's music plays straight): all twenty
  of the game's songs, each at its own trim (`radio.js` lists a third number for a song that is
  louder or quieter than the rest: All I Want Is Tonight .76, Love is the Funk 1.15, Foolish Game
  .88), starting on a random song and never the one the last drive started on, picked by the
  game's own `bay-fm/first-song.mjs` and kept under its `bayFmFirstSong` key; and its
  host's landmark lines through the game's car-radio tone, as the game's own radio host times
  them (below).
- **What the cab strikes.** The web game's own recordings (`public/audio`: a tyre tapping,
  climbing or dropping off a kerb, the suspension's clunk, a bumper's knock, sheet metal
  folding, the full crash, glass, the floor scraping on stone). Each tick the core hears the
  car's contacts with the game's impact tracker (`contact-effects/impacts.mjs`) and picks the
  clips with the game's plans (`kerb-sounds.mjs`, `crash-sounds.mjs`): which recording, how
  loud, at what pitch, and the clunk or the crunch a moment after. A "sound" event carries
  that to the app, which starts the clips where the strike was, in the world: a tyre on the
  kerb is heard at that wheel and a wall at the bumper that met it, and it stays there when
  the head turns. The floor sliding on a kerb is the game's recorded loop under the cab.
  They are heard as the driver hears them in the game's cockpit view: inside the cab its
  impact voice puts every strike through a 3 kHz lowpass ("the panels muffle the high end"),
  and a RealityKit playback controller has no filter, so `tools/capture-cabin-contact.mjs`
  puts each recording through that filter, as the game's own voice sets it, in headless
  Chromium's Web Audio (checked sample by sample against the specification's lowpass), and
  the clips are committed in `FogCityVision/Resources/CabinContact/`. The game filters after a
  layer's playback rate and the app before it, so where a plan plays a recording at 0.8 to
  1.3 times its speed the corner moves with it (2.4 to 3.9 kHz; a real jump's thud, the drop and
  the clunk at about half speed under a landing, a shade duller than the game's).
  Since the game's one sound bank came in (Dec 24), a street sign or a cone going over, the
  bay's splash and a hard landing (from level 0.6) play the bank's own recordings, the clip
  named as the strike, a harder strike a little lower, a real jump's thud under the landing
  (`voices.js` `direct`, mirrored as `DIRECT_SOUND` under a drift guard); the three are muffled
  like the rest. The game's voice still plays its synthesised recipe quietly under each (and
  alone until the bank has loaded): the headset leaves that out, as it leaves out the quiet thump
  under the kerb and crash recordings. `tools/capture-contact-synth.mjs` still renders the
  sign's recipe (five steps of the strike's speed) and the splash's from the game's own code
  in headless Chromium (`FogCityVision/Resources/ContactSynth/`); no event names those now.
  The taxi's rear door is heard the same way: the game's `street-audio.js` plays its
  door-close recording quick, soft and dulled as the latch gives and slower and fuller as the
  door shuts, each through a lowpass of its own, which a RealityKit playback controller does
  not have. `tools/capture-door-sounds.mjs` has the game's own street audio play both into an
  offline audio context in headless Chromium (before the game's pan to the right: the headset
  hears them from the door's panel, and they swing with it), and the clips are committed in
  `FogCityVision/Resources/DoorSounds/` with the numbers the game's player was given; the
  core's "door" events, as `main.js` calls `streetAudio.passenger`, name the one to play.
  The horn is the game's too, held on a controller's A, a keyboard's H or the panel's Horn
  as `main.js` reads it: its stock recording looped while held, at the level, rise and fall
  `street-audio.js` gives it (`HORN`, under a drift guard), heard from the cab's nose; and a
  press does what the game's does, through the game's crowd code (`noticeHorn`): the few
  people standing within 18 m turn to look at the cab for a second or two (the game also
  turns their heads, which the app's figures have not got).
  The people's footsteps are the game's: its `promenade/footsteps.mjs`, which `street-audio.js`
  runs every frame, runs in the core every tick after the crowd's step, picking the four
  nearest walkers within 12 m and timing each one's shoes. Each step is one of the game's four
  recordings at the walker's own pitch (six, by their id), dulled through the lowpass heard
  from the bonnet; `tools/capture-footsteps.mjs` has the game's own street audio play all 24 in
  headless Chromium (at the gain of 1, before the pan), committed in
  `FogCityVision/Resources/Footsteps/`. A "footstep" event names the recording and the pitch,
  gives the gain `footsteps.mjs` worked out from the walker's pace and distance and the cab's
  speed, and the walker's feet: the headset hears each step from there, where the game pans it
  on a screen, so a walker passing the cab is heard going by.
  Launch option `-contactGainDb -6` plays all of it that much quieter.
- **Lamp posts, bollards, bins and benches.** Along the course the street's furnishings are
  the game's own and do what the game's do. A lamp post stops a slow cab and goes over under
  one doing more than 6 m/s (`breakable-props.mjs`, `PROP_SPECS.lamp`), falling as
  `falling-lamps.js` draws it, slowly at first and then fast, with the crash of a struck panel.
  The Ferry Building's sixteen granite bollards stand fast. A litter bin, a bench, a news rack
  or a bike rack in the way is thrown, tumbles and slides to rest on its side
  (`knockables/knocks.mjs`), and the cab loses 2 to 5% of its speed to it, as in the game. Where each one
  stands comes from the scenery capture (below): 160 lamp posts, 16 bollards and 431 bins,
  benches and racks along the 4.9 km. The app hands that record to the core (`furnish`), the
  core runs the game's rules, and its "topple" and "knock" events say what to draw. A new drive
  stands everything up again. The game makes no sound for a knocked bin, so neither does the app.
- **The street furniture kit.** The game has a second set of street furniture, its kit
  (`street-furniture-kit/index.js`), which `main.js` stands by the Ferry Building, on the aprons
  of Piers 14, 17 and 19 and along Marina Boulevard: promenade and city benches, litter bins, U
  and ring bike racks, a row of news racks, cabinets, a concrete planter and a bus shelter. The
  slice carries the 23 of its pieces within 160 m of the drive's ways as the game places them on
  the whole city, each with the height the kit stands it at (`kit`, `tools/game-kit.mjs`), and
  `core/street-kit.mjs` meets them as the kit's own `nearby` and knockables do. Since Dec 24 the
  game knocks over all of them (`knocks.mjs` `KNOCKABLE_KINDS`), each a rigid body of its own
  weight: a ring rack of 15 kg takes almost none of the cab's speed, a bench or bin a few per
  cent, a cabinet or the concrete planter a tenth to a fifth and the 420 kg bus shelter about a
  quarter. Each is told to the app as the kit draws it lying (`knockedMatrix` with its 0.32 m
  half width). The export fails unless the core's circles and knockables equal the kit
  module's at every point 2 m along the ways and 1 m across out to 114 m, standing and knocked
  (2 million points). The pack holds the 20 of them it draws under their knock keys
  (`furnishings.kit`), so the app lifts a knocked one out of its chunk as it does a bin.
- **The Marina harbour's walkway and railing.** By the course's end and the park ride's first
  metres the game builds the Marina harbour's edge as one cast-concrete grade
  (`harbor-grade/`): within the drive's reach that is the walkway along Gashouse Cove's west
  wall, 49 m off the line at the nearest, with a steel railing along its sea wall. `main.js` puts
  the walkway under the tyres before every kerb (0.16 m up, as a kerb is) and the railing among
  what the car meets, so a cab driven across the lot at the cove stops at the railing instead of
  dropping into the water. The core builds the game's own model of it (`core/harbor.mjs`,
  `grade.mjs`'s `buildGradeModel`) over the slice's streets. The game measures the walkway's
  levels on the ground as it was before it graded the lattice under it, so the slice carries the
  178 samples the grade changed, as they were (`harbor`); measured on the graded ground the
  levels would be up to 18 cm off. The export fails unless the core's contact and railing equal
  the game's own `createHarborGrade` at every point 2 m along the ways and 0.5 m across out to
  115 m (3.9 million points). The pack already draws the walkway, its lot and the railing.
- **Cars parked at the kerbs.** The streets of the course have the game's own kerb-parked cars:
  237 of the city's 545, each in its place, of the family and in the paint the game gives it,
  two of them the sports cars the game shows off at its Marina start. The slice carries the
  parking rules of its streets and the core runs the game's `parked.mjs` on them (the export
  fails unless that gives the game's cars exactly). After them, as `main.js` fills its fleet,
  come the 62 cars of Pier 3's landing lot by the Ferry Building, parked by the game's own
  `landingParkedCars` on the slice's decks (the export fails unless that gives the game's lot),
  two of them the show cars of its Ferry Building start (a Riptide Spider and a Longshore
  Roadster, the roadster with its driver in the game). They are solid: a parked car is struck with
  the crash of a panel and is shoved along with its parking brake on, rocks on its springs
  and stays where it came to rest until a new drive. The opening race keeps its own street
  clear of them, by the game's zones, and its rivals meet the ones left on the side streets.
  Which cars are drawn is the game's view too (`parked-view.js`): those within 175 m of the
  cab, in the fleet's close-up model within 25 m where the family has one (7 of the 11, 27,000
  to 30,000 triangles; the others keep the middle model there, as the game's
  `vehicleFamilyTiers` does), its middle model up to 90 m and its far model beyond, switching
  3 and 6 m past those edges. The scene has each of the 11 families in the finish the game
  gives parked cars (`parkedFinish`), and the app paints each car's paint parts in its own
  colour, over the model's own vertex colours as the traffic's (below: the black trim, the
  wheels' shading, the dark cladding of five families): at most 162,190 triangles at once at the kerbs along the assisted drive (146,706 with
  the middle model close up, `-nearCars NO`), and 209,323 when the whole landing lot is in
  sight at metre 520 (unmeasured on a headset). The game lays a soft shade under each car within 65 m; here the
  cars cast the sun's shadow instead. Along the Embarcadero itself the kerbs take no parking:
  the first parked cars are on the side streets 1.3 km in (Sansome St, Chestnut St), and most
  stand on and beside the second half of the course, from the Bay St hill to the Marina (27
  of them at the course's own kerbs). Pier 3's landing lot is the first in sight: its cars
  stand 74 m and more off the road on a deck 3.46 m up, drawn level on its top as the game draws
  a car standing on a deck, and from 330 m off (the lot's own draw range) where a kerb car is
  drawn from 175 m, so all 62 come into sight, far off, 130 m after the start. A cab that
  reaches the deck shoves them along it (their ride surface is the game's). The Pier 45 court's
  18 cars, 144 m and more off the road and past where the drive lets the cab go, are not
  carried.
- **The neighbourhood's kerb cars.** Most cars at the web game's kerbs come from a second
  system, its street life (`waterfront/street-life/`), which parks plainer cars along ordinary
  streets as the player nears. The drive has them along the whole course: 1,123 cars within
  75 m of the road (sedans, wagons, SUVs, hatchbacks, pickups and vans, each in the paint and
  size the game gave it), 408 of them at the course's own kerbs, from Bay St (2.2 km in) to the
  Marina. Along the Embarcadero they stand on the side streets, 24 m and more from the line.
  The game plans them in the browser round whatever else stands at the kerb at that moment,
  so they are not planned a second time in Node: the scenery capture (below) waits at each
  station until the game has planned every kerb in reach (`plannedOver`) and takes its own
  records (`standingCars`). The bake draws each car from the game's kit of pieces (`kit.mjs`,
  the near car of 186 to 198 triangles, placed and painted as the game's batch does it) into
  its chunk as a thing the app can lift out, and `scenery.json` lists the cars under
  `kerbCars`. The app hands that record to the core with the furnishings, and the core runs
  the game's own `createKerbCars()` on it, with the thin glue of `street-life/index.js`
  mirrored under a drift guard: a kerb car is solid, is shoved with its parking brake on and
  rocks on its springs, and the test holds a shove tick for tick to the game's own street life
  standing the same cars. The opening race keeps these cars off its street by the game's zones
  (the pack holds the 408 in nodes of their own, which the app hides for the race) and a free
  drive has them back. A shoved car is lifted out of its node (a rebuild of 8,700 triangles at
  most) and carried as a small model until a new drive stands it at its kerb again. With a
  row parked at the finish, the assisted drive books its stop as the game books a fare's
  (`fare-kerb.mjs`): at the kerb where the row has a gap, else beside the row.
  The kerb cars nearest the cab are drawn whole, as the game draws them
  (`street-life/real-cars.js`): from its fleet's own car model of the body's family in place
  of the kit's box car, in the car's own paint, fitted in plan to its parking space by the
  game's rule (0.9 to 1.1 times). The numbers are the game's, read from its exports under a
  drift guard (`KERB_WHOLE` in `drive-core.mjs`): the cars within 45 m, 12 at most, chosen
  again when the cab has moved 10 m or turned 10 degrees, and on Marina Boulevard (the
  course's last 90 m) within 80 m and 18 at most. One thing differs and has to: the game
  takes the nearest cars its camera can see, and a headset has no such camera, since the
  rider looks where they like. So the core takes the cars at or ahead of the cab first,
  nearest first, then the nearest behind it. Measured over the course, the nearest all round
  would leave a car ahead as a box at half the places sampled, the nearest of them 19 m away;
  ahead first leaves one at a sixth of them, never nearer than 27 m. The core says which cars
  are whole (`kerbWhole` events) and the app swaps them: a car going whole leaves its mesh of
  the scenery as a shoved one does (a rebuild of 8,700 triangles at most) and the family's
  model stands where the car lies; a car no longer whole stands in its mesh again. A whole
  car the cab shoves moves as its model, and is carried on as the scenery's own triangles
  once the cab has left it behind. The models are the files the parked fleet already draws
  (`parked-<family>.fcm`, 6,000 to 6,900 triangles and 10 to 14 draw parts each), so they
  cost no download and are loaded once; `scene.json` names one for each kit body under
  `kerb`, with the size the game's own merge measures. Twelve whole cars are about 78,000
  triangles in 125 draw parts, where their boxes were 2,300 triangles inside meshes drawn
  anyway; eighteen are about 117,000 in 190. `-kerbWhole NO` leaves every kerb car a box. Not carried: these cars' glass and lamps
  from the game's close-up model (the middle model's own are drawn), the soft contact shade
  under each (the sun's shadow instead), the kerb cars' lighter far form past 170 m (the near
  car is drawn at any distance), and the cars of landmark car parks.
  The same capture brings the street life's facade pieces on ordinary buildings (bay windows,
  cornices, doors, stairs, garages, awnings, shopfronts and tile roofs: 1,085 pieces, 89,590
  triangles), which were missing until then for the same reason.
- **Moving traffic.** The web game's traffic is one
  module, `waterfront/traffic.mjs`: 53 cars across the city, of which it steps the dozen or so
  within 420 m of the player and brings the others back onto a street 330 to 410 m away, out of
  sight. The drive core now runs that module itself (`core/slice-traffic.mjs`, with the game's
  `intersections.mjs` for signals, stop lines and stop signs), made, met, stepped and started
  again at the places `main.js` does it. It is an option of the core (`createDriveCore(slice,
  { traffic: true })`, `DriveCore(…, traffic: true)` in Swift): the app drives with it, and
  `-traffic NO` gives the quiet street back, to compare what a tick costs on the headset. The
  kit's older tests keep the quiet street they were written on; `TrafficTests` drives among the
  cars. To give the game's traffic and not a look-alike, the slice carries what
  the module reads, each reach found by trying it against the whole city: the street graph
  3 km round the course (4,248 of the city's 15,670 streets, because whether an exit leads
  anywhere is a fact about the whole graph, and the exporter refuses a cut that changes an
  exit within 2 km), the ground out to 560 m (15 more tiles), the buildings out there that
  reach into a street (740 of them: one car clips one 341 m from the course), and the signals,
  junction records and stop signs to 700 m. The slice grew from 1.9 to 3.9 MB. The exporter
  builds the traffic on the slice's own parts and stops unless all 53 cars are the game's, and
  the tests hold the representative drive with traffic to the same drive on the game's whole
  city: the cab, its events and every field of every traffic car equal on all 20,232 ticks,
  through 22 knocks between the cab and a car. Cost in Node without a JIT: a tick goes from
  0.6 to 2.9 ms with 12 cars stepped, and the core starts in 0.6 s instead of 0.2 s.
  With the traffic on, the assisted drive is the game's guided cab (`main.js`, Ride Along): it
  stops at the route's red lights and stop signs (`intersections.mjs`), holds back behind a
  car and for one crossing its way (`followingSpeed`), passes a slower one where the street
  has a lane for it (`tour-traffic.mjs`), waits to merge from a kerb, and a cab that stands
  stuck for 3.5 s while it means to drive is stood on a clear stretch of its lane
  (`recovery.mjs`). The player still sets the pace and can brake or shift the lane; steering by
  hand keeps no rules, as in the game. `main.js` keeps those lines inline, so the core mirrors
  them under a drift guard. The whole course takes 8:05 that way: 23 signals passed, 10 of
  them waited at (127 s in all), nothing struck, and the same on the slice as on the whole
  city, tick for tick. The game reads the rule every tick whoever drives, and so does the core:
  the frame says what the cab stands for (`waiting`) and, at a red light, the whole seconds to
  its green (`greenIn`), also with the player's own foot on the brake. The dashboard shows the
  game's line for it, "Green in 12 s" (`instruments.js`), and VoiceOver hears it once when the
  cab stops.
  In the headset the cars are drawn as `traffic-view.js` draws them. Each tick the core tells
  the cars within 310 m of the cab: which car, its distance tier (the game's edges at 25 and
  90 m with their hysteresis) and its chassis where the game's `placeVehicle` puts it, with
  its speed and steering for the wheels and its stop lamps' glow (`trafficPacked`, 20 numbers
  a car, 13 cars at most on this course). The game draws its traffic at the tick's own state; between two ticks the
  display mixes each car's place, heading and speed as it mixes the race's cars
  (`TrafficPoses.between`), and a car that was put somewhere else is not drawn on the way
  there. The models are the fleet's own files (`export-scene.mjs`, 9 families): the middle
  model with its nodes kept (`traffic-<family>.fcm`, about 6,500 triangles), so that its four
  wheels turn by the way gone over the family's wheel radius and the front pair points with
  the steering, its paint white in the fleet's paint finish under each car's own colour (the
  game's street colours, 19 in the 53 cars); within 25 m the family's close-up model in the
  same way (`traffic-<family>-near.fcm`, 27,000 to 30,000 triangles, its wheels where the
  middle model's are), for the five families that have one, the others keeping the middle
  model there as the game's `vehicleFamilyTiers` does; and past 90 m the far model the parked
  cars draw (under 900 triangles; the two vans without one keep the middle model).
  The fleet's models also colour parts by their corners (glTF vertex colours, which three
  multiplies into the material's colour), and since Dec 18 so does the app (`export-scene.mjs`
  `VERTEX_COLOURS`, for the traffic, parked, kerb and race cars alike): the black bumpers,
  grille and trim on the white `fascia`, the wheels' shading on the `alloy`, and on five
  families (the compact hatch, utility SUV, surf wagon and both Bay cars) the dark cladding,
  sills and arches painted into the body. Before that the app drew every car's fascia white,
  its wheels one grey and that cladding in the body's colour. RealityKit draws no vertex
  colours: the fascia and alloy, which have no pictures and one colour to a triangle, read
  theirs from an 8 x 8 palette picture, unfiltered, each corner at its colour's texel; the
  mapped paint is cut by each triangle's mean shade into three levels, the white one under the
  car's colour as before and two darker ones (about 0.5 and 0.03) each over its triangles' mean
  colour, the car's colour going on top (the scene names each darker level's colour beside its
  paint part, `shade`). The triangles are the same; those five families' files have two more
  parts.
  `TrafficCars` makes a car's model the first time it comes into sight at that tier. At most
  95,024 triangles of traffic are in sight at once on the assisted drive (53,536 with the
  middle model close up: `-nearCars NO`).
  A car's stop lamps are lit as the game lights them: while it brakes (the traffic driver's
  own brake flag) or stands, as a driver holds a car on the foot brake, the glow rising in
  about a tenth of a second and fading in about three tenths as the game's filament does
  (`taxi-lighting/conditions.mjs`, run by the core each tick for the cars in sight; this drive
  is the game's clear afternoon, when tail lamps are off and a lens glows by the brake alone).
  The scene names each model's lens parts (the fleet's `light_taillight` material; the lightest
  far models have none, as in the game), and the app gives a lens the game's red at the glow
  the drive tells, a step at a time and exactly at dark and at full (`TrafficLamps`). So the
  cars standing at a red light ahead of the cab show their brake lights, and the one in front
  shows when it slows.
  The opening race is a closed street, as in the game (`race/index.js`): at the grid and twice
  a second while racing, the traffic on the course within 320 m of the player leaves the
  street (25 cars at most over the race), cars on side streets stay and give way to every
  racing car, the rivals see the street's cars 95 m ahead, and the race's end or a new drive
  puts every car back where it was. The race is won in the same 1:54.7 with and without the
  traffic, and no car is struck. With vehicles on the street the race also counts them as the
  game does (`race/index.js` `filter` and `nearBodies`, mirrored in `race-session.mjs`): a
  parked or moving car passed with under 0.9 m to spare is a near miss (NOS +5; never a kerb
  car, every street is lined with them), and for the 1.5 s after a put-back the player's car
  goes through other cars instead of being stood inside one. Round each lit lamp the game
  draws a soft flare (`taxi-lighting/glow.js`, placed by `fleet.js createFleetLighting`), and so
  does the app: `tools/lamp-glow.mjs` runs the game's own `refineFamily` on each family's middle
  model in Node to find its lamps as the game does (the lens meshes' bulbs, averaged by area,
  left and right: two stop lamps facing back and two headlamps facing ahead on every family),
  and scene.json carries those anchors and glow.js's numbers in the drive's clear weather. Each
  flare is a round picture of the shader's profile, 24 cm across round a stop lamp and 34 cm
  round a headlamp (the lamp's size times the weather's spread), 3 cm out from the lamp and drawn
  22 cm nearer the eye, turned to the eye (`BillboardComponent`); its light is fleet.js's level
  (a stop lamp's from its brake, read back from the lens glow the core tells; a headlamp's
  `.55` of the weather's tenth) times how squarely the lamp faces the eye and the weather's
  gain, so a stop lamp never shows through the front of its car and the headlamps only just
  glow in the afternoon. The game adds its light; the app draws it as see-through colour (the
  light over its brightest channel, opaque by that channel), which matches on the dark of a
  car's back and dims a bright wall behind a flare a little. Not carried: the game's floor of
  2 pixels for a far flare (a stop lamp's reaches it about 110 m off in a 60-degree view 1,080
  pixels high), the moulded pattern
  and hot centre the game's shader draws on a lit lens (`taxi-lighting/lens.js`; a lens here
  glows evenly) and the headlamps' own lenses (a tenth lit on a clear day in the game).
  `-lampGlow NO` leaves the lenses alone glowing.
- **People on the pavements.** The web game's promenade crowd (`waterfront/promenade/`): 1,656
  people (today's busier streets) on 17 pavements and plazas from the Ferry Building to the
  Marina, strolling, running (160 of them), walking dogs (107), talking, keeping the market's
  stalls. The game makes that crowd
  once, when it loads, from the whole city and from parts of its page (its kerbs with the
  harbour's decks and the Presidio, the roadside's stones and railings), which takes the far
  two kilometres of the route and, without a JIT, seconds. So `tools/export-people.mjs` makes
  it in Node with the game's own `createCrowd`, over the page's parts built without a page
  (`tools/game-crowd.mjs`, following `main.js` line for line under a drift guard), and writes
  the crowd's state as it stands before the first tick to
  `FogCityVision/Resources/embarcadero.people.json` (0.38 MB): everyone's place, pavement,
  pace and seeded random stream, with a marker where the state holds something of the page's.
  The core puts that state back over the slice (`core/people.mjs`: the slice's route, world
  and kerbs, a deck's top from an eighth-metre lattice the record carries, the surface under
  the walkers, each pavement's frame, the drive's own traffic) and the game's own `stepCrowd`
  walks it, a tick at a time after the traffic, as `main.js` does. A new drive and the race's
  grid stand everyone where they stood. It is handed over like the furnishings
  (`core.populate(record)`, `DriveCore.populate(people:)` in Swift), so a core without it
  drives the streets it drove before.
  The tests hold it to the game: put back, the state is the game's person for person, and
  along the whole assisted course (31,370 ticks) all 1,656 people are where the game's own
  crowd, stepped on the whole city over the page's kerbs, has them on every tick, with the
  cab, its events and the traffic equal too.
  What they change for the drive is what they change in the game. The guided cab and the
  traffic give way to people crossing a street (`promenade.state.crossing` in `main.js`: the
  cab's `pedestrianSpeedLimit` in its own lane and the one it is moving to, its passing rule,
  `traffic.update`), and the frame's `waiting` says 4 (the game's `crosswalk`) while the cab
  stands for someone; the game's dashboard says nothing then, and nor does this one. On the
  assisted course someone is crossing on about half the ticks, eleven people at most; the cab
  holds its pace for them on 1,585 ticks, first at Pier 39, and never has to stand (a test
  stands someone in its lane: it stops 2.1 m short of them and drives on when they have
  crossed). No car touches a walker, in the game as here: there only the player on foot meets
  them.
  The people cost every tick the stepping of those within 230 m of the cab (44 on average).
  A third of that went on kerb lookups: a walker choosing a line asks where the raised strip
  ends ahead (`crowd.mjs` `stripEnds`), 1,100 times a tick on Marina Blvd's wide walk among
  its runners and 500 at the Ferry plaza, and each answer read every strip of a 16 m cell. `people.mjs`
  `quickContact` answers from 2 m cells holding only the strips that can reach them, with the
  game's own `binHeight` over the strips of the game's own cell: the same number at every one
  of 1.1 million points tested, and a quarter off the tick on that walk. Since Dec 23 a half-metre
  piece of a small cell that lies wholly on a strip's top, where the game's `segmentHeight` gives
  `CURB_HEIGHT` itself and so the cell's highest strip does too, answers that at once (68,835
  pieces): the same number at 58 million points on a 5 cm lattice, and on Marina Blvd the kerb
  lookups' share of a tick falls from 18 % to 13 % (Node `--jitless`, profiled). Without a JIT in Node a tick among
  traffic goes from 3.1 ms to 5.6 ms with the people (p99 12.8 ms), and to 9.0 ms on Marina
  Blvd; handing them over takes 0.16 s and a new drive 6 ms more. The hosted Mac's and the
  headset's own numbers are under Results and Needs Apple hardware.
  How they look is the game's too. Its view (`promenade/view.js`) gives each person a body
  shape of the game's humanoid figure, a row of its palette, a height and a place in the
  walking cycle (`lookOf`, with the game's wardrobe, runners' kit, street prints and
  silhouettes). `tools/game-figures.mjs` follows it with those same modules (the view is a
  page file, so its lines are under a drift guard) and the people's record carries the
  result: 8 body shapes, 426 palette rows of ten colours, a look a person, a look for each of
  the 997 riders a taxi fare's dispatch may send (below; 108 of the palette rows are theirs
  alone), one for each of the F line's first 1,000 riders (below; 14 rows theirs alone,
  listed after the others so they keep their numbers) and one for each of the 24 people at the
  crosswalks (below; one row theirs alone, listed last). The game poses the
  figure in its vertex shader from animation textures and colours it there by palette row;
  RealityKit on visionOS has neither a custom vertex shader nor a colour an instance. So
  `export-scene.mjs` bakes the figure's frames with the game's own decoder (`VatData`): the
  walk, idle and talk clips, 62 frames, at the game's two levels of detail (1,670 and 579
  vertices), for each of the 8 shapes, into `figures.fcfig` (10 MB, a scene file like the
  models; `scene.json` `people` records it). The core tells who is in sight as the view
  lists them (`peoplePoses()`: everyone within 175 m, the nearest first, the full figure
  within 70 m for at most 56 and the light one for at most 170, each on the ground with
  their clip and pace; a leap out of the cab's way drawn aside and up as the view draws it),
  the kit mixes them between two ticks and paces the clips as the game does (`FigureGait`: a
  walk turns by how fast the walker goes, `gait.mjs` `stepStride`; a clip's frame is
  `humanoid-vat.ts` `clipFrame`), and the app (`PeopleFigures`) draws each person as a model
  of their own showing the mesh of the stored frame their clip is at, in a material of their
  palette row (a ten-colour picture read unblended, a colour a slot), with the system's
  grounding shadow under the full figures where the game draws its soft contact shadow. A
  frame's mesh is made the first time anyone shows it and shared by everyone who does: at
  most 6,000 vertices of new meshes a drawn frame, someone whose next frame is not made yet
  keeping the one they show, and someone coming into sight drawn at once. The full figures
  (the game's near tier: within 70 m, at most 56) are blended from one stored frame to the next
  as the game's shader blends them (Dec 23: `humanoid-vat-three.ts` mixes the two frames' places
  by the share `clipFrame` gives): each has a low-level mesh of its own, written on the CPU each
  drawn frame its pose moves (`FigureFile.blend`: the two stored frames mixed, their normals
  mixed and made 1 long again), the nearest first, at most 100,000 vertices a drawn frame (every
  full figure at once) and six new meshes a frame; a mesh goes back to a spare list when its
  figure leaves the near tier or sight. Mixing the stored, already posed frames where the shader
  mixes the bones' rotations puts every vertex within 0.6 mm and 0.74 degrees of the game's
  shader over every body shape, both levels and all three clips; the nearest frame alone is up
  to 45 to 74 mm off in a walk or a talk (`figures.spec-node.mjs`). The light figures, further
  off, still show the nearest stored frame. `-blendFigures NO` shows every figure that way.
  Two defaults, both launch arguments. The app hands the people over in the sightseeing
  drive and the free drive (`-people NO` for empty pavements), and only when the scene has
  every body shape's figure, so the cab never slows for someone unseen. Beside the race the
  pavements are empty unless `-racePeople YES` asks: the game walks them there, but a race
  tick with three rivals and the people took 22 to 27 ms on the hosted Macs without a JIT,
  against a 16.7 ms tick (Results). The race is the same race either way, tick for tick: no
  car is stopped by a walker and the race's street has no traffic to give way to one.
  The fourteen skinned bodies the game gives those nearest its camera are carried since
  (below). Not carried: the light figures' blend from one stored frame to the next (the
  nearer frame is shown: 20, 6 and 8 a second for walk, idle and talk), the dive of someone leaping clear
  (they are moved aside as the game moves them, walking), wet looks, the view's cull to what
  its camera sees (a headset looks every way, so the list is all round the cab). Then the
  vendors' bags, the walkers' turning to look at a horn, a fare's rider's wave (Taxi shifts,
  below). The dogs and pigeons, the neighbourhood's own walkers and the race's spectators are
  carried since (below).
- **The people at the crosswalks.** At ten signalled junctions of the course (Beach St, Bay St
  and Marina Blvd: the two-way streets with a clear landing on both sides) 24 people walk to
  the kerb, wait for the walk and a gap, cross, walk on, rest and come back, as the web game's
  own do (`waterfront/promenade/crosswalks.mjs`, made by `main.js` once its city has loaded).
  Where the sites are and the path each walker keeps come from the whole city (its buildings,
  props, kerbs and roadside, the breakables given the city's view as `city.js` gives them), so
  `export-people.mjs` runs the game's `createCrosswalks` there and the people record keeps what
  it found (`crosswalks`: the sites and each walker's id, site, pace and path). The core puts
  them back into the game's own `createCrosswalks`, made with no rules of its own so that its
  step and its reset walk the record's people on the drive's signals (`people.mjs`
  `restoreCrosswalks`); so they walk only among the traffic. Then as `main.js` has it: those
  crossing come first in who is crossing (`movingPeople`: the guided cab holds its pace for
  them and the traffic gives way), they step after the traffic with its tick, they are among
  the crowd's guests (it makes way for them) and the footsteps heard, and they count as in the
  cab's way when it stalls; a new drive starts them over. They are drawn as the view draws its
  guests, each in the look `view.js` gives a person at a crosswalk (a street print where it
  has one for the id): the record's `figures.crosswalk`, after the F line's riders' (one more
  palette row, 426). A Node test drives the whole course with the game's own crosswalks made on
  the whole city beside the record's, and finds every one of them the same on every tick, and
  the drive itself the same as on the whole city; another lists those in sight as the view
  would along Beach St to Marina Blvd (up to 7 at once).
- **The walkers of the side streets and the market.** Off the promenade the web game has people
  walking the side streets' pavements, two to a 64 m square of kerbs, each up and down a clear
  stretch of their own, and the Ferry Building's market hall has its shoppers and vendors
  (`waterfront/promenade/neighborhood-walks.mjs` and `ferry-shoppers.mjs`, `main.js`
  `neighborhoodWalkers`). They step round the café patios' tables and the bike-share docks,
  which two page layers place as the camera comes near (`patio-layer.js`, `bike-share-layer.js`).
  The core runs the game's own module over the drive's own stream of side-street kerbs with the
  Ferry Building forecourt's apron height, and mirrors the two layers' placing without their
  drawing (`core/walkers.mjs`: the docks planned by the game's `planBikeStations` over the
  stream's live chunks, the patios' probes checked as the layer checks them, the stations and
  the patios' plan from the game's own files). A walk is laid out from its square's strips and
  what stands on them, and the slice holds the city only 160 m either side of the course, so
  further out a square can lay out other walks than the game's: `export-people.mjs` lays out
  every square the drive can stream (609, out to 346 m) on the slice and on the whole city and
  the people record keeps those that are the same (`walkers`: 311 squares, 528 walks), with the
  stations and patios the slice places as the game does (12 of 26 stations near the course and
  15 of 41 patios; the rest are all over 119 m and 421 m off the line). A walker of a square not
  kept, and one whose walk passes a station or patio left out, is stepped as the game steps them
  but not handed on (not drawn, heard or shoved for): every one of those has been more than
  92 m from the cab. Then as `main.js` has it: they step after the F line's riders with the cab
  as their focus, they are among the crowd's guests (`residents`) and the footsteps heard, a
  car the cab shoves stops short of them (`peopleNear`), and the layers update once a tick
  after it with the cab for the camera. They are drawn as the view draws its guests, in the
  look `view.js` gives each by their id: the record's `figures.walkers`, after the crosswalks'
  (435 palette rows). Along the course about 500 of them come by, about 27 at a time within
  175 m (the market's 61 among them at the start). Without a JIT, in Node, the first minute of
  the assisted drive among traffic took 8.5 ms a tick median with them and 7.9 without (40 of
  them at most). A Node test lays out every kept
  square the same as the game, drives three lines past them (the course and 24 m either side)
  beside the game's own module and layers on the whole city and finds every walker handed on
  the same on every tick, the fixtures the same, and those left out from squares not kept; the
  whole-city drives, shifts and shoves above give their cores the game's own walkers.
- **The promenade's dogs and pigeons.** The web game's 29 dog walkers each lead a dog at their
  right hand (0.57 m right, 0.62 m ahead, on the crowd's own ground), its trot moved on by the
  ground it covers (a stride of 0.62 m through the model's 8 trot keys) and eased in and out as
  its walker walks or stops; 18 pigeons in three flocks on the Ferry Building's plaza peck, hop
  1.1 m clear of anyone (or the cab) who comes within a metre and a half and drift home. The
  game does all of it in its view as it draws a frame (`waterfront/promenade/view.js` render),
  so the core mirrors those lines word for word (`core/animals.mjs`, under a drift guard) and
  runs them once a tick after the crowd's step and the walkers' layers, with the cab for the
  camera and the people it lists all round the cab (the view lists those its camera sees;
  `shyOf`). Each kind is all shown or none, as the view shows its two meshes (any of it within
  175 m). The shapes are the game's own, merged as the view merges them: the scene exporter
  runs `view.js`'s own `flatten` (read out of its text) over `walking-dog.glb` and `pigeon.glb`
  with three in Node (`tools/game-animals.mjs`) and writes `animals.fcm`: each kind's standing
  shape and each key at full weight (6,430 and 194 triangles), coloured by a palette picture,
  the dog's coat its first part. The game's shader mixes the keys by each instance's weights
  and tints the coat by the dog's colour; RealityKit has neither, so the app
  (`AnimalFigures.swift`) gives each dog in sight a low-level mesh of its own and writes it at
  the dog's own trot weights each drawn frame its trot moves (the kit's `AnimalShape.write`,
  the standing shape plus each weighing key's offset as three morphs it: the pose the game's
  shader draws), the coat in one of three materials, and a dog within 70 m stands on a shadow
  as the game's has a contact shadow. A pigeon only stands or pecks, so it shows one of those
  two made poses. Until Dec 23 a dog showed the nearest of 33 made poses (standing, and the trot
  at 16 steps round, half and fully eased in), up to 71 mm off the game's pose as its trot eased
  in and 42 mm at a full trot; a dog waiting for a mesh of its own (two are made a frame at
  most, and one leaving sight hands its mesh on) still does, and so does every dog with
  `-blendFigures NO`. Along
  the course at most two dogs are within 175 m at once; the pigeons are in sight for the first
  half minute. Without a JIT the animals add 0.1 to 0.5 ms a tick in Node (each animal's ground
  is looked up again only when it moves, and the list of people is made only while a pigeon is
  within 62 m of the cab). `-animals NO` leaves them out.
- **The groups in the parks and along the drive.** The web game fills Marina Green and Golden
  Gate Park with groups of people doing things together (`waterfront/park-life/`: picnics,
  frisbee, tai chi, kites, a drum circle, a band at the bandshell and its crowd, skaters on the
  car-free road, dog walkers, ducks at the lake) and, since Dec 22, the whole drive too: the
  plaza across The Embarcadero from the Ferry Building (a juggler, a stand-up, tourists taking a
  picture of the clock tower, someone pacing on the phone), the acts beside the sidewalks every
  105 m of the ten-minute drive (`street-acts.mjs`: buskers with a crowd, tour groups behind a
  guide's flag, a line at a cart, street dancers, friends on the steps), small groups on the
  sidewalks of the city's main streets (`town-acts.mjs`) and people fooling around
  (`silly.mjs`: roller-skate trains, a conga line, a chase after a giant banana, a duel with
  baguettes), the east lawn of Marina Green, East Beach, the grass by Mason Street, Crissy
  Field's old airfield and the yard in front of Fort Point; 3,347 groups in all, placed by
  `places.mjs`, each with its own activity's frame (`activities.mjs`), turning, waving and
  cheering at a car going by and backing off from one that comes up their lawn (`react.mjs`),
  posed by its rig (`rig.mjs`) and coloured as `near-bodies.js` lookLike colours their figures (the
  clothes, hair and skin of the crowd body each would wear); the nearest 20 within each group's
  own reach (520 m; 190 m for a sidewalk act, 150 m for a town act, 140 m for a silly one) are
  live, the ones farther than 62 m take every third frame (every fifth past 110 m), and all of
  them sleep while every group is more than 900 m off. The grown-ups near the cab are handed to
  the crowd's tumble as the game hands them (`promenade.state.others`): they step aside, leap or
  roll off the bonnet, and a bike whose rider was thrown lies where it fell; a child, a stroller
  or an animal is never touched (they step 2.8 m clear). The sidewalk acts stand on the kerbs'
  stone top, as main.js's `sidewalk` has them. The page's own per-frame step (`index.js` update:
  the list of places looked through every 20 frames, the groups' clocks, the stare, the
  reactions, the backing off, the tumbles, the ground under each) is mirrored in
  `core/park-life.mjs` under a drift guard;
  everything else is the game's own modules, `figures.js` included: its person, dog and duck
  drawing runs in the core with a `put` that keeps each part (its shape, basis, place and
  colour) instead of filling three's instance buffers. Along the opening course and the whole
  park ride the drive's parts are the game's own index.js's, built for Node and run beside it
  (`tools/game-park-life.mjs`), shape for shape in its drawing order, every matrix and colour
  within float precision: along today's course, ride to Fort Point and Wharf course 39
  activities on eight venues, up to 20 groups and 2,601 parts at once. Every group the drive
  comes near stands on ground the slice holds. The headset's eye is all round, so no sidewalk
  group waits for being out of the picture (the game's `behind`), and the game's skinned near
  bodies for the nearest adults (within 26 m at speed, 60 m slow) stay figures here (the README's
  gap list). The shapes are the game's own geometry code run
  in Node and welded (`park-figures.fcm`, 12 shapes with their vertex colours, in the game's
  figure finish, roughness .82, and its hair's, .6). The game draws each shape once for the
  whole park, an instance a part, its shader moving the corners by the instance's matrix and
  colouring them by its colour times the vertex colours; RealityKit on visionOS has neither, so
  the app (`ParkLifeView.swift`) draws each live group as one low-level mesh, every part a copy
  of its shape's corners (the kit's `ParkGroupMesh`), moved after each tick as three's shader
  moves them (the normal over each column's squared length, then the columns; a limb's basis is
  left-handed, so its triangles turn round with it and the inside of a limb shows where the
  game's does), with a palette picture of the group's colours, two materials, and a grounding
  shadow in place of the game's contact shadows. The core tells the app the groups only when they
  change (`parkLifeVersion`) and their parts each tick (`parkLifePoses`, 12 numbers a part).
  Without a JIT the park adds 2.2 ms a tick in Node by Marina Green and 4.6 to 5.4 ms in Golden
  Gate Park; the app moves up to about 235,000 corners a tick there. `-parkLife NO` leaves the
  parks empty.

  Their props are the game's too (`waterfront/park-life/props.js`: blankets, baskets, plates,
  cups, sandwiches and watermelon at the picnics, frisbees, hoops, tennis balls in the games, a
  djembe, guitar, sax, drum kit, amp and mic stand with the band, bikes, strollers, laptops,
  cameras on tripods, bubble wands and their bubbles, an easel with its "TAM $4T" hockey-stick
  chart, a kite and its string, headphones at the silent disco; along the drive since Dec 22 the
  acts' guitar cases, speakers, carts, guide flags, roller skates, giant bananas, banana suits,
  baguettes, rubber ducks and flamingos). index.js's placing loop (the hand-sized ones left out
  past 120 m, a prop held in a hand or worn on a head placed from the member's joints, a skate
  turned and tipped with its foot, a kite string from a hand to the kite, a bike going where its
  rider is pushed and lying on its side where its rider was thrown) is mirrored in the core with its lines
  pinned; the rest is props.js's own `Props` methods (`add`, `addMatrix`, `headphones`, `line`,
  `write` with its tints) run with stand-ins that keep each instance's matrix and colour, and
  `headphones.js`'s own fitting. Along the course, the ride to Fort Point and the Wharf course
  they are the game's own index.js's, kind for kind in its order (124,064 compared, worst
  2.4e-4; 39 kinds; at most 58 at once). The export welds the game's own shapes into `park-figures.fcm` beside the figures in
  the game's finishes: the props' (roughness .7, metal .05, both sides), the headphones' glow
  (unlit), the bubbles' film (its rim shader read for its colour and the opacity it has on the
  mean across a bubble, .12, see-through and writing no depth), the chart board (the game's
  canvas captured in Chromium, `tools/capture-park-art.mjs`, `Resources/ParkArt`) and the kite
  strings (the game's 1-pixel lines as a cord 12 mm across, at the line's colour and .8
  opacity); each kind's tints are read from props.js's `write`. The core hands over 14 numbers a
  prop each tick (`parkPropPoses`: kind, tint, basis columns, place; a string's basis runs it
  from hand to kite), and the app (`ParkPropsView.swift`) writes all of a tick's props into one
  low-level mesh of fixed room (120,000 corners; the busiest frame along the drive takes about
  24,000), as the kit's `ParkPropMesh` poses them, its triangles grouped by finish, over one
  palette picture of every kind's colours in each tint. `-parkProps NO` leaves the groups
  empty-handed. Approximations: the bubbles' rainbow rim is one even film, and the strings are
  cords, not lines a pixel wide. The nearest grown-ups wear the game's skinned bodies since Jan 1
  ("The park's groups and street acts in bodies", below). Not carried yet: the Panhandle's own
  park and the dusk lamps.
- **Marina Green's kites.** Over the Green the game flies nine show kites (`waterfront/marina-
  boulevard/index.js` `createKites`, made with the boulevard by `marina-houses` on any quality
  but low): diamonds, deltas, a box and sleds on long lines from stakes with reels, each where
  `kites.mjs` `kitePose` puts it at the page's clock, its line sagging in eight segments, the
  deltas' two tails and the others' one streaming downwind with a wave along them; the
  boulevard's update flies them within 1,700 m of the Green (not at night) at most 40 times a
  second. createKites' update and the boulevard's are mirrored in `core/kites.mjs` under a drift
  guard (the rest is the game's own `kites.mjs`), stepped on the drive's clock with the cab for
  the camera as main.js hands the boulevard its camera; against the game's own createKites built
  for Node (`tools/game-kites.mjs`) over ten minutes of its clock every kite's place and turn,
  every line point and every tail corner are the game's within float32 (worst 2.4e-4 m). The
  export (`kites.fcm`) welds each kite's own geometry from the game's `kiteGeometry` and the
  stakes and reels from the game's own builder, in the game's finishes: the cloth (both sides,
  roughness .78, no metal, a third of its colour glowing through as its shader's `kiteGlow` adds
  it in clear weather), the stakes' (.8) and the lines' (.72 see-through). The core hands over
  14 numbers a piece as it does the park's props (`kitePoses`: the nine kites, the tails as a
  ribbon piece from node to node, eight cords a kite, the stakes; 226 pieces), and the app draws
  them with the same `ParkPropsView` and kit `ParkPropMesh` (one low-level mesh, about 1,800
  corners). The game's lines are a pixel wide wherever they are; a cord 4 cm across is less than
  a pixel past 80 m, so the app widens each cord to a pixel of the headset (half a milliradian)
  from the eye at its middle (`ParkPropMesh.Cords`). Approximations: a tail's colour turns
  halfway between two nodes where the game's blends along that piece, and the lines are lit
  cords, not lines. `-kites NO` leaves the sky over the Green empty. Picture (the game's own page
  and the desk preview from one camera): `/mnt/project-files/visionos/marina-kites-game-vs-vision.png`.
- **The grass blades near the cab.** On the photographed lawns and planted beds the game grows
  blades of grass round the car (`waterfront/landscape/blades.js` `createBladeField`, made on
  high quality): `turf.mjs` sows tufts in 8 m chunks of each site's turf raster, each with its
  rank, turn, height, width, lean and the photograph's colour under it; the field keeps, of the
  chunks within 41 m, the tufts whose rank the distance still keeps (`keepAt`: all near the car,
  ever fewer away from it), makes its list again each time the car moves a metre, and draws each
  tuft as a six-blade clump whose vertex shader bends, sizes and fades every blade (lying down
  under the car's body, a pixel wide or more from the camera, leaning out from the clump) and
  whose fragment shader colours it from the turf's colour, darker at the root, lighter at a tip
  that varies blade by blade. Generating the chunks costs 1.5 to 8.5 ms each even with a JIT, so
  the app does not grow them: `tools/capture-turf-tufts.mjs` runs the game's page and records
  every tuft its own field ever keeps with the cab anywhere on the drive's streets (each way's
  line from its start to its end, out to half the street's width; 155,692 tufts from Crissy
  Field's lawn beside the Fort Point ride, Marina Green, the Great Meadow, Upper Fort Mason and
  Pier 39's west park), and the game's own field built for Node (`tools/game-blades.mjs`) keeps
  from them exactly what the page's kept at all 606 points
  along the ways (the same tufts in the same order). The scene carries them (`grass-tufts.bin`,
  28 bytes a tuft) with one picture of the fragment shader's colours by leaf (the tufts' 256
  leaf colours, k-means in sRGB, worst 7.4 steps), blade and height up the blade (`grass.fcm`:
  the game's roughness .88, no metal, its specular light off). The kit's `GrassField` keeps them
  as the game's field does and `GrassBladeMesh` stands each blade where the vertex shader puts
  it; the app's `GrassBladesView` writes them into one low-level mesh each time the field makes
  its list again (at most about 2,500 tufts along the drive: 13,000 blades, 64,000 triangles).
  Approximations: the wind's sway stands still at the clock's 0 (the blades as one frame of the
  game's wind), each blade is wound toward the eye so RealityKit lights the side seen with the
  game's one upward normal, and a lawn driven onto off the street shows only the tufts the
  streets see. `-grassBlades NO` leaves the lawns bare. Picture (the game's own
  page and the desk preview from one camera at the Great Meadow):
  `/mnt/project-files/visionos/great-meadow-grass-game-vs-vision.png`.
- **The thatch darker among the blades.** Where the field draws blades, the game's coastal shader
  darkens the lawn under them (`coastal-shader.mjs` `amongBlades`: the colour times
  (0.7, 0.76, 0.66) by the turf, whole within 14 m of the car and gone at 40 m), so the blades
  stand out from a darker thatch. The app's lawn is a baked picture with no shader, so the app
  lays a see-through layer over it near the cab. `capture-coastal-ground.mjs` now draws each site
  twice: the colour as before (byte-identical) and the shader's own `turf` (the turf raster less
  the shore, `coastal-<site>-turf.png`), and records each site's mean turf colour under it. The
  scene (`thatch-scene.mjs`: `thatch.bin`, 450 KB, and `thatch.fcm`) carries, near the drive's
  streets, each site's lattice as the city draws it (the game's 10 m cells, since Dec 30 in the
  2.5 m parts `landscape/patch.mjs` lays a cell in where the ground is not flat, heights with the
  site's raise, smooth normals, which triangles are drawn; where a flat cell meets one in parts the
  lawn shades the shared side from two normals, and the layer, one normal a point, keeps the parts'
  own: up to 13° from the lawn under it in that strip by Crissy Field's banks) and a grid of the turf the eye sees
  (turf x outline x what a site drawn over it leaves), cut about to the photograph's texel (0.5 m
  at the Great Meadow, 0.625 m at Upper Fort Mason, 0.71 m at Marina Green). The kit's
  `ThatchShade` (and `core/thatch-shade.mjs`, the same sums) cuts each lattice triangle into that
  grid on the same diagonal, so the layer lies on the lawn's own planes 5 mm up, and gives each
  corner the turf seen there times the game's `amongBlades` as its u in a 256-step ramp picture
  (opacity .34 times it). Its colour is the site's mean turf colour times
  (1 - (1 - shade) / .34): over a lawn of that colour the layer darkens exactly as the game's
  mix does, over other colours within a tenth of their difference from the mean, in the lawn's
  own finish. The lawn writes depth and RealityKit sorts see-through models itself, so the
  layer and the city's squares that carry the lawns share one `ModelSortGroup`, the squares
  first. The app's `ThatchShadeView` makes the layer again each metre the cab moves (the game
  moves it every frame; a metre moves its opacity by about two hundredths at most): up to 17,000
  triangles by the Great Meadow. `-thatchShade NO` leaves the lawn as photographed. At the
  desk the lawn near the cab at the Great Meadow went from (62, 78, 52) to (54, 71, 46) in its
  darker third against the game's (44, 57, 34); the rest is the desk preview's light, darker and
  bluer than the game's everywhere there. Picture (the game, the preview before, the preview
  with the layer): `/mnt/project-files/visionos/great-meadow-thatch-game-vs-vision.png`.
- **The Marina trail's paint.** The game paints the shared path along Marina Blvd and on west in
  its own shader (`marina-trail/view.js` `trailPavement`: the asphalt scan, then a worn yellow
  centre line in 2.12 m dashes every 7.5 m, drawn in place of the scan's colour) and stamps bike
  symbols on it (one instanced 0.81 x 1.48 m plane, 16 of them by the drive). The scenery
  capture took the paving's shape but drew it with the scan alone, and left the symbols out (an
  unnamed mesh). Scenery format 7 draws the paving's own material, shader and all, once into a
  1024 x 1024 picture of its uv square (the shader's colour read out before the light, where the
  game's lines after the scan are done: `TRAIL_READOUT`), which the pack carries as PNG and the
  paving's three pieces now wear; it names the symbols' plane by its size (`TRAIL_MARKS`) and
  takes them as the game draws them (see-through, cut, no depth writes: blended without depth in
  the pack). The same pass reads the paving's top at its inner and outer edge every 2.5 m
  (1,445 section lines, `scenery.json` `trail.sections`, standing within 0.25 mm of the game's
  own trail, the page's corners being float32), which the trail's riders below ride on.
- **The Marina trail's riders.** The game rides 26 cyclists round the trail, a lane each way with a
  turn at each end (`motion.mjs`), each easing to a pace that is safe past the cab, the people
  on foot and the bikes ahead (`riderSpeed`), and hands the eight nearest within 155 m of its
  camera the bikes it pools (`view.js` `createTrailLife`): each bike in one of three frame paints
  and two helmets, the rider one of two runner bodies pedalling (`bikes.js`: its Pedal clip, 21
  keys a turn, set to the rider's phase), the wheels rolling, the cranks and pedals turning
  and a soft contact shadow under the tyres. The drive core runs the game's `motion.mjs` itself
  and mirrors the update (`core/trail-life.mjs`, under the drift guard), on the trail made again
  from the game's own points (`alignment.mjs` `makeMarinaTrail` on the game's route and roads, run
  in Node) and the paving's heights as the scenery capture read them; the app hands it the record
  once (`trailLife`) and reads the bikes each frame (`trailBikes`: place in the pool, rider, foot,
  heading, phase, roll). The scene carries the bikes' parts in the game's geometry and finish
  (`trail-bikes.fcm`: vertex colours over a palette picture, rough .67, metal .13; the shadow the
  game's canvas drawn on its plane, unlit and see-through without depth), each body skinned
  (`cyclist-<n>.fcm` and `.skin`, the runner model's own pictures and finishes) and the clip's
  keys (`trail-pedal.json`). The kit's `CyclistPose` poses the bones as three.js's mixer does
  (the keys either side of the phase's share of a turn, turns by `slerpFlat`, the root's place
  mixed and the nodes above the pelvis after it), puts the helmet at its point on the head as
  posed now and turns the wheels, cranks and pedals; the app's `TrailBikesView` draws the pool
  (one skinned mesh a body, `jointTransforms` each frame, the frames and riders grounded by the
  system's soft shadow). The riders ride on through every new drive, as the page's do from its
  load. Not carried: the frames' sun
  shadows (the contact shadow and the system's grounding stand in). `-trailRiders NO` leaves the
  trail empty. The desk preview
  draws them too (`preview-scene.mjs`: posed and skinned as `CyclistPose` and RealityKit do;
  `--trail-match=<rider>,<x>,<z>` rides on until a rider of a game shot is where the shot has
  it). Beside the game's own page from one camera by Marina Green, waiting there for rider 24
  to pass: the same rider on the same orange bike in the same orange shirt and red helmet, at
  the same place and pedal stroke (`/mnt/project-files/visionos/marina-trail-rider-game-vs-vision.png`).
  The gaps in that picture are other systems': the preview draws no walkers or dogs and only
  the mid car models, the lawn's light is the preview's, and its grass and thatch go by the
  camera, not the cab, so a camera on the lawn sees only the tufts the streets see.
- **The trail's kite fliers.** The same view stands two people on the lawn beside the trail, each
  watching a diamond kite on its line over their head (`view.js` `createKites`): the kite swings
  on the trail's own clock (across and up and down a little, rolling), its line runs from the
  flier's hands by a point halfway to the kite, and both are drawn while the camera is within
  160 m of the flier. The fliers are among the crowd's guests (main.js `guests`), so the crowd
  walks round them and the view draws them in the looks it picks by their ids. The drive core
  stands them on the game's ground and swings their kites with the riders (`core/trail-life.mjs`,
  mirrored under the drift guard and held to the game's own `createKites`), lists them among its
  guests (their looks in the people record after the walkers', `figures.fliers`) and packs the
  kites as the Green's are (`trailKites`: each kite, then its line's two pieces); the scene has
  the game's own wings in their colours and finish (`trail-kites.fcm`: rough .8, both sides, no
  glow) and a piece of line (unlit, see-through, the line's colour), and the app draws them with
  the Green's kites' view, the lines a headset pixel wide. The course ends 218 m short of the
  first flier, so they are seen on the park ride after a paid finish, which passes 19 m from one
  and 79 m from the other. `-trailKites NO` leaves the fliers holding nothing.
- **The nearest people as the game's own bodies.** The game draws the fourteen people nearest
  its camera within 64 m (70 m for one already drawn so, 80 m for the fare's rider, who comes
  first) not as the humanoid figure but as one of its skinned crowd bodies (`promenade/view.js`'s
  near tier: `CrowdHumans` with the thirteen `RIDER_FILES` bodies, their clips played by
  `PlayerBodies`: idle, walk and run by their pace, the dodge clips while they get out of a car's
  way, and the activities the view asks for, a hail's wave, waiting, looking about, chatting and
  the walking gaits, each blended into the next; the shoes kept on the pavement by `HumanFeet`;
  the head turned to a passing cab, and to a horn, by `glances.mjs`). Here the core runs the
  game's own `CrowdHumans` and `PlayerBodies` (`core/near-bodies.mjs`, the view's choice of who
  gets a body mirrored under a drift guard) on stand-in bodies: each has its clips' names and
  lengths but no bones (`tools/game-near-bodies.mjs` reads them from the game's files), so the
  game's mixer decides each tick which clips play, at what time and how heavily, and the eased
  way the body faces, at a cost a core without a JIT can afford (0.75 ms more a tick at the
  start in Node `--jitless`; the bundle grows from 1.47 to 2.0 MB with the three.js parts these
  need). Those people leave the figures' list (`peoplePoses`), so no one is drawn twice.
  `export-scene.mjs` writes every body's clips, the game's own keyframes, to `near-clips.fcclip`
  (4.7 MB: 13,392 tracks, a million floats) and the core's record of them to `near-bodies.json`;
  the bodies are the cab rider's files (`rider-<body>.fcm` node `rider` and its skin), whose
  joints are the clips' bones in order. The kit's `NearPoser` poses the bones from the core's
  list as three.js's mixer does (its interpolants, `slerpFlat`, `PropertyMixer`'s blend toward
  the rest when the weights fall short of one), lifts the body as `HumanFeet` does (its shoes'
  vertices skinned, the lowest kept 4 mm above the floor, at most 25 cm) and turns the head as
  `glances.mjs` does, on the game's thread; between two ticks the loop mixes the poses. The app
  (`NearPeople.swift`) makes each body's skinned mesh once, before the drive, and moves each
  person's model through `jointTransforms`, on the system's grounding shadow where the game
  draws its contact shadow. `tools/near-pose.mjs` is the same posing in JavaScript: over 600
  ticks of the cruise it leaves every bone of every body where the game's own bodies, loaded
  with their real bones in Node, have them (turns to 6e-8 rad, the lift to 1e-7 m) and 46,652
  skinned vertices within 0.1 micrometre; the Swift tests hold `NearPoser` to the same
  record (`reference-near-bodies.json`). `-nearPeople NO` draws everyone as a figure. Not
  carried: the game's dyed clothes (one of seven dyes a person, `wardrobe.mjs`, by a shader:
  everyone in a body wears its own colours), portraits, the blend of a
  fare's rider's getting out into their walk (below), a floor under each shoe (the game reads the ground under each shoe's cell; here one floor a
  body). Each body's pictures are loaded a second time
  for the bodies the cab's rider wears too.
- **The joggers in their running clothes.** Among those fourteen the game's joggers (86 of the
  crowd, on the promenade and the Marina's paths) take no crowd body but one of ten runner
  bodies from the view's second `CrowdHumans` (`promenade/runners/index.js` `createRunnerBodies`:
  Rocketbox runners in singlets, tees, tanks and tights, each person keeping one for life, the
  two Marina kits the crowd hands its own and `characterFor` the rest), played by their own idle,
  walk and run and the dodge clips at the speed its `drawSpeed` gives (a runner easing behind
  someone keeps its stride down to 1.85 m/s and walks only below it), with no activity, glance,
  portrait or dye; the far figure already wears the same runner's colours (`runnerVatLook`). On
  the reference cruise a jogger is within the 64 m about a third of the time. Until Dec 23 the
  app left a jogger a figure there, as the game does only while its runner bodies load. Here the
  core runs the game's own `createRunnerBodies` beside the riders' bodies (`core/near-bodies.mjs`,
  the view's `w.jog?runners.add(...)` branch mirrored under the drift guard; a jogger takes one of
  the fourteen as in the game), on stand-ins with the runners' clip names and lengths; a jogger's
  row names body 13 and on (`RIDER_FILES.length` + the runner's place, CORE_VERSION 50). The scene
  carries each runner as the compacted crowd avatar draws it (`runner-<id>.fcm`, node `runner`,
  and `.skin`: the model's own pictures and finishes, both sides; about 8,000 triangles and
  1.3 MB a body) and their clips after the riders' in `near-clips.fcclip` (4.7 to 7.5 MB); one
  runner carries a bone under its root that no clip moves and no vertex follows (`neutral_bone`),
  left out so that each skeleton has one root. The kit poses them with `NearPoser` and the app
  draws them with `NearPeople` as it draws the other bodies, each in its own node. Beside the
  game's own runner bodies over the cruise's first 58 s (two joggers in tee-orange and tee-teal
  pass 56 s in) every clip, time and weight is the same and every bone and skinned vertex where
  the game's are (turns to 4e-8 rad, vertices to 2e-13 m).
- **The fare getting into and out of the cab.** In the game a rider at the kerb does not vanish
  into the seat: `waterfront/boarding` takes the body the occupants seat (the rider's own of
  the thirteen `RIDER_FILES` bodies) and, on the open crossover taxi, walks it to the curbside
  rear door, takes the handle and swings the door open, steps into the opening, sits, brings one
  leg in and then the other and pulls the door shut; at the drop the rider steps out through the
  same door the same way back (`boarding/door-move.mjs`: `vehicle.js` hands the boarding the move
  through the car's own door, `readDoorMove`, and `main.js` hands the crowd the same move, whose
  rider then gets in by `door-in` and out by `door-out`; the boarding record carries the door's
  measures and its seat's hip, and the core runs the game's `doorMove` on them). Each frame main.js asks it for the rider's
  state and time (`cab.boarding.update(dt, {id, mode, t, groundY, handoff})`), and it poses
  every bone by keyed poses, two-bone IK for the legs and arms, a reach assist that bends the
  knees or the back for a handle a little out of reach, and a duck under the roof's edge. Here
  the core runs that same `createBoarding` (`core/boarding.mjs`) after each tick of a shift,
  with the crowd's passenger, the cab's sprung body placed as `vehicle.js` places it
  (`placeVehicle` with the crossing's drop) and the rear door swung as `vehicle.js` swings it
  (the model's own open angle times the passenger door's fraction, which the hand follows). It
  runs on stand-in bodies: `tools/game-boarding.mjs` loads every body through the game's
  occupants and keeps its tree of nodes down to the bones, its standing and seated poses, and of
  its skins only the vertices the boarding's rig measures (the left shoe's lowest point and the
  head's outline in 13 directions, 1 to 14 vertices a skin), checking that the rig the game
  builds from the cut body is the rig it builds from the whole one, number for number
  (`boarding.json`, 0.69 MB). The core gives back every joint of the rider's skin, the top joint
  in the cab body's frame (`boardingPose`); the app's `CabRider` shows that body's skinned mesh
  with those `jointTransforms` while the rider gets in or out, mixed between two ticks as the
  near bodies are, and puts the seated pose back once they sit. In Node, for all 13 bodies and
  all four ways in and out (board, alight, door-in, door-out), every bone of the stand-ins is
  the game's own body's to the last bit, and on the reference shift the core's rider is the
  game's boarding on the game's body, tick for tick; the rider's skin posed by those joints lies
  where three.js draws the game's body to 2e-8 m. It costs about 1.7 ms a tick in Node
  `--jitless` while someone gets in or out (none otherwise); the bundle grows from 2.0 to 2.16
  MB. `-boarding NO` leaves the rider unseen between the kerb and the seat, as before. Getting
  in starts from the walker as last drawn, as in the game (`boarding/handoff.mjs`: the promenade
  keeps the fare's walker each frame it draws them, and the boarding blends out of that pose over
  its first 0.3 s, `BLEND_IN_S` of the boarding's own time, four ticks on the reference shift):
  the walker's bones are posed by the app (the near bodies), so on each tick the rider comes to
  the cab the loop hands that near body over to the core (`NearPoser.walker`: where its root
  stands and each bone, as the game's handoff keeps them, `boardingWalker`), and the game's own
  boarding takes the last one. Without it the body would jump from the walker's stride to the
  boarding's first pose: 20 cm at the feet and 17 cm at the hand on the reference shift. Not
  carried: the other way, the walker blending out of the boarding's last pose over 0.35 s at
  the kerb (the two are about a centimetre apart there), and the body's place follows the tick's
  cab and springs rather than the drawn body's filtered springs (the cab stands still at the
  kerb, so they agree to within the filter's settling).
- **The tyres' marks and a controller's pulses.** In the game a sliding tyre lays a dark
  stripe of rubber on the paving, and a loaded one presses one into turf, sand or marsh, each
  fading over the last five of its 32 seconds (`waterfront/tire-trails.js`: a ring of 1,280
  quads in one mesh, six vertices a quad, a colour and alpha a vertex, a 32 x 1 canvas giving
  the stripe its soft edges; main.js ticks it with `tire-feedback.mjs`'s patches right after the
  collision jolt and empties it when the cab is put back or the drive restarts). And while a
  controller drives, a knock, a kerb strike or a hard landing plays a pulse on its two motors
  (`gamepad-feedback.mjs` `impactFeedback`, `playEffect('dual-rumble', pulse)`), then none for
  six ticks. Here the core runs the game's own `createTireTrails` (`core/tyre-marks.mjs`, with
  the real three.js and a stand-in page for its two little canvases) and `tireFeedback` on the
  same tick, watches the only three writes the view makes to its ring (`position.setXYZ`,
  `color.setXYZW`, `color.setW`, under a drift guard) and gives the app just the quads that
  changed (`tyreMarks`, read when the frame's `marks` moves); it plays `impactFeedback` by
  main.js's rule (`gamepadDriving`: on once the stick steers or RB, LT or RT is pressed, off
  while keys, the panel or the assisted driver drive) as a `rumble` event. The app draws the
  quads in one `LowLevelMesh`, a part a colour, unlit and blended on both faces as the game's
  `MeshBasicMaterial` is, the stripe's edge and each quad's alpha read from one 32 x 256 opacity
  picture painted from the game's gradient stops; a pulse plays through Core Haptics on the
  controller, the heavy motor in its left handle and the light one in its right (the stronger
  one on the whole controller when it has no handles). In Node, over the whole test drive (20,232
  ticks, up to 1,078 marks at once, emptied three times), every number of every mark is an
  untouched copy of the game's view's own, to the bit, and the 19 pulses are those main.js
  plays; the Swift tests replay the drive's first 45 s under JavaScriptCore against Node's
  readings (`reference-tyre-marks.json`). `-tyreMarks NO` keeps the road clean, `-rumble NO` the
  controller still. Not carried: the spray off wet paving (the drive is dry, so the game throws
  none either). A small difference: on a tick a flipped cab
  is put back, main.js returns before ticking the marks and the core ticks them, then empties
  them as main.js does, so only the 0.3 s rhythm of the fading moves on by a tick.
- **The soil the tyres throw** (since Dec 23). On soft ground the game's tyres lift what is
  under them (`contact-effects/soil.mjs`, from each patch's surface, load, work and slip):
  clippings a rolling tread flicks off and whole grass blades a working tyre tears from turf,
  clods of earth, sand or marsh mud where a tyre shears the ground; each flies, tumbles, bounces
  once if it is a clod, lands, rests and fades into the turf colour. `soil-view.js` draws them as
  three instanced meshes, one a kind, sized to the soil's pool of 720 (a pinch of three crossed
  strips, an 11 cm bent blade, a 2 cm icosahedron; lit, the grass two-sided, no shadows cast),
  each bit's matrix and its colour from a small palette set per bit. The core already ran the
  game's soil with its marks; it now reads the game's own view after each tick that moves the
  soil (`core/tyre-marks.mjs`): every drawn bit's instance matrix as the view set it, and its
  colour as a row of the view's palette and that row's share against the turf colour the view
  fades a resting bit to (`tint.lerp(turf, 1 - fade)`). The rows and the turf colour are the
  view's own: a second copy of the view, given bits of every kind, ground and tone, is read once.
  The app (`TyreSoilView.swift`) writes every bit into one low-level mesh as three's shader moves
  an instance's corners (the kit's `TyreSoil`: the matrix on the shape's corners, the normal
  over each column's squared length, then the columns), a part a kind in that kind's finish,
  each bit's uv picking its colour from one palette picture: a row of the picture a palette
  colour, its two texels that colour and the turf's, filtered between them at the bit's share,
  which is the view's own mix. A grass bit is written twice, its back turned round with its
  normal turned over, as three's two-sided lighting turns a back face's. In Node an untouched
  copy of the game's view fed the same tyre patches draws the same bits as the core reports,
  each matrix to the bit and each colour within float32's rounding: over the soil's drive
  (`SOIL_DRIVE`: the test drive, but slower across the Embarcadero Plaza after its put-back, so
  that it lands on the lawn by Market St, up to 146 bits at once; since Jan 1 the test drive's own
  dash flies over that lawn) and, held on each soft ground, a pool of 720 flying, resting and fading into the turf
  (every one of the palette's 19 colours drawn). Here the bits are posed once a tick, where the
  game draws its view once a frame between ticks no differently; a clod receives the sun's
  shadow, which the game's earth does not. `-tyreSoil NO` leaves them out.
- **The reset prompt.** When the car is in trouble the game says so in the middle of the screen
  and says how to put it back (`waterfront/reset-hint`): flipped (on its side or roof for 2.5 s,
  or counting down to the game putting it back), and in a race stuck (standing still 2 s after
  Go) or off the course, each with the seconds before the car is put back by itself; the words
  name the control in use ("Press R to reset", "Press D-pad ↑ to rejoin the race", or on a touch
  screen a Reset button over "Stuck · auto reset in 1.1 s"), and the first three prompts on a
  device carry a one-line tip, the count kept under the game's own key (`fogcity.resetHint`). A
  big crash does not prompt (the game has that off). Here the core steps the game's own
  `reset-hint.mjs` once a tick where main.js calls the view's `update` (after the collision jolt,
  before a put-back), asked what main.js asks: the race's help while it races, the player driving
  unless the assisted driver has the wheel; the frame carries why, the seconds left and the tip,
  and `resetHintWords()` the game's words for all three controls. The app shows the prompt on the
  dashboard as the game draws it (dark card, yellow edge, the game's colours), worded for the
  control last used: driving by look and pinch it is a Reset button, as on the game's touch
  screen. A controller's D-pad up now resets, as the game's does (`RESET_HINT.padButton`; Y still
  does too), and what the device remembers is handed to the core at the start
  (`DriveCore.keep`). Two changes came with it. A car left standing in a race is now put back,
  rolling, as main.js does (`race.autoRejoin`: 3.5 s stuck or 3 s off the course); before, the
  core put back only a car off the course or on its side. And on the free drive, where the game
  has no such help, the slice's own put-back of a car 3 s off its route (the slice holds the city
  only near the route) now shows the prompt with the race's words for it ("Off the course · auto
  reset in 2.0 s") in place of the line the app made up for it.
- **The fare run round a shift.** In the web game the first fare offered starts a run of five
  fares or five minutes (`waterfront/sticky`, its S1): each passenger has a mood and a line (in a
  hurry, a tourist, a founder on a call, a local, a foodie), a fare clock starts when they are
  aboard, and the pay adds a tip for speed, a tip for style (the drifts, near misses, jumps and
  clean stops of `combo.mjs`) and a smooth-ride bonus, all scaled by the combo (×2 from two moves,
  ×3 from five, ×4 from nine; a crash, a startled walker or a late fare ends it). The extra goes
  into the wallet under its own id, and at the end a card says "2 fares · 4:00", "Shift total
  $153" and "New best!" or the best the device keeps (`store.mjs`, key `fog-city-sticky.v1`). The
  lively layer (`waterfront/lively-fares`) puts on the pick-up and drop-off: the rider's line as a
  film caption, the meter's flourish, the tip popping in gold ("+$38.61", "Tip · fare $57.14"),
  the rating ("★★★★★ Fast!"), the parting line and a "Next fare" tag. Here the core runs the game's
  own `fare-run.mjs`, `combo.mjs`, `store.mjs` and `show.mjs` as they are, and mirrors the glue
  the two page modules keep inline round them (`core/fare-run.mjs`: the frame's combo moves and
  near misses among the traffic, `fareFrame`, `askRider` with its 1.4 s and 6 s asks, `endShift`,
  the panel's words, and the lively layer's frame, read and cues) once a tick after the core's,
  on the tick's own clock. The frame's `run` says whether a run is on or over;
  `fareRunText()` gives the panel and whatever the lively layer shows; `run` events carry each
  cue, move and pay. As in the game the trip meter is hidden while the run is on (its panel has
  the fare clock). The app shows the panel on the dashboard where the trip meter was, in the
  game's colours, and the caption, tip, rating and next tag over the bonnet; VoiceOver hears the
  line, the tip and the rating as each first shows. The app's own end of a shift: once the run's
  card is up the assisted driver asks for no more rides, the cab is brought to a stop when no ride
  is left in hand, and the drive ends on the card (the end card shows the run's words, then the
  shift's rides and the wallet). A ride already booked when the card comes up is still driven and
  paid by the meter, with no tip, as in the game (the run is no longer on); a drive that reaches the course's end first ends the run there,
  as the game's own end would, and keeps its record. Not carried: the sticky's map pin and arrow
  (the dashboard has the way to the stop, as main.js's), its passenger toast and pay box (the
  lively layer hides both in the game too), the notes flying off the tip, the pop and bob of each
  piece, the ride along's stall put-back (`ride-stall.mjs`; the app's assisted cab does not
  stall) and the card's Again, Race and Drive free buttons (the pause card's New shift and End
  drive stand in). The game picks a passenger's mood from the trip's id: the app's ids are
  `vision-1`, `vision-2`, ..., so a new device's first three fares are all "Founder on a call",
  by the game's own rule. At the guided 30 mph pace, with its stops for lights and people, the
  fare clocks often run late, as they would for any driver that slow.
- **The cab's own sound.** Since Dec 24 the web game's taxi sounds through the sound bank:
  `car-sound.mjs` `createCarSound` gives the electric cab `drive-sound.mjs`'s `SoftElectricDrive`,
  which rolls the bank's `motor` loop (level 1.8 times the drive's tone mix, rate .72 to 1.45 with
  speed and a little more pulling) and its `asphalt` loop (the road's roar up to .15, rate .8 to
  1.28) and, once the bank has decoded, mutes its own synth hum and tyre bed; the car's bus adds the
  `pressure` loop under a race's NOS (.21) and the `spray` off a wet road (.19), and steps the whole
  car back to .78 while the radio is heard (`radio.js` `audible`: music playing, a song on its way
  for 12 s, or the host's voice) and to .6 of that under a voice on air (`main.js`
  `carSound.duck(line || radio.onAir())`). Each loop starts from its first frame at level 0, eases
  to its level in 0.045 s and its rate in 0.08 s, and fades in 0.025 s and stops 0.15 s on when it
  falls silent (`sound-bank.mjs` `rollingEffect`). The core runs those modules as they are
  (`core/car-voice.mjs`) on a stand-in audio graph that keeps what is last asked of each param,
  fed as `main.js` feeds it each frame: the powertrain the core already steps, the tyres' loudest
  slide and spray (`tireFeedback`, kept as `main.js` keeps them), whether the cab is on the ground,
  Bay FM's host on air, and no engine at all while the drive is paused or a race holds it (`main.js`
  `silent`: the drive fades out in 0.15 s). The bridge's `carVoice` gives, once a display frame
  after `bayFm`, each loop's level and rate targets with their time constants and its take (a new
  take plays the loop again from its start), then the drive's fade and the bus. The kit's
  `CarLoopMixer` plays them on the audio thread as Web Audio would, every param following its
  target sample by sample, the loops read at their rates between frames and looped whole, motor and
  asphalt through the drive's fade and all four through the bus; `DriveAudio` plays it in place of
  the synth (which stays only for a scene without the bank's loops, as the game's synth is its own
  fallback until the bank has loaded). The four loops are the bank's own clips, decoded and sliced
  as the game slices them (`tools/capture-sound-bank.mjs`, now with `pressure` and `spray`).
- **The NOS's own sound.** Beside the bank's recorded pressure, the web game makes its NOS on the
  fly (`nos-sound.mjs`, the owner's "a little bit cooler" of Dec 24): a fresh burst's valve, crack,
  punch and pressure through a saturator and the street's echo (the bang), the jet that burns while
  the burst does (two fluttering noises, one in each ear, over a rising turbine) from 0.05 s after
  it, a queued burst's smaller surge as it takes over, the purge and three exhaust pops as the burst
  ends, and a dry click for a press on an empty meter; each bang dips Bay FM's music for a moment
  (`main.js` `onBang: (size) => radio.dip(.55 * size)`). The core runs that module as it is
  (`core/nos-voice.mjs`) on a stand-in audio graph, once a display frame after the car's sound, on
  what `race/index.js` `nos()` would tell it: the street meter's burst when the player drives by hand
  outside a race tune, else the race car's, the bursts of both and one count of dry presses
  (`race/index.js` `dryPress`), and nothing while the drive is paused (its jet is cut then, with no
  purge, and burns again when the burst goes on). The bridge's `nosVoice` gives the counts of each
  sound made (a new one is a sound to start now), the jets started, whether one burns and when the
  last began; Bay FM's dip comes through its frame's calls as the radio's `step` (`radio.js` `dip`,
  mirrored in `core/bay-fm.mjs`), which the app multiplies into the music. The sounds themselves
  are the game's, rendered by its own `createNosSound` through its own `frame()` in headless
  Chromium's `OfflineAudioContext` (`tools/capture-nos-sound.mjs`, stereo at 48 kHz, in
  `FogCityVision/Resources/NosSound/`): each one alone as the difference of two renders that differ
  by it only (a bang on a burning jet less the jet alone; the end with its purge less the silent
  cut), and the jet as its first 4 s and then a 2 s loop (its noise, flutter and turbine all repeat
  every 2 s once its glides are done: the loop joins itself to within 4 millionths). The kit's
  `NosMixer` plays them on the audio thread: each new one-shot from its first frame, a new jet after
  its delay running into its loop, and a jet that no longer burns falling as `setTargetAtTime(0, t,
  0.05)` and stopped 0.35 s on, as `stopJet` does (a new jet plays beside one still fading).
- **Bay FM's host.** In the web game Bay FM's host is the city guide: as the cab drives, one
  true fact about the nearest place it has not told yet, in one of two recorded voices (Ray or
  Mack, `waterfront/bay-fm/guide-lines.json`, 88 places and 15 station lines); a station line
  fills a long stretch with no sight; and the game's one voice budget (`voice-budget.mjs`, the
  owner's rule of 2026-11-28) lets at most one line be spoken every 90 s. With the music on,
  a line waits for the song's first bars and never runs into its last 3 s, and the music dips
  under the line and comes back after it. The host keeps quiet through a race's countdown and
  its first 7 s (`race/index.js` `launching`). Turning the host's voice off fades the line out
  in 0.6 s; muting the sound, turning the music off or changing the host cuts it. The core runs
  the game's `radio-host.mjs`, `city-guide.mjs` and `voice-budget.mjs` as they are, with the glue
  of `radio.js`, `grid.js` and `main.js` mirrored (`core/bay-fm.mjs`), on a stand-in audio graph
  that plays nothing and remembers what the host asks of it: the music's level and the voice's
  (each set now, or aimed at with a time constant, as Web Audio's `setTargetAtTime`), a line's
  recording started at a time, stopped or played out. The bridge's `bayFm` takes the app's
  choices (voice, music, muted, away), the music player's place in its song and the chosen host
  once a display frame, and gives those asks and the line on air with its caption ("BAY FM ·
  FERRY BUILDING", then the line, as `grid.js` shows it). The radio's clock stands while the
  drive is paused, as a suspended audio context's does, and nothing new starts then. The app
  (`DriveAudio.playRadio`) plays the asks on its own engine: the levels as Web Audio would run
  them (`BayFm.Level`), a line from the radio-clock time it was started at. The host's lines are
  the game's recordings put through the game's car-radio tone (`radio-tone.mjs`: a 170 to 4,200
  Hz band, a little presence, a compressor and soft saturation, no static) by
  `tools/capture-bay-fm-host.mjs` in Chromium's Web Audio, for the 30 lines this course can use
  from each host (its 15 places and the 15 station lines), and written as AAC (6.5 MB,
  committed under `Resources/BayFmHost`); the scene exporter copies them into the scene with how
  long the game's audio decodes each to be. The music is no longer filtered (the app had put a
  car-radio colour on it; the game puts its tone on the host only). Bay FM plays on while its
  music is off, as the game's does (`bay-fm/live.mjs`, `radio.js` `toggle`): turned back on, the
  core works out with the game's `joinInProgress` where the station's song would be by now (on
  the page's clock, which runs through a pause) and asks the app to join it there, or to move to
  the next song when it would have ended. Not carried: the browser's own voice for a line with no
  recording (the game uses it only with `?robotVoice=1`; every line this course uses is recorded
  for both hosts), and street reactions (the game has no recordings of them).
- **The race's own effects.** In the web game a race shows its own smoke, rubber, sparks and
  flames (`waterfront/race/fx.js`, stepped once a frame by `race/index.js`): a drifting car (the
  player's, Dax's and, while Dax races, the others') trails billows of tyre smoke from its rear
  tyres (`race/tyre-smoke.mjs`: puffs that swell, thin and drift for a few seconds, 760 of the
  player's and 620 of the rest at most); the player's drift lays dark rubber on the road
  (`drift-visuals/skid-marks.mjs`: a ring of 6,144 bands, whole for 6 s and gone by 60 s, laid
  only on pavement as main.js's `surface.kind` says); a hit on a wall or a car above 1.2 m/s
  throws 26 sparks off the side that met it, each a streak along its flight that falls and fades
  in about 0.4 s; and while a NOS burst fires, two flames burn at each car's rear bumper (the
  player's blue, Dax's pink), stretched and flickering more in the burst's first push, with a
  halo at each nozzle and a pool of their light on the road. The core runs the game's
  `tyre-smoke.mjs` and `skid-marks.mjs` as they are, and mirrors the glue `fx.js` keeps round
  them (`core/race-fx.mjs`: the smoke's emitters, the marks' surface rule, the sparks' throw and
  fall with fx.js's own seeded random, the flames' flicker; `race-session.mjs` makes the hit as
  race/index.js does from the car's contact) once a tick after the race's, on the race's own
  clock. The bridge's `raceFx` gives one reading a tick: the puffs (each with its look now), the
  marks laid since the last reading, the live sparks and the two cars' flames; reading takes the
  marks, and the first reading of a race says the ring was emptied. The pictures and shapes are
  the game's own: the scene exporter makes `createRaceFx` on a stand-in page (`tools/game-race-fx.mjs`)
  and writes `race-fx.fcm` (the two cones and the light on the road), the billows' 2 x 2 atlas
  (`race-smoke-shapes.alpha`, 256 x 256) and the rubber's band (`race-skid-mark.alpha`, 64 x 8).
  The kit writes what the game's views write (`RaceFx.swift`: `RaceSmoke` is tyre-smoke-view.js's
  quads, each upright and facing the eye, wider side on to its trail, turned by its own curl,
  thinned near the eye, far off and round the player's car, with the view's rounded normals and
  V8's own `Math.hypot`; `RaceRubber` is skid-marks-view.js's bands; `RaceSparks` and
  `RaceFlames` are fx.js's streaks and flame groups). The app (`RaceFxView`) draws the smoke as
  one mesh lit by the sky, back to front, the rubber as a ring written once a band and faded
  every half second, the sparks as streaks and the flames from the game's cones, halos and light.
  RealityKit takes no alpha a vertex, so each quad's alpha picks one of 16 steps of a picture of
  the billows (the rubber: 256 steps of its band); the game's added light (sparks, flames, halos,
  the light on the road) is drawn as see-through colour; the flame's shader, its knots running
  back along it, is baked into 16 steps of its run. Not carried: the camera's cues (shake, the
  drift's slide and wider view, the boost's kick), the speed lines, the body's lean, the wet
  road's spray (the drive is dry), the bottle's flash and sparks (fx.js's pickup is only called
  from a trailer's hook), the smoke's street-lamp light at night and the low sun through it, and
  the bands' pull toward the camera (they lie where they were laid, 0.18 m over the road).
  `-raceFx NO` draws none; `-raceFxSmoke NO`, `-raceFxRubber NO`, `-raceFxSparks NO` and
  `-raceFxFlames NO` each leave one part out (made to tell which part the simulator's renderer
  stumbles on, below; the flames are not even made then).
- **The bay's boats.** The web game sails 23 boats on its lanes across the bay
  (`waterfront/bay-water/lanes.mjs`: 2 ferries, 2 container ships, 15 sloops and 4 launches,
  each on its own loop or out and back) and draws every one at any distance, bobbing, pitching
  and rolling a little, a sloop heeled and its sails on the side its tack puts them, a far sloop
  or launch grown up to 1.8 times past 1.4 km so it still reads (`boats.js` update, as the
  page draws a frame). By the Ferry Building a catamaran lies at the downtown float, shown
  within 1,750 m of the car (`waterfront/ferries/index.js`); the cove's catamaran is never that
  near the course (1,798 m at the closest), so it is not carried. Those pose lines are in the
  game's views, so the core runs them word for word (`core/boats.mjs`, under a drift guard)
  once a tick on the page's clock (a sixtieth of a second a tick from the core's start; a new
  drive does not set it back, as the page's clock runs on), with the cab's eye for the camera,
  and the bridge's `boatPoses` gives a row a boat: its kind, lane, place, the view's 'YXZ' turn,
  grow and tack. The shapes are the game's own: the scene exporter runs the game's
  `createBoats` in Node (its models from `ferries/model.js` and `harbor/models.js`;
  `tools/game-boats.mjs`) and writes `boats.fcm` (0.22 MB): the ferry (2,040 triangles), ship
  (710), sloop (462), its sails on each tack (52) and launch (466), their vertex colours in a
  palette picture of 39, finished as the view's materials are. The kit composes each boat's
  matrix as three does (`BoatInSight.matrix`) and mixes the boats between two ticks; the app
  (`BayBoats.swift`) draws one entity a boat, the sloop's sails as its children, shown by tack.
  All 24 are drawn all the time, 17,114 triangles. Without a JIT they add 0.08 ms a tick in
  Node. `-boats NO` leaves them out.
- **The air taxis.** The web game flies 24 electric air taxis of its own design over the city
  as ambient traffic, six on each of four closed loops (`waterfront/air-taxis/routes.js`: over
  the Bay, the Pacific side, across the city to Treasure Island and the southern districts), on
  cubic splines on the page's clock, nosing along their path and banking into the turns. Its
  view draws each one within 2,300 m of the camera (`index.js`), the detailed body with six
  turning propeller discs within 440 m and a plain one beyond, the navigation lamps within 740 m,
  every other aircraft of a loop in orange rather than teal (`model.js`). The game's README says
  to look just left of the Ferry Building's clock in the first few seconds: at the start the lead
  Bay aircraft is about 420 m off, near enough for the detailed body. The core flies the game's
  own `routes.js` (`flightPose` over a stand-in for three's Object3D) and copies the view's picks
  word for word (`core/air-taxis.mjs`, under a drift guard), once a call with the boats, the
  cab's eye for the camera; the bridge's `airTaxiPoses` gives a row each in sight: loop, place,
  position, the 'YXZ' turn, near, livery, lamps and the discs' turn. The shapes are the game's:
  the scene exporter runs `buildFleet` in Node (`tools/game-air-taxis.mjs`) and writes
  `air-taxis.fcm` (0.42 MB): both bodies in both liveries (5,032 and 576 triangles), the lamps
  (unlit, 240) and one propeller disc in the game's own turning picture (96 px, unlit and
  see-through) with where the six stand. The game turns the discs' one shared picture; the app
  (`AirTaxiFleet.swift`) turns each disc about its centre, which shows the same since the picture
  is round. Along the assisted drive about three are in sight at once (at most four). Without a
  JIT they add 0.035 ms a tick in Node. `-airTaxis NO` leaves them out.
- **The public art.** The web game draws the public art beside its waterfront drive
  (`waterfront/public-art`): the Promenade Ribbon, the white paving strip with its glass inlay
  down the bay-side promenade from the Ferry Building to Broadway (12 to 16 m off the course's
  line from route metre 110 to 760), draped on the drawn ground; Coralee, the mermaid at Pier ½
  (21 m off at metre 354), and Got Framed, the golden frame at Pier 7 (24 m off at metre 666);
  and, from its loop gallery of the city's Big Art Loop, the works within the drive's sight:
  Echoes and Corpus by the ferry plaza south of the start, Pulse Portal at Pier 27 (17 m off at
  metre 1,340), Desert Shark at Pier 45's plaza (188 m off, seen at its far model) and Launch
  Intention on the Marina Green (just past the finish). The cab and the race's cars meet each
  sculpture's solid circles and each gallery work's contact circles (cut by the game from its far
  model at bumper, door and shoulder height), after the roadside and before the parked cars, as
  `main.js nearbyObjects` asks; and each piece shows its near model, its far one or none by the
  game's own distances with their holds (`index.js update`: the ribbon within 900 m of its line,
  a sculpture's near model within 110 m, its far one within 700; `loop-gallery.js`: 100 and 400 m).
  The slice brings the game's own numbers (`publicArt`: `export-slice.mjs` runs main.js's
  `createPublicArt` on the whole city with `tools/game-public-art.mjs` and checks what the core
  makes of them against the game's own `nearby` at 885,000 places along and across the course and
  round each piece); the core (`core/public-art.mjs`) makes the game's choices, importing
  `geometry.mjs`'s `lodLevel` and `lineDistance` and the ribbon's traced line, the gallery's
  reaches mirrored under a drift guard, and the bridge's `publicArtLevels` gives a level a piece.
  The shapes are the game's: the scene exporter takes the meshes the game's art makes (with the
  gallery's works on main.js's sculpture ground: the south waterfront's decks, China Basin's
  banks, then `roadGround`) and writes `public-art.fcm` (3.35 MB, 85 colours in one palette
  picture): the ribbon's paving and glass (4,320 triangles, in the city's metres), Coralee near
  (11,045) and far (1,426), the frame near (8,360) and far (40) and each loop work near and far
  (up to 15,863 for Desert Shark), each about its piece's origin, in the game's own materials;
  `scene.json publicArt.items` says where each piece stands. The app (`PublicArtPieces.swift`)
  places them and shows the model the drive chose. Without a JIT the lookups add about 0.02 ms
  to a race tick. `-publicArt NO` leaves the models out (the cab still meets them). The street
  scenery capture leaves the art out (`EXCLUDE_TOP` `public-art`): it had held each piece as its
  stations saw it, near and far forms both, drawn over these.
- **The south waterfront's posts, benches and railings, and the market's table fronts.** Off the road
  by the Ferry Building the web game's south waterfront (`waterfront/south-waterfront`) stands
  lamp posts, benches, pier bollards and railings on its decks and promenade strips, each a
  circle the cab meets (`index.js nearby`, binned in 16 m cells under the module's own hash of a
  cell), a lamp post a breakable prop of the module's own that a car going 6 m/s or more knocks
  over (`impact`, after the roadside's update; `resetLamps` on a restart). The slice carries
  every circle whose cell the drive can reach (`southContacts`: 665 circles, 48 lamp posts),
  and `export-slice.mjs` fails unless the core's (`core/south-contacts.mjs`, the few lines it
  copies under a drift guard) equal the game's own `nearby` at 1.4 million places along and
  across the course, for a car standing and for one fast enough to knock a post over. Most of
  them stand on decks 1 to 3 m over the water the cab does not climb onto; the few at kerb
  height are on the promenade by the ferry plaza. The four posts the street scenery draws within
  its reach are lifted out and fall as the roadside's do (the capture names them `south`, and the
  core names a fall by the drawn piece). The Ferry Plaza farmers' market's table fronts
  (`promenade/ferry-stalls.js ferryStallContacts`, five 0.39 m circles a table) stand at the
  twelve tents the game's promenade crowd sets out, which the core reads from the people record;
  they are 14 m off the line just past the start, on the plaza the cab can drive onto. The cab
  takes a stall apart (next entry but one: each front is marked with its table's knock key, which
  `knocks.filter` leaves to the knocks); the race's cars meet the fronts of a table still standing
  as solid circles. Both come
  in `main.js nearbyObjects`'s order, after the roadside and before the public art, for the cab
  and for the race's cars (which meet a post standing, as they meet the roadside's).
- **The city's own places along the drive** (Dec 30, CORE_VERSION 62). Today's web game asks nine places of its
  own for what a car meets, after the street furniture kit (`main.js nearbyObjects`,
  `...westBluff.nearby(point), ... ...littleEmbarcadero.nearby(point)`): West Bluff's riprap,
  seawall rail and Warming Hut (`marine-drive/west-bluff.js`), the lagoon walk's edge
  (`fishermans-wharf/lagoon-walk.js`), the Hyde and Beach turnaround's planters, fence and park
  sign (`hyde-pier/turnaround.js`, `park-sign.js`), the Hyde Street pier's bollards and barriers
  (`hyde-pier/pier.js`), Pier 45's bakery court, crab wheel sign, SkyStar boarding and Little
  Embarcadero (`pier45/`), and Pier 41's plaza (`pier41/plaza.js`). The headset's cab drove
  through all of them. Their lists are private to each module, so `tools/game-places.mjs` makes
  each place in Node on the whole city as `main.js` makes it, with a load hook that adds the
  module's own lists to what it returns (the files are not touched; the hook fails if a return
  line moves), and the slice carries them (`placeContacts`: West Bluff's grid cells within
  reach, 2,967 circles; 585 circles round the SkyStar's boarding; 280 at the Little
  Embarcadero; 110 on Pier 41's plaza). `core/place-contacts.mjs` mirrors each module's
  `nearby` word for word under the drift guard, and `export-slice.mjs` fails unless its lists
  equal the game's own at every point 2 m along the drive's ways and 1 m across, out to where
  the drive turns the cab back (2.47 million points, 24,105 of them by a place's circles).
  West Bluff's shop door is the game's own `marine-drive/shop-visitor.js`, stepped once a tick
  after the transit's riders as `main.js` steps it: its visitor walks out and back and the leaf
  swings open for them, so the leaf's circles stand where its angle puts them, and the visitor
  is among the circles a rival meets but not the cab's (`nearbyObjects(car).filter(o =>
  !o.person)`). The cab and the race's cars meet them all in `main.js`'s order; the opening
  drive meets none of them, the Fisherman's Wharf stake race does (its reference was written
  again: a rival brushes the turnaround's sign bed by Hyde Street, and the order at the line
  changes as the game's would).
- **The places' own people** (Dec 30, CORE_VERSION 63). Two of those places keep people of their
  own, and `main.js` steps them once a tick after the transit's riders and counts them among the
  crowd's guests, between the kite fliers and the side streets' walkers (`const lagoonVisitors=
  lagoonWalk.tick(...)`, `const shopVisitors=westBluff.tick(...)`): the lagoon walk's ten walkers
  by the wharf, who walk the two paths' lanes 0.42 m either side, turn round at each end, wait
  for a car or one another standing in their way, and stand in its circles as people; and West
  Bluff's shop visitor, who walks out of the Warming Hut, down its ramp and along the wharf's
  deck and the promenade and back. The slice carries the walk's paths and lane, and West
  Bluff's decks as the game built them: the hut's floor, the wharf's height and the
  promenade's 8,686 floor triangles (`lagoonWalk.routes`, `lane`, `westBluff.hutFloor`,
  `deckY`, `floors`; a second line of the load hook keeps each triangle `supportTri` puts on
  its grid). `core/place-contacts.mjs` runs the walk's `linePath`, `place` and `tick`, and
  `west-bluff.js` `grid`, `supportTri`'s triangle test and `deckAt` for the visitor's feet,
  word for word under the drift guard, and `export-slice.mjs` fails unless the core's decks equal
  the game's at every half metre of their box (38,745 points on a deck); the walkers stand on
  the kerb tops before the road, as `main.js` hands the walk its ground. They are among the core's guests in `main.js`'s order (so a fan,
  fare or rider meets them as in the game) and the people the app draws: `export-people.mjs`
  picks each one's look as `view.js lookOf` does from the ids the modules give them (760100 to
  760109, and 760210), in the people record's `figures.visitors`. `place-contacts.spec`
  checks the walkers and the visitor against the game's own modules tick for tick for two
  minutes with a cab standing across a lane (positions, heights, headings, speeds; some wait
  behind it), the walkers among the walk's circles, and the bundle alike.
- **The Marina run club** (Dec 30, CORE_VERSION 64). By the promenade bench 33 m off the
  Marina trail the game keeps a running club warming up (`marina-trail/run-club.js`): a leader
  standing on the bench and sixteen runners in two arcs round it doing jumping jacks, a coffee
  truck and two A-frame boards a car knocks about. `main.js` makes it after the furniture
  layer's knock source and before the street furniture kit's, asks its circles first among the
  things a car meets (the runners within 8 m, the truck's and boards' footprints where the knocks
  have left them), counts its runners first among the people the crowd's tumble knocks over or
  steps aside, and draws it while its camera is within 265 m. `core/run-club.mjs` keeps those
  places, outfits, people, circles and knock source word for word under the drift guard, and the
  drive core puts them in the same places of its own lists (the cab's obstacles, a rival's
  `around`, the knocks, `crowd.others`), stepping the club after the crowd with the cab for the
  camera. The runners are drawn in the runner bodies the headset already has: the near clips file
  now carries each outfit's jumping jack as the club's `warmup` bakes it (the game's own `bakeJack`,
  the leader's standing one too), its root's rise kept apart as a lift; each runner's row starts
  the clip at `i*.137` and plays it at `.87+(i%5)*.029` as the club's mixers do, and runs once a
  runner is on their way aside or back. `run-club.spec` holds the core to the game's module made
  in Node: the people and every circle at each half metre within 40 m of the bench (25,921
  points), a car driven into the club's board and its truck knocked tick for tick as the game's
  knocks do with the circles following, and the drive core's seventeen rows (bodies, clips,
  times, heights, facings) while the club is drawn and none past 265 m. Its things are drawn in
  the game's own shapes (the scene's `run-club.fcm`, `export-scene.mjs exportRunClub`; the scenery
  capture leaves the whole club out): the coffee truck from the model file the club loads, its
  board lifted out of the file and centred on its base as the club does (27,660 and 540
  triangles); the club's chalkboard, its towel and bottles as `buildProps` builds them, made in
  Node (`tools/game-run-club.mjs`), the board's "MARINA RUN CLUB" lettering captured from the
  game's canvas in a browser (`capture-run-club-art.mjs`, committed in `Resources/RunClubArt/`,
  checked on CI). Each stands where the drive core stands it (its ground and lift) until the
  drive's knock events say where it lies (the kit's `RunClubThings`, the app's `RunClubView`), and
  the towel goes when the bench under it is knocked away, as the club hides it. A runner knocked
  over is drawn in the tumble as the club poses them (since Dec 31, "People knocked over near the
  cab", below). The green's visitors beside the club come with it since Jan 1 (below).
- **Marina Green's visitors** (Jan 1, CORE_VERSION 90). The run club makes and updates first of
  all four groups on the open turf at the green's west end (`marina-trail/green-visitors.js`): two
  couples in the crowd's bodies who walk in from their marks to laugh, hug or kiss, and two in the
  runners' clothes who dance or do push-ups, each group on its own clock, walking back out and
  turning before the next activity (`green-social.mjs`, pure, run as it is). A visit starts when
  the camera comes within 118 m of the green and ends past 150 m; the next is another draw of the
  seed (the page's `marinaSeed`; the drive's 1). The drive's itinerary passes 47 to 70 m from the
  green along Marina Blvd, so the cab meets them. `core/green-visitors.mjs` keeps the module's lines
  word for word under the drift guard and the drive core hands it to the club (its circles after the
  club's, its people after the runners among those the crowd's tumble knocks over; a knocked visitor's
  group waits, as the game's does). What the page's pose decides that the core needs comes from the
  game's own posed bodies (`game-near-bodies.mjs greenOutfits`, the near record's `green`): each body's
  head height as made, what it can do, how far its lips reach for a kiss at every millimetre of the
  two heads' difference (`kissReach` measures the posed skin), and for a push-up the toes, shoulder,
  head and foot through the idle clip, from which the push-up's roll lays its two extra circles along
  the body. The visitors are near bodies (a row each, their idle, walk and kiss-rest clips at the
  mixer's weights and times, no shoe lift), the one crowd body the riders leave out (Male_Adult_10)
  exported for them as a runner's is (`visitor-Male_Adult_10.fcm`). The activity goes over the clips
  as `green-poses.js` lays it (`nearGreen`: GREEN_MOVE; the kit's `GreenPose`, `tools/near-pose.mjs
  nearGreen` in JavaScript): the body rolled about its toes with the palms planted for a push-up,
  the spine swayed and knees bent for a dance, a chuckle through the ribcage with a hand to the mouth
  or the belly, and for a hug or a kiss both leaning in with their arms round each other, a kiss
  meeting at the two heads' middle; the skeleton hangs under the actor's pivot, carried in the top
  joint. `green-visitors.spec` runs the game's own module in Node on its own models beside the core
  tick for tick through two visits and a knocked visitor: the same groups, moments and clips (places
  within 4e-8 m, the kiss distance within 6e-8 m), the same circles for a car (within 2e-7 m), and the
  JavaScript pose's bones where the game's pose puts them (within 4e-7 m over 5,001 posed samples);
  the kit's `GreenVisitorsTests` holds the Swift pose to the game's bones (`reference-green-visitors.json`).
  Not as the page has them: they appear as if their bodies had loaded straight after the frame that
  started the visit (the page's appear a few frames later), a knocked visitor's tumble starts from a
  standing body, their contact shadows are the system's grounding shadow, and nobody is a robot.
- **The race's nearest fans in bodies** (Jan 1, CORE_VERSION 91). The game's race view swaps the
  nearest fans' figures for its skinned crowd bodies (`race/fans-view.js` `createFans`: the park's
  `createNearBodies`, 14 within 32 m, or 4 within 25 m on its light setting, a fan's outfit the
  crowd file their cast character picks) and poses each from the same solved joints the figure
  takes (`park-life/near-bodies.js` `pose`: the pelvis moved to the hips by the skeleton's `Bip01`
  node, the spine and neck split, the jaw opened by the fan's mouth, each limb aimed at its joint,
  a dancer's or visitor's feet turned with their step and stood on the ground, the fan lifted by
  what `draw` returns, the sign card with them). The core picks them as the view does
  (`core/fans.mjs`: the nearest fans the view draws within the reach, as many as the view's
  bodies, each row the fan, the body, the mouth and what its pose needs to know:
  `fanBodiesPacked`), and the app poses them in the near people's bodies (the kit's `CrowdBodyPose`,
  `tools/near-pose.mjs nearFigure` in JavaScript), hiding those fans' figures and lifting their
  cards. The scene's near bodies now carry each crowd body's height as the game measures it when
  made, and each body's `Bip01` node. A fan in a printed look (about 1 in 8 of the nearest) stays
  the figure: the game fits the print to the body, which the headset does not bake. The bodies
  need the near people on (they are by default). `figure-bodies.spec` runs the game's own module
  in Node on its own models through a race: the same fans in the same bodies, the JavaScript
  pose's bones where the game's pose puts them (within 1e-6 m over 4,313 fans in the race and 200
  posed otherwise: toes pointed, down, a runner, the jaw open; the game skins the shoes from its
  parsed file, the mirror from the scene's skin) with the same lift; the kit's `FigureBodiesTests`
  holds the Swift pose to the game's bones (`reference-fan-bodies.json`, 177 samples).
- **The places' crowds' nearest in bodies** (Jan 1, CORE_VERSION 92). On a computer the game
  draws the nearest of each place's crowd in its skinned crowd bodies (`park-life/near-crowd.js`
  `createNearCrowd`: each crowd its own pool of the park's `createNearBodies`, everybody within
  12 m and up to 8 more within 45 m, 14 at most, each in the crowd file `outfitOf` deals them),
  and draws no figure where a body stands. Jefferson Street's crowd, the cove's people (the
  sitting and lying ones too), the turnaround's queue and the cable car line's now do the same
  on the headset: `core/crowd-bodies.mjs` takes the game's `nearestInView` word for word, looking
  all round the cab (the headset sees behind it), and each crowd hands over whom it draws with
  the joints its figure takes (`crowdBodiesPacked`, one row a person). The app poses them in the
  near people's bodies with the fans' `CrowdBodyPose` and leaves their figures out
  (`ParkLifeInfo.hiding`). A person in a printed look stays the figure, as the fans do.
  `-crowdBodies NO` keeps them all figures. `crowd-bodies.spec` holds the chooser to the game's
  own `nearestInView` and pool's `choose`, and at each place holds the core's rows to the
  crowd's figures (10,146 chosen, 135 of them lying down) and the JavaScript pose to the game's
  pose (1,469 posed both ways, worst bone 2.7e-7 m); the kit's `CrowdBodiesTests` holds the
  Swift pose to the game's bones (`reference-crowd-bodies.json`, 76 samples at the four
  places). The Powell Street line at Market is a kilometre from the drive's streets, so the cab
  never comes near it.
- **The park's groups and street acts in bodies** (Jan 1, CORE_VERSION 93). On a computer the
  game draws the nearest grown-ups of its park groups and street acts in its skinned crowd bodies
  from one pool (`park-life/index.js`: `near.choose(skinnedFirst(drawList, reach, view))`, 14 at
  most, acts' people only within 26 m and five beyond 12 m, the reach easing from 60 m to 26 m
  while the car is quick), lifts each by its body's feet and places what they hold on the body:
  a cup, a cone or a bottle in a hand that closes round it (`near-bodies.js` `grip`, `held`),
  anything else in a hand at the body's palm (`palm`), a hat 5 cm lower. The street acts stand on
  the sidewalks 7 to 9 m from the roads (friends with coffee, a cart's line with cones, a
  baguette duel, skaters, a guitarist, a tour), so the cab passes them. `core/park-bodies.mjs`
  takes `bodyReach` and `skinnedFirst` word for word and looks all round the cab; each chosen
  person comes over as a crowd row with the hand that holds a cup (`crowdBodiesPacked`, after
  the places' crowds), and what they hold as a body prop (`parkBodyPropsPacked`: how it sits on
  the body, whose it is, the hand, and where the figure would hold it). The app poses them with
  `CrowdBodyPose`, whose grip turns the forearm and hand and curls each finger until it meets the
  cup as the game's does, and `ParkBodyProps` places their props on the posed bodies; their
  figures are left out. A printed look stays the figure. `-crowdBodies NO` keeps them figures.
  `park-bodies.spec` holds the pool to the game's `skinnedFirst` and `choose` (reach included),
  and stopped by seven street acts holds the rows to the game's choice (9,591 chosen, 690
  holding cups), the JavaScript pose to the game's (worst bone 2.3e-12 m over 1,313) and the
  props to its `held`, `palm` and lift (434 lifted, 162 at the palm, 101 in the hand); the kit's
  `ParkBodiesTests` holds the Swift pose, fingers included, and the props to the game's
  (`reference-park-bodies.json`, 112 samples). Not carried: the silent disco's headphones fitted
  to a body's head (`near.headphones`): the one silent disco is in Golden Gate Park's Music
  Concourse, 3.6 km from the drive's streets, so its dancers keep the figure's headphones.
- **Free-roam flow scoring** (Jan 2, CORE_VERSION 94). The game's loops score free roam
  (`waterfront/flow`): a near miss in traffic, a drift, air over a crest, a held 60, 80 or 100 mph
  each add points and keep a chain's clock alive; moves chain into a multiplier (a threading, a
  Drift-by, a Fly-by and a clean landing among them); when the clock runs out, the cab stops, the
  guided cab takes over or a race begins, the pot is banked as tips into the taxi's wallet, and a
  crash, a reset or a person touched (which turns flow off for 20 s, "Watch out for people") loses
  it. Nothing counts off the street, where people walk. `core/flow-session.mjs` runs the game's
  own `flow.mjs`, `moves.mjs`, `chain.mjs`, `record.mjs` and `street.mjs` as they are, under
  `flow/index.js`'s glue word for word (the traffic within 30 m gathered each tick, `happen`, the
  wallet's lines booked when the wallet answers), on the loops' own state (`loops/state.mjs`
  `loopState`: at the wheel, no race, run, mission or drop-off, no menu), each tick after the
  drive's garage, as `loops/index.js` runs after `main.js`'s frame. Its record (best chain, tips,
  counts, the move names shown) lives under the game's key in the drive's one store, and it is
  written as the headset leaves sight, as the game writes it on `pagehide`. The card is
  `view.js`'s without its page (`createFlowCard`: its state, words and timers in sim ticks); the
  frame carries its state and a version, `flowText()` the card, and the app draws it at the right
  of the dashboard in the game's colours (gold multiplier, grey at ×1, the bar mint while a move
  holds the clock, "Banked" in mint, "Chain lost" in coral), popping the multiplier and sliding a
  move in as the game's CSS does, still under Reduce Motion, and unread by VoiceOver as the game's
  card is `aria-hidden`. `flow.spec` runs the game's own `attachFlow` beside it
  (`tools/game-flow.mjs`: a page small enough to read its card back) and holds every tick alike:
  a made-up run on Marina Green Dr where every move and every end happens (4,581 ticks: a $57
  chain of nine moves, a crash, a person, a reset, a stop, the guided cab, a race and a menu's
  travel) and a drive by hand in the traffic on the headset's core (4,644 ticks: 60 mph, flat out
  and a drift banked, then a crash, then a near miss banked at a stand), down to the wallet's
  lines and the store; the kit's
  `FlowCardTests` replays that drive in JavaScriptCore against Node's cards
  (`reference-flow.json`). No drive on the slice's streets leaves the ground on a street (its one
  flight is over the Embarcadero Plaza), so air and the Fly-by are the made-up run's. Not
  carried: the flow's page in the Career panel, the notes (the card is always on the headset's
  dashboard, where the game notes a big chain only while its card is off the screen), a phone's
  first-time move name. The chain's sounds are the next entry's.
- **The loops' sounds** (Jan 2, CORE_VERSION 95). The game scores its loops with small synthesised
  cues (`waterfront/loop-sounds`): a tick as a flow chain grows, a lift as its multiplier climbs, a
  falling loss when it breaks, a bank chord when its pot is banked, rising a step with each
  chain; and, with a controller driving, a short rumble at a bank. `index.js` gathers them from
  the chain each frame (`followChain`) and from the loops' moments (`cueOfEvent`), and its
  `schedule.mjs` spaces, caps, holds (while the game holds or races) and drops them, never over
  Bay FM's line, then plays them a beat ahead on the audio clock. `core/loop-sounds.mjs` runs
  the game's own `schedule.mjs`, `moments.mjs` and `pad.mjs` as they are, under `index.js`'s frame
  word for word, on the display's frames (`loopCues(dt, silent, paused)`, after the ticks they
  follow): the flow's bank reaches it as the game's `'flow'` event, the radio's line is Bay FM's
  line (what `#bayfm-line` shows), a paused headset holds, and the controller rule is `pad.js`'s
  (looked at every 20 ticks, driving while it moved last, within 10 s; when keys or looking steer,
  the controller lies still, as a pad left on the table, but stays connected). Its cues are the
  game's own sounds: `tools/capture-loop-sounds.mjs` plays every score in `score.mjs` through the
  game's `voices.js` in Chromium's offline audio (32 clips, 48 kHz, each checked to make the
  nodes its score asks for) into `Resources/LoopSounds`, and the app plays each cue at its delay
  on the audio clock (`DriveAudio.playLoop`: four voices, scheduled at the host time), its pulse
  on the controller when Rumble is on. `loop-sounds.spec` runs the game's own `attachLoopSounds`
  and pad beside it (`tools/game-loop-sounds.mjs`, with the game's test audio) at 90 frames a
  second and holds every cue and pulse alike: a made-up run through Bay FM's line, a pause, a key
  pressed, the controller again and the sound off (14 ticks, 3 lifts, 2 losses and 3 banks
  heard, two banks dropped, 183 frames behind the line and 48 held), and the hand drive, whose
  last bank, at a stand with the controller driving, pulses once, and the new rank it brings (the
  next entry's career) sounds its brass and pulses twice. The kit's `LoopCuesTests` replays that
  drive in JavaScriptCore against Node's cues (`reference-flow.json`). Not carried: the cues of the
  loops the drive does not run (gigs, districts, finds, the set list's cues and the pings of a
  street request), which wait on those loops.
- **The career and the HUD's notes** (Jan 2, CORE_VERSION 96). The game's career
  (`waterfront/career`, "the cabbie rank") pays XP for what a driver does (a fare 60 plus 0.04 a
  metre, a ride-along 10, a race by its place, a challenge run and its medals, a banked flow chain
  by its points), climbs thirty titled ranks, pays each new rank's cash into the wallet once
  (`rank:<n>`: $100 up to rank 5, $150 to 10 ...), grants a paint or a horn in the garage every
  third rank, and pays back a save made before it. On the HUD a small rank chip (a star, the rank,
  a bar to the next, "+120" beside it for a moment, a gold glow at a new rank) and a short note
  ("Rank 2 · +$100") through the game's one notes layer (`waterfront/hud-notes`), which holds its
  notes while the loops hold, a race or its finish show has the screen, or a fare's rating shows.
  The drive now has the game's own bus (`game-events.mjs`), told what the page's is told: the
  fare paid (`'fare'`, a ride-along when the guided cab drove), the race's place (`'race'`), the
  Playground's result (`'challenge'`) and the flow's bank; the career and the loops' sounds hear
  it as the page's loops do. `core/career-session.mjs` runs the game's `xp.mjs`, `ranks.mjs`,
  `record.mjs` (under the game's key in the drive's one store), `backpay.mjs`, `prizes.mjs` and
  `rewards.mjs` as they are, under `career/index.js`'s glue and `chip.js`'s numbers, and
  `core/loop-notes.mjs` the game's note queue under `hud-notes/index.js`'s frame; both frame in
  the loops' order each tick (the notes, the career, then the flow). The device's record is
  handed to the core as it is made (`DriveCore(..., kept:)`), as the page's storage is there for
  its modules: the career and the flow read their records at once and never write a fresh one
  over the device's (the ghost reference makes its second drive so, with the first race's record:
  220 XP then 520). The races' and the course's references now carry the ranks' cash and the
  prize paint the career brings at their finish. `career.spec` runs the game's own `attachCareer` and notes layer beside it
  on a small page (`tools/game-page.mjs`, `tools/game-career.mjs`) on the same bus and clock and
  holds the chip, the record, the wallet's lines, the garage's grants, the rank events and the
  note card alike on every tick: a made-up career from an old save (back pay 1,495 XP, fares,
  races won, placed, left and timed out, medals, chains, a race and a finish show that hold;
  rank 7), a ride by hand (paid 463 m, rank 2), the opening race (2nd of 4, rank 3, its note
  after the finish show) and the flow drive (rank 2 as the last chain banks). The kit's
  `CareerTests` replays that drive in JavaScriptCore against Node's chips and notes
  (`reference-flow.json`) and reads a device's rank at the start; the app draws the chip after
  the speed on the dashboard and the note card at the overlay's top left (under a list or card
  standing there), its words said by VoiceOver as the game's live region says them. Not carried:
  the Career panel (the key I, the chip's click), the streets' and relics' prizes (those loops do
  not run on the drive) and the album's photo mode.
- **Gigs** (Jan 2, CORE_VERSION 99). Three open goals at a time that pay cash, a small, a medium
  and a large one (`waterfront/gigs`): each names something the drive already has, a fare, a race,
  a Playground medal or a banked flow chain ("Finish 2 fares" $120, "Bank a ×2 chain" $50, "Win a
  medal in a challenge" $400), counts it from the drive's own events and pays into the wallet when
  done (`gig:<seed>:<n>`, with XP to the career); a new gig takes the slot once the paid line has
  been read. `core/gigs-session.mjs` runs the game's `rules.mjs` (the seeded deal, the record under
  the game's key in the drive's one store), its 58 `templates.mjs` and `offer.mjs` as they are
  under `index.js`'s glue; the offer is read from the drive (the loops it runs, the Playground's
  challenges and medals, the cab's place, the road graph's totals), so the gigs of the game's parts
  the drive lacks (postcards, the daily shift, rivals, streets, relics) are never dealt. Their one
  line on the HUD is `tracker.js`'s: nothing all the time, a line for 3.5 s of the screen when a
  gig is new, takes its first step, passes half way or is paid (then at once, and before a note),
  waiting its turn behind the column's other things; "GIG" in the size's tone, the title, the
  count, a thin bar, and a glow, a pop of the count and the title rising. Not carried: the Career
  panel's Gigs page (the swap and the waypoint). `gigs.spec` holds them to the game's own
  `attachGigs` on a page: a made-up play of 60,000 frames with fares, races, challenges and flow
  banks on one bus, the modules off and on, a reload (105 gigs paid, the line and record the same
  each frame, the lights each line came up with too), the line alone, the flow drive by hand ("Bank
  a ×2 chain" paid $50) and two rides by hand ("Finish 2 fares" 1/2 at the first drop-off, $120 at
  the second); `bigtip.spec`'s column test now has the line beside the game's `createHud`. The
  kit's `RequestCardTests` replays the line in JavaScriptCore (`reference-requests.json`); the app
  draws it in the left column's one place, plays the lights it came up with (the glow alone with
  Reduce Motion), and VoiceOver reads it as it comes ("Gig done, Medium: Finish 2 fares, +$120").
- **The big tipper** (Jan 2, CORE_VERSION 98). Now and then a rider the player drove tips big at
  the drop-off (`waterfront/big-tipper`, issue 854): about one paid fare in 20, surely by the 30th
  since the last, twice the fare from $20 to $80 in steps of $5, into the wallet under its own line
  (`bigtip:<trip>`). A gold card in the HUD's left column says "Big tipper!" with the rider's line,
  and a moment later the amount in mint ("+$35 tip"); its time runs only while the player can see
  it, and if it never could for a minute and a half one note says the amount instead.
  `core/bigtip-session.mjs` runs the game's `rules.mjs` and `record.mjs` (the game's key in the
  drive's one store) as they are under `index.js`'s glue and `card.js`'s writes; the drive's dice
  are seeded, a new seed each launch in the app. The card needs the game's one-thing-at-a-time
  column, so the port now carries `loops/hud.js`'s bookkeeping round `front.mjs` as it is
  (`core/loops-hud.mjs`: who is up, who waits behind, `onScreen`, `notesCovered`), with the notes'
  260 ms fade-out and the words that hold the notes back: while the tip card stands (its
  `hands`) or Dax talks (the race's caption with words, his offer, his race card) a note waits, as
  on a page. `bigtip.spec` holds the card and its entrance to `card.js`, the column to the game's
  own `createHud` on a page over 6,000 random moments, made-up fares to the game's own
  `attachBigTipper` on the same dice (late, given up, a tip behind another card), and two rides by
  hand with the first rider tipping big (the game's `?bigtip=1`: "Big tipper!" at the drop-off,
  "+$35 tip" 1.6 s later, gone after 4.2 s more, the rank note after it). The kit's
  `RequestCardTests` replays the tip card and the column's choice in JavaScriptCore
  (`reference-requests.json`); the app draws the card in the left column's one place (note,
  request card or tip card, the core's call), in from 0.92 each step (still with Reduce Motion),
  and VoiceOver says each step once.
- **The riders' requests** (Jan 2, CORE_VERSION 97). A rider who gets into the cab the player
  drives may ask for one thing on the way (`waterfront/fare-requests`): the scenic way past a sight
  ("Scenic way · Ferry Building", 420 m ↗), to be there early ("I'm late", the seconds in hand),
  not to spill their drink (no bump, no hard landing), quiet for their call (no horn, no bang), a
  little air over a crest, or a drift. Never on the first fare, about half the riders on a trip's
  own hash (every third at the latest), what a fare run's rider may ask by their mood, and nothing
  when the game drives. A card in the HUD's left column says it and how it goes; at the drop-off
  the request is judged: met, it pays a tip of its own into the wallet (`request:<trip>`, under
  45% of the quote) and 50 XP to the career, met or not a short note ("Met · tip $5", "Not this
  time") with the rider's line, all held while a race, a Playground run or card or the fare run's
  end card has the screen. `core/request-session.mjs` runs the game's `rules.mjs`, `sights.mjs`
  and `record.mjs` (under the game's key in the drive's one store) as they are, under
  `index.js`'s glue and `card.js`'s writes, once a tick after the flow as the loops order them;
  the horn counts as the drive's `horn()` is pressed (the keyboard's H, the controller's horn),
  the rider's mood and the end card are the drive's fare run's. `requests.spec` runs the game's
  own `attachFareRequests` beside it on a small page (`tools/game-requests.mjs`: its card, the
  page's `sticky-shift` classes and `__sticky` set from the drive's fare run, the horn as the
  page's H) on the same bus, fares and frames, and holds the request aboard, the card (words,
  tone, glyph, met, missed, pops), the record, the tips, the `request` events and the notes alike
  on every frame: made-up rides that ask for every kind and end every way (met, missed, a ride
  along, the game at the wheel, a fare gone, tips held for a card, a fare run's moods) and two
  rides by hand on a fare run's shift (a smooth ride and its $5 tip; a call broken by the horn).
  The kit's `RequestCardTests` replays those two rides in JavaScriptCore against Node's cards,
  notes, record and wallet (`reference-requests.json`); the app draws the card where the note
  stands, one at a time as the game's left column shows them (a note goes first), in the kind's
  tone, mint and popping when met (still with Reduce Motion), its value coral when missed, and
  VoiceOver says it as it comes and as it ends (not each step of a countdown or a distance). Not
  carried: the Requests page of the Career panel and the regulars, who claim their riders.
- **Jefferson Street's crab stands** (Dec 30, CORE_VERSION 65). Today's game furnishes
  Jefferson Street from Hyde to Powell (`wharf-west/jefferson.js`), the street the Fisherman's
  Wharf sprint runs: six crab stands at Taylor, which a car knocks loose (since Dec 30 the wharf,
  `wharf/index.js`, which `main.js`'s start queue builds after its own sources, makes them the
  knocks' last source: `west.street.loosen(knocks)`), and five
  wayfinding pylons, seven planters, 24 lamp banners and eight bollards, which stand. The game
  asks them through the Hyde pier's `nearby`, which `wharf-west/index.js` widens with the
  street's. `core/jefferson.mjs` takes the places from the game's own site module
  (`jefferson-site.mjs`) and the circles and the stands' sizes from `jefferson.js` word for word
  (the drift guard pins those lines); the drive core widens its Hyde pier the same way
  (`place-contacts.mjs` `street`) and loosens the stands into its knocks before the run club's and
  the kit's. Drawn: the scenery capture holds each stand's triangles apart under its knock key
  (`holdJeffersonStands`, the record's `furnishings.jefferson`), and the app lifts a struck stand
  out of the street's mesh and moves it as the drive's knock events say, as it does the litter
  bins. `jefferson.spec` checks the circles against the game's own module at every half metre of
  the street before and after the knocks are given them, a car driven into a stand tick for tick
  against the game's knocks, the core asking them through the Hyde pier, and the cab driven into
  a stand with the app told where it lies.
- **Jefferson Street's sidewalk crowd** (Dec 30, CORE_VERSION 66). The game fills the same street
  with 105 people (`wharf-west/crowd.js`): 84 walking its two sidewalks, 15 queueing at the six crab
  stands and six by the crab wheel's sign, two of them with their hands raised for a picture (as the
  game poses them where it has no phones to draw), drawn as figures
  within 230 m of the camera, and those within 70 m handed to the crowd's tumble (`near-crowd.js`
  `crowdFolks`, in `promenade.state.others` after the run club's and the park groups'), so a car
  driven onto the sidewalk throws them as it throws the promenade's people.
  `core/jefferson-crowd.mjs` carries the plan, the walking, the poses and the near crowd's `meet`
  word for word (the drift guard pins those lines) and writes each figure part by part as
  `figures.js` does; the drive core steps it after the park groups and the other places' people
  (since Dec 30 the wharf, `wharf/index.js`, steps it in its own update after `main.js`'s
  `stepCrowds`), adds its near people to the crowd's others and lists it as one more park group
  (`jefferson-street`), so the app
  draws it with the park groups' own meshes and no Swift change. One headset saving the game does
  not make: those beyond 70 m are posed every third frame and beyond 110 m every fifth (spread by
  their place in the plan), standing as last posed in between; nearer ones every frame.
  `jefferson-crowd.spec` checks the figures against the game's own `crowd.js` made in Node (five
  eyes by five times, every part), the far ones held no longer than their spacing, the cab driven
  along the sidewalk into a walker (thrown, in the air, on the ground with the head low, up again),
  and the drive core's and the bundle's park lists alike. The nearest are in the game's skinned
  bodies since Jan 1 ("The places' crowds' nearest in bodies", below). Not carried, both a
  computer's only: the phones a computer puts in the two photographers' hands (their arms held round
  it before the face), contact shadows.
- **Aquatic Park's people** (Dec 30, CORE_VERSION 67). The game seats 39 people round the cove
  (`aquatic-park/life.js`): ten on the bleachers, eleven walking the upper and lower promenades
  there and back, four on the beach steps, seven sitting or lying on towels, three at the water's
  edge and four rowing the club boats. It hands them to `near-crowd.js` `livingCrowd` inside the
  site's detail group, so they stand where they were made from the moment the site's detail shows
  (within 215 m of its 235 m round the site, by the car), are live while the camera is within 230 m
  of the cove, and are left as they stand when it goes; those within 70 m are persons the car can
  knock over, as on Jefferson Street. `core/aquatic-life.mjs` carries `lifeSpots`, the walkers'
  paces, each frame's places and poses and `livingCrowd`'s rule word for word (the drift guard pins
  the lines), on the shared `core/near-crowd.mjs` (`crowdMember`, `alive`, `thereAndBack`, the draw's
  `meet`), whose one counter numbers every place crowd's persons as the page's does; the drive core
  steps it before the street's crowd (main.js `stepCrowds` comes before the picture) and lists it as
  one more park group (`aquatic-park`). The far ones are posed every third or fifth frame, as on
  Jefferson Street, all of them on the first frame live. `aquatic-life.spec` checks every part
  against the game's own `life.js` made in Node (`tools/game-aquatic-life.mjs`: a load hook hands out
  its `people(t)` and figures) at six times, the made/live/left/shown rules, the far poses held no
  longer than their spacing, the cab driven along the upper promenade into a walker (the beach's
  barrier keeps cars above the steps, so the sand's people are out of reach, as in the game), and the
  drive core's and the bundle's park lists alike. The nearest are in the game's skinned bodies since
  Jan 1 (below). Not carried: the computer's contact shadows.
- **The Presidio's Lombard Gate site** (Dec 30, CORE_VERSION 68). The park ride passes the
  Presidio's store and lot (`presidio-frontages/site.mjs`), which `main.js` makes once on the
  route's kerbs (`createPresidioSite({ world, roads, routeCurbs })`): its beach kerb, the curb-cut
  ramps and refilled slabs either side of the store's drive, the lot's planters and the store deck
  are the first thing the tyres' kerb contact asks (`presidio.contact(x, z) || pavement.contact(x,
  z)`), and its welcome sign's plinth, the deck's open edge, the lot's bollards and the 2022
  campus's walls are solid among the places' things (`...street.nearby(point),
  ...presidio.nearby(point)`). The scenery already drew them; the headset's cab drove through them
  and over the kerbs. The core now makes the site with the game's own module on the slice's
  ground, streets and route kerbs, and it comes out the same as the game's on the whole city:
  `presidio.spec-node.mjs` holds its kerbs to the game's every metre out to 112 m along every way
  of the drive (1.39 million points, 187 of them raised) and its things every 4 m (all 198 within
  reach), and `decks.spec-node.mjs` now finds the whole tyre height equal there too. Making it
  costs some 24 ms at the start; a contact 1.2 µs and a list of its things 28 µs without a JIT.
  Not carried: the site's parked cars (the game parks none today, `parked-share.mjs`).
- **The turnaround's queue** (Dec 30, CORE_VERSION 69). The Hyde and Beach cable car turnaround
  (`hyde-pier/turnaround.js`) fills its queue rails with 29 riders from 10.5 m along the queue, one
  every 1.2 m (`queueRiders`): simple instanced figures seen from beyond 110 m, and within 110 m of
  the queue a `near-crowd.js` `standingCrowd` of real figures on the turnaround's raised floor
  (0.38 m over its ground), each shifting their weight (`alive(stand(d), t, seed)`), those within
  70 m persons the car can knock over. The headset's queue stood empty: the scenery capture holds
  neither kind (1 to 8 stray triangles at each rider's place). `core/turnaround-crowd.mjs` carries
  `queueRiders`, the spots turnaround.js hands the crowd, `standingCrowd`'s cast and pose and
  `livingCrowd`'s rule word for word (the drift guard pins the lines), on the shared
  `core/near-crowd.mjs`; the drive core makes it after the cable car line's crowds and steps it
  after them and before the cove's people, in the order the game makes and steps them (since
  Dec 30 the wharf, `wharf/index.js`, builds the turnaround from `main.js`'s start queue, after
  the cable cars `main.js` makes as it starts), and lists it as one more park
  group (`turnaround-queue`). Beyond 110 m the riders stand as made, drawn within 300 m of the
  queue (the headset's own reach: its figures stand in for the game's simple ones); the far ones
  are posed every third or fifth frame, as on Jefferson Street. `turnaround-crowd.spec` checks
  every part against the game's own `standingCrowd` made in Node (`tools/game-turnaround-crowd.mjs`:
  a load hook hands out its `people(t)` and figures) at six times, the made/live/left/shown rules,
  the far poses, and the drive core's and the bundle's park lists alike with the cab by the queue.
  A live frame with all 29 within 70 m costs some 4 ms without a JIT (0.37 ms with one); a whole
  tick by the queue took 10.8 ms without a JIT, against 12.4 ms 600 m east of it. The nearest are in
  the game's skinned bodies since Jan 1 (below). Not carried: the computer's contact shadows.
  `core/standing-crowd.mjs` holds
  the standing crowd the queues share.
- **The cable car line's waiting lines** (Dec 30, CORE_VERSION 70). `cable-car/index.js` lays out
  two lines of people waiting for a car (eleven along the Hyde and Beach queue rail, ahead of the
  turnaround's riders, nine on the west side of Powell at Market), drawn as the cable car model's
  simple standing figure; within 110 m of a line's middle person it hands that line to
  `near-crowd.js` `standingCrowd` and leaves its simple figures out (`if (!waiting[k < rail ? 0 :
  1].visible) return;`), so near the camera they are real figures shifting their weight, those
  within 70 m persons the car can knock over. On the headset the head of the Hyde and Beach queue
  stayed simple figures beside the turnaround's real riders. `core/cable-line-crowds.mjs` splits
  the line's queue rows where index.js splits them and hands each line's spots to the shared
  standing crowd (each one turned as the simple figure is, negated: the same number); they are
  drawn only while live, as two more park groups (`cable-car-line`, 9004 and 9005), and the cable
  cars' info says which rows each group stands for (`queues.lines`), so the app leaves out a line's
  simple figures while its group is drawn (`CableCarPeople.placed(..., standing:)`). The drive core
  makes them first of the places' crowds and steps them first, as the game makes and steps them
  (`main.js` makes the cable cars as it starts; since Dec 30 the wharf, with the turnaround and
  Jefferson Street, comes later from its start queue). `cable-line-crowds.spec`
  checks the split and spots against index.js's own lines, every part against the game's
  `standingCrowd` at five times, the live/drawn rules, and the drive core's and the bundle's park
  lists with the cab at Hyde and Beach; the kit's `CableCarTests` checks the simple figures left
  out. Not carried: the computer's skinned bodies and contact shadows.
- **Brought up to the game of Dec 30 evening** (CORE_VERSION 71, main 7cab5438). The wharf is one
  module in today's game (`wharf/index.js`, made from `main.js`'s start queue nearest the camera
  first): the turnaround's queue, then Jefferson Street, whose crab stands it loosens into the knocks
  last; the core makes and steps the places' crowds in that order. The game's world props come
  packed in id order (`src/sim/props.ts`): `export-slice.mjs` lists the same placements from the
  corrected street files and the Presidio forest and checks them one for one against the packed
  rows (the slice's order is unchanged; one forest tree fewer). Fans point instead of doing the
  robot. The drum circle's members dress as dancers, and a park group's first frame is the
  loading photo's only. The race keeps the game's comeback units, except in the headless field
  race the parity tests run, which has none (`race/field-race.mjs`). Bay FM honours the game's
  Voices switch. The coastal lawns' thatch follows the game's 2.5 m patch parts. Every picture and
  record the changed game feeds was captured again.
- **The Fisherman's Wharf loop's streetcars** (CORE_VERSION 72). Since Dec 30 the web game runs two
  historic F-line cars round the Wharf (`waterfront/wharf-streetcar/`): west on Jefferson St, south
  on Jones St to lay over at Jones & Beach, east on Beach St and one block of Powell St back, in
  the right-hand lane, stopping at the three real stops (Jefferson & Taylor, Jones & Beach, Beach &
  Mason) with their doors open. The core runs the game's own service on the game's own loop
  (`core/wharf-streetcars.mjs`: `route.mjs`, `service.mjs`, the poles `make-overhead.mjs` baked),
  with the few lines of `index.js` glue mirrored and pinned by the drift guard: each car is a 20 t
  body of ten circles the cab strikes and the rails hold, the 40 overhead poles beside the rails
  are posts, the traffic and the guided cab give way to the cars' points within 260 m (after the
  cable cars'), a car stops 3 m short of the cab, a person or a car on its rails, and a race holds
  them short of its course (the Wharf sprint, which runs on Jefferson and Beach, sends a car already
  on its street off it until the race is over). The app draws them with the Embarcadero's PCC car
  (`streetcar.fcm`) as `index.js` draws them: no cabin, the glass at the loop's own darker opacity
  (taken off the materials `index.js` builds), eight door leaves swung open on the kerb side at a
  stop, and the "F Fisherman’s Wharf" sign at both ends, model.js's own canvas captured with the
  others (`capture-streetcar-signs.mjs`). Nothing is drawn until the eye first comes within 700 m
  of the loop and then only within 850 m, as `index.js` view() does. The rails and the overhead
  line were already in the scenery. `tests/wharf-streetcars.spec-node.mjs` runs `index.js` itself
  beside the core on the whole city's ground (the slice's ground under every metre of the rails is
  the game's), tick for tick through a drive among the traffic, the Wharf sprint's hold, the cab
  meeting a car and a pole, the traffic's yield points and the bundle; the kit's
  `WharfStreetcarTests` hold the Swift side to Node's numbers. Not carried: the crowd parting round
  them (`main.js` `carsToPart`, which the headset does not run for any car).
- **Brought up to the game of Dec 31 morning** (CORE_VERSION 73, main 9ba7b914, 22 more commits).
  A body knocked over now lies on the kerb stone and the paving behind each sidewalk's strip, up to
  the wall behind it, where it used to sink 10 to 37 cm into a side street's sidewalk (#894): the
  game's crowd asks `state.stoneTop`, made of its page's kerbs (the side streets' stream and
  `roadside.js`'s sidewalk backs, `street-fixes/sidewalk-back.mjs`, which run up to the Marina
  trail's edge). The drive makes those backs as `roadside.js` does, from the game's own module over
  the route's strips and every chunk the kerb stream holds (made with the people, kept with the
  stream, made again with the trail's sections), and gives the crowd the same `stoneTop`
  (`drive-core.mjs` `crowdStoneTop`); `people.spec-node.mjs` holds it to the page's at 299,275
  points by the pavements, exactly. The playground's marker beside where a drive begins, or one
  put away, now offers nothing until the player has driven 25 m from it (`travel.mjs`
  `createPutAway`, #904: at the start its line stood there from the first moment and took the X
  that calls a rider); the core keeps one each drive as `index.js` does. The crowd's new `nudge`
  (`main.js`'s crowd parting over a few frames, #874) is not carried, as that parting is not. The
  other changes of these commits reach the headset through the game's own modules (a crashed rival
  that hardly moves is put back after 4 s, a joint dragged into a bank lies on it) or are not the
  drive's (the race's after-list buttons, clips, the graphics' recovery, the Foschia's carbon).
- **A struck bin's trash** (CORE_VERSION 74). A litter bin the cab strikes spills what is in it,
  as the game's knocks throw it since Dec 25 (`knockables/knocks.mjs` `SPILL`: a tied bag, three
  paper cups, two balls of crumpled paper and a takeout box, each a loose body of the knocks that
  flies on with the bin and comes down where the bin's floor is), and the game keeps at most 56
  pieces about at once, clearing the oldest for a new bin's. The core runs those same knocks and
  tells the app each piece by its number ("spill" events) as it comes loose, on each tick it
  moves and once as it comes to rest, as `knockables/spill-view.js` draws it (`knockedMatrix`), and
  tells the pieces the knocks clear away (`hide`); the app draws each in the view's own shapes and
  looks, taken off the meshes the view builds (`bin-spill.fcm`, 320 triangles in four shapes; the
  pieces take shade and cast none), and clears them at a new drive (`SpillView`, the kit's
  `SpillPieces`). `spill.spec-node.mjs` holds the pieces to the game's own view of the same knocks
  on every tick: a bin struck at 17 m/s spills seven pieces that fly 30 to 48 m and lie still 4.7 s
  later, and nine bins in a row (63 pieces) leave 56 about. Two things the game's view does today
  the headset does not: it makes its meshes the first time a bin spills with room for 56 pieces
  and that count, so for the first bin of a drive it draws 56 of each shape at the world's origin
  (under the Ferry Building) and none of the pieces until the knocks change again; and it keeps a
  piece that stops at the pose of the tick before. The headset draws each piece where its body lies.
- **The market's stalls come apart** (CORE_VERSION 75). Since Dec 24 a car in the web game takes a
  Ferry Plaza market stall apart: its canopy, its table, the five produce trays on the table and
  the four or six crates beside it are each a thing of the knocks (`promenade/ferry-stalls.js`
  `stallSource`, added by the promenade's view after the roadside's cones; a tray comes off when
  its table is struck), and the game draws each struck part where its body lies, its corners
  taken out of the market's one mesh (`ferryStalls`, `createPieceView`). The core takes the stalls
  from the game's own module, over the people record's twelve tents and the crowd's surface they
  stand on (144 parts), adds them to its knocks in that order, and tells each struck part as a
  "knock" event, as it tells the street furniture's. The street capture holds each part's
  triangles apart in the market's mesh under its knock key, by the game's own runs of
  `marketGeometry`, checking every corner within a millimetre of where the core stands the part
  (`holdMarketParts`), so the app lifts a struck part out and moves it as it does a knocked bench.
  `market.spec-node.mjs` holds the core's parts and the pack's to `stallSource`, and drives the cab
  at a stall beside the game's own knocks with that source: struck on tick 112, its eleven parts
  are told 1,642 times on the way, each drawn as the game draws it, until all lie still on tick
  365, the cab 21 m on through the stall rather than held at its table; a new drive stands it
  again.
- **The bike-share stations scatter** (CORE_VERSION 76). Since Dec 24 a car in the web game
  scatters a bike-share station's bikes and shoves its row of docks (`bike-share-layer.js`): each
  bike is a thing of the knocks of its own, and the row is one, which takes the bikes still in
  their docks with it. They stand where the station's close-up model has them under the station's
  root (the station's place, turned by its yaw and its kerb's tilt), offered to the knocks once
  that model has come, within 45 m of the camera, and a struck one is drawn where its body lies.
  The core places the stations as the game does already (the walkers' docks); now it builds each
  placed station's things with three as the layer does, from the people record's nodes of the
  three station models (`game-walkers.mjs` `bikeStationModels`, read from the model files' own
  scene graphs as the layer finds the bikes), offers them from the first frame the cab is that
  near (`core/bike-share.mjs`), adds them to its knocks second, after the furniture layer's, as
  main.js does, and tells each struck one as a "knock" event, turned past its whole standing turn.
  The street capture holds each bike's and each row's triangles of the far model it takes under
  the knock key (`holdBikeShare`: a far bike's triangles are the nearest close-up bike's along the
  row, every corner within 0.45 m), so the app lifts a struck one out as it does a bench: 8
  stations, 96 things, the same 8,134,579 triangles (Jan 1). `bike-share.spec-node.mjs` holds the core's
  things to the layer's own code over the whole model files and to the pack, and drives the cab
  at the station by Pier 27 beside the game's own knocks: three bikes come loose on tick 92, then
  the row and the rest, all twelve told 833 times, each drawn as the game draws it, until they lie
  still on tick 213. The capture also took West Crissy Field's station, 880 m off the course past
  the slice's streets, where the core places none.
- **The café patios' sets tip over** (CORE_VERSION 77). Since Dec 24 the web game's patio layer
  hands its sets to the knocks (`patio-layer.js`): each set placed on its stone is a thing a car
  knocks over, offered whole (a group, a row of tables or a bar corner, comes apart into its
  pieces once its close-up model has loaded), and a struck one is drawn where its body lies. Of
  the 15 sets the slice keeps only Hillstone's six terrace tables stand by the course (seven fail
  the layer's probes; the two parklets are 628 m off and never placed on the drive), 34 to 50 m
  off the line on the terrace by the Embarcadero, and the cab can drive onto it. The core's patios (`core/walkers.mjs` `createPatios`, the game's
  placing) now offer their placed sets as the layer's source does, added after the kit's as
  main.js adds the layer, and the struck ones are told as "knock" events. The street capture
  holds each set the layer's far batch draws under its key (`holdPatios`: 6 sets, 7,776
  triangles, the same 8,134,579 in all on Jan 1), so the app lifts a struck table out as it does a bench.
  `patio.spec-node.mjs` holds the core's offer to the layer's own code 882 times round the
  standing sets and the pack's sets to the plan, and drives the cab from course metre 1754 onto
  the terrace beside the game's own knocks: two tables go over on tick 195, told as the layer
  draws them until they lie still on tick 349. (The game's own help puts a cab left standing on
  the terrace back on the course after a while, as it puts back any cab off its streets.)
- **The end of a race** (CORE_VERSION 78) is the web game's `finish/` (issue 560). A race of the
  player's own finished at its line (look.mjs `celebrates`) has the place large in the middle of
  the picture for SHOW_S (3.2 s), in its colour (gold, silver, bronze, then white) with its suffix
  raised, what it paid under it (`payLine` of the field result's reward, purse and prize: "+$1,000"
  on the opening run), confetti from both lower corners (90 pieces for first, 64, 56, then 34, in
  the place's colours) and the crowd's cheer (`TRIUMPH`, `PODIUM` or `HOME`: brass calls in D major
  over bands of noise); meanwhile the race's own line, its caption and the finish note wait, as the
  game's `body.finish-show` hides them. And after the line a car that nobody drives brakes by itself
  down to walking pace along its street for EASE_S (main.js `afterFinish` over the player's own
  input: look.mjs `easeOff` and `followStreet` over the traffic's ways), until the player touches the
  controls or it stands; not the assisted driver's, as the game's tour mode is not. The core tells
  the place with a 'finish-show' event on the tick of the line (`stepFinishShow`, after the tick as
  index.js's frame follows main.js's) and eases the input in `advance` (`afterFinish`). The three
  cues are rendered by the game's own cue player (street-events/sound.js over loop-sounds/voices.js)
  in an OfflineAudioContext (`tools/capture-finish-sounds.mjs`, `Resources/FinishSounds/`, 32-bit
  float WAV: the triumph's full chord peaks at 1.21 before the game's bus takes it down) and go
  into the scene's `audio/finish`; the app plays the event's cue in the car beside the race chimes
  (`DriveAudio.playFinish`). The place is a card over the bonnet (`FinishPlaceView`: it lands from
  2.6 times its size and the money rises in after it, as index.js animates them, the whole fading at
  0.88 of its time); the confetti flies on a sheet 3 m wide 1.8 m ahead, fixed to the cab as the
  game's screen is to its camera, each piece on the game's own keyframes and curves in the game's
  pixels (`FinishConfetti` in the kit, `FinishConfettiView` in the app); with Reduce Motion the place
  simply stands and nothing flies, as the game's `prefers-reduced-motion` has it.
  `finish.spec-node.mjs` races the opening run to its line with the race's test driver among the
  slice's traffic: second, its place on the tick of the line with finishLook's looks and "+$1,000",
  then 118 ticks of easeOff's firm brake with followStreet's bend, each computed by the game's own
  functions from the car before the tick, from 44.2 m/s to 1.35 m/s, and none after; and a touch of
  the gas ends the ease for good. Kit `FinishShowTests` holds the timings, the curves and the
  confetti's flights, and replays the race and the ease under JavaScriptCore.
- **The getaway after the opening race** (CORE_VERSION 79) is the web game's loop's second game
  (issue 720, `sticky/index.js` over `race-end/`, `missions/run.mjs`, `getaway/` and `missions/chase/`).
  Once the place has had the screen, the list after a race opens on the wheel (`offerAfterOpening`
  over `race-end/offer.mjs` endOffer, as `race-end/view.js` shows it): the getaway first and lit,
  counting down `AFTER_OPENING_S` (10 s), then the next course and this race again (endList over the
  drive's courses). The D-pad moves the lit row and starts its count again, A takes it, B (or X or
  Y, as `main.js` menuPad hands them) closes the list; it goes when the cab drives away or nobody is
  at the wheel, as `main.js` raceEnd's `away` has it. Taken, or left to its count, the getaway starts
  where the cab stands: a stranger from the street's people runs to the passenger's door, it opens
  and shuts and they sit (`missions/hop-in.mjs`; a cab under way has them in at once), the card
  ("Getaway driver", "Lose 4 black cars!") holds a standing cab whatever the pedals say, "Drive!",
  and four black cars of the board's security, lent from the traffic in `chase/index.js`'s paint
  with three amber light-bar boxes each, hunt the cab with rams, cut-ins, spike strips and grabs at
  the bag ($100 each grab while the cab stands, "Caught!" when it is empty), as the game's own modules
  run them in the core. The words in the middle of the picture slam in, stand and go on `missions/hud.js`
  say's keyframes and curve ("Drive!", "Go, go, go!", "-$100", "Lost one!", how it ended); the box
  holds the goal, the bag's bar and one sign a hunter; the passenger's lines and Bay FM's call are
  the game's recordings (`voices/lines.mjs` lineId: the scene's `audio/voices`), spoken from the
  passenger's seat; the chase's horns, tyres and bumps (`missions/chase/sounds.mjs`) are rendered by
  the game's own cue player in an OfflineAudioContext (`tools/capture-chase-sounds.mjs`,
  `Resources/ChaseSounds/`, the scene's `audio/chase`) and sound from the cab at the game's levels.
  When it ends, sticky's run card: "Caught" or the loop's clock, "New best", three stars and the next
  one to get, its rows, and Try again (caught: the getaway once more from right here), Race again
  and Keep driving; the controller answers it as `menu-clean` has it (the focus on the first button,
  the D-pad along them, A the focused one, B Keep driving, nothing taken for 600 ms after it shows
  or after a press in that time), and the app's own Y and D-pad up (reset) are held back under the
  list and the card. The core keeps the light bars, spike strips, flying bills, sparks and smoke as
  `street-events/actors` makes them and hands them packed each tick (`getawayThings`); the app
  draws them (`GetawayThingsView`: lit boxes and billboard puffs, moved between ticks), repaints the
  hunters among the traffic cars (`TrafficCars.repaint`) and shows the list, card, box, words and run
  card in the race overlay (`GetawayPanels.swift`). Not carried: the list's other missions and the
  getaway's story line (`story.why`), the hop-in's picture,
  the mission card's buttons and holding X to leave it (no button on the pad), the game's SVG icons
  (an SF Symbol car stands in) and the smoke's noise. `getaway.spec-node.mjs` holds the list, the
  start, the hunt and the end to the game's modules on the drive's streets (one cab gets away, one
  that stands is caught); kit `GetawayTests` replays the list, the stranger, the held card, the four
  hunters, the grabs 3 s apart, Caught and Try again under JavaScriptCore (Node through the same
  bridge: the list 191 ticks after the line, the card at 850, five grabs from 1259, the run card at
  2079), and holds the pad, the words' curve and the things' unpacking.
- **The list and the result card after a course race** (CORE_VERSION 80) are `main.js` raceEndFrame's
  over `race/index.js` afterRace. Once a course of the list (the Fisherman's Wharf sprint) is over and
  its result card comes up, `TIMING.banner` (3 s) after the line, the same list as after the opening
  race opens at the top left (endOffer over the drive's courses: the next race, `next-course.mjs`
  followOnId, which on a ladder of one is this course again; Race again; the other courses by
  distance), with nothing lit counting (a count is a trainer rider's), and stays while the card
  stands. The card is the game's `race-card` in its result look at the top right: the place
  ("1st OF 5"), the course and its prize, its rows (prize, balance in debt red when it is down, time,
  best, the winner and the cars round the player, the rivals' lines), the next course up the
  ladder after a podium, Rematch and "Back to the shift", and its timer bar running down
  `TIMING.result` (10 s); the race box on the dashboard goes as the game hides it at the result.
  Closing the list (B, or the ×) is `race.stop()` and takes the card with it; Race again starts the
  course anew from its grid, and a row starts that course. Left alone, the card goes by itself after
  its 10 s and the race is over: the core leaves it in that tick (a 'leave' event, as after the
  opening run), the street has its cars back, and the drive goes on with the list still up until a
  row is taken, it is closed or the cab drives away, as the game's drive goes on past a line. So
  there is no pause menu at the line of a course race any more on a drive with traffic; the
  headless race driver and a core without traffic keep the old end (the drive stops past the line
  and the pause card shows the result card), which the unattended kit loop and `CourseTests` read.
  Race again is the game's rematch on a plain result: the same course and a full field (its
  one-rival rematch comes only with a garage rival's offer, which the drive does not carry).
  `getaway.spec-node.mjs` races the wharf to its line and holds the list's rows to endList's, its
  timing to the result card's, Race again, B closing it with the card, the card going by itself and
  the cab driving on; kit `GetawayTests` runs it through the `DriveLoop` under JavaScriptCore (Node
  through the same bridge: the result and the list 180 ticks after the line, rows next and again,
  the timer 1 then 0.8 120 ticks on, the end and the leave 600 ticks after the card came).
- **"Start now": the list's challenges close by** (CORE_VERSION 81) are `race-end/offer.mjs`
  endOffer's `playground?.nearest?.(car.x, car.z, 40)` over the drive's own playground
  (`playground/index.js` nearest): after the opening race and after a course race the list ends
  with "Around the city", the nearest challenge of each kind with its kind and distance ("Pier 39
  to Ghirardelli · Time trial · 400 ft away", the Embarcadero speed trap). A row picked is the
  game's `race.stop(car); playground?.startFromMap?.(id)`: the race is stopped and left in that
  moment (the result card goes with it), then `startFromMap` puts the car on the challenge's line,
  facing its way (`travel.mjs` jumpTarget), under `hop.js`'s cover and `hop.mjs`'s timing. The
  drive's slice is whole and built where the car is put, so the cover stands `HOP.least` (0.7 s)
  with the brakes held (`main.js` hopCity.hold, `hopHeld`), fades in `HOP.fade` (0.35 s) with the
  car free, and once it has gone the challenge begins with its count, as from its marker. In the
  headset the cab stays, the steady thing round the seated player while the world is swapped:
  round the seat, 3.6 m out, the game's dark (`#pg-hop`'s background) stands in place of the
  street, and over the bonnet where the race's banner stands, the start's poster
  (`menu-starts/poster.webp`, which `main.js` hands the playground as `picture`: the Ferry Building
  start has no poster of its own) with the place's name and the thin purple bar whose stripe
  slides to and fro (still under Reduce Motion); both go together over the fade with CSS's
  `ease-in` (kit `HopCover`). Nothing is fixed to the head, and the black put-back fade stays off
  under the cover and at the challenge's start on its line. `export-scene.mjs` hopCover copies the
  poster into the scene and reads the colours, the shade, the bar's width, travel and seconds and
  the fade from `HOP_CSS` and `HOP`, and stops on a change there. Not carried: the game's `letGo`
  line ("Your rider got out", "Your pickup is called off": the drive's Start now ends no fare, and
  none rides while the list stands after a race) and the list's other missions.
  `list-try.spec-node.mjs` races the wharf, picks the trial and holds the race's end, the car on
  the line, the cover's 42 held ticks and 21 fading ones and the count after them to the game's
  modules; kit `HopTests` runs the same through the `DriveLoop` under JavaScriptCore with the
  presenter (no black) and the cover's opacity, and holds `HopCover`'s curve and stripe.
- **The Crissy Field ramp trucks** (CORE_VERSION 82). The web game parks two flatbed trucks with
  steel ramp decks in Crissy Field's lots (`waterfront/stunts`, since Dec 14: the Old Mason and the
  East Beach ramp truck). `main.js` makes them on its ground (`createStuntCourse(ground)`) and asks
  `stunts/trucks.js`, each step of the player's car, for the deck the wheels ride (`rideSurface`,
  near a truck) and the chassis met from below or from the side (`obstacles`), both the course
  module's own `rampContact`. The core makes the same course with the game's module on the slice's
  ground and hands both to the car step as `main.js` does (the chassis after the level filter,
  inside the race's). The scenery draws the Old Mason truck as the game draws it; its aisle runs
  39 m from the park ride's way, which the drive keeps once the opening race is left, so the cab
  can run up its deck and fly over the aisle before the slice puts back a car 3 s off its ways (the
  East Beach truck stands 148 m off, past the slice). Not carried: the playground's two jumps from
  the trucks (the drive runs no jump, and their start is 28 m back down the aisle, 39 m off the
  drive's ways, past its 25 m roam). `ramp-trucks.spec-node.mjs` holds the core's trucks, decks and
  chassis to the ones the game makes on the whole city every 25 cm round each truck, and drives the
  cab up the deck (its centre on the game's deck profile to the centimetre, off the lip at 27 m/s,
  6 m over the aisle at the top, down 61 m on) and into the chassis from the side (it stops beside
  the truck, as it drove through it before).
- **A cyclist thrown off** (CORE_VERSION 83). Since Dec 29 the web game's cab throws a Marina trail
  or bike lane cyclist off their bicycle when it touches the bike (`marina-trail/view.js` gives
  each drawn rider a person among the crowd's others, `promenade/crowd.mjs` throws them from the
  joints as drawn, `tumble.mjs` runs the fall). The bicycle tips over onto its side, is pushed a
  little way on and stays where it fell while the rider tumbles, lies, gets up, shakes a fist or
  laughs and walks back to it; then it stands up again and they ride on (`bikes.js` `fallen`). The
  core gives the crowd the drawn cyclists as `main.js` does and mirrors `view.js`'s lines (a fallen
  rider stops and keeps their bike while near); `bikes.js`'s own lines run on a skeleton for each
  bike of the pool made from the scene's record (each rider body's joints, rests and pedalling
  keys), with the game's `tumble-body.js` posing it (`core/trail-falls.mjs`), and the bridge hands
  the app each fallen bike's machine tip and place, helmet and joints (`trailFalls`), which
  `TrailBikesView` draws on the bike's machine, body and helmet. `trail-falls.spec-node.mjs` holds
  the joints read and the fallen bike to the game's own bikes through whole falls (every bone
  within 0.0003 mm), runs the trail life beside the game's with a rider thrown, tick for tick
  (13 s off the bike, then riding on), and has the drive's cab throw a bike lane rider on the
  Embarcadero (the bike on its side 12 s, back on at 13 s, the bundle telling it as the module
  does); the kit's `TrailRidersTests` reads the packed falls and poses the body from them where the
  game's fallen body stands.
- **People knocked over near the cab** (CORE_VERSION 84). In the web game a grown-up the cab
  reaches is shoved off balance or thrown over the bonnet, lies a moment, gets up and shakes a
  fist or laughs, and one who sees a fast cab coming leaps out of its way (`promenade/tumble.mjs`,
  run by the crowd). Near the camera their skinned body draws it: after its clips the skeleton
  follows the tumble's fourteen joints, the trunk set by the hips and shoulders, each limb aimed
  at its next joint, the head looking where the fall says and the shoes pointing their way
  (`view.js`'s fallers: `tumble-body.js` over `skateboard/body.js`; `run-club.js` the same for a
  runner who is down). The headset ran the game's tumble but drew those bodies upright in their
  walk. Now the core hands over what `tumble-body.js` hands the body's pose (`core/near-falls.mjs`,
  `nearFalls`: the joints, the look, the shoes' way), with `view.js`'s lines mirrored (one in a
  tumble turns no head to the cab), and the app poses the bones from it after the clips
  (`TumblePose.swift`, following `tools/near-pose.mjs` `nearTumble` line for line, three.js's own
  sums included). `near-falls.spec-node.mjs` holds the pose to the game's own `tumble-body.js` on
  the game's own bodies through whole falls (shoved, over the bonnet, thrown), the core's falls
  to what `view.js` hands it, the stand-ins' to the game bodies', and has the drive's cab knock a
  walker over by the Ferry Building and a run club runner over on the Green, the bundle telling
  it as the module does; the kit's `NearFallsTests` poses the bones and skinned vertices where
  the game's tumble left the game's body at each phase of a fall (`reference-near-bodies.json`
  `falls`). The lagoon walk's walkers by the wharf are among the crowd's guests and fall the same
  way: `lagoon-falls.spec-node.mjs` has one knocked over beside the parked cab, and they stagger,
  fly, lie, get up, laugh or shake a fist at it and walk on along the walk, drawn in the tumble as
  the game's own body on every tick.
- **Shoppers' canvas totes** (CORE_VERSION 85). In the web game every third walker on the Ferry
  Building's plaza, one in thirteen on the wharf and by the Ferry Building, a third of the
  ferry's shoppers, a quarter of the lagoon walkers and West Bluff's shop visitor carry a canvas
  tote, and a fare's rider who was one keeps it (`crowd.mjs`, `ferry-shoppers.mjs`,
  `lagoon-walk.js`, `shop-visitor.js`). Near the camera the bag hangs from the hand on their side,
  the middle of its straps in the fingers, turned with the body and canted out from the swinging
  thigh, a little bigger or smaller and one of five colours by the person
  (`promenade/market-bags.js`, called after the head's glance in `view.js`; none on a jogger or
  in a tumble). The headset drew none. Now the core says who carries one among the near bodies
  (`nearTotes`, `view.js`'s line mirrored), the app hangs the game's own sewn bag (`totes.fcm`,
  exported from `market-bags.js` itself, a node for each colour) from the hand it poses
  (`NearTote`, following `tools/near-pose.mjs` `nearTote`), and the bag casts its shadow as the
  game's does. `near-totes.spec-node.mjs` holds the bag to the game's own `market-bags.js` on the
  game's own bodies along the drive from the Ferry Building (1,247 bags on 14 people over 943 ticks,
  within 8 micrometres: the float32 the game keeps its bags in), the carriers to `view.js`'s, the stand-ins' to the game bodies', and has the
  cab knock a carrier over: no bag while they tumble, their bag again once up; the kit's
  `NearTotesTests` hangs it where the game hung it on the reference cruise
  (`reference-near-bodies.json` `totes`). The bag follows the arms as the port poses them,
  raised ones included (below).
- **People cheering and filming the cab as it speeds past** (CORE_VERSION 86). In the web game
  a car going by fast (over 14 m/s, within 13 m) makes some of the people near the street react:
  some cheer with a hop and their arms up, waving, some hold up a phone in both hands to film it;
  and one the car knocked over shakes a fist at it, throws up both hands or laughs once they are
  up (`thrills.mjs`, `tumble.mjs`). Near the camera `view.js` lays the arms over each body's clips
  after the head's glance (`gestures.mjs`: each upper arm, then forearm, turned toward the
  gesture's way in the body's frame by how far up the arms are) and draws the phone between the
  filming hands, its screen lit toward its owner. The headset's people kept their arms down. Now
  the core lays the game's own `gestures.mjs` over its bodies as `view.js` does and hands over
  each gesture (`nearGestures`: who, which, how far up, the view's clock and the person's
  offset), the app raises the arms over its bones from it (`GesturePose.swift`, following
  `tools/near-pose.mjs` `nearGesture`, three.js's own `slerp` included) before a tumble and the
  tote, and holds up the game's own phone (`phone.fcm`, made by running `view.js`'s own line).
  `near-gestures.spec-node.mjs` drives past the people at 20 m/s from the Ferry Building, then
  stops and knocks six over: 4,113 raised pairs of arms on 55 people, all five gestures (2,350
  cheering, 1,370 filming with 1,314 phones, 258 throwing up their hands, 129 laughing, 6 shaking
  a fist), the arms within 0.1 micrometre of the game's own on the game's own bodies, the phone
  the same and a carrier's tote following the raised hand as the game's does; the core's
  gestures are `view.js`'s choice, the stand-ins' the game bodies', the bundle the module, and at
  the people's own cruise (13.41 m/s) nobody's arms go up. The kit's `NearGesturesTests` raises
  the arms and holds the phone where the game's own did on the reference drive
  (`reference-near-bodies.json` `gestures`).
- **Nobody walks through anybody, nor through a car** (CORE_VERSION 87). In the web game each
  street's people keep their own paths and look out only for their own kind, so two of them could
  share a spot on a pavement and someone stepping off the kerb could stand inside a passing car;
  `main.js`'s last pass of each tick, after the crowd's step, takes the overlap out
  (`promenade/personal-space.mjs` `keepApart`): two people too close step apart a little each tick
  (a walker round someone standing, two walkers head on each to their own right), and one inside a
  car's outline steps out of it, over the crowd, the people at the crosswalks, the lagoon walk's
  walkers and West Bluff's visitor, the side streets' walkers and the crowd's others within 80 m,
  and the traffic, the parked cars, the streetcars, the race's cars near the cab, the kerb cars,
  the cable cars and the Wharf loop's cars round it. The crowd's walkers are moved along their
  lanes, so the push stays (crowd.mjs `nudge`). The headset ran none of it. Now the core runs the
  game's own pass over the same people and cars after its crowd's step (`drive-core.mjs`
  `partPeople`, `main.js`'s lines mirrored), the crowd's walkers moved by crowd.mjs's nudge word for
  word (`core/people.mjs` `crowdNudge`; `people.spec-node.mjs` holds it to the game's own nudge
  walker for walker). It was built switched off (CORE_VERSION 87 and 88): along the assisted
  course it brought on a wait in the game's own code. At Marina Blvd's crosswalk, 4.47 km in, the
  slow cab sent a woman who was crossing aside (`tumble.mjs` `stepAside`); she waited in the
  tumble's 'wait' phase for the car to be 1.4 m clear and off her place, while `crosswalks.mjs`
  still counted her as crossing, so the guided cab waited for her, and neither moved again. The
  game mended it on Jan 1 (`main` 3dd5611e, PR 985): one waiting in the tumble now stands in the
  crosswalks' `aside` list, which `main.js` hands to the traffic alone, so the cab drives on and
  the other cars still stop for her. The core hands it on the same way (CORE_VERSION 89) and the
  pass is on (`{ apart: false }` leaves it out, as the game's `?apart=0` does).
  `crowd-parting.spec-node.mjs` drives the course from the Ferry Building
  with and without the pass: about 99 people round the cab, shoulders inside shoulders (under
  0.36 m) on 133 of the samples without it and none with it, pairs closer than half a metre 459
  and 298 (an overlap is taken out over a few ticks, as in the game), every pushed walker on its
  lane's spot, nobody inside a moving car; one standing where a car is set down steps out to the
  game's 0.3 m round it at once; and the bundle parts them as the module does. It costs about
  0.2 ms a tick with a JIT.
- **The calm ride to Crissy Field** (CORE_VERSION 88, the web game's issue 911, the owner on Dec 30:
  "I have them pick someone up at Crissy field and drop them off in the presidio as a chill game").
  The list after the opening race has a second row under the getaway, "Passenger at Crissy Field ·
  A calm ride to Fort Point · the Presidio" (`sticky/index.js` offerAfterOpening over
  `sticky/pickup-card.mjs` afterOpening: only after the Ferry Building's race, whose line is on Marina
  Blvd). Picked, it takes the finish's note away and books the game's own ride from where the cab
  stands (`marina-fare.mjs` makeMarinaFare at 'crissy': the rider on Mason St within 150 m of the
  game's point, set down on Marine Dr short of the Fort Point gate), and the loop takes the drive on
  as that ride's. From then to the stop one card stands over the dashboard in the game's words
  (`pickupCard`: "Your passenger", "Passenger at Crissy Field", "1.8 km · to Fort Point · the
  Presidio", and how to stop), in the words of the hands on the wheel: "LT to stop in the green
  circle" with the controller, and with look and pinch the headset's own "Pinch Brake to stop in the
  green circle" (the game names a keyboard's S there); near the drop the circle is gold. While it
  shows the arrow only points (its words are on the card), the trip meter waits for the rider, the
  dashboard says "Hold the brake" no more, and under the finish's note no card shows, as the game's
  `body.calm-ride`, `body.calm-pickup` and `calmCardFrame` have it; riding along there is none. A
  trainer rider's calm cruise (`calm-ride.mjs`, the game steering the trainer's ride) is not carried:
  the headset has no trainer, so the ride is never booked at once after the line. `calm-ride.spec-node.mjs`
  holds the card to `pickupCard` for every hand, and races the slice to its line, picks the row, checks
  the ride's stops and the card at the wheel, and drives it with the guided cab to Fort Point, paid in
  full with no put-back; `export-slice.mjs` checkParkRide holds the slice's calm ride (its way, stops
  and quote) to the whole city's with every export; kit `ParkRideTests` picks the row through the
  `DriveLoop` under JavaScriptCore and reads the card in the headset's words.
- **The work zone's cones.** The web game stands three loose traffic cones by the kerb 37 to
  45 m past the start, "loose objects with actual mass" (`waterfront/roadside.js`). Since Dec 24
  they are the game's knockables, rigid bodies thrown by the car through
  `waterfront/knockables/knocks.mjs`: a struck cone tumbles (it may go over its tip and roll
  back), comes to rest on its side and lies there until a new drive. The core gives them to the
  same knocks (`CONES` in `drive-core.mjs`, under a drift guard): only the player's car moves
  them, and, as in the game, a light thing knocked makes no sound of its own (knocks.mjs hands
  only a heavy blow to the car's contacts, which the impact tracker hears). A "cone" event says
  where each one is (a new drive and the race's grid tell all three; a struck one every tick
  until it lies still) and, once struck, how the body has turned it (`q`, the game's
  `knockedMatrix` about the model's foot); the app draws the game's cone model
  (`public/models/traffic-cone.glb`, 346 triangles, exported as `traffic-cone.fcm`) so
  (`ConePose`). Neither reference drive touches them.
- **Into the bay.** As in the web game, a cab driven off the promenade goes into the water
  (`waterfront/water-crash.mjs`, run by the core as `main.js` step runs it): its nose is swept
  each tick for open water before the walls stop it (`waterEntry`), and where it meets the
  water the game's splash goes up and is heard, the cab is gone and nothing moves for 1.05 s
  (the game counts no tick), then it is put back ashore at the dry, clear place the game finds
  (`respawnNearWater`, `dryCabPose`; else its recovery pose), turned inland, and flashes three
  times. The water's edge is the game's: `export-slice.mjs` carries the shore's segments and
  cells within reach of the course (617 segments) and fails unless the water's level from the
  slice equals the game's at all 1.8 million points it reads; where a deck lies over the water
  (the south waterfront's, the wharves', Pier 39's, the piers' floors) the cab stands on it, as
  `main.js`'s `deckAt` has it. The frame says where the crash is (`water`, `cabHidden`,
  `waterAge`), a "water" event where the cab met the water, a "sound" of kind splash comes with
  it and a "recover" with `water` once it is ashore. The splash's sound is the sound bank's
  recorded splash, as the game's voice plays it for `street-audio.js` `waterBurst` (its
  synthesised splash, which the game plays under it, stays rendered as `water-splash.wav`). The splash's
  drawing is the game's `water-crash-view.js`: its two shapes are exported from the view itself
  (`water-splash.fcm`: three's icosphere for the core, the column and the ten lobes, and the
  ring of spray), and how each part is placed, sized, coloured and faded at each moment is
  mirrored in the kit (`WaterSplash`) and held to the view's own draw in Node at 2,340 numbers.
  The app hides the cab as the game does, but for the three flashes when the device asks for
  flashing lights to be dimmed (Dim Flashing Lights): then the cab is simply there again. Not
  carried: `main.js` stops the horn at the splash, and it refuses a race while a crash is on;
  the app's race starts from its grid, which ends any crash.
- **The grind along a wall.** The cab dragged along a wall, a kerb car, a streetcar or a post
  grinds as the web game's voice grinds (`voices.js` `synthScrape`, fed each tick the strongest
  sliding contact the game's impact tracker hears; the floor on a kerb keeps playing the
  recorded underbody loop). The game only synthesises it, so `capture-contact-synth.mjs` renders
  the voice itself in Chromium: a loop for each material (concrete, panel, steel, post) at each
  of four sliding speeds (2, 5, 11 and 24 m/s), at full gain and pressure inside the cab's
  muffling, taken once its level has settled, made 1.5 times louder (so a speed over a loop's
  step still plays it turned down) and its ends crossfaded so it repeats without a seam (16
  loops of 1.25 s), and the knock of a touch inside the grind at four throws of the voice's
  dice. Each tick the core names the loop nearest the speed (held a little past halfway, so
  two loops do not take turns), its gain and rate against the render and where on the body it
  slides (frame `grindClip`, `grindGain`, `grindRate`, `grindAhead`, `grindRight`), and a
  touch closing fast enough is a "sound" event of kind knock. The app plays the loop from that
  place on the chassis, swaps loops and fades the last one out as the voice does (the scene's
  `audio.grind`). Fed the same scrapes, `voices.js` itself sets the same level and rate to the
  bit; the band the grit sounds through is the voice's within 7.4 % on the test drives (a loop
  slowed or sped to a speed between its steps carries its band with it).
- **The F line's streetcars.** Two PCC streetcars run in the Embarcadero's median as the web
  game runs them (`waterfront/streetcar/`), between the stub terminal at the Ferry Building and
  the one at Washington St: the game's own service (`service.mjs`: the dwell with the doors
  open, the run at the line's speed, the crossovers' interlocking, each car's look ahead and
  stand-off from anything on the rails), on the game's own alignment over the slice's roads
  (`alignment.mjs`; the slice's track, rail tops and fixtures equal the whole city's, and 300 s of
  service on each are equal). The core steps them after the traffic as main.js does, with the
  cab and the traffic as the vehicles they look out for (traffic too far from the block to meet
  either car this tick is left out, which changes nothing), so a car stops short of a cab or a
  car on its rails; the cab meets a car as the game's cab does, an `ImpactBody` of ten circles
  whose blow the car takes only along its rails, with the game's crash recording; the median's
  island is under the tyres (index.js `islandContact`, copied word for word under a drift guard,
  `STREETCARS`), and a race holds both cars where `race/rail-hold.mjs` holds them for the
  opening course. The app draws the game's own car: `model.js` `buildCarParts` and
  `cabin/furnish.js` `buildCabin` run in Node and exported as `streetcar.fcm` (the body's
  vertex colours as texels of one 16 px palette; 4,588 triangles in the body, 4,864 in the
  cabin, 72 a door leaf), its eight
  folding door leaves swung on the platform side as `index.js` swings them, the cabin's seats
  and rails within 70 m, and each leg's destination sign ("F | Washington St", "F | Ferry
  Building") at both ends: `model.js` `signTexture`, the game's canvas drawn in Chromium by
  `tools/capture-streetcar-signs.mjs` (`--check` in the Node job). The kit mixes their poses
  between ticks (`StreetcarPose`); a car that turned about at its terminal or was put there is
  drawn where it is. Not carried: the night glow of the cabin and its lamps, the cab's own riding of a car
  (`foot-moves`), and the Muni metro, which is off this course (the cable cars are below). What it costs:
  without a JIT, about 200 ticks a pass (the two cars passing each other mid-block) take 4 to
  6.5 ms in Node where a tick otherwise takes 0.7 ms: each car's look ahead sweeps its front
  along 60 m and more of rail against the other car on the next track, the game's code as it
  stands (`StreetcarTests.testATickAsTheStreetcarsPassTiming` prints it from the hosted Macs).
- **The F line's riders.** People come to the line's two platforms (the Ferry Building's
  strip and the Washington St island), wait, step up into a car when it has opened its doors,
  ride to the other end and get off and walk away, as the web game's own riders do
  (`waterfront/streetcar/riders/`: pure modules, stepped by the core after the streetcars with
  the cab as `main.js` steps them, made on `main.js`'s ground and the route kerbs' stone top).
  They walk only with the pavements' people (with empty pavements the platforms are empty
  too, and beside a race unless `-racePeople YES`), and they are what `main.js` hands the
  crowd as its `guests`: the crowd's step makes way for them, the footsteps of those near the
  cab are heard, and those on foot are drawn as the game's view draws its guests, with the
  look `view.js` gives them by their id alone (13 on the Ferry Building's platform at the
  start; 11 to 20 in sight along the way). A rider's id runs on from 810,000; the record keeps
  the first 1,000 riders' looks, about a hundred minutes of the line, and a later rider wears
  the look of their serial less a multiple of 1,000. A Node test steps the game's riders
  beside the core's for a minute among the traffic and the crowd and finds them the same
  people at the same places on every tick. Where the game's riders appear and vanish only out
  of its camera's sight, here it is out of the cab's (a headset looks every way: a rider may
  be seen to step out of a car's door or vanish at the platform's end). Not carried: the
  game's near bodies' boarding steps (they get the walking figure). What they cost: without a
  JIT in Node, a tick among the traffic and the people from 6.6 to 7.4 ms (median).
- **The F line's riders inside the cars.** Those who have boarded sit on the car's seats,
  stand when the seats are taken, get up at the far terminal and queue for the door, and
  stand in the doorway as they step in and out, as the web game's cabin has them
  (`main.js` `streetcars.passengers`): the game's `cabin/aboard.mjs` (`createAboard`, pure)
  run by the core after the riders each tick with the tick's length (the game runs it once a
  drawn frame with the frame's). Each wears one of the 13 bodies the game seats in the cab
  (`RIDER_FILES`), picked by their id alone as `src/render/crowd-humans.ts` `characterFor`
  picks it (copied into the core, as that file imports three.js; a test holds the copy to the
  original over many ids), so, as in the game, it need not be the figure they wore on the
  platform. The bodies are posed by the game's `cabin/pose.mjs` (`seatRocketbox`,
  `standRocketbox`, `bakeSkinned`) in Node (`tools/game-occupants.mjs` `cabinRiders`), each
  skin baked on its own where the game bakes its compacted avatar (the same skeleton and
  vertices), and written as two more nodes of each body's file (`rider-<body>.fcm`:
  `streetcar-seated`, `streetcar-standing`; 2.2 MB a file, was 1.5, the same pictures). The
  core tells where each one is (bridge `streetcarRiders`: car, pose, body, place and turn in
  the car's frame, or the world's in a doorway); the app (`RiderBodies`, shared with the
  cab's seated rider, and `Streetcars.riders`) draws a car's riders while the car is within
  70 m (`CABIN_M`, with its seats), those in a doorway while either car is, at most 12 of one
  body in one pose (`CAP`), as children of their car, so they ride with it as it is drawn
  between ticks. On the reference drive at most 11 are inside at once (6,700 to 9,300
  triangles a body). Not carried: the cabin's night glow on them, and the near bodies' own
  boarding steps (`waterfront/boarding`).
- **The Powell–Hyde cable cars.** The web game runs six cable cars on the Powell–Hyde line
  (`waterfront/cable-car/`: Powell & Market up Powell, Jackson and Hyde to the Hyde & Beach
  turntable and back down Washington, 6.8 km). The opening race crosses Hyde St at Bay St, 210 m
  below the turntable, and the line runs up to 1.7 km from the drive's ways. The core
  (`core/cable-cars.mjs`) runs the game's own service on the game's own line: `route.mjs`
  `buildCableRoute` on the whole city with `main.js`'s ground and the Hyde pier's turnaround
  site, carried in the slice as the game makes it (`cableCars`: the path every metre, its 83
  crossings, 67 stops, 67 signals and the two tables, 313 KB; a whole-city context builds it
  again) and each signal's phase group from `main.js`'s intersections, so `service.mjs`
  `stepCableCars` sees the same aspects as the game's (`signalAspect` on the tick). As in
  `main.js`, the core steps the cars after the streetcars with the traffic as two circles a car
  and the cab as the vehicles they stop short of (the game's strays and parked taxi are not
  carried), and the last tick's guests as the people; the cab's step meets each car as four fixed circles along
  its body (`index.js` `nearby`, passed over by a body above its roof); the traffic gives way to
  three points along each car within 260 m of the cab, as it gives way to people on a
  crossing; a race holds the cars off its course where `race/rail-hold.mjs` holds the street
  (`setHold`); a new drive spaces the cars round the line again. `index.js` draws with three.js,
  which the core has not, so its few lines of glue (the lift over the street and the raised
  Hyde & Beach platform, the circles and points, the board each car shows, the tables turned
  to the cars standing on them when the line is made) are mirrored under the drift guard. A
  Node test runs `index.js` itself beside the core for 150 s of assisted cruise among the
  traffic and finds the same service state on every tick, the same circles, points, poses,
  boards and table decks; another stands the cab across the inbound rails at Hyde & Bay and
  watches a car stop 2.99 m short of it after 134.7 s. The bridge hands the app the line's
  tables and view (`cableCars`) and each car's pose, board, push and table a tick
  (`cableCarPoses`, `CABLE_CAR_FIELDS`). On the reference drive no car comes within 130 m of
  the cab, so its frames are unchanged.

  The people are the game's too. The core mirrors `index.js` `draw`'s people under the drift
  guard: each car's riders (`riderLayout`, the gripman and conductor in the crew's uniform, who
  step off while the car is pushed round), the two crew pushing a car round its table at its
  ends, bobbing and leant into it, the two standing by at each idle table's edge, and the
  waiting lines at both tables laid on the whole city's ground (in the slice record). The bridge
  hands the riders and lines with the line (`cableCars`: `riders`, `queues`) and the decks'
  turn and the crews a tick (`cableCarCrew`). A Node test runs `index.js` beside the core's
  service for 45 s and, for viewers at both tables and at Hyde & Bay, finds every figure it
  draws where the app's rule places one (408 views; 89 riders, 20 in line, the crews pushing).

  The app draws the line as `index.js` does (`CableCarsView`): the track along the whole line
  and the two decks (turned as the crews push) while the eye is within 1.4 km of the line, each
  car whole with the board of its leg within 170 m and as the far car within 1.4 km, and within
  140 m the riders, crews and lines (kit `CableCarPeople`), each figure tinted by its clothes and
  skin colours in linear light as the game's instance colours are. The models are the game's
  own (`cable-car.fcm`: `export-scene.mjs` `exportCableCars` runs `createCablecars` on the whole
  city with the drive's weather and takes its group's meshes and materials: the track cut into
  250 m squares, 81,444 triangles; each deck 240; the car 2,976 in paint, metal and glass; the
  far car 368; the figures 224 standing and 248 seated, each with a clothes and a skin part, on
  one palette picture). The route boards are `model.js` `boardTexture`'s canvases, captured from
  the game in Chromium (`tools/capture-cable-boards.mjs`, `Resources/CableCar`, with `--check`
  in the Node job). The desk preview draws all of it (`--no-cable-cars` leaves it out), and the
  game's own shots of the Hyde & Bay crossing and of a car 33 m off match it (the game too hides
  the rails under the crossing's raised junction surface). `-cableCars NO` leaves the line out
  of the view; the drive still runs it. Not carried: the running-board riders of the car nearest
  the camera (within 60 m), which the game swaps for its skinned park bodies holding the poles
  (`cablecar-jump/riders.js`, on in every game; the app draws the plain figures there, as the
  game does farther off), the player's own ride on a car (`cablecar-jump/`), and the night glow
  of its windows (the drive is by day). The line's sounds are the game's too
  (`cable-car/audio.js`, run once a frame by `main.js` with the camera as the listener): the
  gripman's bell, the wheels' clatter over each crossing and the hum of the cable in its slot,
  which since Dec 24 the game plays from its sound bank's recordings (`sound-bank.mjs`: 'bell',
  'track' and the looped 'cable', its old synthesis only until the bank decodes), rendered from
  its own code in Chromium's offline Web Audio heard on the source, the bank served to the page
  and sliced by the game's own code (`tools/capture-cable-sounds.mjs`, `Resources/CableSounds`:
  one strike of the bell, the one recording of a wheel's burst, one whole turn of the hum's loop;
  `--check` in the Node job; the scene's `audio.cable`). The core hands each tick's bells and crossings to the
  app (`cableCarSounds`, the events the game's line raises), and the kit hears them by the
  game's rules (`CableCarSounds`: `audio-rules.mjs`'s earshots, 170 m for the bell, 80 m for the
  clatter and 45 m for the hum, falling with the square of distance from the eye; a ring's
  strikes 0.32 s apart, at most four; a burst under each axle of each truck at the car's speed,
  none under 0.3 m/s; the hum's loop eased to its level with the bank's 0.045 s constant). The app
  (`CableCarAudio`) plays the bell and the clatter from the car and the hum from the nearest
  stretch of the line, with RealityKit's own fall-off off, so the level is the game's and the
  direction is the headset's (the game plays them without one).
- **Taxi shifts.** The launcher's third drive: the web game's fares along the waterfront, from
  the Ferry Building on. The game books a ride with its own dispatch (`city-dispatch.mjs`
  `createCityDispatch`) over the streets it can reach; here those are the course's own 31
  streets (`fare-session.mjs` `courseStreets`), over which it books the same rides on the
  slice as on its whole city (138 of 156 asks along the course, the rest finding none on the
  course's streets: 200 to 1,742 m). The ride is the game's: `journey.mjs` `startFare` and
  `updateFare` (a pickup deadline, then the drop's), `taximeter.mjs` (the quote, $12.50 and
  1.25 ¢ a metre, the allowance, the signs' seconds for the guided driver, the price after
  blows and lateness, 50 ¢ a second; the wallet under the game's own key, booked at once
  where there are no Web Locks, as in JavaScriptCore), `fare-kerb.mjs` `kerbFree` (a stop is
  booked clear of the kerb's parked cars that stand, on a kerb planned already or far enough off
  to be held clear unseen: the clearways below),
  the rider from the game's promenade crowd (`crowd.mjs`: a resident who hails from the
  pavement, or one of the 997 the dispatch sends, walking to the stop and getting in by the
  taxi's rear right door as `vehicle.js` seats them for the cab the app draws, out again over
  the side at the drop). The glue that ties them in `main.js` (acceptHail, bookTrip, changeLeg, requestRider,
  toggleFare, the pull-over beside someone hailing, the step's order) and the dashboard's
  words (`instruments.js` paint, the trip and shift meters, `markers.js` and `fare-arrows.mjs`
  for the stop's mark) are page code, so `core/fare-session.mjs` follows them line for line
  under a drift guard. With the assisted driver the cab asks for its own rides, as the
  game's Ride Along does, and drives them; by hand, Find a fare on the panel (E, or a
  controller's X) asks, stopping beside someone hailing books their ride, and Cancel fare
  gives the ride in hand up. The app's own limits: rides only over the course's streets, no
  stop within 60 m of the drive's far end, and a guided cab that finds no more rides drives on
  to the course's stop past the line, where the shift ends once the last rider is out and
  paid; the end card has the shift's rides and money and the wallet's total. What the device
  keeps (the wallet, and the trips the app has booked, so a trip's id is new to the wallet)
  travels in the "store" events with the race's record. A shift needs the street's traffic
  (`-traffic NO` drives the sightseeing drive instead). The race pays into the same wallet as
  the game's does (`race/index.js` at the line: `settle.mjs`, then the taximeter's `adjust`):
  the opening run's $1,000 for reaching the line, in any place, so a shift after two races
  starts with $2,000. The game books each under its page session's money line; the app's
  session is the device's count of races (`fog-city-vision.races`), so each race is a
  booking of its own.
  **The opening run's finish** (Dec 18, CORE_VERSION 44; today's game's since Dec 29, CORE_VERSION
  61) is `sticky/index.js`'s: at the opening run's banner or result, once, a run to its line
  (`raceInfo.how === 'line'`, the player across) leaves the race at once (`leaveRace`: `race.stop`,
  its 'end'; a 'leave' event), the place has the screen for `finish/look.mjs` SHOW_S (3.2 s), and
  then the note shows for its 7 s with no kicker (`showFinishNote`: "You earned $1,000" and the
  place and the loop's clock, or the place and the clock and the purse), and the taxi drives on:
  the guided cab and the road's rules go on along the ride's way (`changeLeg`), the cab is not put
  back on it, and the drive does not end. A run left before its line leaves the race too (unless
  forfeit) with offerAgain's note ("Race unfinished", "No finish reward", the course's name over
  them, 20 s). Since 2026-12-24 the game books the ride only with `?loopFare=1` (the owner:
  "dropping off a passenger as the second game isn't very fun"); by default it starts the getaway
  (`second-game.mjs`, "Next: a getaway"), not carried here, so the note names no next. With the
  core's `loopFare` (the kit's `DriveCore(loopFare:)`, off in the app as in the game) the core
  reserves the ride from the line when the race starts, as `main.js` reserveParkRide does
  (`marina-fare.mjs` makeMarinaFare over the game's city dispatch, its stops kept clear of the
  kerb cars the drive streams, `clearFareStop` over `dispatchCurbs`), and books it with the note
  by hand on a fare session that keeps the race's wallet (`startParkRide`, `bookTrip(trip, true)`;
  the note's "Brake · Marina Blvd pickup"), gone early once the rider rides to the drop; then the
  instruments' words ("Pick up on Marina Boulevard", "Drop off at Fort Point") and the sticky
  arrow's ("Marina Blvd pickup · 400 ft", "Fort Point · Golden Gate Bridge · 2.4 mi"), turned
  along the ride's streets and hidden under the note, as the game's. The rivals, the gate and the
  bottles go with the race; the fans by the line cheer on after it (`race/index.js` drawFans).
  `tests/park-ride.spec-node.mjs` races the slice to its paid line among its traffic and people:
  by default the note's words and timing, no ride and no end; with the loop fare it drives the
  ride with the guided cab: the pickup 100 to 140 m past the line on Marina Blvd, the drop on
  Marine Dr, the allowance at least the ride's 9 m/s, no put-back, paid in full on top of the
  $1,000, and only then over. (The finish screen's place, confetti and cheer are carried since Dec
  31: see "The end of a race"; the getaway after it since Dec 31: see "The getaway after the opening
  race".) Not carried yet: offerAgain's Race again key (the headset races again from its pause
  card), and the leaderboard's best time on the note (the board is not carried). The ride's 18 signals and
  its stop signs are in the slice's traffic record, as every street of the ride is in its graph.
  What the ride costs without a JIT (Dec 23, Node `--jitless`, profiled at four places of it):
  17 to 34 ms a tick, of which a fifth went on the way's nearest point. The guided cab asks it for
  each corner of a car across its way, now and every quarter second for four seconds on
  (`traffic-assist.mjs` `bodyAcrossTheWay`, up to 137 asks a car a tick), and the game's
  `projectOnPath` reads all 141 pieces of the ride's line each time. `core/quick-nearest.mjs`
  answers from 8 m cells the pieces pass through, reading them ring by ring round the point until
  no unread piece could be as near, with projectOnPath's own arithmetic and its choice of the
  first of two pieces as near (the same numbers at 870,000 points: `quick-nearest.spec-node.mjs`);
  the course's line, the ride's and each ride's own way answer from it once the cab is sent along
  it. The ride's ticks fell by about a third (median 35 to 22 ms where cars cross its way most,
  19 to 13 and 11 to 8 ms in the park). What is left there is the traffic's cars pushed off the
  park's buildings (`collide.ts` `resolveBox`, a third) and the people: the game's own code.
  **A fare's kerb held clear** (Dec 24, CORE_VERSION 57). The game plans a street's kerb cars a
  500 m tile at a time as the tile streams in (`street-life/index.js` plan; `city.js`: the tiles
  within 700 m of a focus that leads the car by up to 70 m, dropped past 180 m more), and it books
  a fare's stops as clearways (`main.js` holdStops: `fare-kerb.mjs` `createFareClearways`, at the
  park ride's reservation and at every booking): a tile planned while one is held leaves out the
  cars that reach into it beyond 400 m of the camera, so the cab pulls in to a clear kerb and no
  car is seen to go. A stop on a kerb not planned yet is booked only 460 m off or more
  (`settledKerb`), and a stop's clearway is given back once the cab is 385 m from it, checked
  every 30 ticks. Without it the core had booked against every car of the scenery's record at
  once, so the park ride's pickup and drop, reserved kilometres away at the race's start, stood
  2 m out beside the parked row, double-parked, where the game's stood at the kerb.
  `core/kerb-tiles.mjs` carries it: the scenery's record is the game's plan with no fare booked,
  a tile counts as planned as soon as the streamer would want it (the game first loads it, a
  second or a few), and the camera is the cab (the game's is a few metres behind); the clearway
  test is the game's `inClearway`, the streamer's choice its `selectTiles`. The core's
  standing cars are those of the tiles planned, less those left out (`standingKerb`), and a left-out
  car leaves the cab's world too. The app is told which cars go and come back ("kerbOut", by
  place in the kerb list; kit `KerbClearView`): their triangles leave their scenery meshes, or a
  shoved one carried loose is hidden. On the park ride 5 cars leave, at 900 to 950 m from the
  cab, and the pickup's 2 come back once its kerb is given back. `tests/kerb-clearway.spec-node.mjs`
  drives a cab along both ways (each car left out of a plan exactly where the game's test puts it
  in a held clearway beyond 400 m; the tiles planned within the streamer's reach), checks
  plannedOver's pad and settledKerb, and drives the park ride among its traffic with the scene's
  cars: the stops are the bare street's, the cab stands at each kerb with no car in the stop, and
  a new drive has every car back. The fares spec holds the shift's stops to the cars that stand.
  The stop is marked as the game marks it, in the pickup's green or the drop's amber: the
  band on the road round the stop over its faint disc, the column of light that widens with
  distance so it reads from blocks away and fades as the cab comes near, the turning beacon
  that bobs over the stop close in, and the chevrons along the streets to it, lying on the
  road or standing up where the eye is near (`markers.js`, `fare-arrows.mjs`). At a pickup on
  empty pavements (`-people NO`) the game's stand-in rider stands at the kerb on its halo, as
  the game shows one without its crowd. The shapes are the game's own: `tools/game-markers.mjs`
  makes `markers.js` and the chevron as `main.js` does, in Node, and `export-scene.mjs` writes
  each piece in both colours to `fare-marks.fcm` (0.08 MB); where each piece stands, turns,
  widens and how strongly it shows is the core's (its mark rows after each tick), posed as
  `markers.js` poses it (`FareMarkPose`; app `FareMarks.swift`). The game's column adds its
  glow to what is behind it; RealityKit's material blends it instead.
  The taxi is the game's own, the four-seat electric crossover it has driven since 13 December
  (the web game loads `cab-cross-open-web.glb`; the app draws `cab-cross-open.glb`, the source
  the cab's README keeps for Apple's ports: the same seat contract, nodes and triangles, a
  test holds the two together, with JPEG and PNG maps rather than WebP; 162,223 triangles and
  eight 2048-pixel maps, 14 MB as `cab.fcm`). It wears the finish `vehicle.js` `createCab`
  gives it after loading (`CAB_FINISH`, Dec 18): glossy, barely metallic paint (metalness .16,
  roughness .29, clearcoat .87; the file's own factors and maps alone had drawn the hood as a
  rough full metal), the open cab's glass at `finishGlass`'s opacity .19 with no depth written
  (so the road's paint, patches and green lane always show through the windscreen, whatever
  order RealityKit draws the see-through layers in: a material's `depthWrite: false` sets
  `writesDepth` false), the rear lens cover also without depth, and the headlamp lens in
  `fitHeadlight`'s colour, metal and roughness. Not carried: `finishGlass`'s grazing-angle
  shader and the headlamp's lens optics. Every other see-through thing the game draws without
  depth writes is drawn so too: every car's glass (three's `GLTFLoader` loads each blended
  material so: the traffic, the parked and kerb cars, the race's field, Moss's and Dax's cabs),
  both panes of a streetcar, the ghost and its tag, and the game's glows and marks (the fares'
  and the playground's beams and badges, the race's arrows and name tags, the NOS cells'
  glow, the boost flames, tyre smoke and sparks, the bay's splash, the air taxis' rotors, the
  lamps' flares), whether from the scene's files or made by the app. The ground's layers (worn
  paint, wear, patches, lawns, tyre marks and the race's rubber) keep their depth: they lie
  in order of height, so depth keeps the upper one on top whatever the drawing order. Its rider walks to the rear right door, which
  unlatches, swings open and shuts behind them as `vehicle.js` swings it (the frame's `door`
  times the door's open angle about its hinge, `SceneManifest.Cab.Door`) and as the game's
  street audio sounds it (heard from the door), sits behind the
  empty front passenger seat, and steps out through the same door at the drop, pulling it shut behind them.
  While the rider is aboard they sit in the cab's rear curbside seat,
  in the body the game seats for their id (`waterfront/occupants`: one of its 13 Microsoft
  Rocketbox crowd bodies, by `riderFileFor`): `tools/game-occupants.mjs` runs the game's own
  `createOccupants` in Node with the taxi's seat contract, which seats each body with
  `seat-pose.mjs`, and reads off its first seated frame with three.js's own skinning;
  `export-scene.mjs` writes each body with its GLB's own materials and pictures
  (`rider-<body>.fcm`, 1.0 to 1.6 MB each), drawn from both sides and the hair cut at the
  game's `HAIR_ALPHA_CUT`, and `byLook`, the body each look wears. The frame says whose look
  the rider has (`riderLook`), and the app shows that body under the cab's sprung body while
  the frame's rider is `boarded`, as the game does (app `CabRider.swift`); it loads when the
  rider is known, as the game loads it while they wait. Seated, the rider slowly looks about as
  the game's does: `seat-pose.mjs` `pose` turns the head about the cab's up by
  `.28 sin(.21 t) + .14 sin(.57 t + 1.3) - .18` rad, t the seconds since they sat (counted by
  the drawn frames, from 0 when the body shows). `game-occupants.mjs` reads that sum of sines
  from the game's own line (`riderLook`, carried as the scene's `rider.look`) and reads each
  seated body's skeleton off three.js (`seatedRig`: its 80 joints at rest in the cab's frame, the
  skins' inverse binds and each vertex's four joints and weights, and the head's axis and turn
  with no look); `export-scene.mjs` writes it beside the body (`rider-<body>.skin`, 0.3 MB each,
  `tools/fcskin.mjs`). The app draws the body as a RealityKit skinned mesh (kit `SkinFile`,
  `FCMeshBuilder.skinnedMesh`) and sets the head joint's turn every frame; `-riderLooks NO`, or
  a skin that cannot be made, draws the first seated frame's pose as before.
  The tests hold it to the game: the same shift on the slice and on the game's whole city,
  with the game's own crowd on its page's kerbs, is the same on every tick (14,969 ticks: the
  frames, the fares' events, the traffic, the crowd, the rider, the words and the marks); a
  whole guided shift at the game's guide pace (23.8 m/s, 9 min 55 s) books 4 rides of 482 to
  1,551 m, picks up and sets down each rider with the cab stood at the stop, and is paid every
  one in full ($104.62), 2 of them hailed from the pavement, every stop clear of the kerb's
  cars; by hand, a ride asked for, driven, struck and late is paid the game's price, one given
  up pays nothing and its rider gets out; and the bundle runs the shift as the module does.
  The pace stays the player's: the app's paces are 20, 30 and 40 mph, and the game's deadline
  is for its guide's 53 mph: at 30 mph two rides of a shift came in 10 s late ($5.00 and
  $4.85 off), and on one of them the guided cab, passing a queue on its right on Bay St as the
  queue's first car turned right across it, took a 1.7 m/s knock ($2.99): the game's passing
  rule and the game's traffic. A booking costs a tick 18 to 29 ms without a JIT in Node (a tick is 5.5 ms
  there), once a ride.
- **The playground's things to do.** The web game scatters 43 things to do round the city
  (`waterfront/playground`: time trials, speed traps, photo hunts, drift zones, stunt jumps and
  deliveries), each with a light beam in its kind's colour (`light-beam.js`: brightest along its
  middle, fading up it, gone near the marker), a ring on the road and a badge with its letter and
  name (near the marker, or from the air); come by one slowly and it offers itself in one line at
  the edge (issue 489: the kind, the goal while the cab stands, "Play" with its key), Y or the
  controller's X plays it from its own line with a 3, 2, 1 and the task, a run box counts its
  clock with an arrow to its target, X ends a run at once with no card (the controller's X held
  0.7 s: "Hold X to stop"), and the result card gives the score, a medal and the best, kept under
  the game's own key (`fog-city-playground.v1`), Retry and Drive on, and goes by itself (5 s, then
  12 m driven). The drive carries the three the cab can reach and
  run on the slice (`core/playground.mjs` `heldChallenges`, as `index.js` resolves each, a trial's
  course built on the slice's streets as the game builds it on the city's): the **Ferry Building
  to Pier 39** time trial (1.4 mi, par 1:47), the **Embarcadero speed trap** (through the
  camera at Pier 7; gold is 110 mph) and **Pier 39 to Ghirardelli** (its course leaves the drive's
  line for 850 m of North Point St, a block north of the course on Bay St and 105 m off it; while
  it runs the slice's put-back measures from the trial's own course, so the cab is not pulled back
  to the route; the street scenery, kerb cars, side-street paint and road patches are taken along
  the held trials' courses as along the course, `capture-scenery.mjs trialWays`, the trials held
  within `TRIAL_REACH_SHARE` of the slice's buffer). Left out: the Ferry
  Building's and the Wharf's photo hunts (the forecourt's marker stands 48 m off the route, past
  the free drive's 25 m roam; the crab sign is 317 m off), Beach St's drift ring (105 m off) and
  the two deliveries (their drops are on the streets round). The core runs the game's own pure
  modules (`challenges.mjs`, `runs.mjs`, `score.mjs`, `bests.mjs`) and mirrors `index.js`'s page
  glue line for line: who may start (the player driving, no race, no fare in hand), the offer's
  reach (10 m, at 9 m/s or under; gone past 22 m), an offer or result put away until the cab
  leaves the marker (25 m), the count's clock from the page's frame times, a run quit by a race,
  the guided drive or driving 400 m away, the controller's presses as `padCard` takes them (A
  retries only from a standing cab; a taken press latches, so it neither boosts, drifts nor asks
  for a fare), the game's camera at the bonnet for a run's sample, and a best stamped with the
  device's clock.
  The app draws the markers with the game's own shapes and paint (`playground/view.js`, made in
  Node by `tools/game-playground-view.mjs`; `playground.fcm`): the beam is a strip as wide as the
  game's cylinder carrying its shader's light (`middle² (1 - up)^1.3`) in its picture's alpha,
  turned to the eye about the vertical each frame (seen from afar, the cylinder's shader gives the
  same light across it), each badge the picture view.js's own `badgeTexture` paints in Chromium
  (`tools/capture-playground-badges.mjs`, 3 PNGs), sized, shown and pulsed from the eye as
  view.js's `update` and `updateBeam` do (the kit's `PlaygroundMarks`, numbers from the core's
  `PLAYGROUND_VIEW`), and the offer line, the result card, the count, the run box with its gauge,
  the hold line and the arrow in the game's words and colours, each key named for the device in
  use. Its keys are the game's: Y, X and K on a keyboard, A, B and X on a controller (the drive's
  loop hands new presses to the playground first, `PlaygroundPad`), and the buttons pinched.
  VoiceOver hears the offer, the card, the count and each passing line. Not carried: the
  deliveries, the city map and its waypoint, directions and "Drive there", the small map's pins,
  missions, the loops' quiet minute after a game, the cargo, oranges and kerb kinds, and the photo
  album; the rings glow additively in the game, RealityKit blends them.
- **The dashboard's street map.** The web game's nav card shows a heading-up map of the
  streets round the cab (`instruments.js` `drawMap` on a 384 x 248 canvas, shown 190 x 96 on the
  desktop: the ground's colour, the map turned about a point 70% of the way down at 1.12 px a
  metre, a sheet of streets, the route's gold line from 260 m back to 290 m on, a stop's green
  ring and the cab's cream arrow). Its sheets are `street-map.js`'s: two 768 px canvases that
  `map-atlas.ts` paints from the game's own geography (each tile's ground and water, buildings
  shaded by height, streets at their widths with their names, the shore, the parks, the coast's
  meadows, wetlands and sand), a fresh one begun once the cab has gone 45 m or turned 0.85 rad and
  painted 2 ms a frame behind the shown one. Here the game's own `createStreetMap` runs in the
  drive core (`core/street-map.mjs`) on the part of that geography the map can show from the
  drive's streets (`tools/export-map.mjs`, `Resources/embarcadero.map.json`, 3.6 MB: 121 tiles,
  25,296 buildings within 420 m of the slice's streets, 3,709 streets, 27 stretches of shore and
  2 parks within 760 m, in the game's order; `--check` in the Node job), its sheets painted into a
  canvas that writes down what it is told; on the app's clock a sheet is painted 2 ms a call, as
  the game paints one 2 ms a frame, and the names are measured in the system's type (the Mac
  game's `system-ui`). The core hands each fresh sheet's operations once (`mapSheet`), and every
  frame the view (`mapView`: the cab, the sheet's place, the route's line every 3 m on the drive's
  `navigation`, the stop as `main.js` `fareTarget(fare)` gives it on a shift). The kit paints a
  sheet with CoreGraphics at twice the canvas, off the main thread (`StreetMapPainter`), and
  draws the dashboard as `drawMap` does (`drawDash`; the cab eased between ticks); the app shows
  it under the dashboard's lines, stretched to the nav card's 190 : 96 as the page stretches it,
  with its corners and edge (`StreetMapCard`; `-streetMap NO` leaves it out). Not carried: the
  street and place names under the map (the dashboard has its own lines), the playground's pins
  and online drivers drawn over it, and walking.
- **The garage and shop** (Dec 24, CORE_VERSION 58). The web game's garage at Pier 39
  (`waterfront/progress`): drive into its marker's ring at the pier's entrance and stand nearly
  still, and the garage opens over the drive with the taxi held; or open it from the pause card's
  Garage and shop, as the game's options menu does (not during a race). Its four tabs are the
  game's: Paint (the stock yellow in its gold finish, nine solid paints, pearl white and two
  two-tones), Horn
  (the stock horn and six shop horns, each with Play once), Upgrades (the nitro tank, drift
  refill and brakes, with the measured change of each) and Rivals (the three rivals' stories,
  their beats and the rematch offer). Buying pays from the same wallet the fares fill and the
  race's prize pays into, and what is bought and chosen is kept in the game's own store
  (`fog-city-progress.v1`), so the race's tune, the HUD's fifth nitro bottle and the rivals'
  cards change as they do in the game. The core runs the game's own modules for all of it
  (`core/progress-session.mjs`: `store.mjs`, `shop.mjs`, `shop-view.js`'s words, `catalog.mjs`,
  `upgrades.mjs`, `rivals-story.mjs`, `horns.mjs`): the marker's test tick for tick as
  `progress/index.js` makes it (`GARAGE_MARKER`: 5 m, 0.8 s nearly still, 9 m to re-arm, summed
  on the page's own frame clock), the screen the game builds (`garageText`: tabs, tiles, prices,
  the next thing to buy, the closed shop with its Take fares and Race, the toast), and the keys
  and buttons `garage-view.js` reads (the pad's d-pad and bumpers move focus and change tabs,
  A presses, B goes back; arrows, Q and E, Return and Escape on a keyboard; the pad is ignored
  for 250 ms after it opens and a button held then does not count). The app draws the card in
  front of the driver with a focus outline the controller moves, the taxi on a turntable beside
  it (turning at the game's 0.22 rad a second, still under Reduce Motion), the marker's ring,
  disc and Garage tag as the game draws them within 260 m (`GarageMarker.swift`), and the paint
  on the cab: `apply-loadout.js`'s shader mixes the livery's yellow towards the paint by how near
  and saturated each texel is, and the kit makes the same picture on the CPU from the cab's
  colour map (`GaragePaint`, equal to the core's `paintTexel` to 1e-12), cuts the body at the
  game's belt line for a two-tone (`GaragePaint.cut`: the triangles split where they cross it),
  and gives the finishes their clearcoat (`CabPaint.swift`). A shop horn is the game's own
  samples (`hornSamples` at 22,050 a second, a 16-bit WAV the app loads): a sustained horn sounds
  while held, a tune plays once a press, as `street-audio.js` plays them. Not carried: the
  gold and pearl finishes' thin-film shimmer (RealityKit's physically based material has no
  iridescence; their clearcoat is carried), a won rival's car on the turntable and parked by the
  taxi to drive (the drive has no takeover; the turntable shows the taxi), and the rematches
  themselves (a rival's home course is a race the drive has no grid for yet: the offer is told
  and kept, as the game keeps it).
- **The course list and the Fisherman's Wharf sprint** (Dec 24, CORE_VERSION 59). The game's
  Start race list (`race/field-game.js` createCourseMenu) is on the pause card's Courses button:
  the courses the slice carries, nearest start first, each with its number, name, length, laps
  and streets and how far its start is ("Race here" within 300 m, "Go to the start · 2.2 km
  away" for the nearest, the distance for the rest), in the menu's words. The slice carries the
  opening course and the game's Fisherman's Wharf sprint (`courses.mjs` 'wharf': Pier 39, west
  along Jefferson St past the wharf to Aquatic Park, Beach, Polk and Bay St, then North Point St
  east to Powell, 2.7 km). `export-slice.mjs` builds it on the whole city as the game does and
  checks that the slice's own streets build the same path, line and gates; the slice gained the
  tiles, streets and ground along it. A pick from the list is the game's stake race
  (`race/index.js` pickCourse): the grid, the count and the field on that course at its pace,
  $1,000 on Dax and the purse by place ($500, $250, $100, $50) booked on the race's money lines
  (`settle.mjs`), the 45 s cut-off after the first car is in, and the forfeit record
  (`forfeit.mjs`): leave after Go, by starting something else or by closing the app, and the
  stake is lost, with the game's notice and Dax's line on the next drive. The line's banner and
  the result card are the game's words ("2nd of 4. You won. Dax pays $1,000. Purse +$250.",
  "2ND OF 4", the time, gap, drift, boost, stake, purse, balance and the field in the order it
  finished). The course's own gate stands at its line and its NOS cells' rings on its road (the
  scene's `race.courses`), the cab takes the course's streets at its grid for the map's line and
  the road's rules and goes back to the drive's own at its end (main.js onGrid, onEnd), and Race
  again starts the same pick from a fresh grid draw. The opening run stays the Race button's
  ($1,000 at the line, the park ride after it); the opening course picked from the list is a
  stake race, as in the game. Not carried: the game's other courses (Golden Gate Park, the
  Presidio chase and the north course, the iconic-place races: the slice does not reach them
  yet), and the game's drive to a far course's start (a pick starts at its grid).
- **Credits.** The launcher shows the map notice the web game's menu always shows ("Map data
  © OpenStreetMap contributors (ODbL)") and a Credits button. The list behind it is the game's
  own: `tools/credits.mjs` runs the menu's renderer (`waterfront/credits/render.mjs`) over the
  game's list (`credits-data.mjs`) and reads the two pages that list links to, the storefront
  photographs and the Bay FM music, as text and links (18 sections, 73 lines, 121 links on
  Dec 15). It travels in the slice, so the slice's check fails when the game's credits change.
  Links open their pages; a link that only works on the web site stays as words.

## Commands

```sh
pnpm install
node visionos/tools/export-slice.mjs          # re-export the slice after a game change
node visionos/tools/build-core.mjs            # rebuild DriveCore.js after a game change
node visionos/tools/export-people.mjs         # make the pavements' people again after the game's crowd or its page's kerbs change (about 10 s)
node visionos/tools/export-fans.mjs           # make the race's fans again after the game's fan plan, member or looks change (about 5 s)
node visionos/tools/export-reference.mjs      # re-record the reference drives, race and taxi shift the Swift tests replay
node visionos/tools/capture-race-art.mjs      # re-capture the bottle's atlas, the finish banner, the arrows and the name tags after the game's drawing code changes (headless Chromium, a few seconds)
node visionos/tools/capture-contact-synth.mjs # re-render the sign's knock after the game's voices.js changes (headless Chromium, 2 s)
node visionos/tools/capture-cabin-contact.mjs # re-render the kerb and crash recordings as heard in the cab after voices.js or a recording changes (headless Chromium, 3 s)
node visionos/tools/capture-bay-fm-host.mjs # re-render Bay FM's host lines through the game's radio tone after radio-tone.mjs, guide-lines.json or a recording changes (headless Chromium and ffmpeg, 30 s)
node visionos/tools/capture-game-cabs.mjs     # re-capture Moss's hard-top taxi and Dax's Riptide Spider after the game's cab models, vehicle.js's cab lines or SPORTS_RIDES, taxi-lighting or cab-glass.js change (headless Chromium, 20 s)
node visionos/tools/capture-door-sounds.mjs   # re-render the taxi door's unlatch and shut after the game's street-audio.js or its door clip changes (headless Chromium, 2 s)
node visionos/tools/capture-footsteps.mjs     # re-render the walkers' 24 footstep sounds after the game's street-audio.js, footsteps.mjs or its step clips change (headless Chromium, a few seconds)
node visionos/tools/capture-surface-scans.mjs # re-make the road's asphalt, the ground's paving and the sidewalks' pictures after the game's scans, surface-textures.ts or harbor-grade/concrete.js change, or the ground lines of materials.ts the drift guard pins (headless Chromium, about 100 s)
node visionos/tools/capture-sky.mjs           # re-draw the sky in the look's day after the game's sky.js, atmosphere.js, look or presets change (headless Chromium, a few seconds)
node visionos/tools/capture-landforms.mjs     # re-draw the land round the bay's pictures after the game's landforms.js, atmosphere.js, look or presets change (headless Chromium, about 50 s)
node visionos/tools/capture-far-city.mjs      # re-draw the far city's pictures after the game's far layer, far cells, far-city shader, look or presets change (headless Chromium, about 17 minutes)
node visionos/tools/capture-ground-cover.mjs  # re-draw the ground's grass and scrub after the game's ground-cover.js, ground material, its edits, scans, tiles, roads or buildings change (headless Chromium, about 3 minutes)
node visionos/tools/capture-coastal-ground.mjs # re-draw the photographed coastal lawns after the game's ground.js, coastal-shader.mjs, its photographs, turf, blades or sites change (headless Chromium, about 2.5 minutes)
node visionos/tools/export-scene.mjs          # export the scene the app draws, the people's figures with it (about 20 s)
node visionos/tools/capture-drawn-road.mjs    # re-record the web game's drawn road heights after its ground or road drawing changes (headless Chromium, about 5 min)
pnpm test:visionos                            # Node checks (about 2 min)
node visionos/tools/preview-scene.mjs         # desk preview PNG from the driver's eye (headless Chromium)
node visionos/tools/preview-scene.mjs --s=1500 --look=60 --down=30 --side=3   # standing 3 m right of the cab, looking down at the kerb
node visionos/tools/preview-scene.mjs --eye=-110,5.2,112 --to=-119,3.6,123    # a camera anywhere: Market St's brick walk by the start
node visionos/tools/preview-scene.mjs --race --rivals=3 --t=6   # the same with the race drawn, 6 s in
node visionos/tools/preview-scene.mjs --eye=-5097.46,70.6,577.4 --to=-5107.3,70.2,579 --fov=70 --draw=450   # a park street's near and close-up trees (needs the pack)
node visionos/tools/preview-scene.mjs --no-sun-shadow   # without the sun's shadows (drawn by default since Dec 23, out to the game's reach, as the app's sun)
```

`--check` on any exporter fails when the committed file is out of date.

To set the preview beside the game's own picture from the same camera, draw the game at its High
level (`?quality=high`): headless Chromium is a software GPU, so without the flag the game's
load-time/quality.js picks Low for it, with the light sky (no sun, no clouds), no shadows and no
ambient occlusion, and that is not the look the Mac game shows. The preview wears the sky picture
as the app's dome does (u = 0.5 + compass azimuth / 2 pi; before Dec 18 it was turned a quarter).
Since Dec 23 the preview casts the sun's shadows as the app's sun does (`DirectionalLight` with a
shadow out to the game's reach, scene.json `atmosphere.sunShadow`, `SceneAssembly.swift`): a 4,096
texel map fitted to the camera's frustum by the game's own `fitShadow`, cast by every opaque or
cut-out standard material and taken by all of them. Its `--probe` names only what is drawn (three's
ray also meets hidden things: the far city's pieces under a drawn square of the city). Without them a
wood read far lighter than the game's (the crowns and the grass under them lit through), which had
been read as a difference of leaf colour.

On a Mac with Xcode 26 and the visionOS SDK:

```sh
swift test --package-path visionos/FogCityDriveKit
brew install xcodegen && (cd visionos/FogCityVision && xcodegen) && open visionos/FogCityVision/FogCityVision.xcodeproj
```

The app's pre-build script exports the scene whenever the files on disk are not the ones
`scene.json` records (`export-scene.mjs --on-disk`), so a pull that brings new scene content, such
as the race's cars, is picked up by the next build. Launch arguments
`-autostart YES -autodrive YES` start at once and run the opening race against three rivals with
the game's race test driver at the wheel, again and again. `-simThread NO` runs the game's code
inside the frame that draws it instead of on its own thread. `-traffic NO` drives a street
without the game's moving traffic. `-people NO` leaves the pavements empty, and
`-racePeople YES` walks the people beside the race too. With `-autodrive YES`, `-autoshift YES`
runs taxi shifts with the assisted driver instead of the race. `-kerbWhole NO` leaves the kerb cars nearest the cab as the
scenery's box cars instead of whole car models. `-cityDrawM 1500` and
`-sceneryDrawM 300` draw the city's blocks and the street scenery within that many metres of the
cab instead of the exports' own 2,500 m and 450 m. `-nearCars NO` draws the traffic's and the parked
fleet's middle model within 25 m too instead of their close-up one. `-skyRadius 900` draws the sky's dome that many
metres round the cab instead of 9 km (the unattended simulator run launches a second time with it,
to tell whether the far dome is cut off).

## Automated checks

Cloud, every push to the visionOS branch (`.github/workflows/visionos.yml`):

- **Node** (`tests/*.spec-node.mjs`)
  - the committed slice, bundle, reference drive and scene equal fresh exports from the game;
  - the start is on the Ferry Building grid, the finish is the opening course's own line on
    Marina Boulevard, the streets are the course's in order (The Embarcadero, Beach St, Mason
    St, Bay St, Laguna St, Marina Blvd) over a hill of about 31 m, every sight of the course is
    carried, and the skyline includes the Ferry Building, the Bay Bridge and the Palace of Fine
    Arts;
  - static parity: every 3 m along the slice at 11 lateral offsets, ground height, surface
    height, building and wall blocking, nearby props and wall segments match the full city;
  - a representative drive (pad, keyboard and assisted driving, kerb strikes, a knocked tree,
    a hard crash, reversing, a recovery, the finish) gives identical positions, grounding,
    wheel contact, collisions and events tick for tick on the full city and on the slice;
  - the bundle, in a bare script context like JavaScriptCore's, drives identically to the
    source modules, through the same bridge calls the Swift code makes; interpreter-only
    (no JIT) timing stays within budget (a median tick under 6 ms on the machine the bounds
    were set on, 8 ms with the traffic, and the slowest 1% inside a 60 Hz tick; until Dec 30
    2 ms and 6 ms: today's game poses its street acts round the Ferry Building, a juggler, a
    busker, a tour group and the rest, every tick near the start, about half of a tick there);
  - every exported mesh reads back whole, the cab is rigged, the sky is the game's in the look's day
    (`sky.spec-node.mjs`, `capture-sky.mjs --check` in the Node CI job);
  - the taxi's rendered tyre contact sits on the roads the app draws all the way to Marina
    Boulevard (756 samples of the assisted drive, within 16 cm everywhere, junction patches
    included), and the exported ground and road are the running web game's own drawn ones at
    1,550 recorded points (within 5 mm; both tests fail when the conform or the drape is left
    out);
  - the city is cut into squares the app can leave out by distance, every triangle in its own
    square, and the scene says how far each layer is drawn;
  - the mirrored input mapping and contact wiring still match `waterfront/main.js`, and the
    ground conform and road drape still match `waterfront/city.js` and
    `src/render/tile-streamer.ts`;
  - what the cab strikes: every impact of the representative drive (77 kerb strikes, four
    walls, a jump's landing and three softer ones, the tree it topples) is played through the game's
    own Web Audio voice (`voices.js`, on a context that records what it starts, with the
    clips the game's sound bank holds) and the core's "sound" event names the same clips at the
    same gain, rate, delay and pan; the kerb is heard under the tyre that struck it, the wall at
    33 m/s is the full crash with its crunch a moment later, the jump lands as the bank's own
    landing with the car's weight an octave and more under it, a clean road is silent; a rival's
    panel is a car hit with glass when it is hard and fast; a palm struck too slowly to fall is
    a pole's knock; a race repeats note for note after a reset; a street sign going over (three
    signs at four speeds) is the bank's recorded cone at the gain and rate the game's voice
    plays it; the rendered recipes are from the game's voices as they are now and measure as a
    hollow knock and a skitter that grows with the strike; each of a drive's strikes is muffled by
    the game's voice with the filter the app's clips were rendered through; those clips are
    the fifteen recordings as long as they are, duller, glass and the floor's scrape most; the
    scene carries them and the rendered knocks, splash and grind loops byte for byte; and the few lines mirrored from `voices.js` and
    `street-audio.js` are still theirs;
  - the credits: the slice's are the game's as they stand now; every entry of the game's list
    is there, worded and linked as the menu shows it; the storefront and Bay FM pages are there
    whole (every word in order, every link, checked against the pages read a second way);
    every Bay FM track the app plays, the kerb and crash recordings, the engine and the map
    sources are credited; no link is a web-site-only address; the page reader stops on a tag
    or entity it does not know instead of dropping words;
  - the race: the slice's course, grid, field and cells are the game's; the core's race tick
    beside the game's headless `runFieldRace` puts 8 cars (and 4, another seed) in the same
    place tick for tick; a representative race (the count, a launch, a drift, a crash and a
    put-back, the line) is identical on the slice and on the whole city; the count, cells that
    come back after 8 s, the phases to the result card; assisted racing finishes with no
    put-back; the bundle races identically in a bare script context; the HUD's words, events
    and chime samples through the bridge are the game's; the exported rival cars stand on the
    ground in their paint with four wheels to turn and, in each car the game seats one in, a driver
    at the wheel behind the fleet's own glass (dark glass where none sits), the bottle and the gate are in place, the
    bottle carries the game's atlas and the banner reads FINISH facing the cars that come up
    the course; the committed race art is still what the game's drawing code makes, Dax's tag
    his own, and Moss's hard-top taxi and Dax's Riptide Spider (`game-cabs.spec-node.mjs`) what
    the game's models, its `createCab` lines and its taxi lighting make: the sign where
    `vehicle.js` stands it, three fleet numbers, the lamps as `cabTargets` sets them in the clear
    afternoon, the hard top's glass; the ride open with no sign or number, its pictures the game
    model's own byte for byte, Dax drawn apart from the field in his paint with his body at the
    wheel; each cab's lenses that light read from the game's lighting (one node each, dark with
    no lamp lit, the full glow times the level; the hard top's the game's `CAB_EMISSIVE`, Dax's
    LED banks `index.js`'s own numbers); each cab's flares read from the game's glow points, each
    one's level dark, braking and backing as `apply()` sets it, colour, size, in mirrored pairs at
    the car's back, and in scene.json for Moss and Dax; every rival's lamps on every tick of a whole race are
    `cabTargets` of its own brake and speed through the filament, lit on the grid; a pause in
    the start count restarts it and a pause after Go holds every car and the race clock through
    a 3, 2, 1 of 135 frames at 90 Hz; the NOS hint shows 140 m before the first bottles, in the
    game's words for each control, once per device, and never after a burst; the line's $1,000
    booked in the taxi's wallet as `race/index.js` books it, each race its own booking, and a
    shift after two races taking up $2,000; assisted pace held
    through the count is no wheelspin while a held pedal still is; the slice's arrow gates and
    turn boards are where the game's own `createWaypoints` puts them on the whole course (over
    the road, floating, boards on the outside of each of the six turns and out of every
    building), the bright gate steps from the first to the twenty-third as each is passed and
    none shows after the line, the
    turn line reads as the game's `turnWarning` words it on the whole web course at every tick,
    and a car stood 20 m off the road is pointed back; the arrows' quads carry the game's
    pictures, unlit, at the game's sizes;
  - between two ticks: the game still mixes the cab's pose and a rival's as the display does,
    and over 25 s of the race at 90 Hz a pose mixed from two ticks' own poses is the game's own
    drawing (the cab, its wheels and every rival to the last digits, the sprung body within
    3 mm on 99 frames of 100);
  - the street scenery: the bake keeps the game's winding, texture orientation and colours;
    on a made-up street a prop the game can knock over stays in its chunk's parts with exactly
    its own triangles named (a sign caught without its face and a tree without its leaves are
    left out whole, two signs on one post go as one, a bench is nobody's; six deliberate
    mistakes in the bake each fail it); in the captured pack every prop held stands where the
    slice's prop stands, holds whole triangles that no other prop holds, all within a tree's
    reach of its foot, and is the game's own thing (a signal's pole and heads, a tree's bark
    and leaves, a sign's face); every lamp post, bin, bench and rack of the street's record is
    held the same way, at the place the core is told; a small part takes a near tint's material
    while a far tint and a large part keep their own; nothing that moves is in the pack (since
    the game of Dec 29 that includes its moving traffic, which the first capture of it froze in
    the road wherever each car was at each station, 1.2 M triangles and a different set each
    time: CI's capture came to 2.24 M at once by the Marina where this machine's had 2.05 M; and
    the run club's loose things, the wild plane and whale's wave, the uprising's effects and the
    relics' beams); what is
    drawn at once along the course and the park ride stays under 2.2 M triangles and 1,300 parts;
    the chunks past the near ones hold only trees, and scenery.json `farTreeChunks` names them; and the game's street layer still
    builds, keeps and tips a knocked prop on the lines the capture and the app lean on;
  - the street's furnishings: the bollards the pack draws are the game's `crossingStones`, each
    lamp post stands where the game's roadside plans one (every 29 m along the route, and the
    Marina's lanterns); a lamp post stops a car at 4.5 m/s and goes over at 14, by the game's
    rule; a bollard stands fast at any speed; a bin in the way is thrown and comes to rest tick
    for tick as an independent run of the game's `createKnocks` has it, and is drawn where the
    game's `knockedMatrix` puts it; a lamp falls as `falling-lamps.js` turns it; a minute of the
    assisted drive is the same drive, tick for tick, with the street furnished and bare; the
    bundle takes the record as text, as the app hands it over; and the game's lines all of
    this leans on are still there (the lamp's circle, the grid of fixtures, the kinds a car
    knocks, the lying pose, the batch names the capture reads, and the six near-model
    distances the capture serves changed);
  - the kerb-parked cars, against the game's whole fleet built in Node as `main.js` builds it
    (kerb cars, car parks, show cars, street variants): every car the slice parks is the
    game's, in place, model, mass, seed and paint, drawn in the pose the game's own surface
    gives it, and no game kerb car within 160 m of the course is missing; Pier 3's landing lot
    is the game's car for car, with its two show cars, level on the deck, and first in sight
    within its 330 m; a parked van struck at 9 m/s, and a car on the landing struck at 6 m/s on
    the deck, move the same, tick for tick, on the slice and on the whole city, with the cab's
    frames and every event; the cars shown are those the game's view would show, at a tier its
    distance allows, at most 60 at once; the opening race clears its street by the game's
    zones and a free drive has the cars back; the whole assisted drive touches none; and the
    bundle parks and shoves as the modules do. The representative drive and the 7-rival race
    on the whole city now run with the game's own fleet there;
  - the neighbourhood's kerb cars (`kerb-cars.spec-node.mjs`): the bake's placing against
    three.js; a made-up street baked into kerb nodes with the kit's corners, the record to the
    micrometre and the paint through the palette; the committed record (the game's names and
    kit bodies, by the route, on the ground, no two on one spot and none on a car of the
    parked fleet); the core's poses against the game's drawing; the race's cleared cars
    against the game's `courseKeepOut` on the whole city, with a race run to its line; a
    pickup shoved 3.1 m, equal tick for tick (frames, events and every field of the car's
    record) to the game's own street life standing the same cars; what the cab meets at 5,031
    places along a free drive and a race, equal to the game's `nearby`; the whole assisted
    drive touching no kerb car and stopping beside the row at the finish; the bundle; and the
    pack holding every car once, with the kit's triangles. A drift guard holds the lines of
    `street-life/index.js`, `main.js`, `journey.mjs` and `city-dispatch.mjs` that the capture,
    the core's glue and the app lean on.
  - the kerb cars drawn whole (`kerb-whole.spec-node.mjs`): the core's numbers and body
    families against the game's exports; the choice along the whole course (22,673 ticks, 444
    changes, 814 cars whole at some time, 18 at most at once) against a plain count of the
    cars in range, ahead first, with a bound on how stale it may be; the race's grid and a
    new drive saying the choice afresh; the game's own `createRealCars` layer drawing the
    chosen cars from models of the scene's sizes, its instance matrix equal to the app's
    composition at 1,047 placings, a rammed whole car among them; and the bundle. The scene's
    test builds each family's file as a three.js model and holds its size to what the game's
    own `mergeFleetModel` measures of the same triangles. A drift guard holds the lines of
    `real-cars.js`, `car-zone.mjs` and `index.js` that the choice and the placing lean on.
  - moving traffic (`traffic.spec-node.mjs`, the core's option): the slice's streets, signals,
    junction records and stop signs against the city's, and the slice's ground and solid things
    against the city's at 44,306 places on the streets traffic can reach; the 53 cars against
    the game's (model, pace, first way, place); the representative drive with traffic against
    the whole city, tick for tick; the traffic passing a standing cab for 150 s at the Ferry
    Building, Pier 39 and Marina Boulevard (cars seen waiting for the player, a queue, a signal
    and a stop sign); the bundle with traffic in a bare context, with its tick timed without
    a JIT; the cars in sight as the app is told them, against three.js placing each with the
    game's own `placeVehicle` (which cars, each one's tier with its hysteresis, the chassis to
    the last digit), the same through the bridge, and the wait at a red light counting down
    under the player's own brake; and the opening race among traffic (its course clear at the
    grid and within half a second while racing, no car struck, every car back at its end and
    for a new drive); and the stop lamps: every car in sight on every tick of a 150 s drive
    against the game's own lamp functions fed that car's brake flag and speed (27 cars lit, 7
    at once), a lamp full within 0.15 s of braking and dark within half a second of letting
    go, every lamp dark again on a new drive, and the same rows from the bundle. Drift guards
    hold the lines of `main.js`, `traffic.mjs`, `intersections.mjs`, `north-grades.mjs`,
    `traffic-view.js`, `taxi-lighting/fleet.js`, `race/index.js` and `race-traffic.mjs` this
    leans on. `scene.spec-node.mjs` holds the traffic's models: each family's middle file with
    four wheel hubs, its paint parts and its stop lamp lenses (dark in the file), the far file
    the parked fleet's own, and the triangles in sight along the assisted drive;
  - the assisted drive among traffic (`guided-drive.spec-node.mjs`): the route's signals and
    stop signs against the city's; the whole course at full pace, equal on the slice and the
    whole city on all 29,092 ticks (the cab, its events, every traffic car and what the cab
    waits for), never over a line on a light three seconds red (by the signals' own clock),
    standing at the line whenever it says it waits, striking nothing, and stopping at the
    finish's stop; and a cab nosed into a wall stood back on its lane as `recovery.mjs` does
    it, while a cab held on the player's brake is left alone. A drift guard holds `main.js`'s
    tour-mode lines against the core's.
  - the race among street vehicles (`traffic.spec-node.mjs`): a car 0.5 m beside the racing
    cab is a near miss once in four seconds and a kerb car is none; after a put-back only a
    person, a wall and a prop that breaks are in the car's way for the race's 90 ticks of
    grace, then every car again;
  - the work zone's cones (`cones.spec-node.mjs`): the three stand where `roadside.js` stands
    them on the game's whole city, on the carriageway 0.65 m from the kerb; a new drive and
    the race's grid tell them; the cab driven along the kerb sends the first 17.7 m, losing
    0.04 m/s itself, the cone told every tick, tipping to 1.24 rad, slowing by exactly
    3.6 m/s each second once free, heard as the game's knock, and stood up again by a new
    drive; the bundle tells the same. `scene.spec-node.mjs` holds the cone's model (one mesh
    on its foot, 0.71 m tall), and a drift guard `roadside.js`'s lines.
  - the people on the pavements (`people.spec-node.mjs`): the committed record is the game's
    crowd today; put back over the slice it is the game's state person for person; along the
    whole assisted course everyone is where the game's own crowd has them on every tick, with
    the cab and the traffic among them as on the whole city; a new drive stands everyone
    where they stood; the kerbs answered from small cells, and from pieces wholly on a strip's
    top, give the game's number at every point asked (round every strip, either side of every
    cell's and piece's lines, on a 5 cm lattice and at random); the cab stands for someone in its lane and says so; and the pavements kept
    empty beside a race leave the race the same race, with the people back in the drive after it;
  - their figures (`figures.spec-node.mjs`): everyone's look is the one the game's view
    gives them; the baked frames are the game's own poses to a twentieth of a millimetre for
    every body shape, a triangle one colour; a full figure between two stored frames is
    within a millimetre and a degree of where the game's shader draws it at that pose, where
    the nearest frame alone is centimetres off (every body shape, both levels, all three clips);
    the scene's file and record are today's bake;
    those in sight are the view's own list over 4,200 ticks (a plain rewrite of its lines
    beside the core), within its two caps in a crowd, a leap drawn aside and up; and the
    bridge hands the app the same;
  - taxi shifts (`fares.spec-node.mjs`): smoothstep is three's; the cab drawn is the game's
    taxi (the source and the copy the browser loads one model), seats its rider and names
    its door as `vehicle.js` does, and the people are made for it; each rider in by the rear
    door, unlatched and shut once each, open only while they get in, the steps in and out
    through it each the game's length (and on empty pavements the door heard shut as the ride is
    taken on and as it ends, as the game's is without its crowd); the door's sounds
    (`door-sounds.spec-node.mjs`) the game's street audio's, rendered with the gain, rate,
    lowpass and pan its passenger lines give its player, heard from the middle of the door's
    panel; the horn (`horn.spec-node.mjs`): a honk turns the few people standing near the
    cab to face it and no one twice at once, through the bundle as through the module, and
    the scene's horn is the game's recording at its levels, from the cab's nose; the
    footsteps (`footsteps.spec-node.mjs`): each step the core gives is the walker the game's
    footsteps.mjs heard, at their pitch, at the gain worked out from their distance, within
    12 m, through the bundle as through the module, and its clip the game's player's, in the
    scene by the recording and rate the event gives; the dispatch over the course's
    streets books the slice's rides as on the whole city; a whole guided shift (riders picked
    up and set down at their stops, every ride paid in full, every stop clear of the kerb's
    cars, the rider first in sight with their own look, the marks and chevrons the game's,
    the words the game's, the loop's end after the last ride paid); the stop's mark posed
    as the game's own `markers.js`, run beside the drive in Node (`tools/game-markers.mjs`),
    poses it, to the bit, every seventh tick of the guided shift and every fifth on empty
    pavements with its stand-in rider, and its shapes the scene's; the frame's rider look on
    every tick of the shift; the seated rider the game's own (every body it seats, in the
    curbside seat's reach, the one each look wears by the game's `riderFileFor`); the door move's timing; the
    same shift on the game's whole city tick for tick; by hand (asked, struck, late, given
    up; pulling over beside someone hailing); a slow cruise late at the game's price and a
    second shift taking up the wallet; empty pavements; the bundle through the bridge. A drift
    guard pins the lines of `main.js`, `instruments.js`, `markers.js`, `fare-arrows.mjs`,
    `crowd.mjs`, `promenade/index.js` and `taximeter.mjs` the session follows, and the loop's
    end-of-shift rule in Swift.
  - the F line's streetcars (`streetcars.spec-node.mjs`): the slice's track is the whole
    city's (both legs, rail tops and fixtures equal, and 300 s of service equal pose for
    pose); the core's cars are `service.mjs`'s own on every tick of a 150 s assisted drive
    among the traffic, the game's stepper given every traffic car beside the core's filtered
    list; a cab driven into the waiting car at its platform takes a blow across the rails
    while the car keeps its place, with the crash recording; a race holds both cars where
    `rail-hold.mjs` holds them and a new drive lets them run; the island under the tyres is
    `index.js`'s own function at every point of a grid; and the bridge and the bundle tell
    the app the same. The signs' capture is repeatable to the byte, and a drift guard pins
    the lines of `main.js`, `race/index.js`, `streetcar/index.js`, `service.mjs` and
    `physics.mjs` the core follows and the kit's and the app's placing. The F line's riders:
    the game's `createStreetcarRiders` stepped beside the core for a minute of an assisted
    drive among the traffic and the crowd gives the same people on every tick, riders board
    and leave, their steps are heard, a new drive starts the platforms over and a race
    without the people has none; `figures.spec-node.mjs` holds their looks to `view.js`'s
    `lookOf` and lists them in sight as the view lists its guests; the drift guard pins the
    lines of `main.js`, `view.js` and `riders/index.mjs` the core follows. The riders inside:
    the game's `createAboard` run beside the core over two minutes of the drive seats,
    stands and queues the same riders at the same places on every tick, the packed rows
    wear `characterFor`'s body, the bridge tells the same, and a new drive empties the cars;
    the posed bodies sit under `pose.mjs`'s `HEAD_LIMIT` with their soles on the floor and
    `scene.json` counts their triangles; the drift guard pins the lines of `main.js`,
    `streetcar/index.js` and `cabin/index.js` (the range, the cap, the poses' order) the
    core and the app follow, and `characterFor`'s body.
  - the Powell–Hyde cable cars (`cable-cars.spec-node.mjs`, 8 tests): the slice's line is
    `buildCableRoute` on the whole city (path, crossings, stops, signals, tables), its phase
    groups give `signalAspect`'s aspect on sampled ticks, and the course meets it at Hyde & Bay;
    the game's `createCablecars` run beside the core for 150 s of assisted cruise among the
    traffic has the same service state on every tick and the same circles, yield points,
    poses, pushes, tables and decks every 30 ticks; the boards `index.js` draws are the core's;
    a race holds the cars as `setHold(railHoldFor(course))` holds the game's, none waits on the
    course, and a new drive starts the line over; a car stops short of the cab across its rails
    and the cab meets it; the traffic is handed the cars' points within 260 m after the people
    crossing, as `main.js` hands them; and the bridge and the bundle tell the app the same. The
    drift guard pins the lines of `main.js`, `race/index.js`, `cable-car/index.js` and
    `model.js` the core follows. Also its people: the riders, crews and waiting lines the core
    hands are where `index.js` `draw` puts its figures, in its colours, for viewers at both
    tables and at Hyde & Bay over 45 s (408 views), and the bridge hands them; the drift guard
    pins `draw`'s people lines. Also its sounds: the core hands the bells and crossings the game's
    line raises each tick, and the bridge and the bundle hand the same; the drift guard pins
    `audio.js`'s and `audio-rules.mjs`'s lines that the kit's `CableCarSounds` follows.
  - the dashboard's street map (`street-map.spec-node.mjs`, 4 tests): at 36 places along the
    drive's streets, the sheet `street-map.js` paints from the record is the sheet it paints from
    the game's whole city, shape for shape, style for style and name for name, within the disc a
    sheet can show (42,959 shapes and 508 names on Dec 23); a sheet painted 2 ms a call on a
    clock is the sheet painted whole; the core's view over 30 s of cruise carries the sheet about
    a centre within 100 m of the cab, each fresh sheet once, the route's line in 3 m steps within
    30 m of the cab, and on a shift the stop `fareTarget` gives; and the bridge and the bundle
    paint what the modules paint. `tools/capture-street-map.mjs` writes the kit's fixture: the
    core's views and sheets at five places (the start, Pier 39, Hyde & Bay, Marina Green, Golden
    Gate Park) and Chromium's pictures of `street-map.js`'s sheet and `instruments.js`'s own
    `drawMap` (taken from its file) at two of them (`--check` in the Node job). The drift guard
    pins `drawMap`, `street-map.js`'s constants and `draw`, the page's canvas and nav card size,
    `main.js`'s calls, and the lines of the kit and the app that follow them.
  - the aprons, pier floors and decks (`decks.spec-node.mjs`): the slice's decks are parts of
    the game's own plan and were checked; the core's tyre height equals `main.js`'s, put
    together on the whole city with its page modules, at every point 2 m along and 0.5 m across
    out to 112 m from the line (the apron on 4,636 of them, pier floors on 1,021, the south
    waterfront's decks on 21,345, Pier 39's platforms on 105), but for the harbour's grade past
    the finish; and a cab driven over the decks and up the apron moves as the game's does on the
    whole city, tick for tick.
  - driving into the bay (`water.spec-node.mjs`): the slice's shore was checked against the
    game's water's edge; the core's water's level (the shore, the open water and the decks over
    it) equals `main.js`'s `levelAt`, put together on the whole city with its page modules, at
    1.47 million points out to 146 m from the line; cabs driven into the bay at two places are
    tick for tick, event for event, the core on the whole city's, the crash's phase and the cab's
    hiding are the game's crash clock's, the burst counts no tick, and the cab is put back
    ashore 63 ticks on; a new drive forgets the crash. `sounds.spec-node.mjs` checks the
    rendered splash; the drift guard pins `main.js`'s step and deck lines, `waterBurst`, the
    view's draw and the kit's copy of it; `reference-splash.json` is the view's own draw.
  - the grind (`grind.spec-node.mjs`): nine drives steered into the seawall, other cars,
    streetcars and posts along the course (545 ticks of grinding, every material, 39 knocks:
    today's cab glances off a wall more than it slides along it),
    each tick's scrape fed to `voices.js` itself on a context that remembers what the voice is
    told: the loop's level and rate are the voice's to 1e-12, its band within 7.4 %, the place
    on the body the scrape's own, and every knock the voice plays is a knock event at its level
    and pan; the loops are the voice's grind at full gain and pressure, steady, seamless, higher
    as the speed rises and for metal than for concrete; a drive repeats after a reset. The drift
    guard pins the grind's lines in `voices.js` and `street-audio.js`, the core's and the app's
    fades.
  - the ghost (`ghost.spec-node.mjs`): the bundle's `btoa` and `atob` are the web's for every
    byte and fail where the web's fail; three races on the opening course beside the game's own
    `createGhostRace` on the same clock and car: the first run kept (1,386 samples, the car's
    place to the centimetre), a faster one replacing it and a slower one not, the store text the
    game's shelf writes; every tick the frame's ghost columns, its tag and its line equal the
    game's (the car `ghostPoseAt` a tick on, lifted by `fleetDrawLift`); "No ghost" shows none
    and is kept as the game keeps it; and the bundle in a context with no `btoa` or `atob`
    races the ghost the same. `reference-ghost.json` (`export-reference.mjs`) is a race against
    a slower run's ghost for the kit's replay; the drift guard pins `main.js`'s hooks, `view.js`'s
    material, model, place, tag and distances, `index.js`'s pill, the shelf's choice and the
    app's drawing of them.
  - the race's fans (`fans.spec-node.mjs`): the record is the game's cast with the game's looks
    (every fan's place, action, slogan, height, build and colours), and a fresh export matches
    it; through a whole race with the game's test driver, beside a twin of `fans-view.js`'s frame
    built from the game's own modules (its choice round the eye, `furnitureBlocksFans` over the
    drawn furniture, `member`, `fanPose`, `solvePose`, `holdCard`), the core draws the same fans
    in the same order with the same joints, bodies and cards on every tick, its clock runs only
    while they cheer and they cheer when `drawFans` says (7,279 ticks, 59 fans and 2.3 cards a
    tick); posing half of them a tick leaves each row this tick's pose or last tick's; and the
    bundle hands the app the module's numbers. `reference-fans.json` (`export-reference.mjs`) has
    the fans drawn every 150th tick of the first 30 s of the race and the pieces the game's own
    `Figures.person` puts for 19 of them, in every kind of look the cast has. The drift guard pins
    `fans-view.js`'s card recipe, `holdCard`, `member`, budget, reach and frame, `race/index.js`'s
    cheering, `figures.js`'s finish, and `person` with the pieces it puts (by a hash of their lines).
  - the race's nearest fans in bodies (`figure-bodies.spec-node.mjs`): each fan's outfit is the one
    the game's `outfitOf` gives their member; every crowd body in the scene has the height the
    game's body measures when made; through a race with the game's test driver, beside the game's
    own `createNearBodies` run in Node on its own models, the core puts the same fans in bodies as
    the module's `choose`, and the JavaScript pose puts each bone where the game's `pose` puts it
    with the same lift, also in poses no fan of that race takes; the bundle hands the app the same
    rows. The drift guard pins `near-bodies.js`'s `makeBody`, `pose`, `rotate` and `aim` (by a hash
    of their lines), `fans-view.js`'s swap and the app's lines that draw them.
  - the places' crowds' nearest in bodies (`crowd-bodies.spec-node.mjs`): the chooser keeps
    `near-crowd.js`'s numbers and `nearestInView` word for word and takes whom the game's own
    `nearestInView` and pool's `choose` take; at Jefferson Street, the cove, the turnaround and
    the cable car line, stopped and rolling by, each crowd's rows are its nearest within 45 m,
    nearest first, each in the body `outfitOf` gives and with its figure's joints, and the
    JavaScript pose puts each bone where the game's `pose` puts it; the bundle hands the app the
    same rows. The drift guard pins `near-crowd.js`'s chooser and draw lines, the places'
    `createNearCrowd` lines, and the core's, the kit's and the app's lines.
  - the walkers of the side streets and the market (`walkers.spec-node.mjs`): every square the
    record keeps lays out the game's own walks on the slice (with `main.js`'s extra walkers on a
    main street), every square with walks within 100 m of the course or the Fort Point ride is kept (or passes a station left out, or its kerbs
    differ from the game's only past the slice's 160 m), every patio within 300 m of the course
    and 200 m of the ride and every station within 110 m of the course is kept (along the ride
    one dock 86 m off it, at Lincoln Blvd and Hoffman St, is left out: it snaps to a cross street
    whose kerbs run on past the slice), the stations and dock lengths are the game's; three drives at
    14 m/s (on the course's line and 24 m either side), beside the game's module with the page's
    own patio and bike-share layers built in Node on the whole city, hand on the same walkers
    with the same steps, headings and heights on every tick, the same `nearby`, the same
    fixtures and docks placed; those left out come only from squares not kept (at least 92 m
    away); and the core lists the walkers in sight with their looks, the same after a reset.
    The drift guard pins `main.js`'s lines that make, step, list, reset and ask them, the walk
    module's ids and `nearby`, and the layers' placing lines the core mirrors.
  - the promenade's dogs and pigeons (`animals.spec-node.mjs`): a twin of the game's view made
    of `view.js`'s own lines (its strides and flocks as it makes them and its per-frame blocks,
    run with stand-ins for its two instanced meshes) beside the core through 150 s of the
    assisted drive among traffic and people, every tick: every dog and pigeon where the twin's
    matrices put it, facing its way, the trot weighting the keys the twin's does, a pigeon
    pecking when the twin's does, each kind all or none; a new drive stands them as the view
    first had them and nothing is drawn before the first tick; `animals.fcm` holds every corner
    of the shapes the view's `flatten` merges, and its keys mixed by the view's weights are where
    three's morphing puts them; the bundle hands the app the module's numbers.
    `reference-animals.json` has the view's weights and three's morphed corners for the kit's
    `AnimalTests` (which also writes the dog at each of those weights into a buffer as the app's
    own mesh holds it, every corner within 1e-5 m of three's and inside its part's bounds, and
    prints how far the nearest made pose was off: 37 mm at those corners); `reference-people.json` has the animals at its sampled ticks for the
    JavaScriptCore replay. The drift guard pins the view's lines the core mirrors, its list, the
    calls the exporter reads and the kit's and app's lines that read and place them.
  - the bay's boats (`boats.spec-node.mjs`): the game's own `boats.js` view and the downtown
    float's catamaran (`ferries/index.js`), run in Node beside the core through a guided
    minute, a new drive and the assisted drive to the finish, give every boat the matrix the
    core's row composes to, to the last bit of the view's float32 instances: place, turn, grow,
    the sails by tack, the catamaran shown only within 1,750 m and the cove's never; the rows
    name lane and kind in the game's order, the clock runs on through a new drive and starts
    again with a new core; `boats.fcm` is what `exportBoats` writes and its shapes are the
    game's geometry, finished as its materials; the bundle hands the app the module's numbers.
    `reference-boats.json` has the rows and the game's matrices at three ticks for the kit's
    `BoatTests` (and its JavaScriptCore replay). The drift guard pins the view's pose lines
    the core runs, the float's, the calls that pose them and the kit's and app's lines that
    read and draw them.
  - the air taxis (`air-taxis.spec-node.mjs`): the game's own view (`air-taxis/index.js` with
    `model.js`'s full fleet) run in Node beside the core through a guided minute, a new drive
    and the assisted drive to the finish draws in each of its six batches (the far and near
    bodies by livery, the lamps, the discs) exactly the aircraft the core's rows put there, each
    at the matrix the row composes to, to the last bit of the view's float32 instances, and the
    discs' picture turned as the rows say; at the start the lead Bay aircraft is near, at the
    game's README's place; the clock runs on through a new drive; `air-taxis.fcm` is what
    `exportAirTaxis` writes, every corner the game's with its colour, the propeller picture the
    game's row for row; the bundle hands the app the module's numbers.
    `reference-air-taxis.json` has the rows and the game's matrices at three ticks for the kit's
    `AirTaxiTests` (and its JavaScriptCore replay). The drift guard pins the view's lines the
    core copies, `main.js`'s calls and the kit's and app's lines that read and draw them.
  - the public art (`public-art.spec-node.mjs`): the game's own art (`createPublicArt` made on
    the whole city as main.js makes it) gives the cab the same circles as the core's, deep equal,
    round every piece and along the assisted drive; a cab driven at Coralee is held in front of
    her, and drives through where a slice without the art has nothing; the core's level of every
    piece is the game's art's on each of 27,773 calls of a guided minute, a new drive, the
    assisted drive to the finish and the ride's way to Fort Point; `public-art.fcm` is what `exportPublicArt` writes, every corner
    the game's with its colour and its material's finish, each piece placed where the game's group
    is; the bundle hands the app the module's levels. `reference-public-art.json` has the levels
    (and the game's) every second of an assisted minute and the game's matrix of each piece for the
    kit's `PublicArtTests` (and its JavaScriptCore replay). The drift guard pins the lines of
    `index.js`, `loop-gallery.js` and `main.js` the core follows and the kit's and app's lines.
  - the south waterfront's circles and the market's table fronts (`south-contacts.spec-node.mjs`): the
    game's own `createSouthWaterfront` made on the whole city gives the same circles as the
    core's, for a car standing and at 14 m/s, round every lamp post and every 20th other circle
    and along the assisted drive (26,866 places); a rival meets each post standing; a post stood
    on the road stops a slow car, goes over under a fast one (named `south:<id>`, or by the piece
    the scenery draws once the pack is furnished) and stands again on a new drive; the bundle
    drives the module's drive into a table tick for tick. The drift guard pins the lines of
    `index.js`, `falling-lamps.js`, `ferry-stalls.js` and `main.js` the core follows, and the
    capture's `south` lamps and its leaving out of the public art.
  - the market's stalls (`market.spec-node.mjs`): the core's 144 parts are `stallSource`'s over
    the people record's tents and the crowd's surface, and the pack holds each part's triangles
    under its key at that place, every triangle of the market's mesh one part's; the cab driven at
    a stall beside the game's own knocks with that source (the people about as they stood when the
    knocks ran) leaves the car as the game's knocks leave it at the blow, and each struck part is
    told on every tick it moves and once at rest, drawn as `knockedMatrix` draws it within 1e-9;
    the cab goes on through, the struck table leaves the car's contacts, and a new drive stands
    the stall again.
  - the bike-share stations (`bike-share.spec-node.mjs`): with the cab driven along the course,
    each station the pack holds that the core places is where the page stood it, and its row and
    bikes are the layer's items built from the whole model file (place for place, and each one's
    own turn within 1e-12 of its node's, within 1e-6 of the turn three draws it at), held in the
    pack at that place; the cab driven at the station by Pier 27 beside the game's own knocks
    leaves the car as they leave it at the blow, and every bike and the row are told as the game
    draws them within 1e-9 until they lie still; a new drive stands the station again.
  - the café patios' sets (`patio.spec-node.mjs`): the record's sets are the layer's plan's, only
    sets the layer offers whole stand by the course, the core offers them as the layer's own source
    does over the same placing, and the pack holds every standing set at its place and turn; the
    cab driven onto Hillstone's terrace beside the game's own knocks leaves the car as they leave
    it at the blow, and each struck table is told as the layer draws it within 1e-9 until it lies
    still; a new drive stands the tables again.
  - the end of a race (`finish.spec-node.mjs`): the opening run raced to its line among the
    slice's traffic has its place on the tick of the line as finish/index.js shows it (finishLook's
    number, suffix, colour, confetti and cue, payLine of its money, SHOW_S), and a car nobody drives
    after it takes easeOff's input with followStreet's bend, computed by the game's own functions
    tick by tick, until it is down to walking pace, and then none; a touch of the controls ends the
    ease for good. The three cues are the game's own voices' render, in the scene.
  - the city's own places (`place-contacts.spec-node.mjs`): the game's nine places, made on the
    whole city by `tools/game-places.mjs`, give the core's lists round 40 of each place's
    circles within the drive's reach, each place alone and all nine in `main.js`'s order; West
    Bluff's shop, stepped in the game and in the core with a cab standing by for 90 seconds,
    has the same visitor, door angle and circles every quarter second through a whole visit;
    the cab driven at a bollard of Pier 41's plaza and a post of the SkyStar's queue stops with
    its nose at the post's circle, and drives on through with no places record; the bundle's
    shop and circles equal the module's. The drift guard pins each module's `nearby` and return
    line, `main.js`'s order, the shop's step and the core's lines.
  - the street furniture kit (`street-kit.spec-node.mjs`): the slice's rows are the things the
    game's own `createStreetFurniture`, made on the whole city as `main.js` makes it, places
    within reach, in its order, at its places, turns, heights and knock keys; the core's circles
    and knockables equal the module's every 6 m along the ways and 3 m across out to 114 m; the
    pack holds each of its drawn knockables by its key where the slice stands it; the cab driven
    into Pier 19's middle bike rack is unchanged until it strikes it, loses the game's own speed
    (no more than a point mass of the rack's weight would take), and the app is told the rack's
    pose tick by tick as the game's knocks have it and the kit draws it (`knockedMatrix`, 0.32 m)
    until it rests; each of eight kinds in the lane (cabinets, planter, shelter, bin, seat, ring,
    news-rack row) is knocked out of its way, the 160 to 420 kg ones taking over a tenth of its
    speed and a bin, seat or ring under a twentieth. The
    drift guard pins `index.js`'s circles, key, source and nearby, and `main.js`'s order.
  - the Marina harbour's walkway and railing (`harbor.spec-node.mjs`): the slice's samples are
    the game's grade's own copies of the ground it changed; the core's railing is the game's post
    for post and both walkways' levels are the game's station for station, the West Harbor
    promenade's too now that the Fort Point ride passes it (on the graded ground they would not
    be); round Gashouse Cove, along the course's end and the park ride, the tyre
    height, the kerb contact and the water's edge equal `main.js`'s at every point 2 m along and
    0.5 m across out to 112 m; a cab driven at the railing from the walkway moves frame for
    frame as the game's on the whole city and stops at the posts, where a core without the
    railing runs over the sea wall into the cove. The drift guard pins `index.js`'s model,
    contact, railing and wraps, `grade.mjs`'s grading, and `main.js`'s lines.
  - the ways' nearest point from cells (`quick-nearest.spec-node.mjs`): on the course's line and
    the park ride's, the same numbers as the game's `projectOnPath` at every vertex and either
    side of it, along each line every 1.3 m out to 200 m either side, either side of the cells'
    lines, at random out to 600 m and at points that are not numbers (over 400,000 points); a
    line of a few points, or with a piece of no length, too. The drift guard pins
    `projectOnPath`'s loop, `makeRoute`'s `nearest` and where the core puts its own.
  - a fare's kerb held clear (`kerb-clearway.spec-node.mjs`): a cab driven along both ways a tick
    at a time with the park ride's stops held, each kerb car left out of its street's plan exactly
    where the game's `inClearway` puts it in a held clearway beyond 400 m of the cab, the streets
    planned within the streamer's reach and dropped past it, and what the app is told the same as
    what the core left out; plannedOver's pad; settledKerb round the cab; the park ride among its
    traffic with the scene's kerb cars (about 160 s): the stops reserved are the bare street's,
    both held as the game's clearways, the 5 cars in their way leaving at 920 to 950 m, the cab
    standing at each kerb stop with no car in it, the pickup's kerb given back, and a new drive
    with every car back. The drift guard pins `main.js`'s holdStops, settledKerb and release,
    street-life's plan filter and plannedOver, and `city.js`'s streaming numbers. The kit's
    `KerbClearView` reads the "kerbOut" events (`KerbTests`).
  - the garage and shop (`progress.spec-node.mjs`, 6 tests): a stand-in page runs the game's own
    `progress/index.js` `startProgress` beside the core, tick for tick, and the marker opens the
    garage on the same tick on both, re-arms only past 9 m, and holds the drive while it is open; a
    race keeps it shut; the race's tune, the larger tank's nine bottles (one more than the meter's
    eight) and their nitro, the stories and the cards'
    rows are the page's hooks' after the same races, with the rematch row after three beats; a
    purchase during a shift pays from the shift's wallet ($500 to $320 for a paint), books, is
    chosen, shows its toast and keeps it through a fare's tip; the keys and focus order, the tabs,
    a horn's Play once and Back; `paintTexel` is `apply-loadout.js`'s GLSL. The reference garage
    (`reference-garage.json`) records a script of 25 calls (screen, loadout and events after each),
    the paint's mask on seven texels per paint and the horns' samples, and the kit's `GarageTests`
    replay it through the same bridge calls, paint a picture from it (to 1e-12, and in bytes),
    cut a two-tone body at the belt and write a horn's WAV. The drift guard pins `index.js`'s
    marker, hooks and fifth bottle, `garage-view.js`'s tabs, words, pad and keys, the horns'
    rate and `street-audio.js`'s horn play, the GLSL and every bridge call the kit makes.
  - the course list and the Fisherman's Wharf sprint (`courses.spec-node.mjs`, 7 tests): the
    slice's course is the game's whole course (line, gates, grid slots, cells, arrows, boost
    spots, streets, the ground along it equal to the whole city's); the wharf race is tick for
    tick the game's headless field race (`runFieldRace`: 8 cars seed 1 and 4 cars seed
    20261224, 4,600 and 4,760 ticks); the line pays $1,000 on Dax and the purse on their money
    lines and words the card as the game does; leaving after Go costs the stake (by reset, by
    starting the next race, on the next launch from the forfeit record), before Go nothing; the
    list's order and words; the free drive keeps the cab on the wharf streets with no put-back.
    The reference course (`reference-course.json`) records the list and the race through the
    bridge, and the kit's `CourseTests` replay it under JavaScriptCore, decode the card and run a
    pick in the loop to its card and again. The scene test checks each course's gate and rings.
    The drift guard pins `race/index.js`'s pick, stake, forfeit, cut-off, banner and card lines,
    the on-load notice and the menu's words.
  - the fare's rider looking about (`rider-look.spec-node.mjs`): the scene's look is the game's
    own line; every body's skin goes with its node part for part and, turned by the look at 0 s,
    is the posed body to 0.02 mm; and for every one of the 13 bodies the game seats, frame after
    frame over 53 s of its own seated rider (`riderFrames`: `occupants.update` with the rider
    aboard), the skin and the look give the game's head turn to 1e-7 and every drawn vertex to
    0.001 mm, the face moving more than 3 cm. The kit's `RiderLookTests` read the same skins and
    the game's first seated body over those frames (`reference-rider-look.json`). The drift guard
    pins `pose`, `yawBone` and `occupants/index.js`'s count of the seconds, and the app's.
  - the nearest people as the game's bodies (`near-bodies.spec-node.mjs`, 6 tests): the scene's
    clips and the core's record are what the exporter makes from the game's files now, the
    riders' bodies then the ten runners', each with one top bone; the core's stand-in bodies pick
    the same people, clips, times, weights, yaw, floor and glance on every tick as the game's
    `CrowdHumans` with its real bodies (900 ticks of the cruise); posed by `tools/near-pose.mjs`,
    every bone of every body is where the real bodies' mixer, `HumanFeet` and `glances.mjs` leave
    it (600 ticks; 46,652 skinned vertices within 0.1 micrometre); the joggers on the cruise's
    first 3,480 ticks wear the runner bodies the game's own `createRunnerBodies` gives them, with
    its clips, and are posed where its real runners' bones and vertices are; the bundle in a `vm`
    context gives the module's numbers; and with the bodies taken out the figures are the same
    people as without, tick for tick. The kit's `NearBodiesTests` check the scene's files against
    each other, `NearPoser` against the record's bones, lifts and world vertices (joggers among
    them: the reference runs 3,480 ticks), the bundle in JavaScriptCore against Node's rows, the
    mix between two ticks and the loop. The drift guard pins the view's lines (the runners' too),
    `createRunnerBodies`, `CrowdHumans`, `PlayerBodies`, `HumanFeet`, `glances.mjs`, three.js's
    mixer lines and the Swift that follows them.
  - the fare getting in and out (`boarding.spec-node.mjs`, 6 tests): the scene's record is what
    the exporter makes from the game's bodies now, each body's joints the rider's skin's and its
    door the one the scene's cab swings; for all 13 bodies and all four ways in and out every
    bone of the stand-ins is the game's own body's to the last bit (4,979 frames); on a taxi
    shift the core poses its rider as the game's boarding poses the game's body on every tick
    (a rider in and another out), and the rider's skin posed by those joints lies where three.js
    draws the game's body (2e-8 m over 1,072 vertices); getting in starts from the walker the
    app hands over as the game's own handoff has it from the game's own walker bodies (the near
    bodies' real ones, recorded as promenade/view.js records them: every bone within 4e-16 of
    the game's boarding, which moves up to 3.6 cm off its keyed pose in those ticks); the bundle
    gives the module's numbers; without the record nothing is posed, and a new drive lets the
    body go and forgets the walker. The kit's
    `BoardingTests` check the scene's record against the skins and the cab's door, the bundle
    in JavaScriptCore against Node's reference shift (`reference-boarding.json`: every tick
    posed, every joint of every twelfth and of the first six, the walker handed over as Node
    handed it), the walker `NearPoser.walker` hands over against Node's, the skin posed by those
    joints against where the game draws its body, a pose read and mixed between two ticks, and
    the loop, with and without the near bodies to hand over. The drift guard pins main.js's step
    and frame lines, `vehicle.js`, `boarding/index.js`'s update, the handoff's walker as it
    keeps it, view.js keeping the passenger's walker (drawn with no glance), the walker's root in
    `player-body.ts`, the occupants' `riderFileFor` and `claimRider`, the passenger door and the
    Swift that follows them.
  - the tyres' marks and a controller's pulses (`tyre-marks.spec-node.mjs`, 4 tests): over the
    whole test drive (20,232 ticks, up to 1,078 marks at once, emptied three times, two of them
    put-backs) an untouched copy of the game's own view, ticked with the same patches, holds the
    same marks as the core's, every number to the bit every 30 ticks and how many it draws and
    whether it shows them every tick, and the core's `rumble` events are the pulses main.js's rule
    plays (19); a slide fades to nothing over 32 s and hides the marks; the stand-in page leaves
    no `document` behind; the bundle gives the module's marks and pulses. The kit's
    `TyreMarkTests` check the layout the bundle packs, the stripe's edge picture against the
    game's gradient, a reading kept as the game's view keeps its ring, the bundle in
    JavaScriptCore against Node's readings and pulses for the drive's first 45 s
    (`reference-tyre-marks.json`), a pulse read as the game asks it, and the loop handing the
    readings over. The drift guard pins main.js's step, recover, restart and `manualInput`
    lines, the view's ring, colours, edge and its only three writes, and the Swift that reads them.
    The soil (3 more tests in the same file): the core's readings are an untouched view's, bit
    for bit, over the soil's drive onto the plaza's lawn and on each soft ground at rest and
    fading, and the bundle reads the module's. The kit's `TyreSoilTests` check the layout the
    bundle packs, the fullest reading of that drive's opening written into corners and normals within float32's
    rounding of three's own (`reference-tyre-soil.json`: the game's corners, normals and colours),
    the palette picture's colour at each bit's uv, readings that are not soil, and the drive's
    first 45 s under JavaScriptCore against Node's readings, timing the writes. The drift guard
    pins the view's meshes, its update's order, three's instanced normal and two-sided lighting,
    the core's reading and the Swift.
  - the reset prompt (`reset-hint.spec-node.mjs`, 4 tests): along the whole test drive (two
    put-backs off the course: the second's count runs out unseen once Ride Along's driver has
    the wheel, as main.js hides the prompt then), a cab rolled onto its side by a hard drift
    ("Flipped", put back) and a race left standing after Go (stuck, put back twice),
    untouched copies of the game's own view, one for a keyboard, one for a touch screen and one
    for a controller, fed on each tick what the core asked, show what the core shows: why, the
    tip, the same words for each control and the same record kept; each put-back the prompt
    counts down to comes on the tick its count runs out; a device that has had three tips gets none; the bundle gives the
    module's prompt through the bridge. The kit's `ResetPromptTests` check the bundle in
    JavaScriptCore (the prompt from the tick Node shows it, its words, the put-back, the record),
    the words picked for each control, and the loop's dashboard. The drift guard pins main.js's
    call, the view's update and draw, race/index.js's help and put-back, and the Swift.
  - the fare run round a shift (`fare-run.spec-node.mjs`, 2 tests): the game's two page modules,
    `attachSticky` and `attachLivelyFares`, untouched on a stand-in page with a stand-in clock,
    are handed on each tick what main.js hands them (`fareRunLook`) over a guided shift of 27,207
    ticks to the run's card, with a fare asked for by hand and one given up: the run's state,
    pays, panel words, caption, tip, rating, next tag, cues and the record kept are the core's on
    every tick; each fare's extra goes into the wallet as the page's `meter.adjust`; the next
    passenger is asked for 1.4 s after a pay and again every 6 s, as the page's timers ask; and a
    drive ended early ends the run with its card and its best kept, which the next shift reads
    ("Best $…"). The kit's `FareTests` replay the reference shift in JavaScriptCore with the run's
    cues, words and pays (`reference-fares.json` carries them and the card the drive's end gives),
    and check the loop's panel and the trip meter hidden. The drift guard pins main.js's two
    `get()`s, sticky/index.js's tick, `fareFrame`, `askRider`, `endShift` and panel, the lively
    layer's frame, read and cues, every number `FARE_RUN` names, and the Swift.
  - the race's own effects (`race-fx.spec-node.mjs`, 3 tests): an untouched `createRaceFx` of
    the game, handed on each tick what the core hands its own (through a tap), over a race of
    9,164 ticks (the count with the gas pressed, a hand-brake drift on NOS, the game's driver, a
    crash into the wall and the way back, then the driver to the line): the puffs and their looks,
    both smoke meshes as the game's view writes them, the marks laid (1,008, through a second
    view of the game's fed the core's readings), the sparks' streaks and colours (up to 120 at once) and
    the flames' parts (the player's on 1,593 ticks, Dax's on 767) are the core's to the bit; the
    bundle gives the module's readings; a free drive has none. The kit's `RaceFxTests` replay the
    race's first 2,700 ticks in JavaScriptCore against Node's readings (`reference-race-fx.json`),
    and hold what the kit writes from a reading to what the game's own views drew from it at six
    ticks: 96 smoke quads whole (corners, normals, uvs, colour and alpha), the marks' matrices, 26
    sparks' streaks and the flames' parts; and the pictures, the ring, and the loop handing a
    reading a tick. The drift guard pins fx.js's lines the core mirrors, race/index.js's calls and
    main.js's surface rule.
  - Bay FM's host (`bay-fm.spec-node.mjs`, 7 tests): the game's own `radio.js`
    (`createCabRadio`, loaded through vite as the game's build loads it, with `grid.js`'s voice
    budget) on the same stand-in audio as the core, fed the core's car every frame of the
    representative drive and the same choices (the host's voice off mid-line, a 5 s pause, the
    other host, music under the host, the sound muted mid-line, the music off for 25 s and back
    on, joining the song 65 s in): what each asks of the audio and of its music player,
    frame by frame, the lines put on air and taken off and the general lines' place kept on the
    device are the same (3 lines: the Ferry Building's, cut by the voice off; the other host's
    Alcatraz line, cut by the mute; Fort Mason's to its end). A race holds
    the host until 7 s after Go, then the start's own place is told; with the music on a line waits
    for the song's first 0.65 s and never runs into its last 3 s; a line with no recording is a
    caption for its spoken length; voice off fades a line, mute and the app away cut it, and
    nothing starts while they last; the music back on joins its song or, past its end, the next. The kit's `BayFmTests` replay the drive's radio in
    JavaScriptCore against Node's answers (`reference-bay-fm.json`) and hold `BayFm.Level` to Web
    Audio's rules; the drift guard pins grid.js's budget and caption, main.js's update and mute
    and race/index.js's `launching`.
  - the cab's own sound (`car-voice.spec-node.mjs`, 7 tests): along a free drive that pulls away,
    coasts, stops and goes again, a race with its NOS and a wet road, every frame's loops are what
    `drive-sound.mjs` and `car-sound.mjs` set for the state the core handed the game's car sound
    (motor, asphalt, pressure and spray, each level and rate and their time constants; a new take
    at each start, none at a stop); the drive's synth stays silent while the loops play; Bay FM's
    music steps the car back to .78, a song on its way keeps it there for 12 s and it comes back
    up at .32, the host's lines duck it to .6; a pause fades the drive in 0.15 s and stops every
    loop; and the bridge packs it in `CAR_VOICE`'s layout. `reference-bay-fm.json` now also keeps
    the voice each second and at each change along Bay FM's drive (380 records), which the kit's
    `CarVoiceTests` replay in JavaScriptCore after each `bayFm`; they also hold `CarLoopMixer` to
    Web Audio's rules (a level's time constant, a rate between frames and round the loop, a new
    take from the start at level 0, a fade stopped 0.15 s on, the drive and bus). The drift guard
    pins `main.js`'s car sound calls and tyre readings, `radio.js`'s `audible` and song gap, and
    `rollingEffect`'s lines the mixer plays by.
  - the NOS's own sound (`nos-voice.spec-node.mjs`, 6 tests): a street burst's bang at the press,
    from the street meter as `race/index.js` `nos()` reads it, its jet 0.05 s after, Bay FM's dip
    (down to .45 at once, back from 0.22 s on); a second press queued in it surges as it takes over
    (not fresh, the jet burning on, half the dip); one purge at the end; a burst paused part way has
    its jet cut with no purge and started again with no second bang; presses on an empty meter click;
    a race's NOS is heard from the race car's meter; the stand-in counts what the game's module makes
    for a run of states; and the six sounds are the game's (up to date with `nos-sound.mjs`, in the
    scene, the jet joining its loop). `reference-nos.json` keeps the voice at each change and Bay
    FM's dips along a street drive with all of those, which the kit's `NosVoiceTests` replay in
    JavaScriptCore; they also hold `NosMixer` to the game's graph (nothing made before it began is
    played, a one-shot from its first frame, the jet's delay and loop, its fall and stop, a new jet
    beside a fading one). The drift guard pins `main.js`'s NOS calls, `race/index.js` `nos()`, its
    meter and dry presses, `radio.js` `dip`, and `stopJet`'s fall and stop the mixer plays by.
  - the race's NOS bottles (`race-cells.spec-node.mjs`, 2 tests): the far cue in scene.json is
    the one the game's own `createPickupsView` builds for the course's 38 cells (the picture by
    its hash, the beam, core and ring by their size, the colours, each ring where the game stands
    it, level with the road); and the reference the kit replays shows the game's own view floating
    the bottles, flying taken ones up and popping them back. The kit's `RaceCellsTests` replay the
    game's own view driven through a script (`reference-race-cells.json`: 300 drawn frames, cells
    taken and back, one taken again as it pops, one back while nothing is shown, 679 poses) and
    hold the beam's fade, the ring's pulse and the core's colour to the shader's numbers; the drift
    guard pins the view's update, the shader's lines and race/index.js's `collected` and `ACTIVE`.
  - the road's, the ground's and the sidewalks' surface (`surface-scans.spec-node.mjs`, 7 tests): the committed asphalt pictures are
    what the game's scans and `surface-textures.ts` make now (`capture-surface-scans.mjs --check`
    holds them to the scans' and the shader's hashes); four texels through the tool hold the
    shader's numbers (the albedo over its mean held to 0.25..2 and mixed at 0.85, the slope at the
    scan's strength over a height held at 0.2, the game's +z turned to the app's -v, occlusion at
    0.4, roughness held to 0.54..0.98, metal to 0.05); and the exported city lays those pictures on
    exactly the road colours the game lays the whole scan on, the road's colour (doubled) as the
    tint, at the game's 3 m in world metres, with tangents along +x on level road. The paving's
    pictures from a plain scan show the running bond's joints where the game's are (between rows,
    across an even row's slabs, half a slab on in an odd row and none there in an even one), a
    tone for each slab, the slab across the window's edge one slab, and the joints' grooves in the
    normal; every ground colour but the water's is paved, at the window's metres. The sidewalks'
    pour, sampled as the bake samples it, has its joints near each 1.83 m, every fifth wider, the
    joint 0.5 m in from the kerb, grooves in its height and no seam a window on, and Marina Blvd's
    flags every 1.52 m in a cool cast, and the forecourt's pour changing at its cuts, not mid-slab,
    darker at the kerb's edge; the exported strips, the route's and the side streets', are
    in the deck colour (the faces at 0.9) with the committed pictures, at the street's metres
    (median stretch 1, 90 % within 10 %), every top's normal picture read the right way round but
    where a strip folds at a sharp bend, each of the forecourt's 82 strips topped in its paving,
    and each of Market St's 44 cut 0.22 m from the kerb and topped in the game's paver picture at
    (x, -z) / 3.2 m. The drift guard pins the shaders' lines, the scan's decode,
    city.js and street-detail.ts laying it, roadside.js's material, finishes and strip metres, the
    brick's picture and lines, and forecourt.mjs's lowered feet.
  - the road wear (`road-wear.spec-node.mjs`): the city's wear is every decal `roadWear` lays
    (829), at the corners of the game's own mesh float for float, on `roadGround` and its lifts,
    facing up; each decal's patch holds `wearTexel` at its texels and its gutter is clear, no two
    patches overlap; the shapes read as the game's (whole round manholes with a brighter rim, oil
    lines soft across and never solid, about a quarter opaque on average, patches clear at their
    border and whole in the middle, faded bars mostly worn away); the city file has the three looks
    over one RGB colour picture and one grey opacity picture, as scene.json records. The drift
    guard pins the shader's lines, decalMesh's corners and attributes, main.js's call and the
    capture leaving the game's mesh out.
  - the road paint (`road-paint.spec-node.mjs`, 4 tests): the pictures are the game's film, up to
    date (`capture-road-paint.mjs --check` in the Node CI job), the film's colour, relief and finish
    the same in every tile, each level keeping less than the one below and about the film's share
    above its threshold; the opacity's own mip levels 1 to 8 are each tile averaged and moved to
    its far cover (`1.05 - paintWorn`) by the shader's `paintFar` at the level's span, whole from
    level 3, and every paint in the city file carries them; the noise holds the stripes' wear to .02 to .42 and the bars' to .02 to
    .50, and each wear takes its nearest level; in the city file every piece of stripe or bar lies
    in one square of its grid and reads the tile of its square's level at its own place in the
    metre, the six paints (white, gold and the 1800 Montgomery bike lane's green among the
    stripes) see-through over the four pictures as scene.json records, with the four meshes of
    the game's other lane paint, the bars cover what the game's own `buildMarkingMeshes` covers and
    the street repairs' lines what their own mesh covers in the slice. The drift guard pins
    `wearPaint`'s lines, markings.js's, city.js's, street-fixes', Marina Blvd's and the street
    repairs' wear (and that the game paints `fc:lane-paint` in those four places and no fifth), the
    exporter's calls of those modules and the tool's GLSL as JavaScript.
  - the green bike lanes (`green-lane.spec-node.mjs`, 4 tests): the city's green is every green
    stripe `paint.mjs` lays (934: the northbound lane, the plaza's lane and the pocket), at the
    corners of the game's own mesh, in `LANE_GREEN`, facing
    up; each stripe's patch holds `greenTexel` at its texels in its own world place and its gutter
    is clear, no two patches overlap; across the stripes the lane reads as the game's (the middle
    whole and green, the asphalt through in spots along both wheel lines and the film paler there,
    the kerb side darker, the sides chipped); the city file has the green see-through over its own
    RGB colour and grey opacity pictures in the `bike` layer beside the repairs' worn lines, as
    scene.json records. The drift guard pins the shader's lines, `paintGeometry`'s corners, the
    meshes' names and wear and the capture leaving them out.
  - the far double yellow and the far asphalt (`road-air.spec-node.mjs`, 7 tests): the bands' picture has every level
    down to one texel, nothing at levels 0 and 1, .85 from level 3, the fade alone all over each
    level; the lines' cover is the game's filtered cover; on a flat ribbon the two bands lie wholly
    inside the game's lines from 9 m along, in its plane 2 cm up, in its winding, with uvs at the
    picture's texel rate across and along, and none on ribbons under 8.5 or from 15.5 m wide; the
    city file has them see-through in the `air` layer with the pictures scene.json
    records; pieces that meet on a flat run are joined into one quad a line, and on a 5 cm crest
    every joined corner stays within 3 mm of the road plus the lift; the road picture's darker levels
    are each the plain level averaged in linear light times the game's darkening at the footprint it
    is read at, and the city's uv ribbons (only those, only in the tiles' chunks) wear the scan with
    them. The drift guard pins `ROAD_AIR`'s numbers to `AIR_YELLOW`'s and `AIR_DARK`'s, its install
    on the uv roads, the waterfront cutting the shader's own paint, the exporter carrying the uvs
    through the drape and laying `road-N-air` on them, and the Swift anisotropy and sampler lines.
  - the road's saw-cut patches (`road-patches.spec-node.mjs`, 9 tests): the hash and noise in
    32-bit floats; a patch in about three cells of four, inside its own cell; the ring's picture
    reads the shader's darkening across the edge, the fill's inside end, each mip level at its own
    footprint, nothing from level 3; on a flat road the cut covers the patch's area, faces up, lies
    4 mm over the road, in its step of darkness; an overlap is cut once, on the top road (a bridge
    over a road keeps both), warm or steep road is not worn; in the scene's file every triangle lies
    in its square, no square holds 40k triangles, the five materials see-through black with the
    pictures scene.json records. The drift guard pins the shader's lines (built from the tool's
    numbers), surface.js installing it on the three road materials, the junction patches' material,
    the grain's lines and the exporter's two calls.
  - the street trees near the eye (`near-trees.spec-node.mjs`, 7 tests): the rule is foliage.ts's
    own numbers (REPICK_M read from its source); each variant's near and close-up models are the
    game's own foliage layer's, given its crowns as `installStreetCrowns` gives them, position,
    normal, uv, colour and index for each (the leaves bent as `setCrowns` bends them), and
    near-trees.fcm holds them so, each look's colours a material with its pictures; the palette
    and a tree's place come back as they went in (three's own compose); the picks are the game's
    own `FoliageLayer.update` run in Node on the pack's trees along the course and the park ride,
    tree for tree, every close-up place taken somewhere, and the kit's reference
    (`reference-near-trees.json`) is fresh; every recorded tree is held once in its chunk's trees
    node at its foot, in a street tree's bark and leaves, and within the band; the most near at
    once stays under 420k triangles. The drift guard pins foliage.ts's repick, sort, near and
    close-up lines, the capacities, the leaves' bending and the one tint, `setOverride`, the
    levels' files in tree-crowns.js and the Swift picker's lines. Swift `NearTreesTests` replay
    the game's picks with `NearTreePicker`, place a tree's bark and leaves as the game's matrices
    do, check the near mesh's places, normals, colours and parts and a trees node's triangles
    turned to points in place, and read the pack's record and models; `SceneryTests` take the
    trees nodes into the pack's count and its liftable props, and `DeferredParts.custom`.
  - the groups in the parks and along the drive (`park-life.spec-node.mjs`, 5 tests): the drive's
    park life against the game's own `index.js` built for Node (`tools/game-park-life.mjs`, its
    camera looking down so that no sidewalk group waits out of the picture, as on the headset,
    and main.js's sidewalk) along the opening course, the ride to Fort Point and the Wharf course,
    every 10th tick (5,684 frames, 6.75 M parts): the same parts of each shape in the game's
    drawing order, every basis, place and colour within 1e-3 (worst 2.4e-4, the game's float32),
    39 activities on eight venues (the plaza, the sidewalks, the Marina's two lawns, East Beach,
    the roadside grass, the airfield, the fort's yard), at most 20 groups and 2,601 parts, every
    live group on ground the slice holds; the grown-ups beside the plaza handed to the crowd as
    the game hands them and, knocked over as the crowd's tumble knocks them, drawn from its body
    points as the game draws them, part for part; the drive core with the plaza's four groups
    live from its first tick and, driving the course assisted with the game's index.js stepped
    beside it on the cab as drawn, its parts the game's to the line, the sidewalk acts (buskers,
    tour groups, carts, dancers among a dozen) on the way and Marina Green's groups live there; the bundle in a bare JavaScript context
    driving the course assisted beside the module, its version, groups (read only when they
    change, as DriveLoop reads them) and poses the module's to the line; the scene's figure shapes the game's
    with their vertex colours in its two finishes, and the kit's reference
    (`reference-park-life.json`: three groups by Marina Green, their parts as the drive lists
    them and corners where the game's figures draw them) fresh. The drift guard pins index.js's
    update lines the core mirrors, near-bodies.js's prints, main.js's call, figures.js's two
    finishes and three's instanced normal line. Swift `ParkLifeTests` read the shapes and build
    and pose each reference group with `ParkGroupMesh`: its corners where the game's matrices put
    them (to 2 mm five kilometres out), normals as the game's shader turns them, colours as the
    game shows them (to one step of 255); a member not drawn has no size, poses too short write
    nothing, and the drive and its loop tell the plaza's four groups after the first tick. The props: the first
    test also holds the drive's props to the game's own index.js's (every kind, matrix and colour,
    39 kinds; blankets, guitars, carts, guide flags, skates and the chart board among them) and the bundle
    test their poses to the module's; the scene's props are the game's 49 kinds in their five
    finishes (the props' drawn from both sides, the bubbles' film see-through at .12, the chart in
    the file), and the reference holds the props by Marina Green with corners where the game's
    instance matrices put them. A second drift guard pins index.js's placing lines (each also
    still the core's) and the props.js lines the core's stand-ins stand for. Swift
    `ParkLifeTests` read the props' shapes and finishes, pose the reference's props with
    `ParkPropMesh` (corners within 2 mm, colours within a step), and draw only the props the
    buffers have room for, whole.
  - Marina Green's kites (`kites.spec-node.mjs`, 4 tests): the drive's kites against the game's
    own createKites built for Node over ten minutes of the page's clock, its updates paced as the
    boulevard paces them (371 frames compared: each kite's place and turn, the lines' points, the
    tails' corners up and down their half width, every tail node's colour the tint the drive
    names; worst 2.4e-4 m), the pieces in order (kites, tail pieces, eight cords a kite each from
    the game's segment start to its end, the stakes), none flying out of reach or on low quality;
    the drive core flying none at the Ferry Building and, driving the course assisted, its pieces
    each step those of a mirror stepped on its clock with the cab before the tick, flying by the
    finish; the bundle in a bare context telling the module's info and pieces to the line; the
    scene's shapes the game's (each kite's triangles, the cord along y at 2 cm, the cloth's
    finish and glow, the lines' colour) and the kit's reference (`reference-kites.json`) fresh.
  - The grass blades (`turf.spec-node.mjs`, 5 tests): the capture fresh, the page quiet while it
    ran, every tuft within the field's reach of a street and each chunk in rank order; the game's
    own blade field built for Node, run on the captured tufts at all 606 points along the ways,
    keeping what the page's own field kept (the same count, a SHA-256 of the ranks in order, the
    sums of their places to the bit) and the clump it draws the one the capture recorded; the
    scene's tufts the capture's (place and rank to the bit, turn, height, width and lean within
    half a unit, the photograph's colour), its leaf colours within a few steps, its one material
    the game's finish; the blades standing, lying down under the cab, fading past the field's
    reach and widening with the eye's distance as the vertex shader's sums make them, their front
    toward the eye they lean to; and the kit's reference (`reference-turf.json`) fresh. A drift
    guard pins blades.js's field and shader lines (each also in `core/grass-blades.mjs` and most
    in `GrassBlades.swift`), turf.mjs's keep rule and the coastal shader's turf colour. Swift
    `GrassTests` keep with `GrassField` what the game's field kept at every point and stand the
    busiest point's blades as the reference has them (corners within 0.1 mm).
  - The Marina trail's riders (`trail-life.spec-node.mjs`, 4 tests): the drive's riders beside the
    game's own `createTrailLife` built for Node (`tools/game-trail-life.mjs`) on the game's trail
    and its sections over a tilted ground and a kerb, 2,400 ticks as the cab drives the path's
    side and then the path and walkers step along it, and 1,800 on 240 m of the same path with all
    26 riders near the cab: every bike drawn the game's, its place in the pool, foot, turn, pedals
    and wheels to the bit (its height within 1e-9 m), riders slowed for the cab and the walkers,
    the pool full and bikes handed on to nearer riders; the scene's bikes the game's triangles in
    its order (within 2 microns), finish and shadow, each body skinned by its skin and posed from
    the pedalling keys within 2 microns of the game's own skinned vertices at 24 phases (the
    helmet within 1 micron, the pedals to 1e-12), and every file and `scene.json`'s `trailLife`
    fresh; the drive core taking the record once, riding bikes on the path within the view's reach
    of the cab by the line, and the bundle telling them as the module does. A drift guard pins
    view.js's update and sections, the trail's `at`, main.js's call, bikes.js's bodies, clip time,
    helmet and parts, and three.js's interpolants' lines. The kite fliers (a fourth test): where
    they stand the game's, and for a minute of an eye sweeping past both, each kite shown and
    hidden as the game's, its place to the bit, its turn within 1e-12 and its line's points as
    the game's attribute holds them, packed as the app reads them; the scene's wings the game's
    triangles and colours; the park ride drawing both fliers in their looks with their kites
    (`park-ride.spec-node.mjs`); a drift guard pins `createKites`' lines. Swift `TrailRidersTests` read the
    scene's bikes and bodies, pose and skin both bodies at the reference's 24 phases (joints within
    1e-6, vertices within 2e-6 m, helmet and pedals), read the drive's packed bikes and take the
    record in the drive core (no bikes at the Ferry Building).
  - The thatch among the blades (`thatch.spec-node.mjs`, 5 tests): the layer's colour and opacity
    make the game's darkening over the site's mean turf colour to 1e-12, amongBlades whole to
    14 m, half at 27 m, gone at 40 m; the scene's materials each site's tint, blended by the ramp
    (256 x 1, texel i holding i), writing no depth, in the lawn's finish; every weight of the
    three sites' grids the capture's turf x outline x what a raised site leaves (within half a
    step); at the reference places every corner of the layer on a triangle of the city's own lawn
    for its site, 5 mm over it (within 1 mm), its normal the lawn's, its u the weight x
    amongBlades, every triangle over drawn lawn and wound up; corners past 40 m clear, and none of
    it at the Ferry Building; and the kit's reference (`reference-thatch.json`) fresh. The
    coastal capture's test checks the second drawing (format 2): the same shader edits, the turf
    read where the colour is written, none outside the outline, its share the record's. A drift
    guard pins the shader's two lines (their constants the mirror's), its turf line, the mesh at
    the city's origin, the field's radius and focus as its uniforms, ground.js's 10 m lattice and
    its diagonal, and the app's update. Swift `ThatchTests` make the reference's six places'
    layers with `ThatchShade` (corners within 0.2 mm, u within 1e-5, triangles exact) and check
    the materials' darkening.
    The drift guard pins createKites' update lines (each also the core's, or its own words beside
    them), the boulevard's flying, pacing and glow lines, the boulevard's ground and main.js's
    call. Swift `KitesTests` read the shapes and finishes, pose the reference's pieces with
    `ParkPropMesh` (each kite's corners, normals and colours where the game's mesh matrices put
    them, the tails' corners and colours at the game's nodes, each cord's rings centred on the
    game's segment ends, the stakes' corners; all within 2 mm), widen a cord a kilometre off to a
    pixel and leave one at the eye and every other piece alone, and the loop tells no kites at
    the start.
  - the fleet's vertex colours (`vertex-colours.spec-node.mjs`, 3 tests): three's loader turns
    vertex colours on for the fleet's fascia, alloy and paint, and the game's paint finishes keep
    them; in every car file of the scene (traffic, parked, kerb, race) the fascia and alloy are one
    material each over the palette picture, every triangle at one texel, and each colour on as
    many triangles as the game's model has; the paint's levels hold as many triangles as the
    model's triangles of that shade, each darker level in its triangles' mean colour (times the
    rival's paint on a race car), and the traffic's paint spots name the colour their material
    has. The drift guard pins GLTFLoader's vertexColors line, fleetPaint's clone, parkedFinish's
    white paint, real-cars.js multiplying the colours into the kerb cars it draws whole, and the
    app's tint over a part's own colour; Swift `TrafficTests` and `ParkedTests` check the darker
    levels' colours.
  - the cab's finish (`scene.spec-node.mjs`, 1 test): the cab's paint has `createCab`'s
    metalness, roughness and clearcoat, its glass the opacity and metalness the game's own
    `finishGlass` gives the open cab and no depth written, the rear lens cover no depth, only those
    two and every see-through part of the cab without depth, the headlamp lens in `fitHeadlight`'s
    finish, and every parked car's glass without depth; and (1 more test) every car file's
    see-through parts, the streetcar's panes, the ghost and every glow and mark file without depth,
    nothing opaque marked so, and nothing else of the scene (the ground's layers) without depth. The drift guard pins `createCab`'s paint,
    glass and lens lines, main.js's open cab, cab-glass.js's and parked-detail's `depthWrite`
    lines and the kit's `writesDepth` line, and `GLTFLoader`'s blended line, each of the game's
    see-through materials the scene and the app carry and the app's own `writesDepth` lines; Swift
    `SceneTests` checks each built material of the cab and the race's arrows writes depth only
    where the file allows it.
  - the soft flare round the traffic's lit lamps (`lamp-glow.spec-node.mjs`, 5 tests): the game's
    refineFamily finds two stop lamps behind and two headlamps in front on every family, mirrored,
    at a lamp's height and facing out of the car, and scene.json has those anchors; the picture
    is glow.js's profile (brightest in the middle, nothing at the rim) under the name scene.json
    records; the stop level read back from the core's lens glow is fleet.js's on every tick of a
    brake through the game's filament, in clear, dusk and fog weather; the light's facing, gain and
    fog; scene.json's record is the game's numbers in the drive's weather. The drift guard pins
    glow.js's shader lines and defaults, fleet.js's sizes, levels and placing, and traffic-view.js
    giving the tiers' group the middle model's anchors; Swift `TrafficTests` decodes it all and
    checks LampGlow's numbers against Node's.
  - the game's own models on their sites (`facades.spec-node.mjs`, and `scenery.spec-node.mjs`):
    the scenery record names the buildings the game hid (Hillstone's among them); the city leaves
    out those within the capture's reach (no wall or roof inside Hillstone's site) and the pack
    draws something of the game's on each one's site. The drift guard pins the streamer's
    collapsing of a hidden range, city.js's list and the capture's reading of it.
  - the playground (`playground.spec-node.mjs`, 10 tests): the game's own page module
    (`playground/index.js` `attachPlayground`, untouched, on a stand-in page over the game's whole
    city, fed the core's car each tick and the camera where the core's playground looks) beside the
    core: the three things to do stand where the page puts them (each trial's course on the
    slice's streets is the city's, to the millimetre), and the speed trap, both time trials, an
    offer put away and rearmed, a run quit by X, held X and a short press, the controller's A
    refused and X playing, a result retried, closed and gone by itself are the page's tick for
    tick: its state, its events, the offer line, the result card with its device-named keys, the
    count and its task, the run box, the hold line, the arrow, the passing lines and the best kept
    (the same record but the clock it is stamped with); the guided drive gets no offer and a race's
    grid hides the markers; the bundle through the bridge runs as the module does; the kit's marker
    numbers (mirrored in JavaScript) size, show and pulse every marker, beam, badge and the target as
    view.js and light-beam.js do frame by frame (from the air too); and the scene's
    `playground.fcm` holds the beam strips (light-beam.js's width and height, their picture its
    shader's light), view.js's rings in each kind's paint and the target's gold, unlit, with each
    badge quad standing on the sprite's centre and wearing the captured picture byte for byte. The
    kit's `PlaygroundTests` replay the speed trap in JavaScriptCore (`reference-playground.json`:
    the same words on the same ticks, the controller's presses taken or refused alike, the same
    best), draw the markers as the game's own view does frame by frame (`game-playground-view.mjs`:
    shown and hidden, badge sizes, heights and showing, beams' widths and strengths, the rings'
    pulse, the target and its beam), check the loop's offer, its spoken line, the controller's X
    playing and held X stopping, and the pad's latch. The drift guard pins main.js's
    `attachPlayground`, `menuPad` and its latch, index.js's list, offer, `begin`, `end`, `quit`,
    keys, `padCard`, sample, run box, gauge, arrow and tick, travel.mjs's `offersAt`, pad.mjs's
    `cardPadAction`, view.js's update and light-beam.js's shader and `updateBeam`, every number the
    core's `PLAYGROUND_VIEW` names, and the core's own look. `capture-playground-badges.mjs
    --check` (Node CI job) fails when view.js's `badgeTexture` or the kinds change.
  - the buildings' facades (`facades.spec-node.mjs`): every one of the slice's 42,426 buildings,
    characterized by the game's own `characterizeBuildings`, wears one of the 22 looks the capture
    drew, and each look's representative is one of its own; each look's piece of wall is a whole
    number of the game's window cells at its representative's storey and glazing, its kit stretched
    by under 14 %, its pictures the sizes the record gives (glow and mr at half), normals out of the
    wall, glass as smooth as the shader makes it, metal only on the towers' frames, the towers'
    glass reflecting a blue sky; in the city file every wall wears a look (none of the old
    `wall-` materials), tinted at or under one, with the record's own pictures and tangents, and
    each wall 4 m wide or more runs one picture across its look's columns at one of its buildings'
    own column widths and up storeys of 2.6 to 8 m. The drift guard pins the shader lines the looks
    are told apart by (kit layer, glass stock, old windows, dark trim, arches, glazing classes, pier
    grouping), the capture's two edits, city.js's order of kit and atlas, and the clear look.
  - the land round the bay (`far-land.spec-node.mjs`): the pictures are what the game's land
    material makes now (`capture-landforms.mjs --check` in the Node CI job: the game's landform,
    atmosphere, look and preset sources, the course's eyes), of all eight of the game's masses in its
    order, at four eyes evenly along the course from the start to the finish, in the look's own
    16:30 day (`look/day.js` `applyDay` worked out again in Node: sun, the land's clearer air, the
    fog with the weather's haze); each mass is the game's own geometry (hash, vertices, triangles),
    its picture from above holds every vertex, Alcatraz's palette has a texel for every triangle;
    `far-land.mjs` `placeLand` is the game's vertex shader (the game's own `compressDistance` along
    the same ray, the curve first, 200 points), and inside a 9 km dome the land stands on the water
    and the water inside the dome; `far-land.fcm` holds every mass in true metres with its pictures
    at every eye (the captured bytes), the top masses' vertices and triangles the game's own with
    uvs from above, Alcatraz's triangles each on its own texel's centre, and the scene's near and far
    distances. The drift guard pins the vertex shader's lines, `atmosphere.js`'s fit of the water
    and land to the far plane, the round water's 128 sides, `look/index.js`'s day and haze, the look
    made before the atmosphere, and the Swift mirror (`FarLand.swift`); Swift `FarLandTests` holds
    the fit, the placing, the refresh distances, the blend's legs and the file.
  - the far city (`far-city.spec-node.mjs`): the pictures are what the game's far material makes
    now (`capture-far-city.mjs --check` in the Node CI job: the far layer, its selection, the
    waterfront's edits on it, the look and presets, the far cells the drive sees, the course's
    eyes), drawn with the far-city shader's edits on (a GPU's skyline), of the cells the street
    skyline picks somewhere along the drive, in the game's order, with no page errors; every face
    above the water is kept and sorted into tops and walls, every top vertex inside its picture, a
    picture at every eye with every wall block drawn; a triangle cut on the tile grid keeps its area
    and plane; `far-city.fcm` holds each cell's pieces with the captured pictures, each triangle off
    the course's tiles in the cell's own piece and each on one in its square's, top uvs from above;
    the picking at the start, at the finish and along the drive is the game's `selectFarCells` and
    `FarLayer.update`; each landmark's recorded reach holds its origin's, and the Golden Gate
    Bridge, Sutro Tower and the Bay Bridge are placed past the knee while the Ferry Building is not.
    The drift guard pins `city.js`'s wiring of the far layer, the lines the capture's shader edits
    replace (three's chunks, the far city's normal, the tile mask), the selection and keeping, and
    the Swift mirrors (`FarCellSelection`, the uncurved placing, the squares the far city is told
    of, `FarModelView`); Swift `FarCityTests` holds the scene's cells and budget, the picking, the
    uncurved placing, the pull-in rule for landmarks and the file.
  - the ground cover (`ground-cover.spec-node.mjs`): the pictures are the game's ground material
    over the layout as it stands (`capture-ground-cover.mjs --check` in the Node CI job: the cover,
    the ground material and its waterfront edits, the scans, and the layout's hash, which holds the
    tiles, the game's water drop and tints and the places), with no page errors and each of the
    capture's edits found once in the game's text; the parks' tint reaches the Marina's west tiles
    (more than 1,000 vertices); every place lies in the atlas without overlap, at its texel, and every
    triangle with a green corner has a place holding its corners; the amount is full on the green
    triangles and within 20 of 255 of the cover the tinted colours give at all but 1 % of the places
    (the game's own pictures of the wharf and plazas paint over those); `city.fcm` lays the cover in
    the chunks, blended by the amount, with the captured pictures. The drift guard pins `city.js`'s cover and tint, the roads and
    buildings `main.js` hands the city, the streamer's drop before the tint, and the shader lines the
    capture reads out of `fcGroundCover`.
  - the photographed coastal lawns (`coastal-ground.spec-node.mjs`, 3 tests): the pictures are what
    the game's coastal material makes now (`capture-coastal-ground.mjs --check` in the Node CI job:
    `ground.js`, `coastal-shader.mjs`, the photographs, the turf and blade files, the sites and the
    course's tiles), with no page errors, each of the capture's edits found once in the shader and
    the game's own program key; the four sites over the course's tiles in the game's order, each
    picture its photograph's texel cut to the tiles within a texel, its colour and outline at that
    size; every vertex of the kept mesh on the game's 10 m lattice, 98 % of those over the course's
    recorded ground 4.5 cm up within 1 cm, and none of the outline over a triangle off it (the
    marina's edge over the harbour's lowered ground); `city.fcm` lays the triangles carrying the
    outline (halved at its edge) in the chunks, blended, with the captured pictures and uvs in the
    picture's bounds, every texel of the outline on one but under a site drawn over it, the Great
    Meadow and Marina Green raised 1 cm over the sites under them. The drift guard pins `ground.js`'s sites, lattice, lift, uv, material and mesh names,
    `main.js`'s ground for it and its update round the viewer, and the shader lines the capture
    reads out.
  - Golden Gate Park's ground (`park-ground.spec-node.mjs`, 8 tests; since Dec 29 today's drive
    reaches no part of the park, so one test checks that the drive meets no patch and no dressed
    edge, the record says why and the scene draws none, and the six that look at what is drawn
    there skip, by design, saying so; the bleed test runs either way): the pictures are what the
    game's park material makes now (`capture-park-ground.mjs --check`: `index.js`, the material,
    the mask and its codec, the aerials and the overview, the turf, the slice's tiles and ways),
    each edit found once in the shader; the patches the ride crosses, each block at the texel its
    distance from the ride gives it, packed without overlap, the lawn and aerial looks apart (were
    the mask not on the GPU they would be one); near the ride most of the picture inside the outline
    and some of it cut out where the roads run; every vertex on the 10 m lattice and 95 % of them at
    the patch's lift over the slice's ground within 2 cm; `city.fcm` lays each patch's triangles in
    the chunks in a cut-out material at 0.18 with the captured pictures, every corner's uv its place
    in its block's texels, every triangle over some of the outline. The drift guard pins `index.js`'s
    patches, lattice and lift, the material's alpha test, near lawn and distance, the capture's
    edits, its finding the meshes by name and the scenery's leaving them out. The park's edges:
    the shapes the pictures were drawn on are those the game's `kerbs.js` makes now (by hash), each
    family's blocks as planned and packed (a block the bake covers nowhere holds under 0.2 m² of
    slivers), the shoulders and verges green, the kerb's face darker at its foot by the shader's
    0.62, the kerb band's stone grey, brighter than the face, its nose lit; `side-curbs.fcm` draws the walks and verges in their pictures with
    every uv inside, and `city.fcm` the shoulders, none off the slice. The drift guard pins
    `roadside.js`'s hand-off, `index.js`'s set-up and update by the eye, `main.js`'s terrain ground,
    `kerbs.js`'s mesh names, park and Panhandle tests and the face's kind and height, the walk
    material's roughness, its kerb band's width and the capture's edits to it.
  - the side streets' kerbs (`side-curbs.spec-node.mjs`): the corner streets and junctions
    the slice carries are the city's, in its order; the stream on the slice builds the same
    chunks as the game's on the whole city within 39 m of the line; the tyres' kerb contact is
    the game's at every point within 25 m of it (over 5,000 of them on side-street kerbs); over
    an assisted drive the core's live chunks are the game's on every tick, the "curbView"
    events name them, every chunk up is one the scene could draw, and no cap ever holds a
    chunk back. The whole-city drives, races and shoves above give their cores the game's own
    stream, and a drift guard pins the lines of `main.js` and `roadside.js` the core follows.
- **Hosted Intel Mac** (macOS 26 and macOS 15, two jobs, so that either image GitHub hands
  out compiles the Swift): `swift test` of FogCityDriveKit without RealityKit, a
  JIT-off timing run, and a type-check of the kit and the app against the visionOS SDK. The
  kit's tests include the app's per-frame drive loop with the real core and slice: 90 Hz
  display frames run the game's 60 Hz tick, looking around never changes a frame, the horizon
  stays level (with and without Reduce Motion), recenter, pause and resume without a catch-up
  burst, recoveries behind a fade, the whole assisted drive to the finish and the unattended
  restart, Bay FM's host (the Ferry Building's line at once, the music ducked under it and back,
  no second line within the game's 90 s, a restart that does not tell a place again), and the
  dashboard's text. The race
  tests replay the reference race in Apple's JavaScriptCore against Node's frames, run the
  loop through a whole unattended race (count labels, places, NOS meter, banner, result,
  the next race), hold the car through the count under a floored controller, switch between
  the race and the sightseeing drive, pause in the start count and after Go (the restarted
  count, the 3, 2, 1 on the dashboard, the race clock standing still, a long gap between
  frames), show the NOS hint for look and pinch, a keyboard and a controller and keep its
  record for the next race, follow the arrows up the course (23 gates each bright in turn, the
  bend called "Left" from four seconds out down to 10 m, each of the five corners with its
  brake call and its arrow's lean, the board's shrink rule), list what VoiceOver is told
  through a paused and resumed race (each turn's side once, every corner's brake call), hear
  the kerb and the wall of the reference drive's opening as the same clips Node hears and
  three signs going over as the rendered knock, read the game's credits from the slice (every
  link an address the system takes), and time a race tick with 1, 3 and 7
  rivals (also with the JIT off). The ghost's tests (GhostTests) race the reference ghost race
  under JavaScriptCore against Node's (the ghost's car every tenth tick to 1e-9, its tag and
  line, the faster run kept byte for byte), read the shelf's choice as the game reads it, blend
  and stand the car as the game does, read its model from the scene, and run the loop with the
  ghost on and with "No ghost". The fans' tests (FanTests) read the cast's record, replay the
  reference fans under JavaScriptCore against Node's (every 150th tick, the first rows to 1e-9
  and every number of every fan summed), put each fan's pieces as the game's own `person` puts
  them (to 1e-12), place each piece as its matrix draws it (a limb's mirrored basis turned
  round), run the loop with fans in a race and none in a free drive, read the shapes from the
  scene, and time a race tick with them in either view (also with the JIT off). The scenery's tests read the captured pack: every prop it
  holds, lifted out, is all of its triangles and only the corners they use, about its foot; a
  prop's pieces are its mesh's own corners in order, and the mesh keeps every other triangle
  when one prop and then another goes; a new drive stands them up; a knocked prop turns as the
  game turns it. The furnishings' tests: the record as Swift reads it, the core taking the pack's
  own record, a bin sent sliding and a lamp post going over on Node's ticks (the bin from tick
  102 to 194, the lamp at 262 with the crash's three clips), a slow cab stopped at a lamp post,
  and the lamp's fall by `falling-lamps.js`'s numbers. The parked cars' tests: the two events
  as Swift reads them, the view that keeps each car's last word (shown, moved between tiers,
  hidden, shoved, stood again by a new drive), the core's list (299 cars: 237 at the kerbs and
  62 on Pier 3's landing, the families' counts, the four show cars, the landing's first car
  level on its deck), a van shoved on Node's ticks (struck at tick 54, at rest at 124, 2.21 m
  along the kerb, the crash's three clips) and stood at its kerb again, the chassis placed as
  three.js places the game's, the paint, and the scene's model files. The kerb cars' tests
  (the neighbourhood's): the two events as Swift reads them, the view that keeps each car's
  last word, a shoved car's triangles carried with its chassis by three.js's numbers, the core
  standing a 15-car street, a pickup shoved on Node's ticks (struck at tick 41 at 8.4 m/s, at
  rest at 110, 3.12 m along) with the crash's clips, the race clearing its street and a new
  drive standing the cars again, the pack's record against the core's list, and every car of
  the record lifted whole out of the pack; and for the cars drawn whole, the event and the
  view that says only what changed, the core choosing twelve of the 15-car street on Node's
  ticks (two swapped 10 m on, the pickup whole while it is shoved), the model placed by
  three.js's numbers for the game's own composition, the paint, the scene's model for every
  body, and a car standing in its mesh again. The traffic's tests: the wait's numbers and the
  rows' width against the bundle, a quiet street without the option, the core's list (53
  cars, the families' counts, the first and last car) and the scene's models with the nodes
  and paint parts the app looks up by name, two and a half minutes of the assisted drive
  among traffic replayed in Apple's JavaScriptCore against Node's frames and the cars in
  sight (to the first red light at tick 6,286, six seconds before its green, and on from it),
  the cars mixed between two ticks car by car (their lamps' glow too), the stop lamps under
  JavaScriptCore on Node's ticks (the hatch ahead brakes from tick 195, its lamps full eight
  ticks on, and stands lit), a lens drawn a step at a time (a lamp lights in four steps and
  fades in six), the wheels' turn, the loop telling the traffic
  and the dashboard's "Green in 6 s" down to 1 with VoiceOver told once, a display-paced
  frame's traffic between its last two ticks, the race's grid with its course clear and a new
  drive with the cars back, and the game's own thread drawing the traffic frame after frame
  with no car jumping. The runner's tests: the pose mixed between two ticks against
  the game's own drawing in Apple's JavaScriptCore; the runner without a thread equal to the
  loop frame for frame; a race on the game's thread drawn in real time (the count heard once,
  every frame shown a frame of the same race the loop runs alone, the cab drawn on the way
  between two of its ticks; and, on a host that keeps time, sixty ticks a second with few
  frames held: the test prints what the host kept); pause, resume, a new drive, recenter and
  a question between two ticks through the thread, and the game waiting while no frame is
  drawn; and what a drawn frame costs the drawing thread with the game inside the frame and on
  its own thread (also with the JIT off). The people's tests (`PeopleTests`): the crowd as
  the game made it, the 15,000-tick drive among people replayed against Node's frames and
  crowd digests with those in sight compared along the way, the cab standing for someone in
  its lane, a new drive and a race's grid, and what a tick among people costs (also with the
  JIT off). Their figures' (`FigureTests`): a walk paced and a clip framed as the game's own
  functions do it, number for number, with the pose the shader blends (the frames and the
  share); the clock of a drawn frame; the scene's figure file
  read as Node baked it (clips, both levels, sampled frames to the vertex, a colour a
  triangle, a cut-short file refused); a full figure blended between two stored frames as Node
  blends it and within a millimetre and a degree of the game's shader at four poses
  (`reference-figures.json` `blends`), the stored frame itself at a share of 0 or 1, and what
  blending 56 full figures costs a drawn frame (CI's release-build step prints it); people on their way between two ticks; and everyone's
  look and those in sight as Node has them, handed on by the loop, with the pavements empty
  beside a race when asked. The taxi shift's (`FareTests`): its numbers are the bundle's; the
  reference shift (four minutes through its second ride paid) replayed against Node's frames,
  events, words and marks, and the next shift taking up the wallet the device kept; the
  drive's loop running a shift with its fare button (booked, given up, asked for by the key,
  a new plan ending it, the trips counted across shifts, no shift without traffic); the
  marks and dollars read as the game writes them; the stop's band, disc, column, beacon,
  chevrons and stand-in rider posed (`FareMarkPose`) where `markers.js` put them beside the
  same shift in Node (29 samples, and 12 on empty pavements with the stand-in rider: within
  2 mm and a hundred-thousandth, opacities to 1e-12), the scene's marker shapes the game's;
  the rear door swung as `vehicle.js` swings it, open only while the rider gets in and
  unlatched and shut once each, its two sounds short mono clips heard from its panel; the rider seated in the cab (13 bodies, each within the curbside seat, a body for
  every look; the reference shift's frames show the rider's own body only while aboard,
  two riders in turn); and what a booking costs a tick (also with the JIT off). The horn's
  (`HornTests`): its button read as `main.js` reads it, a press once, and a honk turning
  Node's six at the start and no one twice. The footsteps' (`FootstepTests`): Node's 69 steps
  of six walkers in the first ten seconds at the start, each at its walker's pitch and within
  12 m, and the scene's 24 clips found by the recording and rate an event gives. The
  streetcars' (`StreetcarTests`): the two cars as Node runs them through the same bundle
  (their terminals, their poses 10, 30 and 43 s on, the doors' open ticks and each turning
  about within two ticks of Node's), a packed list and a pose between two ticks, the car,
  its door leaves and its signs where three.js's matrices put them, the loop drawing them
  between its last two ticks, and what a tick costs as they pass each other (also with the
  JIT off); the scene's streetcar (`SceneTests`) is the game's car with its doors and signs.
  The cable cars' (`CableCarTests`): the line as the bundle hands it under JavaScriptCore and
  the cars and crews after Node's 1, 600 and 1,800 raw calls (`reference-cable-cars.json`), a
  packed list, a car between two ticks and the model it shows at each distance, the loop
  drawing them between its ticks, and for 21 views of `index.js`'s own draw (viewers at both
  tables and at Hyde & Bay, ticks 1 to 7,800) as many cars whole and far, each board, the decks'
  turn and every figure where `CableCarPeople` places one, in the scene's colours; and the
  scene's cable car is the game's track, decks, car, boards, far car and figures. Their sounds:
  the bells and crossings the core hands over Node's first 3,600 raw calls, the same under
  JavaScriptCore (`reference-cable-sounds.json`), and for each, heard from ten places from on the
  car to past the bell's earshot (and four made up at the rules' edges), the strikes and bursts
  `audio.js` `frame()` schedules, at the same moments and levels as `CableCarSounds` plays them;
  the hum's level off the line; and the loop handing out the core's `cable` events. The
  dashboard's street map (`StreetMapTests`): the sheets JavaScriptCore paints at the five places
  against Node's (`reference-street-map.json`, every number within a thousandth, every word),
  the kit's CoreGraphics paint of a sheet and of the dashboard against Chromium's pictures of the
  game's own sheet and `drawMap` (names left out of the pictures: a browser's type is not the
  Mac's; the mean, far-off and 8 x 8 block differences are printed), the cab's arrow where and
  as `drawMap` puts it, the names measured in the system's type, the map eased between ticks,
  and the loop handing the map every frame and each sheet once.
- **Hosted Apple silicon Mac** (macOS 26 or 15, no signing)
  - `swift test` of FogCityDriveKit: the reference drive replayed in Apple's JavaScriptCore
    against Node's frames, tick timing (also with the JIT off), rig, clock, controls, comfort,
    and RealityKit building the cab, the Ferry Building and the city;
  - the app built for the visionOS simulator;
  - app tests on an Apple Vision Pro simulator: the bundle carries the game, the drive and the
    race run in the app's JavaScriptCore, RealityKit builds the cab, the city, the seven rival
    cars, the bottles, the gate and the three arrow quads on visionOS;
  - an unattended opening race in the simulator with progress and frame-time lines in the
    log and screenshots (printed as base64 in the log and kept as a run artifact).

### Results so far (Dec 15, 2026)

- Node checks: 162 of 162 pass with the whole opening course, the contact sounds, the sign's
  knock, the credits, the game's own street props, the street's furnishings, the kerb-parked
  cars, the neighbourhood's kerb cars and the nearest of them drawn whole, the traffic with
  its stop lamps, the work zone's cones, the people on the pavements with their figures and
  the taxi shift's fares in the core with its stop marked as `markers.js` marks it and its
  rider seated as the game seats them; every
  export is fresh. With
  the neighbourhood's 1,123 kerb cars standing, the race runs to its line with its street clear and no kerb car
  shoved, and the assisted drive is the bare drive to route metre 4,841, touches no kerb car
  and stops beside the row parked at the finish. On the
  whole course the game's test driver wins against three rivals in 1:54.7, the core beside the
  game's own headless race is equal on every one of 6,824 ticks with eight cars, and the
  assisted sightseeing drive reaches Marina Boulevard in 6:19 at 30 mph with no put-back. With
  the street furnished, that race and that drive are the same to the tick and strike nothing.
- Hosted Intel Mac (Xcode 26.3, macOS 15.8), at commit a374758, 22:15 to 22:30 UTC on Dec 15:
  the whole course, the contact sounds, the credits, the sign's knock, the props lifted out of
  the scenery and the street's furnishings compiled and passed at the first try. The kit's 67
  tests pass, 3 skipped (RealityKit); the visionOS type-check of the kit and the app passes.
  With the JIT off, as on the headset: a free drive's tick is median 1.4 ms, a race tick 9.7 ms
  with 3 rivals and 27.5 ms with 7 (so the default field stays at 3). GitHub had handed this
  repository no Mac from 19:05 UTC (jobs are dropped after 15 minutes in the queue); the
  macOS 15 Intel image, added to the job for that reason, got a runner in three minutes while
  the macOS 26 one beside it got none. The Swift written until then had been read, not
  compiled, with its tests' numbers taken from Node through the same bridge calls.
- Hosted Intel Mac (the macOS 15 image again), at commit 2169342, 22:55 to 23:07 UTC on Dec 15:
  the kerb-parked cars' Swift compiled at the first try and the visionOS type-check passed.
  73 of the kit's 74 tests passed, 3 skipped (RealityKit). The one that failed was a test's
  own stale expectation: it took the first event after a recovery to be the recovery, and the
  parked cars' view now comes first (the test reads the pending events before it recovers,
  from the commit that adds this line). With the JIT off and the parked fleet in: a free
  drive's tick is median 1.6 ms, a race tick 9.1 ms with 3 rivals and 23.2 ms with 7.
- Hosted Intel Mac (the macOS 26 image), at commit 7f064e3, 00:05 to 00:16 UTC on Dec 16: the
  neighbourhood's kerb cars (the game's street life), Swift and all, compiled at the first
  try. The kit's 81 tests pass, 3 skipped (RealityKit), and the visionOS type-check passes.
  With the JIT off and those cars in: a free drive's tick is median 1.2 ms, a race tick 8.0 ms
  with 3 rivals and 17.7 ms with 7.
- Hosted Intel Mac (both images), at commit 28da32e, 00:24 to 00:39 UTC on Dec 16: with the
  game's traffic module in the bundle, switched off, and the larger slice, the kit's 81 tests
  pass again, 3 skipped, and the type-check passes. (That run's Mac was a slow one: with the
  JIT off a free tick was median 2.6 ms and a race tick 15.7 ms with 3 rivals, about twice the
  run before it on the same code path.)
- Hosted Intel Mac (macos-15-intel, Xcode 26.3), at commit b9bbc60, 01:06 to 01:18 UTC on
  Dec 16: the traffic in the headset compiled first time (the Swift that draws it, the kit's
  `TrafficTests`, the dashboard's wait), the kit's 91 tests pass, 3 skipped, and the
  type-check of the kit and every app source against the visionOS SDK passes. The 9,000-tick
  assisted drive among traffic replays in Apple's JavaScriptCore identical to Node's: no
  tick differs, the worst position difference is under a picometre, the cab stands at the same
  red light for the same 340 ticks from tick 6,286, with 12 cars in sight at most and 28 in
  all. On the game's own thread a traffic car moved at most 1.28 m between two drawn frames.
  With the JIT off on that Mac (a quiet street, as these tests run): a free tick median
  1.1 ms, a race tick 9.5 ms with 3 rivals and 18.8 ms with 7.
- The other Intel Mac of that run (macos-26-intel) compiled the same and passed 90 of the 91:
  one older test of the game's thread gave a race half a second to begin and that Mac took
  longer. The test now waits for the restart it asked for, as the others wait for counts.
- Both hosted Intel Macs (macos-26-intel with Xcode 26.6 and macos-15-intel with Xcode 26.3),
  at commit 449bd21, 01:26 to 01:39 UTC on Dec 16: the cones, the race's near misses of
  street vehicles and its grace after a put-back compiled first time; the kit's 96 tests
  pass on both, 3 skipped, and the type-check of the kit and every app source passes. Under
  Apple's JavaScriptCore the cab strikes the three cones on Node's ticks (137, 163 and 190)
  and they lie still on Node's ticks. What a tick costs among traffic, with the JIT off as on
  the headset (9 cars in sight at most, the cab assisted): median 3.9 ms on one Mac and
  4.8 ms on the other, against 1.4 and 1.7 ms on the quiet street, so the traffic costs
  2.5 to 3 ms a tick there; the slowest tick in a hundred took 26 and 12 ms. A race tick
  with 3 rivals and the street's traffic: median 10.3 and 11.5 ms (8.4 and 9.0 ms without
  the traffic), the slowest in a hundred 20 and 38 ms, against a tick of 16.7 ms.
- Both hosted Intel Macs again, at commit 80b2c0d, 01:44 to 01:56 UTC on Dec 16: the
  traffic's stop lamps (`TrafficLamps`, the lamp in `TrafficCar`, the lenses in
  `TrafficCars`) compiled first time; the kit's 98 tests pass on both, 3 skipped, and the
  type-check passes. The 9,000-tick drive among traffic still replays without a tick's
  difference. With the JIT off and the lamps reckoned each tick: a tick among traffic is
  median 4.0 and 4.3 ms, a race tick among traffic with 3 rivals 10.8 and 11.9 ms.
- Both hosted Intel Macs again, at commit f5bef4d, 02:25 to 02:37 UTC on Dec 16: the kerb
  cars drawn whole (`KerbWholeView` and `KerbInfo.Whole` in the kit, `KerbWholeCars` and the
  swapping in `DriveSession`) compiled first time; the kit's 103 tests pass on both, 3
  skipped, and the type-check of the kit and every app source passes. Under Apple's
  JavaScriptCore the core chooses the same cars on the same ticks as under Node, and the
  whole cars stand where three.js puts the game's. With the JIT off a tick among traffic is
  median 4.0 ms on both and a race tick among traffic with 3 rivals 10.8 and 10.1 ms: the
  choosing costs nothing that shows.
- Both hosted Intel Macs again, at commit 3502662, 03:55 to 04:14 UTC on Dec 16: the people
  on the pavements, stepped but not yet drawn (`DriveCore.populate(people:)`, `PeopleTests`),
  compiled first time; the kit's 108 tests pass on both, 3 skipped, and the type-check
  passes. Under Apple's JavaScriptCore on macOS 15 the 15,000-tick drive among 606 people
  replays with every crowd digest equal to Node's; on macOS 26 a last-bit difference first
  shows at tick 2,580 (the first time the two engines' Math has differed on these Macs) and
  the cab is never more than 8e-13 m from Node's. The people's cost with the JIT off: a
  tick among traffic and people is median 12.0 and 12.5 ms where it was 4.6 and 5.1 ms
  without them, 25.3 and 21.3 ms on Marina Blvd's wide walk among its runners, and a race
  tick among them with 3 rivals 21.8 and 27.4 ms where it was 12.0 and 14.5 ms; handing the
  people over takes 0.35 to 0.42 s. With the JIT a tick is 3.1 and 2.6 ms. That is why the
  app leaves the pavements empty beside the race unless asked, and why the headset's own
  numbers matter most here.
- Both hosted Intel Macs again, at commit 90a13fd, 04:40 to 04:57 UTC on Dec 16: the people's
  figures (`People.swift`, `FigureBuilder`, `PeopleFigures` and the wiring in `DriveSession`)
  compiled first time; the kit's 113 tests pass on both, 3 skipped, and the type-check of the
  kit and every app source passes. `FigureTests` reads the 10 MB figure file as Node baked it
  and plays each person's clip as the game's view does. Those in sight are the same people in
  the same tiers as under Node, each within a millionth of a metre (never to the last bit, on
  either Mac). With the JIT off, and now listing those in sight every tick: a tick among
  traffic and people is median 11.4 ms on macOS 15 and 17.1 ms on macOS 26 (a slower machine
  this run: its plain tick was 1.9 ms against 1.3), 17.5 and 27.9 ms on Marina Blvd, and a
  race tick among them with 3 rivals 18.3 and 26.4 ms. The figures themselves have been
  compiled and type-checked only: no Mac that was handed out can draw them.
- The taxi shifts, commit 5c9dec6, 05:54 to 06:12 UTC on Dec 16, on both hosted Intel Macs
  and, for the first time, a hosted Apple silicon Mac (macOS 26, Xcode 26.6, visionOS 26.5
  SDK). The shifts' Swift compiled first time everywhere and the kit's 118 tests ran: on
  the Intel Macs 3 skipped and 1 failed, on Apple silicon (RealityKit on, nothing skipped) 2
  failed, both old asserts the new work outgrew and fixed in the next push (the frame's last
  two fields, now the shift's; and the RealityKit scenery test, written before the kerb cars,
  counting only the props' 57 nodes under the chunks, where the pack now also holds 77 for
  the kerb cars: RealityKit built all 134). Every other RealityKit test passed there: the cab
  and the Ferry Building, the city, the scenery pack read and built. The reference shift
  (14,379 ticks, two rides paid) replays in JavaScriptCore without a divergence, within 3e-12
  m of Node, every fare event and dashboard line the same. With the JIT off a shift tick is
  median 10.9 and 15.6 ms (p99 19.9 and 29.2), a booking's tick 36 to 86 ms, a tick among
  traffic and people 11.6 and 16.2 ms. The visionOS app built for the simulator with
  xcodebuild (no errors); the simulator would not boot ("Incompatible device": the job took
  the newest Vision Pro device type, which the 26.5 runtime does not run; it now takes one
  the runtime lists), so the app tests and the unattended drive have still not run.
- Commit 365cdc8 (the stop's mark), 06:20 to 06:55 UTC on Dec 16: macos-15-intel passed all
  120 kit tests; macos-26-intel hung in them (38 minutes where it had taken 6). The cause:
  every value the game's code hands Swift comes wrapped in an autoreleased JSValue that keeps
  what it wraps alive, and neither the game's thread (no run loop) nor the tests' loops ever
  let a pool go, so every tick's arrays stayed reachable and the collector's passes grew long
  (a shift's worst tick 1.6 s). Fixed in 9b7689e: each bridge call in `DriveCore.invoke` runs
  in its own autorelease pool, the runner drains one a tick, and arrays are read through
  JavaScriptCore's C API.
- Commit 9b7689e, 07:02 to 07:24 UTC on Dec 16, the first full run on a hosted Apple silicon
  Mac (macos-26, Xcode 26.6, visionOS 26.5 runtime, an Apple Vision Pro 4K simulator): the
  kit's test target did not compile (a new test lacked `import JavaScriptCore`, fixed in
  a38b9a8; the kit and the app compiled), the app built for the simulator, the simulator
  booted, and the app's own 6 tests all passed there: the bundle carries the game, the
  drive and the race run in the app's JavaScriptCore (a street tick median 0.24 ms, a race
  tick with three rivals 0.76 ms, the race finished 1st of 4 in 1:54.7; simulator timing),
  and RealityKit builds the cab and city (1.05 million triangles), the people's figures,
  the race's cars, bottles and gate. The unattended drive then ran: the app loaded the whole
  scene (5.6 million triangles, 379 textures, 17 contact sounds, the game's code on its own
  thread) and drove the opening race 1.5 km in 34 s of game time, first of four for a while,
  ticks median 2.3 ms, worst 35 ms. Its screenshot shows the cockpit, the dashboard, the
  panel and the street, lit, but a black sky: the next run's log says whether the sky's
  image and its light were made (`sky:` line); the dome is 9 km out, and the next run also
  launches with `-skyRadius 900` and takes a picture (`sky-900`) to tell whether the far
  dome is cut off. The first picture now waits for the scene to load instead of 30 s. (The
  Dec 17 run below drew the sky later in the drive: it comes in some time after the load.)
- Commits 70d45bc to d363530, 07:24 to 09:10 UTC on Dec 16 (the door's and the horn's sounds,
  footsteps, the race's prize into the wallet, the cab's muffled contact sounds, the close-up
  car models): both hosted Intel Macs compiled each first time and passed the kit's 123 to
  127 tests, 3 skipped, with the type-check passing; no Apple silicon Mac was handed over in
  that time (each simulator job dropped after 15 minutes in the queue).
- Commit 6cc48fd (the rivals' tiers, their name tags and Moss's hard-top taxi), 09:20 to 09:41
  UTC on Dec 16: both hosted Intel Macs compiled it first time; the kit's 129 tests pass on
  both, 3 skipped, and the type-check passes. The simulator jobs were dropped again.
- Commits 781dc34 and e7900f2 (the rivals' seated drivers, Dax in his Riptide Spider with his
  own tag), 09:45 to 09:57 UTC on Dec 16: the kit and every app source type-checked against the
  visionOS SDK on both Intel Macs, and the Node job passed; the kit's tests did not compile (a
  new scene test read a rival's `source`, which the kit did not decode yet; it does from the
  next commit). The Apple silicon jobs got no runner in 15 minutes again.
- Commit f199a62 (Moss's and Dax's stop and reversing lamps; with daebaf2), 10:07 to 10:23
  UTC on Dec 16: both hosted Intel Macs compiled it first time and passed the kit's 131 tests
  (3 skipped on macos-15-intel; 7 on macos-26-intel, whose scenery pack was not there), the
  type-check passed and the Node job passed. With the JIT off a tick on the street took 1.4 to
  1.5 ms median, among traffic and people 13.6 to 15.1 ms (21.7 to 23.6 on Marina Blvd), and a
  race with three rivals 8.8 to 10.0 ms (19.8 to 22.9 among traffic and people). The Apple
  silicon jobs got no runner in 15 minutes.
- Commit 0168919 (the F line's streetcars), 10:59 to 11:24 UTC on Dec 16: both hosted Intel
  Macs compiled it first time and passed the kit's 138 tests (4 skipped on each), and the
  type-check passed. With the JIT off a tick as the two cars pass took 7.9 ms median (p99
  13.8 ms) on macos-15-intel and 14.9 ms on macos-26-intel, about twice as slow on every
  number; the street tick stayed at 1.5 ms median there and among traffic and people at
  12.1 ms. The Node job failed its two timings of a tick without a JIT (a median of 2.5 ms
  against 2, and 14.1 ms against 14 with the traffic), at 1.9 to 3.5 times this container's
  numbers for the same code, while other test files ran beside them: those two now run in a
  step of their own, one file at a time. The Apple silicon jobs got no runner in 15 minutes.
- Commit f213a23 (the F line's riders on the platforms), 11:31 to 11:49 UTC on Dec 16: both
  hosted Intel Macs passed the kit's 138 tests (4 skipped on each) with the riders' looks
  (2,603) and the type-check passed; the Node job passed, its two timings without a JIT in
  their own step (a tick median 0.72 ms; 2.71 ms with the traffic, p99 7.73). With the JIT
  off a tick among traffic and people took 15.3 to 19.9 ms median (22.5 to 27.1 on Marina
  Blvd), from 12.1 to 15.1 before the platforms' riders; as the two cars pass, 9.1 to 9.7 ms. On
  this run macos-15-intel was the slower of the two. The Apple silicon jobs got no runner in
  15 minutes.
- Commit a54d350 (the F line's riders inside the cars), 11:51 to 12:15 UTC on Dec 16: both
  hosted Intel Macs compiled it first time and passed the kit's 141 tests (4 skipped on each),
  the three new ones among them (Node's rows of the riders inside at two ticks, the cabin's
  drawing rules and placing, the posed bodies), and the type-check passed. With the JIT off a
  tick among traffic and people took 14.5 to 17.1 ms median (21.8 to 33.9 on Marina Blvd; the
  timing step's own check of a 16.7 ms tick failed on macos-15-intel, which only informs), and
  as the two cars pass 8.7 to 10.6 ms. The Apple silicon jobs got no runner in 15 minutes.
- Commit d0e390e (the people at the crosswalks), 12:21 to 12:50 UTC on Dec 16: both hosted
  Intel Macs passed the kit's 141 tests (4 skipped on each) and the type-check, and the Node
  job passed. In Apple's JavaScriptCore the people's replay did not part from Node's: someone
  was crossing on 5,014 ticks and 9 at most at once, as in Node. With the JIT off a tick among
  traffic and people took 12.1 ms median on macos-15-intel (p99 27.1; 18.1 on Marina Blvd) and
  14.6 ms on macos-26-intel (22.4 on Marina Blvd); a race with three rivals 7.2 and 12.1 ms,
  23.95 ms on macos-26-intel with the people beside it. The Apple silicon jobs were cancelled
  again without a runner.
- Commit b874482 (the side streets' kerbs), 13:01 to 13:25 UTC on Dec 16: both hosted Intel
  Macs compiled it first time and the type-check passed; the kit ran 145 tests (4 skipped on
  each), the four new kerb ones passing, and one older test failed on both: a recover now also
  says which side-street kerbs are round the cab where it is put back (a curbView before the
  recover event), which testResetAndRecover did not allow (fixed in the next commit). The JSC
  replay of the reference drive parted from Node's in the last bit at tick 2030 and finished the
  same. With the JIT off a tick among traffic and people took 14.4 to 16.3 ms median (19.7 to
  25.0 on Marina Blvd), a race with three rivals 8.3 to 9.6 ms. The Apple silicon jobs were
  cancelled again without a runner.
- Commit ed55985 (the aprons, pier floors and decks), 13:25 to 13:49 UTC on Dec 16: the
  macos-26-intel Mac ran the kit's 145 tests (4 skipped) with no failure, the apron's clunks and
  the recover's curbView among them, and the type-check passed; macos-15-intel and the Apple
  silicon jobs were cancelled without a runner. With the JIT off on that slower Mac a tick among
  traffic and people took 20.4 ms median (25.6 on Marina Blvd; the 16.7 ms check informs only).
- Commit 40301f4 (into the bay), 14:06 to 14:30 UTC on Dec 16: the macos-26-intel Mac compiled
  it first time and the type-check passed (visionOS has `MADimFlashingLightsEnabled`); of the
  kit's 149 tests (4 skipped) two failed: the scene's count of contact clips (18 with the splash)
  and the "recover" event's `water` flag, which the kit's event decoder did not read (its coding
  keys lacked it; both fixed in the next commit). The bay drive matched Node's otherwise: in the
  water at call 90, the burst counting no tick, ashore at call 153 at Node's place and heading,
  the flashes on Node's calls; the splash's mirror matched the view's draw. With the JIT off a
  tick among traffic and people took 19.9 ms median (29.1 on Marina Blvd), a race with three
  rivals 14.5 ms. macos-15-intel and the Apple silicon jobs were cancelled without a runner.
- Commit f8675f5 (the grind), 14:41 to 15:06 UTC on Dec 16: the macos-26-intel Mac compiled it
  first time and ran the kit's 152 tests (4 skipped) with no failure, the two fixed in it among
  them; the type-check passed. The seawall grind matched Node's (from call 92, 264 ticks over
  three loops, 37 knocks). With the JIT off on that slower Mac a tick among traffic and people
  took 22.6 ms median (34.4 on Marina Blvd), a race with three rivals 14.1 ms. macos-15-intel
  and the Apple silicon jobs were cancelled without a runner.
- Commit 600645b (the promenade's dogs and pigeons), 19:08 to 19:39 UTC on Dec 16: the
  macos-26-intel Mac compiled it first time and ran the kit's 170 tests (4 skipped) with no
  failure, `AnimalTests` and the animals' JavaScriptCore replay in `PeopleTests` among them; the
  type-check of the kit and the app (`AnimalFigures.swift`) passed. With the JIT off a tick
  among traffic and people at the start took 25.1 ms median (15.7 in the run before), on Marina
  Blvd 33.8 (19.5); but that VM was slower at everything, the animals or not: a race tick with
  three rivals 14.9 ms (8.9), a free drive's tick 3.5 (2.0). In Node without a JIT the same
  stretch takes 9.1 to 9.2 ms with the animals and 8.6 to 9.0 ms without them. The artifact upload at the
  end failed on GitHub's side (ENOTFOUND). macos-15-intel and the Apple silicon jobs were
  cancelled without a runner.
- Commit f0e96f7 (Marina Green's kites), 21:13 to 22:04 UTC on Dec 18: the Node job and the
  scenery passed; macos-15-intel passed everything: 273 kit tests with 0 failures (6 skipped),
  KitesTests among them, the timing without a JIT, the posing cost, the type-check against
  visionOS (the generalised `ParkPropsView` and `ParkPropMesh.Cords` compile) and the icon;
  macos-26-intel was cancelled during its kit tests after an hour with no log kept. The Apple
  silicon jobs were cancelled without a runner.
- Commit dcef3b4 (the groups' props, cb1afc3, with the turned tree normal compared within float
  precision), 20:27 to 21:10 UTC on Dec 18: the Node job (with `capture-park-art.mjs --check`)
  and the scenery passed; both Intel Macs passed every kit test (ParkLifeTests' three props tests
  and NearTreesTests among them) and the timing without a JIT; macos-26-intel passed the posing
  cost and the type-check against visionOS, so `ParkProps.swift` and `ParkPropsView`'s low-level
  mesh compile. The Apple silicon jobs were cancelled without a runner.
- Commit ec3a2b3 (the groups in the parks, which also carried 5c1d17b's street trees near the
  eye, whose own run the push cancelled on the Macs), 19:36 to 20:30 UTC on Dec 18: the Node job
  and the scenery (recaptured for 5c1d17b at 19:28) passed; on macos-26-intel 265 of 266 kit
  tests passed (6 skipped), ParkLifeTests among them; the one failure was NearTreesTests holding
  a turned normal exactly equal to (0, 0, 1) where float gives 0.99999994 (now compared within
  1e-4); the timing without a JIT, the posing cost and the type-check against visionOS passed, so
  `ParkLifeView`'s and `NearTreesView`'s low-level meshes compile. The Apple silicon jobs were
  cancelled without a runner.
- Commit be1ff1e (the worn paint's far levels thresholded as the shader does, with 8f2213a's
  junctions no longer fought by a flat copy), 17:30 to 18:20 UTC on Dec 18: the Node job and the
  scenery passed; macos-15-intel passed everything (kit tests, the timing without a JIT, the
  posing cost, the type-check against visionOS, the icon); macos-26-intel failed at its first
  step, GitHub's checkout of the branch, so ran nothing of ours. The Apple silicon jobs were
  cancelled without a runner.
- Commit 8d7f28e (your cab's finish, and see-through things drawn without depth), 15:35 to
  16:21 UTC on Dec 18: the Node job and the scenery passed; both Intel Macs passed everything:
  256 kit tests with 0 failures (6 skipped: the RealityKit checks of the built materials'
  `writesDepth` are among those Intel skips), the timing without a JIT, the posing cost and the
  type-check of the kit and the app against visionOS (`UnlitMaterial.writesDepth` and the app's
  own looks compile). The Apple silicon jobs were cancelled without a runner.
- Commit ce9e8dd (the fleet's vertex colours, with dbef63e's race cabs' flares, whose own run
  this push cancelled), 14:41 to 15:23 UTC on Dec 18: the Node job and the scenery passed; both
  Intel Macs passed everything: 256 kit tests with 0 failures (6 skipped), the darker paint
  levels' `TrafficTests` and `ParkedTests` checks among them, the timing without a JIT, the
  posing cost and the type-check of the kit and the app against visionOS (`LampFlares.swift`
  compiles). The icon step met the Intel images' known missing visionOS device type. The Apple
  silicon jobs were cancelled without a runner.
- Commit 7116088 (the flare round the traffic's lamps, and Node's 6 GB on the Macs), 13:45 to
  about 14:55 UTC on Dec 18: the Node job and the scenery passed; the scene's export now gets
  through on both Intel Macs, and both passed every kit test (the flare's LampGlow test among
  them); on macOS 26 the timing without a JIT, the posing cost, the type-check of the kit and the
  app against visionOS and the icon passed too. The macOS 15 Mac was cancelled in its timing step
  by the next push (dbef63e, the race cabs' flares). The Apple silicon jobs were cancelled
  without a runner.
- Commit 1f05d09 (the road's saw-cut patches), 12:59 to 13:22 UTC on Dec 18: the Node job and
  the scenery passed. On both Intel Macs the scene's export ran out of Node's heap (2 GB there by
  default; the patches' 812k triangles took it over), so the kit tests were skipped and the
  tests that read the scene's files failed for want of them; the type-check of the kit and the
  app against visionOS passed on both (the patches' streaming compiles). The export steps now
  give Node 6 GB. The Apple silicon jobs were cancelled without a runner.
- Commit b7be1a0 (each race effect alone), 06:21 to 07:53 UTC on Dec 17: the Node job and both
  Intel Macs passed (the new switches type-checked against visionOS); on Apple silicon the kit's
  tests, the app's build and its tests passed. This runner had the newer image (20261215), so
  the image is not the cause. The drive stopped 4 s into the race as before. The tyres' marks
  alone drove the whole race (717 s, 4,798 m). The race's effects alone stopped it, and so did
  the smoke alone and the rubber alone, each within a few seconds of the start, with neither yet
  drawn (each says so in the app's log when it is first drawn, and none did): what stopped it
  was made when the race began, not drawn. The simulator's Metal host (`SimMetalHost`, which
  runs the simulator's GPU work on the Mac's GPU) wrote why: "The Metal Simulator workload from
  simulator process com.apple.backboardd encountered GPU execution error 4: Ignored (for causing
  prior/excessive GPU errors)", "this may indicate a bug in a shader, or use of a shader feature
  not supported by Metal Simulator". Of what the effects make at a race's start, the flames'
  64 colour pictures (2 by 128 texels, a step of the flame's run each) were the app's only sRGB
  pictures made with a straight alpha (Apple: "Don't write to sRGB textures in Simulator"); the
  scene's own colour pictures, which have always drawn there, skip their alpha byte. So the
  flames' colour pictures now skip it too (their opacity is a picture of its own, as before),
  and the flames are made only when they are to be drawn (`-raceFxFlames NO` makes none). Should the
  drive stop again, it is driven with the effects but no flames, and with the flames alone.
- Commit cabb64c (the drive step's crash reports and launches without the effects), 05:04 to
  06:15 UTC on Dec 17: the Node job passed; both Intel Macs ran the kit's 221 tests (4 skipped)
  with no failure and the type-checks passed (visionOS 26.5 on macos-26-intel, 26.2 on
  macos-15-intel). On Apple silicon (macos-15) the kit's 221 tests passed, the app built and its
  tests passed. With the simulator shut down, JavaScriptCore without its JIT on that Apple silicon
  Mac took 4.6 ms a race tick with three rivals (11.0 with seven), 7.6 ms a tick among traffic and
  people (9.3 on Marina Blvd), 9.7 ms a race tick among them and 6.2 ms a shift's tick: half or
  less of the Intel Macs' (that macos-15-intel VM was a slow one: 18.9, 29.2, 43.0 and 26.8 ms).
  The drive: the race began, and 4 s in (race time 0.9 s) the simulator's `backboardd` aborted in
  `RealitySimulation`'s `-[RSXRRenderThreadCheckin finishedFinalPassForFrame:systemSettings:]`,
  run as a frame's Metal command buffer completed: the GPU's work for a frame came back with an
  error, and the app went with it. Launched again with `-raceFx NO -tyreMarks NO` (the two parts
  drawn as a `LowLevelMesh` each, made in a race's first seconds by the launch's wheelspin), the
  race drove on to 476 s and 4,810 m along the course; a lighter city without them drove on as
  well. The one drive that had run on (e5f8fff, the tyre marks already in) had a newer runner
  image (macos-15-arm64 20261215); every drive that stopped ran on 20261207, with the same Xcode
  26.3 and visionOS 26.2 runtime (23N301). So the next run drives with each part alone, and
  should the effects stop it, the smoke alone and the rubber alone (`-raceFxSmoke NO` and the
  like), and prints backboardd's own words about the GPU's error from each launch.
- Commit 7cb07bc (the race effects tests' sums; the drive step's crash reports), 04:09 to 05:00
  UTC on Dec 17: macos-15-intel compiled the kit's tests and ran all 221 (4 skipped) with no
  failure, the 9 `RaceFxTests` among them: under JavaScriptCore the reference race made the game's
  effects as Node did (up to 428 puffs and 120 sparks, 292 marks laid, the flames on 236 ticks);
  its release build posed the near bodies in 0.23 ms. On Apple silicon (macos-15) the kit's 221
  tests passed (RealityKit's builds among them), the app built and its tests passed. The Node job
  was stopped at its 20 min limit on a runner half as fast as usual (279 tests passed, none
  failed; 9e0d915 gives it 40). The drive's new checks found the app gone by the first picture,
  its last line at race time 0.7 s, and the cause outside it: the simulator's `backboardd`, the
  process that draws every app's RealityKit content, crashed as the app went (a
  `backboardd-….ips` report; the app's links to it were cut, `Connection interrupted`, and the
  simulator's home screen started again). The step now also prints that report, the memory of
  the app and backboardd every 3 s from the load, and, when the app stops, drives again without
  the race's effects and the tyres' marks, and then with a lighter city. The JIT-off timings on
  that Mac were taken beside the running simulator and are left out (each 1.5 to 3 times the
  Intel Mac's); the step now shuts the simulator down first.
- Commit 3dd9603 (the race's own effects), 03:42 to 04:09 UTC on Dec 17: the Node job passed. The
  kit's tests did not compile on any Mac: Swift could not type-check one sum of six array literals
  in `RaceFxTests` "in reasonable time" (7cb07bc builds it a part at a time). The kit and every app
  source, `RaceFxView` with its `LowLevelMesh`es among them, type-checked against the visionOS 26.2
  SDK; on Apple silicon (macos-15) the app built for the simulator in under two minutes and its
  tests passed (the simulator's race tick 1.25 ms median with the JIT on). The unattended app was
  gone again between race time 2.7 s and 5.7 s, in both launches.
- Commit 9ff803d (the fare run round a shift), 02:52 to 03:20 UTC on Dec 17: the Node job
  passed. Both Intel Macs compiled it first time and ran the kit's 212 tests (4 skipped) with no
  failure, `FareTests` with the run's cues, words and pays among them; the type-check passed on
  both SDKs (visionOS 26.5 and 26.2). Under JavaScriptCore a shift's tick took 3.78 / 3.80 ms
  median and a race's with three rivals 2.28 / 2.12 ms (the JIT on); the unattended race came
  first of four in 1:54.7. macos-15 (Apple silicon) was handed over for the third time: the kit's
  tests passed, the app built and its tests passed on the simulator. But the unattended app was
  gone 3 to 6 s after Go in both of its launches (its last line `t 5 s, driving, route 71 m,
  17.9 m/s`, race time 2.7 s; the later pictures show the visionOS home screen and `simctl
  terminate` found nothing), with nothing in its own log; the run before it had raced 175 s. The
  step only looked for the first lines, so it passed. 6f56d9f makes it check that the app is still
  running after each picture, print its memory, its crash report and what the simulator logged of
  its end, and fail when it stopped.
- Commits 3ab4291 and e5f8fff (the game's reset prompt; the ghost's columns read by name),
  01:43 to 02:33 UTC on Dec 17: the Node job passed. Both Intel Macs compiled them first time
  and ran the kit's 212 tests (4 skipped) with no failure, `ResetPromptTests` among them; the
  type-check passed on both SDKs (visionOS 26.5 and 26.2). macos-15-intel, with the JIT off: a
  tick among traffic and people at the start 24.2 ms median, a shift's tick 18.0 ms (3-rival race
  16.3 ms, a slow VM); its release build posed the 14 near bodies in 0.29 ms. macos-26-intel: 21.4
  and 20.0 ms (race 14.4 ms), near bodies 0.43 ms. For the second time an Apple silicon Mac was
  handed over (macos-15): the kit's tests passed there, the app built for the simulator, its tests
  passed, and the unattended drive ran the opening race to the finish line in 120 s and began it
  again. Its pictures settle part of the black sky: the sky's image and its light were made in both
  launches (`sky: a dome of 2048 x 1024 pixels, 9000 m round, its light made`), and the third picture
  (well into the second lap) shows the dome whole, blue with its clouds and the right way up, 9 km
  out. But the first picture, 5 s after the load, drew no sky above the city, and neither did the
  `-skyRadius 900` launch's picture 5 s after its load (only the bay, lit by the sky's light). So the
  far limit does not cut the dome off; it comes in some time after the load. The next run takes the
  second picture too and one of the near dome 50 s later, to tell time from size.
- Commit a913511 (the tyres' marks and a controller's rumble), 01:03 to 01:35 UTC on Dec 17:
  the Node job passed. Both Intel Macs compiled it first time; macos-15-intel ran the kit's 208
  tests (4 skipped) with one failure, in a test that still took the ghost's columns to be the frame's
  last ones (`GhostTests`, now asserted by name). Under JavaScriptCore the representative drive
  laid the same 419 readings of marks as Node over 2,700 ticks, up to 1,078 quads drawn, and the
  controller pulsed on the same 19 ticks. In its release build posing the 14 near bodies took
  0.24 ms median a tick; with the JIT off a tick among traffic and people at the start took 17.5
  ms median, a shift's tick 14.3 ms (its 3-rival race tick, to compare VMs by: 10.7 ms, 9.8 in
  the run before). macos-26-intel had the same one failure of 208 and, on a slower VM, 0.32 ms
  for the near bodies in its release build and with the JIT off 21.1 ms among traffic and
  people, a shift's tick 20.5 ms (3-rival race 15.8 ms). The type-check of the kit and the app
  (`TyreMarksView.swift`'s LowLevelMesh, the rumble through Core Haptics) passed on both. The
  Apple silicon jobs were cancelled without a runner.
- Commit a62a896 (the walker handed over to the boarding), 00:17 to 00:41 UTC on Dec 17: the
  Node job passed. macos-15-intel compiled it and ran the kit's 202 tests (4 skipped) with no
  failure: the walker `NearPoser.walker` hands over lay within 7.6e-9 of Node's (turns within
  6e-8 rad, float32), the JavaScriptCore boarding replay within 5e-13 on the same 176 ticks. In
  its release build posing the 14 near bodies took 0.23 ms median a tick and reading a boarding
  pose 0.005 ms; with the JIT off a tick among traffic and people at the start took 16.4 ms
  median, a shift's tick 15.2 ms (its 3-rival race tick, to compare VMs by: 9.8 ms). The
  type-check passed. macos-26-intel passed the kit tests too and then sat over 20
  minutes in the JIT-off timing step; the Apple silicon jobs were cancelled without a runner.
- Commits 2830144 and 10ecba4 (the scene written before the reference check; the fare getting
  in and out), 23:46 UTC on Dec 16 to 00:14 UTC on Dec 17: the Node job passed. Both Intel Macs
  compiled it first time and ran the kit's 200 tests (4 skipped) with one failure, a test's own
  list of numbers one short (`testAPoseReadsAsTheCoreWroteItAndMixesOnItsWayBetweenTwoTicks`,
  now fixed); the `NearBodiesTests` fixes passed. The JavaScriptCore replay of the boarding
  posed the rider on the same 176 ticks as Node, every joint within 5e-13; the rider's skin
  posed by those joints lay within 2.1e-8 m of where three.js draws the game's body; the loop
  read the first boarding at tick 689. In a release build posing the 14 near bodies took 0.38
  ms (macos-26-intel) and 0.42 ms (macos-15-intel) median a tick, against 16.7 and 20.3 ms in
  the debug build the kit tests run, and reading a boarding pose 0.01 ms. With the JIT off on
  macos-26-intel a tick among traffic and people at the start took 14.3 ms median, a shift's
  tick 12.4 ms. The type-check (`CabRider.swift` through the door) passed on both. The Apple
  silicon jobs were cancelled without a runner.
- Commit 273efaf (the nearest people as the game's bodies), 23:02 to 23:26 UTC on Dec 16: both
  Intel Macs compiled it first time and ran the kit's 195 tests (4 skipped); four asserts of
  `NearBodiesTests` failed, all of them the tests' own: the top joint given to RealityKit held to
  1e-9 where float32 nodes above it allow 2.6e-9 (now 1e-7), and a `slerpFlat` expectation with
  the wrong sign (three's goes the shorter way, so -b gives b's half). The JavaScriptCore replay
  of the near bodies' rows and the loop passed; the type-check (`NearPeople.swift`) passed on
  both. Posing the 14 bodies took 21.3 and 25.2 ms a tick in that debug build, many times what a
  release build should take: the Intel job now times it in a release build too. With the JIT
  off a tick among traffic and people at the start took 24.3 ms (macos-26-intel) and 21.2 ms
  (macos-15-intel) median, 18.4 ms on macos-15-intel before the near bodies. The Node job failed
  its reference check, which read the riders' skins before the job had written the scene: the
  scene is now written first. The Apple silicon jobs were cancelled without a runner.
- Commits e4a7c91 and 91d76c0 (the jitless tests' pace; the rider looking about), 22:14 to
  22:40 UTC on Dec 16: macos-15-intel compiled them first time and ran the kit's 189 tests (4
  skipped) with no failure, the three `RiderLookTests` among them; the type-check of the kit and
  the app (`CabRider.swift` with the skinned mesh) passed. With the JIT off a tick among traffic
  and people at the start took 18.4 ms median, a race tick with three rivals 11.9 ms. The Node job
  failed three `rider-look.spec` tests: it only checked the scene (`export-scene.mjs --check`)
  and never wrote its files, which those tests read. It now writes the scene and fails if
  `scene.json` changes. The macos-26-intel VM sat in its checkout step for over half an hour.
- Commit f893cb3 (the public art and the south waterfront's posts), 21:30 to 22:14 UTC on Dec 16:
  both Intel Macs compiled it first time and ran the kit's 186 tests (4 skipped) with no
  failure, `PublicArtTests` (its JavaScriptCore replay too) and `FurnishingsTests` among them;
  the type-check passed on both. With the JIT off a tick among traffic and people at the start
  took 22.9 ms median. The Node job's tests passed but for its two timing tests, on a runner
  about 1.55 times slower at everything: since e4a7c91 they time a fixed loop in the same
  process first and scale their bounds by it (`tests/jitless-pace.mjs`).
- Commit 5cf73a4 (the air taxis), 20:42 to 21:00 UTC on Dec 16: both Intel Macs compiled it
  first time and ran the kit's 182 tests (4 skipped) with no failure, the six `AirTaxiTests`
  among them (the air taxis' JavaScriptCore replay too); the type-check of the kit and the app
  (`AirTaxiFleet.swift`) passed on both. With the JIT off on macos-26-intel a tick among traffic
  and people at the start took 18.7 ms median (25.7 on Marina Blvd), a race tick with three
  rivals 9.4 ms. The Apple silicon jobs were cancelled without a runner.
- Commits 806f3f6 and 5335a5e (Pier 3's landing lot; the bay's boats), 20:00 to 20:38 UTC on Dec
  16: both Intel Macs ran them, macos-15-intel for the first time since ed55985. Each compiled
  them first time and ran the kit's 176 tests (4 skipped) with no failure, `ParkedTests` with the
  lot's 62 cars and `BoatTests` (the boats' JavaScriptCore replay among them); the type-check of
  the kit and the app (`BayBoats.swift`) passed on both. With the JIT off on macos-26-intel a tick
  among traffic and people at the start took 18.0 ms median (27.5 on Marina Blvd), a race tick
  with three rivals 13.1 ms (8.9 on the fastest VM so far); macos-15-intel's VM was slower again
  (31.2 and 17.7 ms, a free drive's tick 4.4 ms). The JIT-off step's asserts only inform: on those
  VMs the people's, the race's and the streetcars' ticks were over a 60 Hz tick. The Apple silicon
  jobs were cancelled without a runner.
- Commits af32740 and 1508a71 (the walkers of the side streets and the market; the fans' results),
  17:21 to 17:41 UTC on Dec 16: the macos-26-intel Mac compiled them first time and ran the kit's
  166 tests (4 skipped) with one failure, the count of those in sight ten seconds into the
  reference drive (138 now, the walkers among them; the test said 107), since fixed. The people
  replayed in JavaScriptCore as before, the fares and the people tests passed, the runner's
  frame-cost test drew its 300 ticks (303), and the type-check passed with no warning. With the
  JIT off a tick among traffic and people at the start took 17.3 ms median (15.2 before the
  walkers, the market hall in sight), on Marina Blvd 22.5 (23.3 before). macos-15-intel and
  the Apple silicon jobs were cancelled without a runner.
- Commit 4146654 (the race's fans), re-run 16:57 to 17:17 UTC on Dec 16: the macos-26-intel Mac
  compiled it first time and ran the kit's 166 tests (4 skipped): every FanTests test passed.
  The fans replayed in JavaScriptCore within 2.2e-10 of Node's rows (12 samples of 60 fans), and
  `FanFigure.pieces` put the 19 reference fans' 437 pieces within 4.4e-16 of the game's own
  `Figures.person`. With the JIT off a race tick with three rivals and the fans took 10.5 ms median
  in the light view (32 fans; p99 18.0) and 12.7 ms in the full view (60 fans; p99 21.3), the
  pieces 0.3 to 0.6 ms of that. The type-check passed, with one warning (`RaceFans` Slot's
  `Entity()` off the main actor), since fixed. One test failed on the VM's timing, not the fans:
  the runner's frame-cost test drew five seconds of the race with the game on its own thread
  and the VM ran only 99 ticks in them (the drawing thread's yields starved it; 268 with the JIT
  off); it now draws until 300 ticks are drawn, at most 30 s. macos-15-intel and the Apple
  silicon jobs were cancelled without a runner.
- Commit fa1c02a (the ghost), 15:22 to 15:50 UTC on Dec 16: the macos-26-intel Mac compiled it
  first time and ran the kit's 158 tests (4 skipped) with no failure; the type-check passed.
  The race against the ghost replayed in JavaScriptCore with the car never apart from Node's
  (7,198 ticks) and the ghost's columns within 3e-17. With the JIT off a tick among traffic and
  people took 14.8 ms median (25.3 on Marina Blvd), a race with three rivals 12.0 ms.
  macos-15-intel and the Apple silicon jobs were cancelled without a runner.
- The older Mac results below are from the course as it was cut at Pier 39.
- Hosted Intel Mac (Xcode 26.6, macOS 26.7), at commit 6707659 (the race with its arrows and
  VoiceOver lines; before the game's own thread): the Swift kit's 46 tests pass, 3 skipped
  (RealityKit crashes in the Intel VM). The 10,164-tick reference drive replays in Apple's
  JavaScriptCore identical to Node's V8: worst position difference 0.6 nm, the same topple, hit
  and recoveries on the same ticks, the same finish. The reference race replays identical too:
  no tick differs in 3,165, and the unattended race finishes 1st of 4 in 0:48.4 as in Node.
- What a tick costs there, median (two runs): on the street 0.3 to 0.5 ms with the JIT and 1.4
  to 1.8 ms without; in a race with 1, 3 and 7 rivals 1.1 to 1.3, 1.8 to 1.9 and 3.6 to 4.0 ms
  with the JIT, and 4.4 to 4.6, 11.4 to 12.4 and 24 to 28 ms without. The slowest tick in a
  hundred ran from 20 ms to over 100 ms without the JIT (a shared VM). The headset's chip is
  faster than that Mac, but its JavaScriptCore has no JIT: by these numbers three rivals should
  fit a 16.7 ms tick there and seven may not (an estimate: only the headset can say), and
  either way a tick is too much to run inside a 90 Hz frame. That is why the game has its own
  thread.
- The game's own thread, at commit 63f9d54 on the same Mac, three rivals. With the JIT off a
  drawn frame's call took 14.6 ms median, 94 ms at p95 and 189 ms at worst with the game inside
  the frame, and 0.2 ms median, 0.5 ms at p95 and 1.1 ms at worst with the game on its own
  thread (a tick there took 8.4 ms median, 83 ms at worst). With the JIT: 2.8 ms median and
  11.3 ms at p95 inside the frame, 0.2 ms and 0.3 ms on its own thread. The thread's Swift
  compiled first time and 47 of the kit's 52 tests passed with 3 skipped; the 2 that failed
  were real-time rate checks. On that shared VM the test's frames and the game's thread woke
  tens of milliseconds late (about 35 frames a second drawn where 90 were asked for), so the
  game counted fewer ticks than the checks wanted and 25 of 175 frames had no newer tick to
  draw toward. Since then the margin follows how late ticks come, not only what they cost, the
  tests pace their frames as a display does, and they print the waits, drops and lateness the
  host caused and keep the rate checks for a host that keeps time. At commit d1f97f0 50 of the
  52 pass: that VM ran the game's thread at about 31 ticks a second, and one more test counted
  ticks in a fixed time; it now waits for its counts (065254d, not yet run on the Mac).
- The kit and every app source type-check against the visionOS 26.5 SDK.
- GitHub's hosted Apple silicon Macs were not acquired for this repository on Dec 15 (each
  attempt dropped after 15 minutes in the queue, the same for the Safari smoke test); the
  first came on Dec 16 at 05:57 UTC, and at 07:02 UTC the app tests and the unattended drive
  ran on the simulator for the first time (above). Re-run the workflow's failed jobs when one
  is dropped.

## Needs Apple hardware (for whoever has the headset)

### Putting it on TestFlight

Once, the account holder creates the app in App Store Connect (Apps, New App: platform
visionOS, bundle ID `fun.fogcity.vision`, registered under Identifiers first if it is not
listed); Apple's API cannot create an app record.

**From GitHub, without a Mac.** The account holder also makes a Team Key with Admin access (Users
and Access, Integrations, App Store Connect API) and adds four repository secrets (Settings,
Secrets and variables, Actions): `FOG_CITY_ASC_KEY_ID` (the key's 10-character ID),
`FOG_CITY_ASC_ISSUER_ID` (the issuer ID above the keys), `FOG_CITY_ASC_KEY_P8` (the whole text of
the downloaded `AuthKey_….p8`) and `FOG_CITY_TEAM` (the 10-character team ID). Then Actions,
"visionOS drive", Run workflow on this branch with "Send a build to TestFlight" ticked: the
workflow captures the street scenery on Linux, and its `testflight` job, on a hosted Apple-silicon
Mac with Xcode 26 (App Store Connect takes only builds made with the visionOS 26 SDK since April
28, 2026), exports the scene, archives the app with the run's number as its build number, signs it
with the team's cloud-managed distribution certificate (Xcode's cloud signing, which is why the key
needs Admin) and uploads it for internal testing only. A push never runs that job, and nothing is
submitted to the App Store. Should Apple refuse the export of the unsigned archive, the job
archives once more with automatic signing through the same key, which may add a development
certificate to the team. GitHub hands this repo an Apple-silicon Mac only now and then (from Dec
15 to 31 most such jobs were dropped after 15 to 25 minutes in the queue, "capacity
constraints"), so the upload is tried up to four times in turn on `macos-26` and `macos-15`: an
attempt runs only when the one before never reached a Mac with Xcode 26. When all four are
dropped, run the workflow again (US night hours have served best).

**From a Mac.** For each build, on a Mac with Xcode signed in to the team:

1. From the repo root, `pnpm install`; then `cd visionos/FogCityVision && xcodegen generate`.
2. Open `FogCityVision.xcodeproj`, choose the team under the FogCityVision target's Signing &
   Capabilities (signing is automatic), and raise the build number (`CURRENT_PROJECT_VERSION` in
   `project.yml`, or let the upload's "Manage version and build number" do it).
3. Choose Any visionOS Device as the destination and Product, Archive. The pre-build steps export
   the scene and capture the street scenery from the game first (about 20 minutes the first time).
4. In the Organizer, Distribute App, TestFlight Internal Only (or TestFlight & App Store), Upload.
   Once App Store Connect has processed it, the account's own testers install it from the
   TestFlight app on the headset, without a review.

The app declares no non-exempt encryption (`ITSAppUsesNonExemptEncryption`: it only hashes
textures), so the upload asks no export question. Its icon is the Fog City icon the owner
approved on Dec 30 for every app (the Golden Gate's tower and cables before a striped setting sun,
in the fog), as visionOS's three layers of 1024 px, committed in
`FogCityVision/Assets.xcassets/AppIcon.solidimagestack`: the sky and sun behind (opaque), the
bridge in the middle, the fog in front, so the fog stands a little before the tower as the head
moves. The build compiles them as they are (until then the icon was drawn from the game's logo at
build time). The hosted Intel Macs check the layers but cannot compile them for visionOS (their
Xcode has no visionOS device type for `actool`), so the first archive is the first full check. An Xbox or PlayStation controller pairs in the headset's
Settings, Bluetooth; the app reads it as an extended gamepad. Uploading from GitHub Actions
instead needs an App Store Connect API key with the Admin role (Apple's cloud signing asks for
it), its key ID and issuer ID, and the team ID as repository secrets.

The cloud cannot measure or judge these:

1. **Frame timing on device**: 90 Hz with both eyes, the city and landmarks in view; watch the
   five-second `FogCityVision: t …` lines in the Xcode console (median, p95 and worst dt), and
   RealityKit Trace in Instruments. Without Xcode (a TestFlight build), the control panel's last
   line says the same every five seconds: frames a second, the time 95% of frames come within,
   and the game's median tick. Simulator frame times say nothing about the headset. The
   whole course is a lot to draw: the city's blocks within 2.5 km are about 0.8 M triangles all
   the way (0.88 M at most), and the street scenery within 450 m is under 0.9 M as far as Pier 39,
   about 1.0 M through the wharf and 1.46 M at its most, by the grocery on Marina Boulevard, whose car park the game fills
   with whole car models (569 draw parts at most). If the frame time does not hold, try
   `-cityDrawM 1500` and `-sceneryDrawM 300` and say which distances do. The app's resources are
   about 510 MB (the scene 160 MB, the scenery pack 350 MB): note the load time to the first
   frame too.
2. **JavaScriptCore without JIT on device**: the same log lines say what a tick cost on the
   game's thread (median, p95, worst), how many frames were held for want of a newer tick, how
   far behind the newest tick the display draws, how late ticks came, and how often the game
   waited for frames or dropped time. A tick must stay under 16.7 ms for the game to keep
   time; held frames, waits and drops should be rare. Compare with `-simThread NO` (the game inside
   the frame), and say whether the drawing margin (up to 33 ms) can be felt in the steering.
   If the dearest places (Marina Blvd's walk, the race with the people) cannot keep time, the
   way out is not a lighter game: an app's own JavaScriptCore has no JIT, but a `WKWebView`'s
   JavaScript runs in WebKit's own process, which has one, and the game's thread already takes
   its ticks a margin behind, so it could take them from there (not built: it needs the headset
   to tell whether a web view out of sight keeps its pace). Since Dec 31 the Mac kit times it
   (`WebEngineTimingTests`): the same tick among traffic and the crowd, driven through a worker of a
   hidden 16-point web view (no document, window, location, navigator or fetch there, as in the app's
   own context; since Jan 1: in the page itself the game's modules took a browser's paths and threw)
   beside the test's own JavaScriptCore, each frame checked equal, both costs
   printed ("JSC tick among traffic and people in a hidden web view"), with and without the
   test process's JIT. In Node, profiled without a JIT on
   Dec 23: a race tick with three rivals and the people (16.7 ms median) goes a third on the
   rivals' race drivers (Dax's line choice most), a quarter on the people and a fifth on the
   cars' own bodies; a tick on Marina Blvd's walk half on the people, a tenth on the cab's tyres
   asking whether they are on Marina Green's lawn (the game's polygon test). All of it is the
   game's own code.
3. **Stereo look**: scale of the cab and city, sky and image-based light (the simulator showed
   a black sky on Dec 16, and on Dec 17 only for a while after the load: say whether the headset draws the sky dome, 9 km out, from the start), shadows, window
   textures at distance, aliasing on facades, the water; the captured street scenery (far-level
   street trees from the seat, palm fronds' alpha edges, chunks appearing at 450 m), and its
   draw count against the frame time (the scenery's tiers and `drawM` are set in
   `tools/capture-scenery.mjs`). The side streets' kerbs appear and go 64 m chunk by chunk as
   the game's stream has them (32 up at most along the course, all 373 built at load: 89k triangles
   in all): say whether one is seen arriving, and whether one comes up as a hitch. Driven onto
   the Ferry Building's apron, the north piers' aprons (up to 36 cm over the street's ground),
   the decks by the Ferry Building or Pier 39's entrance platforms, the wheels follow the game's
   heights: say whether the drawn surface meets them there or the tyres float or sink. The light
   beside the sun is the game's (`VisionLight.jpg`, Dec 23) at the level the sky's picture lit at
   before: say whether walls in shade and the street read as dark against the sunlit faces as in the
   game (a grey Bay St block should read grey, not blue); the sun's lux against the image-based
   light's exponent (`SceneAssembly.sun`, `intensityExponent` 0.4) is the knob, unmeasured.
4. **Head-tracked look-around**: turning to look behind the cab, the horizon staying level over
   kerbs and in a crash, recenter from a different seated position.
5. **Comfort**: assisted driving at 40 mph, the vignette levels, Reduce Motion on and off,
   crash fade.
6. **Input**: a paired game controller (PS5/Xbox), look and pinch on the dashboard panels,
   the Digital Crown exit, pause from the controller's Menu button. The horn (a controller's
   A, a keyboard's H, the panel's Horn, held): heard from the cab's nose at the game's level
   against the hum, and the few people standing near the cab turning to look.
7. **Audio**: the motor and road loops' level against Bay FM and under the host's lines, their
   pitch rising with speed, no click as a loop starts again after a stop or stops at a pause, a
   race NOS's pressure under the music, the NOS's bang, jet and purge (their level against the
   car and the music, the jet's loop joining without a seam, the music's dip under a bang),
   spatial placement, the host's lines through
   the game's radio tone (they should sound like a car radio, the music unfiltered) and the
   music dipping under them and back; turning the host's voice off mid-line should fade it;
   turning the music off and on again after a while should join the song further on, with no
   blip of where it stopped. The kerb
   and crash recordings have never been heard from the app: their level against the hum
   (`-contactGainDb`; the web game lifts its impacts 2.2 times into a limiter, the app plays
   them as its plans set them), that RealityKit plays them from the wheel or bumper that
   struck, and that the web game's 3 kHz muffling inside the cab, which they are now heard
   through, still sounds right from the headset's seat. The sign's knock (muffled the same
   way) against a kerb strike. The rear door's unlatch and shut (rendered from the game's street
   audio, heard from the door) and the horn. The walkers' footsteps (rendered the same way,
   heard from each walker's feet): their level against the hum, and that four at a time going
   by on the pavement sound like people walking past rather than a clatter.
8. **Traffic**: what a tick costs with the game's traffic stepped round the cab (on the hosted
   Intel Macs without a JIT it goes from about 1.5 to 4 or 5 ms, and a race tick with three
   rivals from about 9 to 11 ms; `-traffic NO` is the comparison); a hitch when a car first
   comes into sight, first comes within 90 m or first comes within 25 m (its model is made
   then); what the close-up models of the moving and parked cars within 25 m cost against the frame
   (`-nearCars NO` is the comparison) and how they look beside the cab at a red light: paint,
   wheels, size, and no jump as a car changes model at 25 m; whether cars seen moving between ticks look
   smooth; the stop lamps: whether a lit lens reads as a brake light in the afternoon sun (it
   glows evenly at the game's 2.2; its flare is item 56), on the car ahead as it slows and
   on the queue at a red light, whether the steps of its rise and fall show, and any hitch
   as lamps change (each change assigns a material to one small part); the same for Moss's
   and Dax's stop lamps in the race (Dax's LED banks follow his brake tick by tick, so they
   flicker as he feathers it, as in the game, and so do their flares); the dashboard's "Green
   in N s" where the eye finds it.
9. **Kerb cars drawn whole**: from Bay St on, the nearest kerb cars are whole car models
   (12 at once, 18 on Marina Boulevard; about 78,000 and 117,000 triangles in 125 and 190
   draw parts, in place of boxes). Every 10 m some are swapped, and each swap builds a scenery
   mesh again on the main thread (8,700 triangles at most) and makes or drops a model: say
   whether that shows as a hitch, whether a box turning into a car (27 m ahead at the
   nearest, usually at the 45 m edge) catches the eye, and what the models cost in frame
   time. `-kerbWhole NO` is the comparison.
10. **People on the pavements**: never seen. First what a tick costs with them (the 5 s log
   line gives the tick's median and worst): in the sightseeing drive at the Ferry Building,
   on Marina Blvd's walk among its runners (the dearest place: 21 to 25 ms a tick on the
   hosted Macs without a JIT, more than a 16.7 ms tick), and in the race with
   `-racePeople YES` (22 to 27 ms there); `-people NO` is the comparison. If the headset
   cannot keep its ticks among them, say where. Then how they look: a figure is a whole
   stored frame at a time, so a walk steps 20 times a second and someone standing 6 or 8,
   with no blend between; say whether that reads as stiff near the cab, whether the full
   figure turning into the light one at 70 m shows, whether colours are clean (each is a
   block of a small picture read unblended), whether feet meet the pavement and the
   grounding shadows sit under them, whether people face the way they walk, and whether a
   runner's legs keep pace with the ground. A frame's mesh is made the first time anyone
   shows it (up to 6,000 vertices of new meshes a drawn frame, on the main thread, and one for
   everyone in sight in a drive's first frame; about 990 meshes and 57 MB if every frame of
   every shape were ever shown): watch for hitches in the first seconds and as new shapes
   come into sight, and the app's memory. If making them shows, they could be made ahead
   while the drive loads, or off the main thread (`MeshResource(from:)` is async). Up to 226
   people are drawn at once, each a draw of their own, 56 of them with a grounding shadow.
   At the crosswalks of Beach St, Bay St and Marina Blvd: that people wait at the kerb on the
   red, cross on the walk in front of the stopped cab and the traffic, walk on the road's
   surface and not under it, and step up onto the far kerb.
11. **The race**: the tick's cost during the race with three rivals and with all seven (every
   rival runs the game's full race driver each tick: on the hosted Intel Mac without a JIT a
   tick is about 12 ms with three rivals and 24 to 28 ms with seven, against a 16.7 ms tick, so
   seven may not keep time on the headset even on the game's own thread); the count and banner over the bonnet (2 m ahead, readable,
   not in the way); the rival cars' paint, glass and seated drivers up close on the grid, and whether
   their change of model at 32 m and 120 m shows (each tiered rival carries three models, the
   close-up ones 27,000 to 30,000 triangles, and Dax's Riptide Spider the game's whole 106,000
   at every distance, as the game draws it); the name tags over the rivals readable from 9 to
   70 m and not in the way; the bottles'
   glow and size, and their far cue (the beams readable over the road ahead from 27 m and gone
   as the cab comes within 12 m, their see-through blue and gold against the fog and against a
   clear sky, the rings pulsing on the road, the fly-up of a bottle taken and its pop back;
   `-cellGlow NO` to compare); the chimes' level against the hum; Drift and NOS by look and pinch while
   steering, and on a controller; whether assisted Easy, Quick and Flat out feel right; the
   3, 2, 1 after Resume, and that pressing the Digital Crown or taking the headset off
   mid-race pauses it (the app reads SwiftUI's scene phase for that, which only the headset
   can confirm); the NOS hint's line on the dashboard on the way to the first bottles; the
   arrows (the gates readable from the seat at 200 m and not in the way overhead, their clear
   parts truly clear, the bend's chevrons pointing left and shrinking away as the cab passes
   under them, the turn line's arrow on the dashboard); with VoiceOver on, that the race's
   announcements are heard over the hum and do not talk over each other.
12. **Simulator by hand**: the interactive launcher, settings and panels in Xcode's simulator
   (the cloud run only drives unattended). The Credits sheet has never been seen: its length
   and type size in the window, that it scrolls, and that a link opens its page in Safari.
13. **Knocking a tree, a signal pole or a sign over** has never been seen. Along the road the
    game's own prop should go over from where it stood, turning about its foot, with no second
    copy left standing and no plainer stand-in beside it; nothing else nearby should flicker in
    the frame of the knock; it should lie on the pavement, not through it; a new drive should
    stand it up again. The app builds one mesh again inside the frame of the knock (up to
    102,000 triangles since the game's hooded signals): watch the frame time there. If it shows, the chunks' meshes could be
    made as `LowLevelMesh` and a knocked prop's indices blanked in place, with no rebuild.
    Further than about 75 m from the road the stand-ins still stand and fall as before.
14. **Lamp posts, bins and benches** have never been seen struck. A lamp post should hold a
    creeping cab and go over under a faster one, about its foot, with its lantern; a bin or a
    bench should leave its place the moment the bumper reaches it, tumble and lie on its side
    on the pavement, with no copy left standing. The game moves a knocked thing sixty times a
    second and the app places it as each tick says, so against the 90 Hz display its slide may
    look stepped: say if it does (the app could draw it between two ticks, as it does the
    cars). A knock builds one mesh again as for a prop, now up to 102,000 triangles where a
    chunk holds many bins (a bin's far model is 1,700 triangles): watch the frame time there.
    The three cones by the kerb just past the start (on the right, 40 m on) have never been
    seen at all: that each stands on the road, slides and tips over when struck and lies where
    it stops, and whether its one pose a tick looks steppy as it skids.
15. **Taxi shifts** have never been seen or played. Pick Taxi shift in the launcher (or
    `-autostart YES -autodrive YES -autoshift YES` for shifts with the assisted driver, again
    and again). First the cost: a booking is one long tick a ride (18 to 29 ms without a JIT
    in Node; the five-second log line's worst tick shows it on the headset), on top of the
    people's tick; say whether the drive hitches when a ride is booked. Then the ride: the
    rider is one of the people at the kerb, walks to the cab's rear right door when it
    stands at the stop, the door swings open and shut, and they are then seated behind the
    empty front passenger seat, in the game's own body for them (the game walks that body in
    through the door; here the walker goes as the door opens and the seated body comes when
    it has shut), and step out through it at the drop; say whether the seated rider sits right in the
    seat when you look over your shoulder (scale, nothing through the seat, door or
    backrest), whether the door swings about its hinge without a gap and is heard from the
    door as it unlatches and shuts (and not too loud or soft beside the kerb strikes), whether loading their body (1 to 1.6 MB, when the ride
    is booked) hitches the drive, whether the rider can be picked out among the others, and whether stopping beside them by hand is easy with look and pinch
    and with a controller. The dashboard has the game's words (the way to the stop and the
    turn before it, the rider's line, the trip meter, the shift's total) and the fare button
    under the panel's driving buttons: say whether they read at a glance while driving and
    whether VoiceOver's lines come at the right moments. The stop's mark and chevrons are
    drawn from the game's own shapes but have never been seen: say whether the column of
    light reads from blocks away and how its glow looks blended rather than added (the
    game's), whether the band and disc sit on the road without flicker, and whether the
    chevrons point the way at a glance. On empty pavements (`-people NO`) a pickup shows the
    game's stand-in rider. One tick in 2,800 of a shift took 0.3 to 1.6 s on the hosted Intel
    Macs, with and without the JIT, always the same tick (2,459 or 2,460), where Node's worst
    is 29 ms: nothing of the game's happens there. The cause was the kit's: every JSValue
    JavaScriptCore hands back is autoreleased and keeps what it wraps from the collector until
    released, and nothing drained a pool between ticks (the timing test's loop, and the game's
    own thread in the app, which runs no run loop), so a drive held every tick's arrays and
    texts to its end and the collector marked them all again each time it ran; the app's
    memory grew with it. Each bridge call now drains its own pool (`DriveCore.invoke`, held by
    `DriveCoreTests.testABridgeCallLetsGoOfWhatItReturns`), and number arrays are read through
    JavaScriptCore's C interface rather than a wrapper object a number. Watch the five-second
    log line's worst tick for a hitch, and the app's memory over a long drive in Instruments.
16. **The F line's streetcars** have never been seen. First the cost: as the two cars pass each
    other mid-block (about 17 to 21 s into a drive from the Ferry Building, and about every 40 s
    after), each tick runs the game's look ahead for both cars, 4 to 6.5 ms in Node without a
    JIT for about 3.5 s; say whether the five-second log line's worst tick rises then and the
    drive hitches. Then the look: whether the car's cream and green read as the game's, the
    glass is clear and tinted from inside the cab and through the car to the far side, the
    eight door leaves fold open at a terminal about their own jambs without gaps, the
    destination signs read at both ends and swap when a car turns about, the cabin's seats
    come in at 70 m without a pop that draws the eye, and a car's shadow sits under its
    trucks. Then driving into one: from the side at a terminal (the car should hardly move,
    the cab takes the knock and the crash recording plays) and onto the median's island (the
    tyres climb its 0.24 m ramp as the game's do). And the riders on the platforms: that
    they stand on the strip and the island and not in the air or under them, walk to a door
    as it opens and vanish into the car at its step, and that one appearing or vanishing at
    a platform's end does not catch the eye. And those inside: seated on the seats and not
    in them, the standing ones' soles on the floor, the queue at a terminal facing the door,
    the riders coming in with the seats at 70 m, and the frame time as the cab passes a full
    car (up to 11 bodies, about 90,000 triangles more).
17. **Into the bay** has never been seen or heard. Drive off the promenade into the water (a
    place that reaches it: route metre 700, steering hard right off the line at 10 m/s). The
    splash should stand where the cab's nose met the water, its ring spreading flat on the
    surface and the orange cloud cooling to smoke, see-through and not cut by the cockpit; the
    cab gone around the seat for about a second while nothing moves; then the fade, the view
    ashore 12 m inland facing the city, and the cab flashing three times. Say whether the
    cockpit vanishing about the wearer is uncomfortable (the game does it in its own views),
    whether the flashes stop with Dim Flashing Lights on, and whether the splash's sound
    (heard from the water's edge, 1.9 s) is too loud beside the kerb and crash recordings.
18. **The grind along a wall** has never been heard. Steer into the seawall on the right at
    route metre 400 (or along a kerb car) and hold it there: the grind should come from the
    side of the cab that touches, rise in pitch as the cab goes faster, sound duller for
    concrete than for a car's panel or a streetcar's steel, change loops without a click or a
    jump in level, carry no audible repeat every 1.25 s, and fade within a third of a second
    when the cab comes off the wall. Say whether it is too loud beside the crash recordings.
19. **The ghost** has never been seen. Race once, then again: from the count a pale blue
    see-through sedan should stand on your own grid slot (where your last best run started),
    leave at Go along your old line without a jerk at the display's rate, its tag "Your best ·
    m:ss.hh" over it from 14 m away, and the pill under the race's status should read "Ghost
    −1.2 s" in green when you lead it and "+" in red when you trail. Say whether the
    see-through car reads well against the bay and the road in both eyes (RealityKit sorts
    see-through things per entity, three.js per mesh), whether its tag is crisp, and turn
    "Race the ghost of my best run" off to check no ghost comes in the next race.
20. **The fans** have never been seen. In the opening race the kerbs by the grid should hold a
    crowd: about 32 fans in the light view, each about 24 small models, waving, clapping and
    holding up cards ("GO GO GO" and the like) that read the right way round from the road, and
    keep cheering past the line. Say what a drawn frame costs with them (the 5 s log line counts
    "fans drawn holding cards"; compare `-fans NO`) and whether `-fansFull YES` (the 60 nearest
    within 132 m) still holds 90 Hz; whether their arms step visibly (each fan is posed every
    other tick, 30 times a second); whether they float or sink (they stand where the game's plan
    put them, not on the game's floor under each); and whether the cards' type reads well.
21. **The walkers of the side streets and the market** have never been seen. At the start the
    Ferry Building's market hall (behind the grid, through its doors) should have its shoppers
    and vendors, and on the cross streets off the course people walk the
    pavements up and down. Say whether they stand on the
    pavement (not in the kerb or the road), whether they turn back short of café tables and bike
    docks rather than walk through them, and whether any appears or vanishes in plain sight (a
    walker of a square the record does not keep is never drawn; none has been seen within 92 m).
22. **The dogs and pigeons** have never been seen. At the start the Ferry Building's plaza
    should have its pigeons pecking (heads dipping) and stepping off when someone walks into
    them; on the Embarcadero's promenade a dog walks at its walker's right hand, its legs in
    step with the ground (a trot at 16 poses round; say whether it looks steppy) and standing
    when its walker stops. Say whether the leash reaches the walker's hand, whether dogs and
    pigeons stand on the ground (not in it or above it), whether the brown and dark coats read,
    and what a frame costs with them (`-animals NO` to compare; the 5 s log counts them).
23. **The bay's boats** have never been seen. From the start the catamaran lies at the float
    156 m off, on the bay side of the Ferry Building, and ferries, ships and sloops cross the
    bay beyond it. Say whether they float on the water (not in it or above it), whether a sloop's
    sails stand on its lee side and swap as it tacks, whether a far sloop or launch looks too
    big (the game grows them up to 1.8 times past 1.4 km so they read from the air; here the
    cab's eye is the camera), and what a frame costs with them (`-boats NO` to compare).
24. **The air taxis** have never been seen. In the first seconds from the start one should cross
    just left of the Ferry Building's clock tower, about 420 m off, banking, its six propeller
    discs turning; later ones pass far over the city and the bay. Say whether the discs read as
    a soft blur (not a hard square), whether the near and far bodies swap without a jump at
    440 m and the lamps show, and what a frame costs with them (`-airTaxis NO` to compare).
25. **The public art** has never been seen. From the start the Promenade Ribbon should run up
    the promenade on the right, a white band with a dark glass line down its middle, lying on the
    paving without flicker or gaps; Coralee sits by Pier ½ facing the street, Got Framed stands at
    the foot of Pier 7, Pulse Portal at Pier 27. Say whether the ribbon fights the ground (it is
    2 cm above it; the game draws it with a depth offset), whether the near and far models swap
    without a jump at 110 m, and what a frame costs with them (`-publicArt NO` to compare).
    Each piece should be drawn once: the street scenery no longer holds the art.
26. **The market's stalls** by the start have never been driven into on the headset. Turn left
    off the grid onto the plaza south of the clock tower and drive at a stall: it should come
    apart as in the web game, the canopy, table, trays and crates each flying and sliding on its
    own and lying where it stops, with no gap or doubled piece left in the market, and stand
    again at a new drive.
27. **The rider looking about** has never been seen, and RealityKit's skinned mesh has never
    been made on a device (the hosted Macs only compile it). On a taxi shift, once a rider is
    aboard, look back over the right shoulder: the rider should sit as before and turn their
    head slowly, up to about 35 degrees one way and 15 the other, the neck bending smoothly with no tear. If the log says
    `could not skin the rider's body`, the posed body is drawn instead; `-riderLooks NO` to compare.
28. **The nearest people as the game's bodies** have never been drawn on a device: fourteen
    skinned meshes moved through `jointTransforms` every frame (about 80 joints each). On the
    sightseeing drive, look at the people walking past within a few metres: they should be the
    game's crowd bodies, not the plain figure, walking with their feet on the pavement (no
    sliding, no sinking), slowing into an idle or a chat, and turning their heads to the cab as
    it passes and to the horn. Someone 64 m off should change from figure to body without a jump
    in where they stand. Say what a frame costs with them and without (`-nearPeople NO`), and
    whether the log says `could not make the near body` or `has no joint`.
29. **The fare getting into and out of the cab** has never been seen on a device: a whole
    skinned body moved through `jointTransforms` (80 joints) each frame while a rider gets in
    or out. On a taxi shift, at a pickup look out of the right-hand side: the rider should walk
    to the rear door, pull it open with their hand on the handle, duck in and sit, with no jump
    from the walker to the body (blended out of the walker's last pose, as the game does) or
    from the body to the seat. Stepping off at the drop the game blends the walker out of the
    boarding's last pose over 0.35 s; here it cuts, about a centimetre on the reference shift. At the drop the rider steps out through the door, swinging it open and pulling it shut. Say whether the feet
    stay on the pavement and the head clears the roof, and what a frame costs while it happens;
    `-boarding NO` to compare.
30. **The tyres' marks and a controller's pulses** have never been seen or felt: the marks are
    the app's first `LowLevelMesh` (the hosted Macs only compile it). Pick Controller driving
    and, at speed on the Embarcadero, pull RB (the hand brake) with the stick over: dark rubber
    stripes should be left on the road behind each sliding wheel, soft at their edges, lying on
    the paving without flicker (the game lays them 0.216 m over its road ground and draws them
    with a depth offset; here they have only the height), and
    fading away about 30 s later. Clip a kerb or a post: the controller should give one short
    thump, heavier on the left. Say whether the stripes flicker against the road, whether a
    pulse feels right on the controller you have, and what a frame costs while many marks are
    down; `-tyreMarks NO` and `-rumble NO` to compare.
31. **The reset prompt** has never been seen on the headset. Start a race and leave the car on the
    grid after Go: after two seconds the dashboard should show "Press D-pad ↑ to rejoin the race"
    (with a controller) over "Stuck · auto reset in 1.5 s" counting down, the tip line under it,
    and the car should be put back rolling when it reaches 0. Driving by look and pinch the card
    should be a yellow Reset button that puts the car back when pinched. Say whether the card
    reads well on the dashboard and whether D-pad up resets.
32. **The fare run round a shift** has never been seen on the headset. Start a taxi shift: with
    the first fare the dashboard's trip meter should give way to the run's dark panel ("Fare 1 of
    5 · shift 5:00", "Pick-up", "×1"); when the rider is aboard their mood and line should show
    in it and as a caption over the bonnet, and at the drop a gold "+$…" tip should pop over the
    bonnet, then a tilted "★★★★★" rating with the parting line, then "Next fare". After five fares
    or five minutes the cab should stop and the pause card show "Shift total $…" with "New best!".
    Say whether the pieces over the bonnet sit well two metres out and read in both eyes, and
    whether VoiceOver says each line once.
33. **The race's own effects** have never been seen on the headset. In a race, hold the hand
    brake through a bend on the gas: grey billows should roll off the rear tyres behind the cab
    and dark rubber stay on the road (still there a lap on, faded); drive into a wall: a spray of
    yellow-white sparks off that side; press NOS: blue flames at the rear bumper (behind you: turn
    round to see them) and, when Dax fires his, pink ones at his. Say whether the smoke looks soft
    or shows its steps of alpha, whether it covers the view too much from the cockpit, how the
    flames read as see-through colour rather than added light, and what a drift with a full field
    costs in frame time.
34. **The road's asphalt and the ground's paving** have never been seen on a device: the game's
    scans are now the road's and the pale ground's picture, bumps, roughness and shade
    (`capture-surface-scans.mjs`). Look down at the road beside the cab in sun: it should read as
    coarse grey asphalt with lighter stones, not a flat grey or a shimmer, and the same from the
    driver's seat to about 50 m ahead; across the kerb, the promenade should read as concrete
    slabs with fine joints, and say whether its 6 by 8 m repeat shows on a wide plaza. The bumps assume
    RealityKit reads a normal picture's green along the uvs' v (the bitangent the normal and the
    tangent make); if the stones look lit from the side away from the sun, the green is the other
    way up: say so (the fix is one sign in `scanPictures` and `pavingPictures`). Compare
    `-cityDrawM` costs before and after if the frame time moved (three 1K pictures for the road,
    four 768 by 1024 for the ground, and tangents on both). The sidewalks too: from the seat and
    standing by the kerb, they should read as pale warm concrete slabs with saw-cut joints every
    1.83 m and one along the walk half a metre in, and on Marina Blvd as wide panels scored into
    flags; say whether the 36.6 m repeat shows (the same crack again) and whether the joints
    shimmer far off. Their pictures are large (4880 by 334 and 3650 by 640, a colour and a normal
    each, about 30 MB with mips): the side streets' file should add only Market St's two brick
    pictures to the app's count (`FCMeshBuilder.stats.textures`), its deck pictures being the
    city's. Market St's walk, behind the start on the left, should read as herringbone brick with a
    strip of concrete along the kerb.
35. **The road wear** (`FCMesh` `opacityTex`, the app's first see-through picture on a city
    material) has never been seen on a device. From the start, the lanes ahead should show soft
    dark oil lines down their middles, faint and broken, not black bars; patches as ragged darker
    or paler asphalt; manholes as round studded lids with a bright rim. If the oil lines come out
    solid, RealityKit read the opacity picture from a channel other than red (the builder puts the
    value in all four; say which look is wrong), and if they vanish, the opacity is not read at all.
    Say whether the 8 cm texels of the oil lines look soft or blurred from the seat, and whether
    the wear flickers against the road beneath it at a distance (it lies 0.5 mm over it; the game
    pulls it forward with a polygon offset, which RealityKit has none of).
36. **The buildings' facades** (`capture-facades.mjs`, the app's first pictures that glow on a city
    material) have never been seen on a device. From the start, the Embarcadero Center towers to
    the left should read as the game's: pale grey-blue glass curtain walls with thin dark frames
    and grey spandrels, not near-black slabs; the homes and offices behind as stucco, lap siding,
    stone and terracotta fronts with framed windows, sills, arched heads on some, and rooms behind
    the glass. The glass's sky is its glow (emissive at about 0.2 at most, the game's own radiance
    figure): say whether the towers look lit from inside or flat grey instead of reflecting (then
    the glow is too strong or too weak against RealityKit's light), and whether RealityKit's own
    reflections on the glass (roughness 0.13 to 0.25) double the sky. Say whether the repeat of a
    piece (about 10 to 24 m across) shows on a long wall, whether the shop band's line (where a
    tower's ground piece meets its upper floors) looks cut, and whether the windows shimmer far
    off. Compare `-cityDrawM` frame costs with the old walls if the frame time moved (116 pictures,
    9.4 MB on disk; about 65 MB of textures with mips, tangents on every wall).
37. **The playground** has never been seen on the headset. On the free drive with a controller or
    the keyboard (not the guided drive), the Embarcadero speed trap's yellow beam and ring stand
    386 m up the Embarcadero from the start, 20 m off the drive's line, its badge ("S", the name,
    SPEED TRAP) over it once within 300 m; say whether the badge (5 m high and 16 m wide up close,
    as the game sizes it for a screen) is too big seen from the seat, whether the beams read
    through the windscreen from blocks away and fade as you come near (they are strips turned to
    the eye: say if one ever looks flat or turns visibly), and whether the rings pulse. Come by
    slowly within 10 m: the offer line should show at the edge of the dashboard ("Speed trap",
    "Gold: 110 mph" while the cab stands, "Play · X" with the controller); press the controller's X
    (or Y, or pinch the line) and the cab is put on the trap's line, standing, with the screen's
    dip; the 3, 2, 1, GO! show with "Full speed past the camera!"; the gold beam stands at Pier 7's
    camera and the arrow turns to it; flat out through it the result card gives the mph, a medal
    and "Your first run here", and goes by itself after 5 s once you drive on. Hold the
    controller's X in a run: "Hold X to stop" fills and the run ends with no card; check that the X
    which plays an offer asks for no fare and that A pressed while driving does not retry. Say
    whether the buttons are easy to pinch 2 m ahead. Try the Ferry Building to Pier 39 trial (its
    blue beam 34 m from the start, on the forecourt 24 m off the line).
38. **The road paint's wear** (`capture-road-paint.mjs`, see-through paint over the road) has never
    been seen on a device. The crosswalk bars ahead of the start and every lane stripe (the side
    streets' too, the 1800 Montgomery bike lane's green, the Pier 39 crossing, Marina Blvd's lines
    at the finish) should look worn as the game's: chipped and scuffed through to the asphalt in streaks, some bars nearly
    whole and others half gone, never solid white slabs nor dotted with holes. Say whether the
    stripes and bars flicker against the road at a distance (they lie a few millimetres over it, as
    before, with no polygon offset), whether the half-metre and metre squares the wear changes by
    show as lines across a bar or a stripe (they should not: only a few chips change at each),
    whether the paint's edges look too straight beside the game's (the ragged bite is not carried),
    and whether the chips even out to a steady coat a few metres ahead without a visible line where
    they do (the paint's own mip levels, read without anisotropy: say if a stripe far ahead looks
    blurred or shimmers; `-paintFarFade NO` shows RealityKit's own levels to compare). The
    simulator has not drawn it either: if the app stops when the city loads, try `-paintFarFade NO`
    first (a `LowLevelTexture` filled by a blit).
39. **The green bike lanes** (`green-lane.mjs`, see-through green beside the first 2 km) have
    never been seen on a device. From the start the lane on the right should read as worn SFMTA
    green: paler along two wheel lines with grey asphalt through in spots, darker by the kerb,
    chipped at the sides, and no two stretches alike. Say whether 3 cm texels look soft right beside
    the cab, whether the lane looks too worn far ahead (the picture holds the look 8 m out; the
    game cleans it up further off), and whether the green or its white lines flicker against the
    road (they lie a few millimetres over it, as in the game, with no polygon offset).
40. **The game's own models on their sites** (the city leaves out the plain buildings the game
    hides). At 1800 Montgomery, about 1.75 km from the start on the left, Hillstone's glazed dining
    room, brick chimney and courts should show, not a white clapboard box; likewise the sites near
    the start (Mission St to Howard St) and the Marina's houses by the finish. Say whether any site
    shows a hole (sky or ground where a building should stand) or the game's model with a plain
    wall through it.
41. **The far double yellow** (`road-air.mjs`, see-through yellow down the middle of most roads)
    has never been seen on a device. From the seat, a thin double yellow should show down the
    middle of the Embarcadero's carriageways and the side streets from about ten metres ahead,
    faint where it starts and steady beyond, with nothing right in front of the cab. Say whether
    it pops on at a line instead of fading in, shimmers or breaks into dashes far off (each line is
    a band 11 cm wide, smoothed there only by the headset's multisampling), or shows through a
    junction's patch or over the white lane lines (it lies 2 cm over the road, under both).
42. **The far asphalt's darkening** (the road picture's own darker mip levels, `road-N-air`) has
    never been seen on a device. The Embarcadero's carriageway should darken gently with distance,
    about a quarter darker 30 m and more ahead than under the cab, with no step or ring where it
    changes and no seam where a ribbon meets a junction's patch (which keeps the plain picture, as
    in the game). Say whether the far road reads too dark or too light against the game, or bands
    with distance (the levels assume the GPU reads a road at 8 samples along a pixel's long side),
    and whether the near road's colour matches `-paintFarFade NO` (level 0 is the same picture).
43. **The land round the bay** (`FarLandView`, the app's first mesh placed again on the CPU as the
    eye moves) has never been seen on a device. From the start, Yerba Buena (the Bay Bridge's
    island) should stand to the east past the piers, the East Bay hills behind it, Alcatraz and Angel
    Island ahead to the north once the piers open up, and the Marin headlands across the Golden Gate
    from the Marina, all on the bay's water and under the sky's horizon. Say whether the land
    shows upside down or mirrored in its colours (its pictures' uvs go to a `LowLevelMesh` as the
    tyre marks' do, read as running up the picture: unproven), whether it jitters or swims as the
    cab moves (it is placed again every 1.5 m or so for the far hills: say if the frame time rises
    when it is), whether a seam or a doubled ridge shows where the second eye's picture lies over
    the first (0.05 % nearer the eye), whether any land is cut off by the view's far limit (it
    stands within 8.64 km, inside the 9 km dome) and whether the land's colours read like the
    game's against the sky. Compare with `-farLand NO`.
44. **The sky and sun in the game's own afternoon** (`capture-sky.mjs`) have never been seen on a
    device. The sun now stands in the west-south-west, 44 degrees up (it stood in the south-west, 36
    degrees up): at the start the cab's and the buildings' shadows should fall toward the
    east, across the Embarcadero toward the piers, and the sky should be brightest over the
    Financial District, to the right of Market Street seen from the Ferry Building. Say whether the sun's disc in the sky and the light
    on the city agree, whether the sky shows bands or blocks (a JPEG at 0.95 of the game's dithered
    sky), whether the bay's colour reads deeper green-blue than before, and whether the sky's light
    (made from the new picture) changed how bright the city looks. The bay should be one colour
    from the seawall out to the land: say if any square of paler water shows off the piers (the
    tiles' sea-level ground, now left out as the game leaves it out) or if the bay flickers where
    ground meets it (the game pushes its water back in the depth test; the app lowers the bay 5 cm).
45. **The far city and the far landmarks** (`FarLandView` over `far-city.fcm`, `FarModelView`) have
    never been seen on a device. From the start, Nob Hill, Russian Hill and Telegraph Hill should
    stand west of the Financial District's towers in the game's far city (hulls with windows and
    roofs painted on), Twin Peaks with Sutro Tower on it at the end of Market Street, the Golden Gate
    Bridge's towers far off to the north-west in front of the Marin headlands; from the Marina,
    downtown's towers should stand to the east where the app has stopped drawing its own city (past
    2.5 km). Say whether a block of the far city shows over the app's own buildings (a piece on a
    course square drawn while that square is drawn), whether far blocks appear or vanish with a
    jump as the cab drives (cells picked and dropped as the game does: within 3.8 km, kept to 4.9 km;
    squares at 2.5 km), whether the bridge or the tower jitters or shows lit wrong (the app's first
    lit `LowLevelMesh`: normals and tangents as the model has them), and whether the hills cut into
    the bridge's north end or Twin Peaks into the tower's foot. Compare with `-farCity NO`.
46. **The ground's grass and scrub** (the `ground-cover` material over the paving) have never been
    seen on a device. Along the course the unpaved ground beside the roads, the slopes of Telegraph
    Hill and Fort Mason and the yards between buildings should read green and olive, as in the web
    game, where the app drew grey paving before. The cover lies 1 cm over the ground (under the lawn beds
    of the scenery, 2 cm up, as in the game) and blends by
    its amount: say whether it flickers against the paving under it from far off (depth), whether
    the edge of a patch shows a seam or a hard line where the game fades, whether far patches show
    specks at the edges of their 10 m and 50 m places (the atlas's own mip levels reading a
    neighbour), and whether near the cab the grass looks too soft (0.25 m texels within 40 m of the
    course; the game adds the blade scan close up).
47. **The photographed coastal lawns** (the `coastal-<site>` materials 4.5 cm over the ground at
    Crissy Field's east end, Marina Green, the Great Meadow and Upper Fort Mason) have never been
    seen on a device. From Marina Blvd and the finish they should read as the web game's: the
    meadow's lawn, its grey paths and the paved forecourts, cut to the photograph's outline. Say
    whether the lawn flickers against the cover or the lawn beds under it (4.5 cm over 1 and 2 cm,
    all three blended) or the Great Meadow against Upper Fort Mason under it (1 cm apart), whether a strip of plain paving shows along an outline's edge where the
    game shows the cover's grass (the triangles there are halved to 2.5 m and kept where they carry
    any outline, as RealityKit's blend writes depth), and whether up close the turf looks too flat
    (the game adds its blades within a few metres of the cab; 0.3 to 0.75 m texels).
48. **The far street trees** (the scenery's trees out to 450 m off the route, at the game's far
    level) add the most load of anything since the scenery itself: at the Marina 1.94 M triangles
    and 947 parts round the cab (whole circle) where 1.57 M and 582 were (2.05 M and 1,074 since
    the park ride, and 2.12 M in Golden Gate Park). Time the drive past
    Fort Mason and the Marina with and without `-farTrees NO` (which leaves out the 282 chunks
    that hold only far trees; the trees 75 to 225 m off stay, in the near chunks), and say
    whether the tree line behind the waterfront and round the Great Meadow is worth it, and
    whether the far chunks coming and going at 450 m can be seen.
49. **The app icon** (three layers drawn from the game's logo at build time): look at it on the
    Home View, where visionOS draws the layers a little apart and lifts them as the eye rests on
    the icon; say whether the words in front of the sun read well at that size, and whether the
    logo needs to sit smaller in the circle.
50. **Memory, and the meshes made as the cab comes near** (the park ride's wider slice; the
    app's `ChunkStream`): drive the course and the whole park ride and watch the app's memory
    (Xcode's gauge, or Instruments' Allocations and VM Tracker); say what it peaks at, whether a
    chunk being made as the cab nears it shows as a hitch (each frame makes at most 120,000
    triangles), and whether a chunk can be seen arriving at the edge of the drawn distance. The
    log's "made the scenery and the city round the cab" line says what a new drive makes before
    its first frame and how long that took. The ground cover's atlas is now 2048 x 11,804 pixels
    (about 97 MB as the GPU holds it, more with its mips) and is the first thing to cut if memory
    runs short.
51. **The opening run's finish** (today's since Dec 29) has never been driven on a device. Reach
    the opening race's line: the rivals and the gate should go at once while the fans by the line
    keep cheering, and 3.2 s later the game's note should show at the top for 7 s with no button
    to press; keep driving along Marina Blvd and into the Presidio with no end card. Say whether
    the hand-off stutters (the app hides the race's parts in one frame). The ride to Fort Point
    (`loopFare`, off in the app) is the game's only with `?loopFare=1`. (Before Dec 29 the ride
    went to Golden Gate Park; the park is off today's drive, so what follows here waits for a
    drive that reaches it again.) In Golden Gate Park (Dec 23: the groves' near
    trees, "Golden Gate Park's trees" below), say whether the woods read as the Mac's, branched
    crowns near and filled crowns out to 150 m, whether a tree visibly changes model as the cab
    passes it (the game swaps at 34, 90 and 150 m too), whether a frame stutters when many change
    at once (the drive's log line counts the park trees written and waiting), and whether the
    frame holds with the most in sight there (the scenery's lightest trees plus up to 834,000
    near triangles all round the eye; `-groveTrees NO` to compare).
52. **Golden Gate Park's ground** (the `park-<patch>` cut-out materials along the park ride; off
    today's drive since Dec 29, when the ride on from the line goes to Fort Point: the capture
    writes a record that says so, `none`, the scene draws no patch, and `park-ground.spec-node.mjs`
    checks that and skips its patch and edge checks until a drive reaches the park again): say
    whether the lawn beside Park Presidio Bypass Dr, Crossover Dr and MLK Dr reads as mown grass
    with its paths and the earth under the trees, as on the Mac, whether the outline's edge by the
    roads flickers or shows a fringe as the cab moves (a cut-out at 0.18 over a filtered picture),
    and whether the lawn's colour steps where a 50 m block of finer texels meets a coarser one.
53. **Golden Gate Park's edges** (`park-edge-walks`, `-verges`, `-shoulders`): say whether the
    strips by the park drives read as the Mac's lawn verges and concrete walks with a kerb band,
    whether a seam shows between the verge or shoulder and the patch's lawn beside it (the same
    colour drawn 4 mm apart: a shimmer would be depth), and whether a 10 m block's edge shows.
54. **The trees' leaves** (`park-tree-leaves`, `sf-tree-leaves`): say how grey the crowns read
    against the Mac's, above all driving west into the 4:30 PM sun (MLK Dr, ride metre 8,700). The
    game gives its leaves a look of their own (src/render/leaf-look.ts): it keeps 22% of a leaf's
    sky and sun sheen and adds yellow-green light wrapped round and through the leaf. Measured in
    the game's own renderer at metre 8,700 (Dec 18), the same leaves in a plain material are as
    bright but half as saturated, because about half of their light is then that grey sheen; the
    headset's material has no way to cut it (`PhysicallyBasedMaterial.specular` only adds, from
    0), so its crowns are expected to read greyer than the Mac's there. Also say whether either
    face of a leaf card shades darker than the other (half the park's cards are wound against
    their own normals: that matters only if RealityKit lights a card's back face with its normal
    turned over).
55. **The road's saw-cut patches** (`road-patch-0` to `-4`, within 60 m of the cab): say whether
    the darker rectangles on the asphalt just ahead read as the Mac's (the same places, cut corners,
    a darker seal line round the edge), whether they fade out a few metres ahead as on the Mac or
    stay to the horizon or vanish too soon (the fade is the picture's own mip levels at the
    headset's pixel size; with `-paintFarFade NO` RealityKit makes the levels and they stay dark
    out to 60 m), whether their edges shimmer or flicker against the road as the cab
    moves (they lie 4 mm over it), whether a 100 m square of them pops in, and what they cost the
    frame (`-roadPatches NO` to compare).
56. **The flare round the traffic's lit lamps** (`stop-flare`, `head-flare` under each car; on
    Moss's and Dax's cars `tail-flare`, `chmsl-flare`, `guide-flare`, `centre-flare`,
    `reverse-flare` under the sprung body, the same look):
    say whether a braking car ahead shows a soft red glow round each stop lamp as on the Mac,
    sitting on the lamp and not floating off it or cut by the bumper (each is drawn 22 cm nearer
    the eye than its lamp), whether it stays round and turned to each eye as the head moves,
    whether it fades smoothly as the car turns away and is never seen through the car's front,
    whether the headlamps' faint white glow shows at all in the afternoon (about a fortieth of the
    light at most) or reads as a speck, whether a flare's rise and fall in 1/128 steps of light
    shows as steps, and what the flares cost (up to four quads a car in sight; `-lampGlow NO` to
    compare).
57. **The cars' black trim and dark cladding** (the fleet's vertex colours, Dec 18): say whether
    the cars' bumpers, grilles and trim read black and the wheels shaded as on the Mac, with no
    speckle or wrong colour at a triangle's edge (the palette picture is read unfiltered at each
    corner's texel), and whether the dark cladding on the hatchbacks, SUVs, wagons and Bay cars
    meets the body's colour cleanly: the game blends across the triangles where the two meet,
    the app draws them at one middle shade. Also what the two extra parts on those five families
    cost with a lot full of parked cars in sight.
58. **Your cab's paint and windscreen** (the cab's finish, Dec 18): say whether the hood and
    wings read as glossy coloured paint with a clear coat, as on the Mac, rather than as dull
    metal; whether the lane paint, crosswalks, green lane and road patches are always seen
    through the windscreen and side glass (the glass writes no depth), with nothing behind the
    glass, such as a rider's head or the dashboard, drawn over by the road; and whether the
    glass at .19 opacity still reads as glass from the driver's seat without the game's
    grazing-angle sheen.
    Also whether any see-through thing now drawn without depth (another car's windows, a
    streetcar's panes, smoke, flames, flares) is ever drawn over by something behind it, which
    RealityKit's drawing order would show as a pane or glow vanishing in front of a farther one.
59. **The street trees near the eye** (Dec 18: the game's near and close-up tree models in place of
    the far cards within 110 m): time the drive along the Embarcadero, the Marina and the park
    ride with and without `-nearTrees NO` and `-heroTrees NO` (up to 436k more triangles in 42
    parts, the most in the Presidio's forest by Fort Point, the mesh made again each 12 m the eye goes: say whether that pick shows as a hitch);
    say whether a tree changing level at 110 m or 40 m can be seen (the game's own switch at
    `?quality=low`, with no fade; its default quality fades the levels into each other, which
    RealityKit's materials cannot), whether a far card ever shows inside a near crown or a tree goes missing as it switches,
    and whether the crowns' few colours look patchy beside the game's smooth vertex colours.
    Knock a street tree over and say whether it falls whole, in the crown it stood in.
60. **The groups in the parks** (Dec 18: the game's park life on Marina Green and in Golden Gate
    Park): time the drive past Marina Green at the finish and the park ride through Golden Gate
    Park with and without `-parkLife NO` (up to 20 groups, about 235,000 corners moved a tick on
    the main thread and 2.2 to 5.4 ms a tick more in the core without a JIT in Node; the game
    thread's tick figures in the log say whether it keeps up); say whether the figures read as the
    game's (their colours from the palette pictures, the limbs' insides shown as the game shows
    them), whether a group appearing as it comes within reach shows a hitch (at most two made a
    frame), and whether the grounding shadows sit under them as the game's contact shadows do.
61. **The groups' props** (Dec 18: props.js's blankets, instruments, bikes, bubbles, chart and
    strings): with and without `-parkProps NO` by Marina Green and in Golden Gate Park, time the
    main thread's rewrite of the props' mesh each tick (up to about 24,000 corners); say whether
    the props drawn from both sides light right on their backs (RealityKit lights a back face with
    the front's normal), whether the bubbles' even film reads close enough to the game's rainbow
    rim, whether the kite strings as 12 mm cords look right or too thick, and whether the chart
    board shows any flicker against the easel's back (the game pulls it forward with a polygon
    offset; RealityKit has none, so it stands on its 2 mm gap alone).
62. **Marina Green's kites** (Dec 18: the game's nine kites with their tails, lines and stakes):
    from the finish on Marina Boulevard and on the Green, say whether the lines read as the
    game's thin bright lines (each cord widened to about a pixel of the headset, half a
    milliradian; if they look thick or still shimmer, `ParkPropsView.headsetPixel` is the one
    number), whether the cloth's glow from behind (the game's `kiteGlow` as an emissive share of
    the palette) keeps a kite seen against the sun from going black, and whether the tails'
    colour steps halfway between nodes show where the game blends them; time the rewrite of the
    kites' mesh (about 1,800 corners a tick) with and without `-kites NO`.
63. **The grass blades near the cab** (Dec 22: blades.js's tufts on the lawns by the Marina and
    Pier 39): along the Great Meadow and Marina Green, with and without `-grassBlades NO`, time
    the main thread's rewrite of the blades' mesh each time the cab moves a metre (up to about
    89,000 corners and 64,000 triangles) and the frame's GPU time beside the far trees' load at the
    Marina; say whether the blades seen from behind light as the game's do (each is wound toward
    the eye with the game's one upward normal), whether their still wind reads as dead next to the
    game's swaying blades (if so, the sway can run on the clock with a rewrite each frame), and
    whether a blade a pixel wide shimmers in the headset (the game widens them with the camera's
    distance, `dCam / 9`, for a flat screen).
64. **The thatch darker among the blades** (Dec 22: a see-through layer over the coastal lawns
    near the cab, in one `ModelSortGroup` with the city's squares that carry the lawns): at the
    Great Meadow and Marina Green, with and without `-thatchShade NO`, check that the layer always
    draws over the lawn (never hidden under it, never flickering as the cab turns) and that
    nothing else see-through near the lawns changed its order (the cab's glass, the fare's marks,
    the tyre marks, the far trees' cards). RealityKit orders a sort group against other models by
    the middle of all its members' bounds, here the 1 km squares by the Marina. Time the layer's
    rewrite each metre (up to about 9,000 corners and 17,000 triangles) and look for a seam where
    the layer's edge meets the lawn's outline or a site drawn over another.
65. **The Marina trail's paint** (Dec 22: the yellow dashes and bike symbols from the game's own
    shader, scenery format 7): along Marina Blvd, say whether the dashes read as the game's at
    distance (one 1024 picture on 3.6 km of paving: the game's shader draws them at the screen's
    own resolution) and whether the symbols, blended without depth, ever show through the cab.
66. **The Marina trail's riders** (Dec 22: the game's 26 cyclists, the nearest eight on its bikes,
    skinned and pedalling): by the Marina's finish, with and without `-trailRiders NO`, time the
    main thread's posing (eight bodies of 80 joints each frame) and look at the riders' feet on
    the pedals, the helmets on the heads and the contact shadows on the paving; say whether a
    rider's hair (the runner model's blended hair, no depth writes) sorts right against the
    trail and the cab's glass.
67. **The trail's kite fliers** (Dec 22: two people on the lawn by the trail with the game's kites
    on their lines): on the park ride past Marina Green, say whether the two kites read against
    the sky as the game's do, whether the lines (a headset pixel wide) show from the cab and
    whether the fliers stand on the lawn rather than in it.
68. **The Ghirardelli trial's street** (Dec 22: North Point St, which the Pier 39 to Ghirardelli
    time trial drives for 850 m a block off the course, with its parked cars, lane paint, bins and
    road patches, and the buildings' relief taken once where it had been drawn twice): drive the
    trial and say whether North Point St looks as furnished as Bay St, whether the nearest parked
    cars there turn whole as on the course, and whether the frame time by Ghirardelli holds
    (the scenery drawn at once there is 1.78 M triangles, the most anywhere 1.98 M in the park).
69. **One Maritime Plaza** (Dec 22: the dark tower at 300 Clay built from the game's own frame code,
    its steel X-bracing over a curtain wall painted from the game's glazing shader): from the start
    at the Ferry Building, look up and left over the Embarcadero Center and say whether the bracing
    reads as the game's, and whether the curtain wall shimmers in either eye at that distance.
70. **The game's fronts without the plain walls behind them** (Dec 22: the walls the game takes out
    where its own fronts stand, and the pieces it puts in, `building-cuts.json`): pass 640 Davis at
    route metre 700 and the warehouse past Pier 19 at 1,100 m and say whether the brick still
    flickers in stripes, whether a plain wall shows through or beside any front, and whether
    Embarcadero Center's bridges over Davis and Drumm and Pier 39's span over the Embarcadero
    stand as the game has them, with no gap where a piece meets its building.
71. **The colours of the game's own shaders** (Dec 22: `shader-looks.json`, the tints and the
    pictures put through each colour fit): pass Pier 19 at route metre 1,100, 640 Davis at 700 and
    the Agriculture Building and the harbour office, and say whether Pier 19's stone stands pale grey
    as the game draws it rather than khaki, 640 Davis's brick clay red-brown with grey mortar (no
    purple), the pale shed past Pier 19 there rather than brick, and whether any recoloured face
    looks flat or blotched beside its neighbours in either eye.
72. **The game's cuts into its ground and paints over it** (Dec 23: `ground-paint-<place>` cut-outs
    1.5 cm over the ground, the lattice cut away seaward of the game's shorelines): at route metre
    300 look right past the bike lane and say whether Pier ½'s beige panels run to the seawall with
    the basin's water beyond (no grass on the panels, no pale shelves over the water), whether the
    cut's edge along the piers and the Fisherman's Wharf shore shows steps (pieces down to 0.31 m),
    whether Pier 27's plaza at metre 1,500 shows its turf, paving and red kerbs, whether a paint
    flickers against the ground 1.5 cm under it from far off, and whether the seawalls' sand meets
    the water in a clean line (no pale saw teeth along Pier 27 and the basins) with no shine on the
    wet edge.
73. **The bay as the game's water shader draws it** (Dec 23: `bay.fcm`, `BayWaterView`): from the
    Embarcadero at route metre 300 and on Pier 27's apron at 1,500, look out over the bay and say
    whether the water is green-grey by the piers and darker blue-green offshore with no visible
    steps between the 12 colours or along the 20 m squares, whether the waves read as waves (not a
    repeating 252 m pattern, not a noisy carpet) in both eyes and drift gently downwind (east) at
    about walking pace, whether the waves face the right way to the sun (bright glints on the sun's
    side; if the shading looks inside out, the normal picture's green is flipped), whether the far
    bay keeps its colour to the horizon rather than turning white, whether the far disc shows a seam
    or a step where the squares end, and with Reduce Motion on, that the waves stand still. Also
    time the frame with the bay in view (22,000 triangles in 13 materials, their uv offsets set
    twenty times a second) against `-bayWater NO`.
74. **The surf along the seawalls** (Dec 23: `bay-surf` in `bay.fcm`): from the cab on the
    Embarcadero by the Ferry Building and at Pier 27, look down at the seawall's foot and say whether
    a band of broken white foam runs along it as in the game, with no square edges or seams every
    20 m, no flicker against the water 1.5 cm under it (at the cab and 500 m off), and no foam on the
    promenade or under the piers' decks where they come into view. The foam stands still; say whether
    that reads as wrong beside the drifting waves (the game's line surges in and out). Its picture
    is held as RGBA with its own mips (22 MB of texture): note the app's memory with and without it.
    Up close the foam is softer than the game's (50 cm texels against the game's per-pixel froth).

75. **The boats' wakes** (Dec 23: `bay-wake-<n>` in `bay.fcm`, `BayWaterView.updateWakes`): from
    the cab on the Embarcadero north of the Ferry Building, watch a ferry leave for Oakland and say
    whether a white trail runs behind it down its track, with two fainter arms opening behind it, as
    in the game; whether the trail stays under the ferry as it turns at the end of its run (it turns
    with the boat, as the game's does); whether the trail flickers against the water 2 cm under it at
    500 m and more; and whether a ship's trail toward the Golden Gate reads as a long pale line. Note
    the frame time with all 23 drawn (48 by 4 quads each, see-through).
76. **The leaves drawn one side** (Dec 23: scenery.json `twoFaced`, the street trees' and palms'
    model leaves): at metre 2,300 (the row of street trees on the left) and at the Ferry
    Building's palms, say whether the crowns read as even green or still show pale grey-white patches,
    and whether any crown looks see-through or thin from below (a card seen from its back now shows
    its other copy, as in the game). Then, for the sheen the game cuts: set a leaf material's
    `specular` to 0 and to 1 in a debug build and say whether the crowns' grey sheen changes at all;
    if it does not, the cut needs a custom (shader graph) material. The same answer settles two
    other materials set on the reading that `specular` 0.5 is the usual F0 of 0.04 (Unreal's): the
    bay's `BAY_SPECULAR` 0.25 (meant as the game's F0 0.02) and the grass blades' 0 (meant as no
    sheen, `GRASS_FINISH`); if `specular` only adds, the bay should leave it unset and the grass's
    sheen needs the same custom material as the leaves. Note the frame time against the previous
    build (half the leaf fragments).
77. **The walls' colours and the shop glass** (Dec 23: `GROUND_EYE`, the facades' tints): at
    metre 2,900 (the three-storey block on the left past the glass entrance, violet in the game)
    and metre 1,500 (the long clapboard block on the left, warm grey in the game), say what colour
    the walls read; if blue-grey, note the frame time and draw calls with the city drawn whole
    (`-cityDrawM 2500`) so the 112-tint export (twice the facade parts) can be weighed, or a shader
    graph material that reads a colour per vertex. At the deco block's shop band at metre 2,300 and
    the downtown towers' lobbies from the Embarcadero, say whether the display glass looks as dark
    as the game's at street level or still mirrors the sky.
78. **The sun's shadows 80 m ahead** (Dec 23: scene.json `atmosphere.sunShadow`, the game's reach;
    was 45 m): on the park ride past the paid line (the houses' and street trees' shade should
    lie across the street well ahead of the cab) and at the start (the Ferry Building's and the
    piers' shadows across the Embarcadero), say whether the street's shade reaches out as the
    game's does, whether the shadows near the cab (the cab's own on the road, the dash's on the
    driver's hands, the trees' pools) read too soft or blocky, and whether either frame time
    moves against `-sunShadowM 45`.
79. **The joggers in their running clothes** (Dec 23: the ten `runner-<id>` bodies among the near
    bodies): on the cruise about 56 s from the start, where two joggers pass the cab, say whether
    they run in their singlets and tees with their feet on the pavement and their stride matching
    their pace, whether one flickers between a figure and a body as it comes within 64 m, and
    what making the 23 bodies before the drive (10 more than before) adds to the time before the
    first frame and to memory.
80. **The cable cars** (Dec 23: `CableCarsView`, `cable-car.fcm`): from Hyde St and Bay St on the
    opening race, and standing at the Hyde & Beach turntable (`-cableCars NO` to compare), say
    whether a car comes down Hyde St with its board, riders and grip crew as on the web game,
    whether the rails and the deck's planks shimmer against the street and the deck (the game
    offsets their depth, which RealityKit cannot: the rails stand 0.25 m over the ground, the
    planks 3 to 8 mm over the deck), whether a car flickers as it changes between its whole and
    far models at 170 m and its people come and go at 140 m, and what the line adds to the frame
    time with a car near (up to some 60 figures, one entity each).
81. **The cable cars' sounds** (Dec 23: `CableCarAudio`, the scene's `audio/cable`): at Hyde St
    and Bay St and by the Hyde & Beach turntable, say whether the bell, the clatter of a car
    crossing a street and the cable's hum sound as on the web game, whether they come from the
    car and the slot as the head turns, whether the hum loops without a click and follows the
    distance from the line smoothly, and whether a ring heard 150 m off is about as faint as the
    game's (the level is the game's; RealityKit's own fall-off is off).
82. **The dashboard's street map** (Dec 23: `StreetMapCard`, `embarcadero.map.json`): on the
    opening race and a shift, say whether the map turns with the cab smoothly, heading up, with
    the route's line and the stop's ring where the game's are, whether a fresh sheet swaps in
    without a visible jump or a hitch (the core paints it 2 ms a frame; the kit rasterises it off
    the main thread at twice the canvas), whether the streets' names read and fit as on the Mac
    game, whether 380 x 192 points on the dashboard is the size to keep, and what the map adds to
    the frame and the tick times (in Node's bundle without a JIT, as JavaScriptCore runs in an
    app: the atlas built once at the start in 0.4 s, a whole sheet in 11 to 29 ms (the first, or
    one the cab outran; the rest go 2 ms a frame), and the view each frame in 0.35 ms; with a JIT
    0.09 s, 7 to 17 ms and 0.04 ms).
83. **The full figures blended between frames** (Dec 23: `PeopleFigures`, `FigureFile.blend`): on
    the Embarcadero's promenade and Marina Blvd's walk, say whether walkers' legs and talkers'
    arms within 70 m now move smoothly where they stepped 20 and 8 times a second, whether a
    figure crossing 70 m (blended to stored frames and back) shows a jump, and what the blend
    costs the frame on the headset (`-blendFigures NO` for the stepped frames to compare; the
    drive's log line counts the blended figures, their meshes and the blends written; CI's
    release build prints 56 figures' cost on an Intel Mac).
84. **The dogs at their own pose** (Dec 23: `AnimalFigures`, `AnimalShape.write`): on the
    Embarcadero's promenade, say whether a dog trotting beside its walker now moves smoothly
    where its legs stepped through 16 poses a stride, whether its trot eases in and out without
    a jump as its walker stops and starts, and whether a dog's mesh ever shows another dog's
    pose for a frame as dogs come and go (`-blendFigures NO` for the made poses to compare; the
    drive's log line counts the dogs at their own pose and the poses written).
85. **The soil the tyres throw** (Dec 23: `TyreSoilView`, `TyreSoil`): leave the road for the
    grass beside the Embarcadero, or Marina Green, and slide or spin the wheels: clippings,
    torn blades and clods should fly from behind the tyres, land, lie a few seconds and fade
    into the turf. Say whether they read as grass and earth against the lawn, whether the
    grass bits light right from both sides, and what a frame costs with the pool full (a
    hard slide on grass fills its 720 bits; CI's kit tests print the cost of writing a bit
    on an Intel Mac); `-tyreSoil NO` to compare.
86. **The street furniture kit knocked about** (Dec 23: the slice's `kit`, `furnishings.kit`): on
    the course drive at the three bike racks on Pier 19's apron (about 1.1 km from the start, on
    the right, 15 m off the line) or the two seats on Pier 17's, and on the park ride at Marina
    Boulevard's bus shelter and cabinets. A rack or seat should lift out of the street whole,
    tumble and lie on its side the way the game draws it; the shelter and cabinets go over too
    but should check the cab hard (a quarter of its speed for the shelter). Say whether a knocked piece leaves a hole or a double in the chunk it came from.
87. **The railing at Gashouse Cove** (Dec 23: the slice's `harbor`): past the course's finish,
    leave Marina Boulevard to the right across the harbour lot toward the cove (about 50 m off
    the line) and drive slowly at the railing along the sea wall. The cab should ride up onto the
    walkway with a kerb's bump and stop at the railing, never drop into the water. Say whether the
    drawn railing and the posts the cab stops at line up.
88. **The park ride's kerbs held clear** (Dec 24: "kerbOut", `KerbClearView`): win the opening
    race at its line and take the park ride. Look along Marina Boulevard as the cab comes to the
    pickup, and along Martin Luther King Jr Drive at the drop: the cab should pull in to the kerb
    (not stop beside the parked row in the traffic lane), with a gap in the row where it stands,
    and no parked car should be seen to vanish or appear on the way. Say whether the frame rate
    dips as the cars leave their meshes (each rebuilds one scenery mesh, far from the cab).
89. **The garage and shop** (Dec 24: `GarageCard`, `CabPaint`, `GarageMarker`, shop horns): on a
    shift, drive to the Pier 39 entrance and stop in the blue ring; the garage should open in
    front of you with the taxi turning beside it. With the Xbox controller, move the outline with
    the d-pad, change tabs with the bumpers, buy with A and close with B (B should not leave the
    taxi). Buy a paint and a two-tone and say whether the cab's yellow takes the colour cleanly
    (trim, glass and lamps untouched, no seam at the belt) on the turntable and on the cab itself.
    Play each horn: say whether its level sits with the stock horn's and the drive's sound, and
    whether a tune plays once a press. Open it again from the pause card, and with Reduce Motion
    on the turntable should stand still.
90. **The course list and the wharf sprint** (Dec 24: `CourseListView`, `StakeCard`, the course's
    gate and rings): open the pause card, press Courses and pick the Fisherman's Wharf sprint with
    the controller and with a pinch. Say whether the list reads cleanly at arm's length, whether
    the grid at Pier 39 and the finish gate on North Point St stand on the road, and whether the
    NOS rings glow over the wharf course's cells (not the opening's). Finish once and say whether
    the result card's rows line up; start one, leave it after Go from the pause card and say
    whether the next drive shows "You left a race. You lose $1,000." and Dax's line.
91. **The Marina run club** (Dec 30: `RunClubView`, the runners as near bodies): drive Marina
    Boulevard past Marina Green, where the club warms up by a bench on the trail's side, some 33 m
    off the road. Say whether the sixteen runners jump in step-offset waves round
    the leader on the bench, whether their feet meet the grass, and whether the frame time holds
    with seventeen more skinned bodies and the coffee truck in view. Drive into the club's
    chalkboard and the truck's board: say whether they fly and lie where they land, whether the
    truck takes the blow as the web game's does, and whether the towel goes when the bench is knocked.
92. **Jefferson Street's crab stands** (Dec 30: `furnishings.jefferson` in the scenery record):
    race the Fisherman's Wharf sprint along Jefferson Street, or drive there freely, and knock a
    crab stand at Taylor. Say whether it flies and lies where it lands, whether a gap is left in
    the street where it stood (no ghost of it), and whether the pylons, planters and bollards
    stop the cab as solid things.
93. **Jefferson Street's sidewalk crowd** (Dec 30: the park groups' `jefferson-street` group):
    drive Jefferson Street from Hyde to Powell. Say whether the walkers, the queues at the crab
    stands and the group by the crab wheel's sign stand on the sidewalk (no floating, no sinking),
    whether the far ones look smooth enough though posed every third or fifth frame, and whether
    one struck by the cab on the sidewalk is thrown, lies and gets up again. Note the frame time
    with the street in view.
94. **Aquatic Park's people** (Dec 30: the park groups' `aquatic-park` group): drive Beach Street
    past the cove. Say whether the people sit on the bleachers and the beach steps (not floating
    above or sunk into the tiers), lie and sit on the towels on the sand, stand at the water's edge,
    row in the three boats and walk the promenades, and whether a walker struck on the upper
    promenade is thrown, lies and gets up again.
95. **The Presidio's Lombard Gate site** (Dec 30): on the park ride, steer off the road by the
    Presidio's store and lot. Say whether the cab stops against the welcome sign's plinth, the
    store deck's open edge, the lot's bollards and the campus walls where they are drawn (not
    short of them or inside them), and whether the tyres climb the beach kerb, the curb-cut ramps
    and the refilled slabs either side of the store's drive as the drawn stone shows them.
96. **The turnaround's queue** (Dec 30: the park groups' `turnaround-queue` group): drive Beach
    Street past the Hyde and Beach cable car turnaround. Say whether the 29 riders stand in the
    queue rails on the turnaround's floor (not floating above it or sunk into it), shift their
    weight once the cab is within about 110 m, and whether one struck by the cab is thrown, lies and
    gets up again. Note the frame time there, where the queue, the cove's people and Jefferson
    Street's crowd can all be live.
97. **The cable car line's waiting lines** (Dec 30: the park groups' `cable-car-line` groups): come
    to the Hyde and Beach turnaround along Beach Street. Say whether the eleven at the head of the
    queue turn from simple figures into real ones about 110 m away, with no frame where both the
    simple and the real ones, or neither, stand in their places, and whether they turn back to
    simple figures as the cab leaves.
98. **The bike-share stations** (Dec 31) have never been driven into on the headset. Drive the
    Embarcadero to the station by Pier 27 (the cruise terminal) and steer into its bikes: each bike
    should fly and slide on its own, the row of docks should slide when struck and take the bikes
    still in it along, each lying where it stops, with no bike or dock left standing in its place
    as well, and all should stand again at a new drive.
99. **The café patios' sets** (Dec 31) have never been driven into on the headset. Drive the
    Embarcadero to Hillstone's terrace (1800 Montgomery St, near the bike-share station by Pier 27), steer onto it and
    into its tables: a struck table should slide and tip over and lie where it stops, with no copy
    left standing in its place, and all six should stand again at a new drive.
100. **The end of a race** (Dec 31) has never been seen or heard on the headset. Race the opening
    run to the line at Marina Green: the place should land large over the bonnet in its colour with
    "+$1,000" rising in under it, confetti should fly from both lower corners of the view up over it
    and fall away through the bottom, the crowd and brass should sound in the cab, and all of it
    should be gone after about 3 s, when the note comes. Let go of the controller at the line: the
    cab should brake firmly by itself along Marina Blvd to walking pace and then roll; touching the
    gas should end that at once. With Reduce Motion on the place should simply stand and no confetti
    fly. Check the confetti's size and spread in both eyes, and that the cheer is not too loud
    beside the radio (its triumph peaks over full scale before the game's bus).
101. **The getaway after the opening race** (Dec 31) has never been played on the headset. Race the
    opening run to the line and let the place go by: the list should open at the top left with the
    getaway lit and counting down from 10 s; D-pad down and up should move the lit row and start the
    count again. Let it start: a stranger should run up to the passenger's door and get in, the card
    should hold the cab, "Drive!" should slam in, and four black cars with amber light bars should come
    after the cab with horns and screeching tyres sounding from them and the passenger shouting from the
    seat beside you. Check that the light bars sit on the cars' roofs while they move (they are drawn
    between ticks), that the smoke reads as soft puffs in both eyes, and that the words in the middle do
    not crowd the view. Stand still until "Caught!": the run card should come with Try again focused;
    for about half a second A should do nothing, then take it and start the getaway again.
102. **The list and the result card after a course race** (Dec 31) have never been seen on the headset.
    Pick the Fisherman's Wharf sprint from Courses and race it to the line: after the place has had the
    screen, the result card should come up at the top right with its rows and a pink bar running down
    for 10 s, and the list at the top left with Next race and Race again, nothing counting. Say whether
    both read at arm's length beside each other and whether the dashboard's race box going away reads
    as the race being over. Press B: list and card should go at once and the drive go on. Race again
    and pick Race again: the wharf grid should come back. Race once more and leave both alone: the card
    should go after 10 s and the list stay until you drive off.
103. **"Start now" from the list after a race** (Dec 31) has never been seen on the headset. Race the
    Fisherman's Wharf sprint to its line and pick "Pier 39 to Ghirardelli" under Around the city: the
    street round the cab should go dark at once with the Ferry Building poster over the bonnet, the
    name on it and the purple stripe sliding, for under a second, then fade, with the cab standing on
    the trial's line and its count starting. Say whether the cab staying while the outside goes dark
    is comfortable, whether the poster reads at that distance, whether any black blink or jump shows
    at the end, and whether the brakes hold while it stands (press the throttle). Try the same from
    the list after the opening race with the Embarcadero speed trap.
104. **The Crissy Field ramp truck** (Dec 31) has never been met on the headset. After the opening
    race, drive west along the park ride's way to Crissy Field and turn into the Old Mason lot's
    aisle toward the truck's ramp: the cab should climb the steel deck, fly off its end and land in
    the aisle; then nose into the truck's side at a walking pace: it should stop against it. Say
    whether the lift and the landing are comfortable seated, and whether the put-back that follows
    (3 s off the drive's ways) comes too soon to enjoy the jump.
105. **A cyclist thrown off** (Dec 31) has never been seen on the headset. At the start, pull into
    the green bike lane behind the cyclist ahead and touch their back wheel at a jog: the rider
    should fly off, the bicycle tip onto its side and slide a little, the helmet stay on the
    tumbling head; stop well past them and look back: after about 12 s they should walk back, the
    bicycle stand up and they ride on. Say whether the body and helmet look right on the ground at
    arm's length, and whether the fall reads as slapstick, not hurt.
106. **People knocked over near the cab** (Dec 31) have never been seen on the headset. By the
    Ferry Building, roll at a jog (10 to 13 mph) into a walker on the plaza: they should stagger
    and topple, or go up over the bonnet and turn a somersault, lie a moment, get up and shake a
    fist or laugh; drive fast past others and some should leap out of the way. Look at them from
    arm's length and from behind the cab as they lie and get up: say whether a limb bends the
    wrong way, a foot sinks into the paving, or the body jumps between poses, and whether it
    reads as slapstick, not hurt. Do the same with a runner of the Marina run club on the Green.
107. **Shoppers' canvas totes** (Dec 31) have never been seen on the headset. At the start, look
    round the Ferry Building's plaza: about one walker in three should carry a canvas bag from one
    hand, its straps in the fingers, swinging beside the thigh without passing through it. Say
    whether a bag floats off the hand, cuts into a leg or flickers, and whether its five colours
    read as canvas in the plaza's light.
108. **People cheering and filming the cab** (Dec 31) have never been seen on the headset. From
    the Ferry Building, drive past the people on the Embarcadero's pavement at over 31 mph (the
    opening race does): some should raise both arms and wave, some hold up a phone in both
    hands, its screen glowing toward them. Then knock a walker over at a jog: once up they should
    shake a fist, throw up their hands or laugh. Say whether an arm passes through the head or
    body, a hand misses the phone, or the arms snap up instead of rising, and whether the phone's
    screen reads as lit in daylight.
109. **People keeping apart** (Dec 31, on since Jan 1, see "Nobody walks through anybody") has never
    been seen on the headset. At the start, stop by the
    Ferry Building's plaza and watch the busy pavement for a minute: nobody should walk through
    anybody; two who meet head on should each step to their own right, a walker should go round
    someone standing, and nobody should jerk sideways. Say whether anyone visibly slides without
    stepping or still passes through another.
110. **The calm ride to Crissy Field** (Jan 1) has never been played on the headset. Race the opening
    run to the line; in the list, move down to "Passenger at Crissy Field" and take it. The finish's
    note should go at once and a dark card with a green kicker should stand over the dashboard:
    "Passenger at Crissy Field", the distance counting down, and "LT to stop in the green circle"
    with the Xbox controller (with look and pinch, "Pinch Brake to stop in the green circle"). Drive
    to Mason St: the arrow should point with no words, no trip meter until the rider is in, and near
    Fort Point the card should say the gold circle. Say whether the card is easy to read in both eyes
    and whether it covers the road.
111. **Marina Green's visitors** (Jan 1) have never been seen on the headset. Drive the itinerary to
    Marina Blvd and stop on the Green's side near its west end: four groups should be on the turf,
    couples walking in to laugh, hug or kiss and two runners dancing or doing push-ups. Say whether a
    push-up's palms stay on the grass, whether a kissing couple's faces meet without passing through
    each other, whether anyone floats above or sinks into the lawn, and whether the poses read as
    friendly at that distance in both eyes.
112. **The race's nearest fans in bodies** (Jan 1) have never been seen on the headset. Race the
    opening run with `-fansFull YES` and pass slowly along the Embarcadero's kerbs: the nearest
    fans should be in clothes and skin like the pavement's people, waving, clapping, doing the
    robot or raising the roof, their signs in their hands, the rest the simple figures. Say
    whether a fan swaps between body and figure with a visible pop as the cab passes, whether any
    body's feet float or sink, whether an arm passes through the body, and whether the signs stay
    in the hands.
113. **The places' crowds' nearest in bodies** (Jan 1) have never been seen on the headset. Drive
    Jefferson Street, then Beach Street past the cove to the Hyde Street turnaround: the nearest
    people should wear clothes and skin like the pavement's, the rest the simple figures, and
    nobody should be drawn twice. Say whether anyone pops between body and figure as the cab
    passes, whether the cove's sitting and lying people sit on their steps and lie on the sand,
    and the frame time at Hyde and Beach, where three crowds meet, with and without
    `-crowdBodies NO`.
114. **The park's groups and street acts in bodies** (Jan 1) have never been seen on the headset.
    Stop by the friends with coffee cups and the cart's line on the Embarcadero's sidewalks, then
    roll past the skaters and the guitarist: the nearest grown-ups should wear bodies, their
    fingers closed round upright cups and cones, phones and baguettes in their palms, skates on
    their feet. Say whether a cup floats off a hand or sinks into it, whether anyone pops between
    body and figure as the cab speeds up (the reach shrinks to 26 m), and the frame time with and
    without `-crowdBodies NO`.
115. **Free-roam flow scoring** (Jan 2) has never been seen on the headset. Take the wheel from the
    guided cab on the Embarcadero, hold the trigger past 60 mph and pull a hand-brake slide: the
    card at the dashboard's right should show the multiplier, the pot and its bar, the move's name
    in mint, then "Banked" when the guided cab takes over, and "Chain lost" after a hit. Say
    whether the card is easy to read at a glance without looking away from the road, whether the
    pop and slide feel like the game's (and stay still with Reduce Motion), and whether the tips
    reach the wallet the garage shows.
116. **The loops' sounds** (Jan 2) have never been heard on the headset. Drive a chain as in 115:
    a soft tick should come with each move, a rising lift as the multiplier climbs, a chord when
    the chain banks (a step higher with each bank) and a falling tone when it is lost, never over
    the Bay FM host's voice and never while paused. Bank with the Xbox controller driving and
    Rumble on: a short buzz should come with the chord. Say whether the cues sit under the engine
    and radio at the right level, and whether they land on the moment or lag it.
117. **The career's rank chip and notes** (Jan 2) have never been seen on the headset. On a first
    drive the dashboard shows a gold star and "1" after the speed; take a fare by hand or bank a
    few chains as in 115: "+25" should rise beside the chip for a moment, the bar under it should
    fill, and at rank 2 the chip glows gold, the star turns, a brass cue plays (two buzzes on the
    controller with Rumble on) and the card "Rank 2 · +$100" slides in at the top left; the
    wallet in the garage should show the $100. Quit and drive again: the chip should still say 2.
    Say whether the chip and the card are readable without looking away from the road, whether
    VoiceOver says the card, and whether they stay still with Reduce Motion.
118. **The riders' requests** (Jan 2) have never been seen on the headset. Start a fare shift and
    take fares by hand: from the second fare on, about every other rider asks for something, and a
    dark card comes up on the left ("Don't spill" steady, "I'm late" 26 s, "Scenic way · Ferry
    Building" 420 m ↗) with the rider's words as a note a few seconds later. Drive smoothly for a
    drink, press the horn (H or the controller's horn) for a rider on a call, pass the Ferry Building
    for a scenic rider: at the drop-off a note says "Met · tip $…" or "Not this time", and the
    wallet should show the tip. Say whether the card is readable at a glance, whether its words
    fit, whether the pop shows when a scenic or drift request is met (and stays still with Reduce
    Motion), and whether VoiceOver says the card once, not at every step of its number.
119. **The big tipper** (Jan 2) has never been seen on the headset. Riders tip big about one paid
    fare in 20 (surely by the 30th), so take fares by hand on a shift: at a drop-off a gold card
    on the left says "Big tipper!", then the amount in mint, and the wallet gains the tip. Say
    whether the card catches the eye without startling, whether its little entrance reads (and
    stays still with Reduce Motion), whether a note waits politely until it has gone, and whether
    VoiceOver says "Big tipper!" and the amount once each.
120. **Gigs** (Jan 2) have never been seen on the headset. Drive a shift by hand: after the first
    drop-off a slim line on the left says "GIG Finish 2 fares 1/2" in gold for a few seconds, and
    at the second "✓ Finish 2 fares +$120" in mint, with the wallet gaining $120; bank a flow chain
    or win a Playground medal for the others. Say whether the line is readable at a glance while
    driving (two lines of title at most), whether its glow and pop catch the eye without
    distracting (and keep still with Reduce Motion but for the glow), whether it waits its turn
    behind a note or card, and whether VoiceOver reads it once as it comes.

## Street scenery from the running game

Much of what makes the Embarcadero look like itself is placed by the web game's own scene code
rather than by shared data: the palms and street trees, signal poles and heads, signs, lamps,
benches, bins, hydrants and bollards, the facades and pier sheds along the front, roof detail,
the F-line's track and overhead. (The public art, which it once held too, is drawn from its own
export since Dec 16, and the road wear, whose shader cuts each decal's shape, the Embarcadero's
green bike lanes, the street repairs' worn lines and every other worn lane paint of the game's
(the side streets', the 1800 Montgomery bike lane, the Pier 39 crossing, Marina Blvd's), from the
scene exporter's bakes since Dec 17: a capture keeps a colour, not the wear a shader cuts. Nor
does it take the junction boxes' asphalt since Dec 18: the scene exporter lays the same patches
in the road's own scan from `street-detail.ts`'s `buildMarkingMeshes`, and the captured flat
copy, at the very same height, fought them and showed through in streaks at every junction.)
`tools/capture-scenery.mjs`
takes them from the game itself rather than porting each module: it serves the game with Vite,
boots it in headless Chromium at the Ferry Building, puts the taxi down every 100 m along the
slice's route (and along the park ride's way, and along a held time trial's course where it runs
more than 30 m off the course's line: since Dec 22 the Pier 39 to Ghirardelli trial's 850 m on
North Point St, a block north of the course on Bay St and 105 m off it, past the course's reach,
where the headset's street had had no kerb cars, furniture or side-street paint; 10 more
stations, scenery format 8), and at each stop reads the static meshes the game draws within 75 m of the road
(its street trees within 450 m: below) out of its three.js scene (three's devtools hook; instance culling switched off so every pooled
instance is there). Everything is baked to world space in 150 m chunks, one part per material.
RealityKit has no vertex colours and draws a part per material, so untextured surfaces take
their colour (material colour times vertex and instance colours, per triangle) from one shared
256 x 256 palette image read unfiltered, and a chunk needs one part per surface look rather than
per colour; textured ones fold their vertex colours into a few material colours. Identical
materials are shared and textures re-encoded (JPEG unless they have alpha, at most 1024 px). A
merged mesh's triangle is taken once however many stations sent it (by its kind, material and
corners to the millimetre): the game builds some merged meshes again round its camera, the
buildings' relief of cornices, bays and sills its nearest 36 buildings' (`building-character.ts`
`BuildingDetailLayer`), so two stations 100 m apart had sent most of a street's relief twice,
and until Dec 22 the pack drew 4.05 M triangles of relief where 2.34 M are different ones (1.9 M
triangles fewer in all, the street detail's merged signs and blades among them; the drawn-at-once
most by Ghirardelli fell from 2.38 M to below the test's 2.2 M). Since Dec 30 (scenery format 11)
the relief is held apart in a node under each chunk's (`scenery:<i>_<j>:relief`) and drawn only
while the cab is within 140 m of the chunk's square, as the game details only the nearest 36
buildings within 140 m of its camera (`BUILDING_DETAIL_RADIUS`; a facade that near lies in a
chunk that near, so the headset details at least what the game does): drawn out to the whole
450 m, every station's relief at once was 0.89 M triangles by Fort Mason, and that point broke
the 2.2 M budget. The capture still does not wait for the game's relief to finish building at
each station (it builds a building a frame), so how much relief a capture holds varies a little
run to run (0.60 M to 0.89 M at that point); drawn near only, that no longer moves the budget. Those big merged meshes are cut
to the drive's reach triangle by triangle, and until Dec 22 a triangle went by its middle alone:
the pier sheds' long sides are single triangles whose middles lie far out on the piers, so the
pale shed past Pier 19 (the game's `south-waterfront.js`) was missing and the city's plain brick
building behind it showed instead. A big triangle is now kept wherever any of it is within reach
(7,600 triangles more). The headset draws a long stretch at once in both eyes, so repeated things come at
the game's lighter tiers: palms at its middle tier, street trees at their far level, furniture
and bike stations at LOD1, the roadside lamps without their close-up LOD0 batch. The game
swaps the furniture nearest its camera for close-up models, which the capture leaves out for
the far ones; with the taxi standing at a station, the bins, benches, racks and hydrants within
about 25 m of it were therefore in no capture at all until Dec 15. The capture now serves the
page the game with those switch distances at nothing (the tool's `FAR_MODELS`: six lines of five
game files, each checked to be there exactly once), which added 72 bins, 47 benches, 14 news
racks and 2 bike racks along the course. People,
the Marina trail's cyclists, vehicles, boats, streetcars, effects, decals and custom-shader
surfaces are left out, as are the tile ground, roads and building blocks and the landmarks,
which the scene exporter draws (with tested grounding). `--detail` prints the triangles of
every captured object. `--keep-raw=<folder>` keeps what the page sent and `--from-raw=<folder>`
bakes it again without the browser (15 s), for as long as the game and the tool's page code are
the ones it was captured with.

**The props the taxi knocks over.** The trees, signal poles and signs of the slice are in that
capture too, as the game draws them, so the app has to know which captured pieces are which
prop: where the game's own is drawn the app's plainer stand-in must be left out, and the one
that falls must be the one that was hit. The game answers that itself. Its street layer builds
any one prop alone, about its foot, to tip it over (`StreetDetailLayer.topple` in
`src/render/street-detail.ts`), so at the first station the capture has it do that for each of
the slice's 2,169 props, reads where every piece of that prop stands, and has the layer put the
street back (`resetFallen`). The bake gives a captured piece to a prop when it stands within
2 cm of where the game put that prop's piece (a street tree by its place in the tree layer, a
corner sign's name blades triangle by triangle). A prop is drawn as the game's own only when
every piece of it was captured: 4,045 of them along the course and the park ride (1,627 along
the course alone), the signal poles and signs within about 75 m of the road and the trees within
450 m (834, all within 75 m, before the far trees came in on Dec 17). One caught in part at the
edge of a station's reach is left out whole (79 of them), and
like the props beyond reach it keeps the app's stand-in.

**The far street trees.** The game draws every street tree within 700 m of its eye, the nearest
192 at the near level and the rest at the far one (`src/render/foliage.ts` FOLIAGE_FAR_M; the
street layer hands it the trees of every cell within 1,300 m). Until Dec 17 the capture took them
only within 75 m of the road like the rest, so from Marina Blvd the trees of Fort Mason and round
the Great Meadow, and the tree line behind the waterfront, were not there, and the slice's tree
props past 75 m (717 of them) were the app's plain stand-ins. The capture now takes the foliage
layer's trees from each stop out to 500 m and the bake keeps those within `FAR_TREES_M` (450 m,
the app's `drawM`: a tree further off would never be drawn) of the route: 793 more of the game's
own trees as props (the 717, and 106 within 75 m of the road that stood more than 75 m from
every stop and so were in no capture), and the other trees the layer draws there, at the far
level as every captured tree is. The chunks past the near ones (centre more than 225 m
off the route: 89 of them) hold only these trees, so their bark and leaves take at most two
tints each (`MAX_COLOURS_FAR`; six elsewhere): a few parts a chunk. The pack went from 4.1 M to
6.0 M triangles; the most drawn at once round the cab from 1.57 M to 1.94 M (by the Marina) and
582 to 947 parts. scenery.json `farTreeChunks` names those chunks and `-farTrees NO` leaves
them out (1.81 M and 803 parts then). The palms (42 in the survey) and the signal poles and signs beyond 75 m
are not carried further: the palms come in the street layer's own cells at a far tier the
capture does not take (`PALM_TIER_M`), and the signs would add parts for little seen.

**The street trees near the eye.** The game draws a street tree within 110 m of its eye at the
near level and the 16 nearest within 40 m at the close-up one (`src/render/foliage.ts`
FoliageLayer.update: each held 8 m past its switch, at most 192 near, picked again each time the eye
has gone 12 m; the levels are each variant's own models, `waterfront/street-canopy/tree-crowns.js`:
`<name>_lod1.glb` near, 1,400 to 2,800 triangles, `<name>.glb` close up, 3,900 to 16,600, where the
far level the capture draws is 200 to 400). Until Dec 18 every tree here was its far cards however
near. Now the capture holds every street tree within 150 m of the drive's ways (`NEAR_TREE_BAND_M`,
190 m since Dec 23 for the park's trees: 5,144 street trees now) tree by tree in its chunk's trees
node (`scenery:<i>_<j>:trees`, 278 of them with the park's), and `near-trees.mjs` reads each variant's near and close-up
models with the game's own `readTreeGlb` and bends their leaves with its own `bendLeafNormals` as
`setCrowns` bends each level (read that way, the far level is the capture's far tree to the bit).
near-trees.fcm holds those models (7 variants, 11.7 MB, gitignored like the pack; with the park's groves since Dec 23, 14 variants and 22.5 MB) and scenery.json
`nearTrees` records each tree (its foot, turn, the leaves' and the bark's scale, its tint) and
the colours the trees are drawn in: RealityKit has no vertex colours, so each look (a bark's or a
crown's) takes a few colours from the band's own trees (3 for a bark, 8 for leaves; a triangle's
colour is its first corner's times its tree's tint, k-means weighted by how often each is drawn),
and a triangle the nearest (sRGB error p50 .055, p90 .087, about the facades' tints). The app picks
as the game does (`NearTreePicker`, the same rule tree for tree) each 12 m the eye goes, draws the
picked trees as one low-level mesh made again at each pick, a part per colour (`NearTreesView`;
`NearTreeMesh` places the bark at its own widened scale), and leaves their far cards out of the trees
nodes in place: those nodes are low-level meshes too (`TreesNodes`, `DeferredParts.custom`), where a
tree's triangles turn into triangles of no size and back without the node being made again. A tree
the cab knocks over falls in the model it was drawn in, as the game draws a knocked tree at its
level (`FoliageLayer.setOverride`). Along the ways the most at once is 126 near, 16 of them close
up, 436k triangles (in the Presidio's forest at metre 3,628 of the way to Fort Point, since Dec 29;
369k in Golden Gate Park while the ride went there; the far cards they stand for leave the
scenery). Since Dec 24 the game draws a species with tree pictures (its default quality) softly:
its full, near and picture levels share a tree's pixels in dithered bands round two radii that
ease toward the 24th and the 192nd nearest trees (`src/render/tree-fade.ts` DetailRings), and its
trees past those as pictures (`landscape/tree-cards.js`) out to 1,000 m. RealityKit's materials
cannot dither a tree's pixels by its distance, so the headset keeps the rule above, the game's own
for a species without pictures (at `?quality=low` every street tree: city.js passes
installStreetCrowns `cards: false`), with the far level as models (the capture serves the pictures
never used, `FAR_MODELS`); the drift guard pins both paths. `-nearTrees NO` leaves every tree its far cards (and the trees nodes plain meshes);
`-heroTrees NO` draws the nearest at the near level too. Not carried: the plane trees' near crowns
(23 trees of species 2, which the layer draws from its own prototype, not a model file), the
leaves' wind sway, and a tree that changes level while it lies knocked over keeps the model it
fell in. The desk preview draws them the same way (`preview-scene.mjs`, `--no-near-trees` for the
far cards only): on a park street at metre 3,395 of the park ride (eye -5097.46,70.6,577.4 to
-5107.3,70.2,579.0, fov 70) its 111 trees (16 close up) stand where the game's do, in the same
models; the game's crowns read a lighter, more even green, the leaf look of hardware item 54.

**The model leaves drawn one side, as the game draws them (Dec 23).** The game's tree and palm
models hold every leaf card twice, front and back, wound opposite ways (`tree-crowns.js` hands the
layer its models with `frontAndBackFaces`, and `foliage.ts` `setCrowns` draws their leaves
`FrontSide`; the palms' files, `palm-models.ts`, are drawn as loaded, one side). The capture made
every cut-out material two-sided, so here both copies of a card were drawn on each side, in the same
place: they fought for the pixels, and where the copy facing away won, its normal took the sky's
sheen, so the street trees' crowns read as grey-white blotches on dark green beside the game's even
green (the sweep at metre 2,300). The bake now finds such materials (`twoFacedMaterials`: a cut card
the game draws one side of whose geometry has at least 90 % of its triangles on the same corners as
another) and leaves them one-sided: the street trees' model leaves (4.5 M triangles in the pack, all
of near-trees.fcm) and the palms' fronds (0.25 M), named in scenery.json `twoFaced`; every other cut
card keeps both sides, the generated crowns the game draws `DoubleSide` among them. RealityKit draws
half the leaf fragments it drew. In the desk preview at metre 2,300 the crowns' leaf pixels go from
grey-green (mean sRGB 53/58/53, saturation .31) to 46/51/47, .35 (the game's 29/35/29, .61), the
blotches gone. What still differs is the leaf look: the game keeps 22 % of a leaf's specular light
(`leaf-look.ts`; the palms 25 %), lights the crowns with 30 % of its reflection map
(`envMapIntensity` .3) and adds light through the leaves. The preview with the reflection map at
30 % gives .37, and with the specular cut as well .54; RealityKit's material can add specular
(`specular` is "additional specular", Apple's surface shader reference: unset, it reads 0) but not
take the dielectric's own away, so that cut waits on a custom material (hardware item 76).

**Golden Gate Park's trees.** The park ride's last kilometres run through the game's own groves
(`waterfront/golden-gate-park/groves.js`: each tree a species model at three levels, the full model
within 34 m of the eye, the light one out to 150 m, the lightest out to 560 m and lobes past that,
the distance taken in three dimensions to 0.4 of the tree's height; within 90 m the full and light
levels add a fill, a copy of the light crown turned 1.9 rad, 0.84 as wide, 5 % of the tree's height
lower and darker, `fillMat`; the groves bucket again each time the eye has gone 8 m or a second has
passed, and draw every tree in reach, no limit). Until Dec 23 the capture took each park tree at one
level by where it stood: the light level with its fill within 30 m of the drive's roads, the
lightest further off, so no tree was ever drawn at the full model and a tree 40 m off the road was
drawn at the lightest where the game draws its light model with the fill (at park metre 6,636 the
wood read as flat cut-outs beside the game's branched crowns). Now the capture takes every park tree
at its lightest (the page is served `HERO_M` and `NEAR_M` 0) and holds those within the band, as the
street trees are held (`NEAR_TREE_BAND_M`, 190 m since Dec 23: a tree 150 m from an eye on a road up
to 40 m off it), tree by tree in the chunks' trees nodes (`grove@x,z`, variant `park:<species>.<n>`;
2,466 of them). `near-trees.mjs` reads the groves' rule out of groves.js (`groveRule`, which
fails if a line it reads has changed) and makes each level as groves.js does
(`groveTreePrototype`: the four species' GLBs read with `readTreeGlb` and bent as the groves bend
each level, the eucalyptus made by the game's own `eucalyptus()`); near-trees.fcm holds them beside
the street trees' (22.5 MB with them), the fill in a material of the leaves' colour times 0.62 and
roughness 0.95 as `fillMat` makes it, and a tree's bark untinted (the groves tint the leaves and the
fill, `plain` in the record). scenery.json `nearTrees.groves` records the rule, each variant's
height, every tree's row, and the most the drive's ways have near at once: 316 trees,
15 at the full model, 117 with their fill, 834,278 triangles (park metre 8,720, the distance taken flat from
the road: a little more than the groves'; the mesh's room is 1.07 M corners). The app picks
as the groves do (`GrovePicker`, the same distance, bands and clock) and draws the trees near in one
low-level mesh (`GroveTreesView`) written tree by tree: each tree takes a run of the vertex buffer
and a run of each of its materials' stretch of the index buffer (`SlotRuns`, `GroveMeshLayout`),
so a bucket writes only the trees whose level changed (up to 120 per 20 m in the woods), a frame's
share at a time (120,000 triangles), each keeping its far cards or its old level until it is written;
a run given back is turned into triangles of no size. The mesh is made once with room for the most
along the ways and half as much again, and made again larger if that is ever not enough. The trees
drawn near leave their far cards out of the trees nodes in place, as the street trees do.
`-groveTrees NO` leaves the park its lightest trees. In Node the groves' own module runs on the
pack's trees (`tools/game-groves.mjs`: createGroves with the pack's ground under each tree, its
models read from the GLBs, its clock the caller's), and along the park ride from metre 6,200 to 7,000
its picks, places, fills and tints are ours tree for tree (`near-trees.spec-node.mjs`, and
`reference-groves.json`, which the kit's `GroveTreesTests` replay). The desk preview draws them the
same way (`--no-groves` for the lightest only): at park metre 6,636 (eye -6559.5,72.15,2464.4 to
-6579.5,71.75,2465.6, fov 90) its 77 park trees near, 3 at the full model and 22 with their fill,
stand as the game's, the tall broadleaf on the left forked where the game's is, the crowns clumped
where the lightest level was flat cards (`/mnt/project-files/visionos/park-groves-game-vs-app.jpg`);
the leaves still read greyer than the game's, the leaf look of hardware item 76. The lightest level the scenery holds past the band keeps its chunk's two tints a chunk;
hardware item 51 asks whether the frame holds. The park's people, dogs and games (`park life`, all moving) are left out of
the capture as the course's moving people are; the core runs them and the app draws them on their own (the groups in the
parks, above).

Standing props cost nothing more to draw: their triangles stay in their chunk's parts. The
parts of a chunk that hold props (sign faces, bark, leaves, a signal's kit: materials that are
nearly all the props' own) are a node under the chunk's, `scenery:<i>_<j>:props`, and its
`extras.props` lists each prop's foot and the stretches of each part's indices that are its
triangles. When the taxi knocks one over, the app builds that node's mesh again without those
stretches (81,000 triangles at most, now that lamp posts and bins are held there too; the rest
of the chunk is not touched) and stands the prop's own triangles at its foot as a model on the same materials, which
goes over as the game tips it: 0.75 s, to 85°, about the level axis across the push. Props
knocked in the same frame share one rebuild, and a new drive stands them all up again.
788 props can be knocked over this way; the other 46 drawn are kerb signs that
share a post and faces with another sign, and go over as that one.

**Lamp posts, bollards and light furniture.** The game stands these in its scene code, with
the page's kerbs and loaded models, so the capture is also where the drive learns of them: the
bake names every instance of the lamp batches (mast, Marina lantern, the Ferry Building's twin
pendants), the granite bollards and the far models of the bins, benches, news racks and bike
racks within the corridor, by what it is and where (`lamp@-1012.4,-1224.9`), and `scenery.json`
lists them under `furnishings` with each one's place, a lamp's style, and a light thing's kind
and turn. Lamp posts and light things are held in their chunk's props node exactly as the props
are, so the app lifts one out the same way when the core says it fell or moved; a props node
now holds the liftable things' triangles and nothing else. Checked against the game where its
placement can run in Node: the bollards are `crossingStones`, and every lamp post stands on one
of the roadside's planned places. The street furniture kit's benches, bins and racks are held
the same way under the knock keys the slice gives them (format 10), matched to the slice's
record by kind and place to 2 cm; its cabinets, planter and shelter stay in the chunk's mesh.

**Fewer draw parts.** The game tints every street tree, and a far tree's trunk is about fifty
triangles, so a part a tint drew the trunks of one stretch in hundreds of parts: at the busiest
place 470 of 941 parts were bark, for 2% of the triangles. A part under 400 triangles now takes
the material of the nearest tint of the same look in its chunk when one is near (within 0.2 in
sRGB), from the largest down, so a kept tint keeps its colour: a light and a dark trunk stay
apart and a red news rack stays red. The most drawn at once went from 941 parts to 569, and
the pack from 1,464 materials to 749.

`scenery.json` is committed and records the git trees of the game files it was captured from
(`--check` fails when they change); `scenery.fcm` is not committed. CI captures it on Linux and
hands it to the Mac jobs; the Xcode pre-build step captures it when missing (it needs the repo's
Playwright Chromium; without it the app runs without the scenery). The app draws a chunk while
its square is within `drawM` (450 m) of the cab. Since the park ride came in (Dec 18) the app also
makes a chunk's meshes only as the cab comes near it and frees them once it has gone: a chunk is
wanted within `drawM` + 150 m of the cab, its models made nearest first and at most 120,000
triangles a drawn frame, and let go once the cab is 150 m further off again (kit
`ChunkStreaming`, `DeferredParts` in `FCMeshRealityKit.swift`; app `ChunkStream`). The city's
blocks and road squares are made the same way. A new drive makes everything wanted round the
cab before its first frame (the log says how many models and triangles, and how long it took);
the materials and their pictures are made once at load and kept. Before, every mesh of the pack
was made at load, which the course alone could afford and the course with the ride could not. The course
was 5.96 M triangles in 185 chunks; with the ride the pack is 18.1 M in 543 chunks, 282 of them
far trees alone, a 1.39 GB file (a capture takes about 34 minutes here; `--keep-raw=<dir>` keeps
its stations, 1.1 GB, so a change to the bake alone is a minute with `--from-raw=<dir>`). The
Node test prints the most drawn at once and where, along both ways (2.05 M by the Marina at route
metre 4,575, where it was 1.94 M before the ride's scenery past the line came into reach; 2.12 M
at park metre 8,000 in Golden Gate Park; 1,217 parts at most, among the Marina's street trees at
park metre 775) and holds it under 2.2 M triangles and 1,300 parts. Whether that keeps 90 Hz in both eyes is for the headset to say
(items 1 and 3 above); the kerb cars' far form past 170 m, as the game has it, and lighter
stand-ins for the game's parked car models and litter bins would be the first things to make
if it does not.

**The street life's kerb cars and facade pieces.** The game draws these in two batched meshes
(`street-life:near` and `street-life:far`), which the capture's reading of plain and instanced
meshes had skipped. At each station the page now also returns the street life's own records
of the cars standing within reach (once every kerb there is planned; a car something had
shoved would be left out and counted, and none was) and the near batch's other instances, the
facade pieces, with the kit's geometry and look once. The bake draws the facade pieces into
their chunk as plain triangles, and each car into a node of its own kind under its chunk's:
`scenery:<i>_<j>:kerb`, or `…:kerb-course` for a car the opening race keeps off its street
(asked of the drive core itself at a race start, so the pack's split is the core's). A kerb
node lists its cars as a props node lists its props, so a shoved car lifts out the same way.
`scenery.json` (format 4) lists the cars under `kerbCars` in the game's own terms (id, body,
place, angle, pitch, size, paint, scale) and counts the stations and pieces under
`streetLife`: 1,123 cars in 77 nodes (212,754 triangles), 408 of them the race's, and 1,085
facade pieces, from 51 of 51 stations. Because the game plans kerb cars round what else is
parked or passing at that moment, two captures can differ by a car, so the checks hold the
pack to its own record and the record to the game's rules, never to a fixed list.

**The colours of the game's own shaders.** Many of the game's models recolour their materials in
the shader (`onBeforeCompile`): Pier 19's stone keeps a seventh of the stone scan's yellow-brown under
a pale mineral coat (`embarcadero/pier-nine-south.js` `applyPierNineStoneCoating`), 640 Davis turns
the pressed-brick scan's clay red-brown, the bulkheads darken their reveals and vestibules, Jefferson
St's setts are drawn grey over a white material, and so on through some sixty modules. The capture
reads a material's colour, picture and vertex colours, which is what the material holds before its
shader, so on the headset Pier 19 stood khaki where the game draws it pale grey.
`tools/capture-shader-looks.mjs` runs the game and stands the taxi at the building cuts' 52 stops;
at each it draws every model there whose material has a shader edit of the game's (at most six
models a material; not the tiles' own buildings, which the facade capture draws), alone, flat on
from five sides, once through the game's shader and once through the material's plain one, each
stopped where the light would begin and writing the colour handed to the light over the material's
own colour and the vertex colour. The game's over the plain one, summed over the pixels both drew,
is the material's tint; and for a material with a picture, the same two draws of a window of the
picture's own texels, a texel a pixel, give a colour fit from the picture's texel to what the game's
shader makes of it (a 3 x 3 matrix and an offset, least squares, its gains held within four so a
channel the picture hardly has cannot turn its grain into blotches, the offset free so a shader that
paints over its picture is fitted too; used where it explains the texels clearly better than the
tint: Pier 19's coat misses by 0.016 where one tint missed by 0.149; `Scenery/<id>/shader-looks.json`,
committed, `--check` in the Node job). Before the bake, `capture-scenery.mjs` `lookPictures` copies
each such material's picture with every texel put through its fit (in Chromium: the pictures are
the page's JPEG and PNG), and the bake lays the tint on the colour of each material without a
picture (held within one). A single tint each was tried first: it lost every look paler than the
picture (a white material cannot be brightened), Pier 19's coat among them, and would have turned
640 Davis's mortar purple. `scenery.json` `looks` records the looks file's hash (`--check` fails
when it changes), the materials it recoloured and the pictures it made.

## Known gaps in this first slice

Brought up to the web game of Dec 31 (main 9ba7b914), the headset does not carry yet: the race's
roof rockets (X and Y fire, the hit lines, health and the missile warning; the game arms them on
every course but the opening race, `ROCKETS.offCourses`, and fires none until its wreck physics has
loaded, `race/rockets/index.js` "no rockets until the engine is ready": that is Rapier compiled to
WebAssembly, which JavaScriptCore runs only with its JIT (WebKit bug 261403), and an app on the
headset has none; so
the Fisherman's Wharf race here runs as the game's does when that engine cannot load), the Foschia
Spider as the player's default car (the taxi is kept, as the drive is a cab's), the list's other
missions (`race-end/`: the list after the opening race with its getaway, the list after a course
race with its result card and both lists' challenges close by with "Start now" are carried; the
runaway robotaxi, the bomb on board and the Alcatraz heist each lead across the city, a two to
four minute chase at 60 mph, two-mile straights from Ocean Beach and Van Ness Ave, the way over the
Golden Gate Bridge, far past the streets the drive's slice holds), being thrown from the
car in a hard crash (`bail/`, on foot: the headset keeps the rider seated, with no forced head
motion), the cab's paint, glass, brightwork, rims and trim reflecting the street around it
(`street-capture.js`, a live cube the game renders since Dec 30, `street-shine.js` `liveMirror`:
RealityKit lights them from the sky's image only), the body's soft shade where less sky reaches it
(`car-finish/body-shade.js`: a shade per vertex worked out in the page, read by a shader patch
that RealityKit's materials cannot take),
the daily shift's stake with Dax, the wharf's west street stalls,
a car's rollover drawn, the camera-led traffic viewer, the newer tile
corrections in `city.js`, the cable car
track's painted band at high quality (`track.mjs` `trackBand`: drawn as the game's plain strips of
its low quality), the cable car's riders on the nearest car,
West Bluff's shop door drawn swinging (the
scenery shows it shut; the leaf's circles do swing, and its visitor walks), the playground's jumps from the ramp trucks (the Old Mason
truck's deck is ridden and its chassis met since Dec 31; the East Beach truck stands past the slice), the relics' beams,
the wild plane and whale, the robot uprising's effects, and the trainer's Strava clips (the page films its own canvas). The cab's own
sound now plays the bank's loops and the NOS's bang, jet and purge as the game does, but not a gear
change's click (the taxi has none).

The bottle's label and the banner's word were captured on Linux, so their typeface is that
machine's stand-in for the "Arial Black" the game names, and the name tags' is Inter where the
game names `system-ui` (re-run `capture-race-art.mjs` on a Mac for the Mac's own). A tag turns to
face the eye, where the game's sprite lies in the screen's plane. The bottles' far beam and road
ring are see-through colours where the game adds their light. The start chimes are the race's own
sound, as in the web game (it has no NOS burst or drift sounds either); Dax's lines are
captions only, as in the web game: none of his 110 lines has a recording yet
(`waterfront/voices/VOICES.md`), and the app has no player for them when they come. Of the contact sounds the recordings, the sign's rendered knock and the grind of a wall or a panel scraped along are carried, and the
game's quiet thump under each recording is not. The grind is four loops a material where the
game's voice moves smoothly with the speed: its band can be up to about 9 % off between steps,
and its knock is one of four renders where the game throws the dice each time.
The sign's knock is one of five rendered takes, so two signs struck at the same speed sound
alike where the game varies each a little. The pavements' people walk beside the race only
when asked (`-racePeople YES`). Your best run's ghost is raced; the leaderboard's (the next
driver ahead, the course leader) and posting a time to the board are not, as the game's opening
race asks no board, and the tag's words are drawn in the system font on the device, not
captured from the page. The turn line is read ten times a second with the rest of the dashboard, not
every frame. The rival cars have
no head or brake lights (the game lights none on its tiered rival cars either; only
Moss's taxi and Dax's Riptide Spider, which the game draws as cabs, have lamps there), and a rival changes model at
32 m and 120 m with no hysteresis, as the game's race does (the fleet's own tiers hold 3 to 6 m).
The fleet's vertex colours on the mapped paint are drawn at three levels of shade, so where the
dark cladding meets the body the game's blend across a triangle (one in eight of the paint's
triangles) is one middle shade here.
Your cab's glass is a flat .19 see-through layer: the game's `finishGlass` shader also turns it
opaque toward grazing angles and gives back the reflection that blending dims, which
RealityKit's material cannot run.
The race's seated drivers keep their hands where the wheel is straight, as the game's do: only
`main.js` poses the player's own cab's occupants with the steering (`occupants.update(dt,
{ steer })`); `field-game.js` and `race/index.js` seat a rival's driver and never pose them again
(Dax's ride's own occupants are updated with `steer: 0`), so in the game too a rival's wheel
turns under still hands.
The tyres' marks are the game's rubber and its prints in soft ground; the turf, sand and mud a
tyre lifts there are drawn since Dec 23 (above, "The soil the tyres throw"), posed once a tick.
The spray off wet paving (the drive is always dry) is not carried. A controller pulses as the
game's does only while it drives: a touch on the panel or a key stops the pulses until the stick
or a trigger is used again, as main.js's `gamepadDriving` has it.
The race's fans: the game draws only those in its camera's view and swaps in skinned bodies,
with contact shadows, for the nearest within 32 m (25 m on its light setting); here the nearest
are drawn all round the cab (the rider can turn to any of them) and so are the bodies, a fan in
a printed look stays the figure (the game fits the print to the body), and the figure's two
middle pieces and each body cast the system's soft grounding shadow. Each fan is posed every
other tick where the game poses each every frame (its bodies beyond 12 m every few frames; here
every body follows its fan's row), stands on the stone top its plan found (not `main.js`
`footSupportHeight`), and measures its distance from the cab, not the camera. A limb's piece is
drawn as the mirror of the game's (its basis is left-handed; RealityKit needs a turn), which for
its eight-sided tube is the same shape. The fire hydrants hide no fan here: the game's furniture
list has them, the drawn knockables the core reads do not (about 5 of the cast stand where a
hydrant would hide them). The cards' type is the system's black weight where the page's is its
`sans-serif`.
Dax's tag is drawn over everything in the game (its sprite does not test depth); here it is a
quad like the others, hidden behind what stands in front of it.
The parts of the game's taxi lighting on Moss's and Dax's cars that are shader code or run-time
lights (the lenses' bulb pattern and hot core, the glass's edge reflection, the LED banks' spill
under the bumper) are not carried; their lenses glow evenly (the lamps' flares are). A
rival past 420 m keeps its lamps' levels in the game (its view is not updated) and is stepped
here; it is not drawn either way.

The walkers of the side streets and the market: a walker is handed on only from the squares of
kerbs whose walks the slice lays out as the whole city does (311 of the 609 the drive can stream);
the rest are stepped but never drawn, heard or shoved for (all more than 92 m from the cab so far).
14 bike-share stations and 26 café patios that the slice would place otherwise are left out, all
far off the course. The page updates the patio and bike-share layers once a drawn frame with its
camera; here once a tick with the cab. A patio model's load, which redraws the page's layer, is not
carried. Of the patios by the course the six by the Ferry Building, 19 to 85 m off the line,
fail the layer's probes and stand nowhere, the one on Bay St (29 m off) too; Hillstone's six
terrace tables stand, and the cab knocks them over (since Dec 31, CORE_VERSION 77). A patio group
that comes apart would be offered whole here; none stands by the course. The view's
pauses and gestures for them are not carried: the figures walk, idle and talk only.

The dogs and pigeons: the view's list of those the pigeons step off from is all round the cab
(the game's is what its camera sees); they are posed once a tick, not once a drawn frame, and a
new drive starts their clock, strides and flocks again (the game's view keeps them across a
restart). A dog in sight is mixed at its own trot's weights as the game's shader mixes its keys
(since Dec 23; one waiting for a mesh of its own shows the nearest of 33 made poses), and a
pigeon shows one of its 2 poses, standing or pecking, which are its every pose. The view would take coat maps from a textured dog file (its comment
names `walking-dog.lod0.glb`); it loads the flat `walking-dog.glb`, which is what is carried (the
exporter stops if that file gains coat textures).

The bay's boats: posed once a tick, not once a drawn frame (the kit mixes them between ticks);
the game's camera for the far boats' grow is the cab's eye here (the page's is its chase camera).
Each boat's wake is drawn (below, "The boats' wakes"); not drawn: the boats' and the float's lamps
the game lights after sunset (the drive is by day). The cove's
catamaran (ferries/index.js) is never within its 1,750 m of the course and is left out.

The air taxis: posed once a tick (the kit mixes them between ticks), the camera for the view's
picks the cab's eye (the page's is its chase camera); the low-graphics fleet is not carried.

The public art: its levels picked once a tick, the cab for the game's camera; not carried, the
shaders the game adds to the ribbon's paving (wear near the Ferry Building, its seams) and to
Coralee's metal and glass (`coralee-finish.js`: hammered panels, the enamel's lozenges), which
show here as the meshes' own colours; the frame's light and the ribbon's glass give no light by
day, as in the game. The gallery's Rainbow Falls pond and its other works are far from the course.

These are wired in the web game's scene code rather than in shared modules, so the slice does
not have them yet (hydrants are in no car's way in the web game either): Pier 39's shop door
leaves (40 m and more off the course), the lens pattern of the traffic's lamps and their headlamps' lenses, the
cars of the Pier 45 court's car park, the kerb cars' lighter far form and the close-up glass and
lamps of those drawn whole,
the driver seated in one of the Marina's two show cars, night
lighting, and the city beyond about 1.1 km of the route (only the landmarks stand out there).
Taxi shifts, as far as they go: the stop's column of light is blended where the game adds its
glow; the seated rider looks about as the game's does but is otherwise still, as the game's is;
the rider is seen getting in and out through the open taxi's rear door as the game's
boarding poses them, getting in blended out of their walk as in the game, but steps off into the
walk without the game's 0.35 s blend (`boarding/handoff.mjs` seedWalker); a rider hailing within
the near bodies' reach waves as the game's do, one farther off is a figure; the game's seated driver is not drawn (the headset's wearer is the driver); a
dispatched rider on empty pavements (`-people NO`) is never drawn, as the game's are not
without its crowd. A shift books only rides over the course's streets; the game's ride on to
Golden Gate Park comes only after a paid opening run, as in the game.

Shader effects of the web game (palm leaf translucency, wet roads, window lights) are not
carried into the scenery's materials. Of the ground's surfaces the road's asphalt, the pale
ground's paving and the sidewalks' poured concrete are carried (below); the scenery's own pieces
in that concrete (the harbour's decks and copings, the forecourt's apron) have its colour but not
its slabs. The desk preview's sky is rotated (preview only).

Away from the course the game corrects a few drawn tiles further as they load, and the export
does not: the ground round the Coit Tower loop keeps its 10 m triangles where the game redraws
it on a 2.5 m lattice (its heights at those 10 m corners are the game's), and the road is not
lowered at the Third St crossing in SoMa or lifted onto the Third St bridge's deck. A guard test
holds the route more than 300 m clear of the last two.

The road is the game's asphalt: the city's tiles put a scanned 1K asphalt
(`public/textures/surfaces/asphalt_*.webp`: albedo, normal, occlusion-roughness-metal) on every
road ribbon and junction patch, 3 m a repeat in world metres, in `src/render/surface-textures.ts`'s
shader. `capture-surface-scans.mjs` decodes the scans in Chromium as the game does and makes the
three pictures that shader reads where it lays the scan in full (the albedo over the scan's mean,
held to 0.25..2 and mixed in at 0.85; the slope at 0.55 over a height held at 0.2; occlusion 0.4,
roughness 0.54..0.98, metal under 0.05), committed in `Resources/SurfaceScans`; the export lays them
on the six road colours the game lays the whole scan on (the seventh, a light brown, has none in
the game either), the road's own colour as the tint. Not carried: the road shader's own grain, its
fine aggregate and hairline cracks (world-space noise with no repeat), its flat shading, and the
scan's lighter hand on the 191 road corners below 0.45 m, by the water.

The pale ground (the promenade, plazas, pier aprons, the olive verges) is the game's paving: its
ground shader lays 1.5 by 2.0 m slabs in running bond with joints, a tone for each slab and a fine
grain (`src/render/materials.ts`), and the concrete scan goes on top, each slab reading its own
patch of it, turned half the time, from the game's own hash of the slab (`surface-textures.ts`).
That has no repeat in the game; here `capture-surface-scans.mjs` bakes it over a window of 4 by 4
slabs (6 by 8 m, 7.8 mm a pixel, the scan and the joints averaged over each pixel) that repeats,
for the two shares of paving the ground colours take (the pavements about 0.94, the verges 0.7;
each colour takes the nearer, and its own warm cast is the tint's), with the joints' relief and the
scan's slope in one normal picture. Not carried: the ground's broad grain (6 m noise), the paving's
fade with distance (the pictures' mips average it instead), the scan's lighter hand on slopes.

The sidewalks and kerbs are the game's poured concrete. The game draws its strips
(`roadside.js` `createCurbView`) in one material, `harbor-grade/concrete.js`: the deck colour
`#b8ac9a` times a shader with no picture, in the strip's own metres (along the street, across from
the kerb line) and in world metres: saw-cut slabs every 1.83 m along by 2.44 m across, their joints
jittered, skewed and wobbling, every fifth a wider expansion joint, the walk's first joint 0.5 m in
from the kerb line, each slab its own pour (tint, a few repaired or soaked), a broad wash and a
warm or cool cast, aggregate, a trowel cloud, broom grain across the walk, stains, spots and a
hairline crack in some; the kerb faces the same pour at 0.9; and on Marina Blvd's 6.25 m walk wide
panels (3.65 by 3.05 m) with the concrete scan scored over them in 1.52 m flags; and on the Ferry
Building forecourt's 82 strips at the start (`street-fixes/forecourt.mjs`: their feet lowered to the
plaza, their tops the ferry paving) the concrete scan at 2.85 m with its wear at 7.1 m, a cool cast,
darker at the kerb's edge, each slab's pour changing at its own cuts. (The strips'
vertex colours, `curbs.mjs` `CURB_COLORS`, are not read: the app's old kerb stone and its paler
seam every sixth strip were never the game's.) `capture-surface-scans.mjs` bakes that pour line
for line (`sidewalkPictures`) over windows that repeat along a strip: the ordinary walk's 20 slabs
(36.6 m, 7.5 mm a pixel), Marina Blvd's 10 panels and 24 flags (36.5 m, 1 cm) and the forecourt's
10 slabs (18.3 m, 1 cm), with what the
game reads in world metres read in the strip's here, each frequency rounded to whole repeats of the
window and each slab's hashes by its number within it, so a window has no seam; the relief
(`hgBump`'s height, doubled) is a normal picture. The export lays a window along each strip by the
kerb point's `s`, as the game's `slab.x`, its uvs turned (not mirrored) on a strip whose across
runs to the left of its along, so the normal picture reads the right way round on both sides of a
street; the faces read the deck's picture at their edge, without relief. The forecourt's strips
are lowered at their feet by `finishFerryCurb` itself, run on the exported vertices. Away from the
forecourt the game keys its slab tints by the nearest joint's number, so a tint changes halfway
across a slab, as it does here.
Both the city's file and the side streets' carry the deck's pictures; the app makes one texture of
them (`FCMeshBuilder` shares a texture by its picture's bytes across the files it reads).
Market St's brick walk (44 side-street strips from the Ferry Building to x = -2300, three of them
in sight of the start) is the game's own paver picture (`pier39/plaza-pavers.webp`, which
`roadside.js` loads and `concrete.js` lays past the first 0.22 m from the kerb line, in world
metres over 3.2 m, its colour times (.94, .72, .62), its luminance a 4 mm relief, roughness .93):
`capture-surface-scans.mjs` keeps the decoded paver's bytes as the colour picture (2048 square)
and its relief as a normal picture at half that size; the export cuts each brick strip's top at
0.22 m, the pour on the kerb's side, and lays the brick at (x, -z) / 3.2 m as the ground's paving.
Not carried: Howard St's setts (9 side-street strips, drawn as the ordinary walk); the material's
dimmer reflection of the sky (`envMapIntensity` 0.3); the faces' relief; the pour's lack of repeat.

The road wear is the game's own (`waterfront/street-repairs`): the 829 decals `paint.mjs`
`roadWear` lays on 13 Embarcadero and Jefferson St edges (538 oil lines down the lanes in 12 m
pieces, 208 asphalt patches, dark and pale, 54 manholes, 13 drain grates at the kerb, 16 faded old
crosswalk bars), as the very quads main.js's `addStreetRepairs` makes (index.js `decalMesh`, run by
the export on the drive's world: on `roadGround` + 0.2705 m, manholes and drains 1.2 mm higher).
`wear.mjs` `decalMaterial` makes each one's shape in its shader (a ragged edge, a studded lid with a
bright rim, slots in a frame, an oil line soft across and mottled, old paint worn through) from the
decal's own metres and noise in world metres; `road-wear.mjs` runs that shader texel by texel over
each decal's own patch of one 2048 by 1320 atlas (an oil line at 8 cm a texel, a patch at 4 cm,
the faded bars at 2 cm, manholes and drains at 1 cm), a colour picture and an opacity picture, and
the city's `wear` layer lays it in three looks: plain, and the manholes' and drains' metal (.55,
.45), roughness .86, see-through by the opacity picture (`FCMesh` `opacityTex`, which the app
reads raw with its value in every channel, as the tyre marks' is). The scenery capture leaves the
game's own wear mesh out: it had kept each decal's colour at full opacity, so the oil lines were
solid black bars down every lane. Not carried: the shader's `fwidth` softening (a texel's width
here) and the GPU's own `sin` in the noise's hash (the pattern is the game's in kind, not texel
for texel).

The road's paint is worn as the game wears it. The route's lane stripes (main.js
`addRoadMarkings`, see-through at .92) and the junctions' crosswalk and stop bars
(`street-markings.ts`, worn by `city.js` `paintForCell`) both go through `road-paint.js`
`wearPaint`: a 1 m paint film laid in world metres whose alpha is a durability, the paint kept
where it passes a threshold that a slow noise in world metres moves about the paint's wear (the
stripes .2 give or take .22, the bars .26 give or take .24); the film's colour multiplies the
paint's, its roughness replaces it, its occlusion darkens the sky's light and its normal tilts it
(.55). RealityKit has no shader to take a threshold per pixel, so `capture-road-paint.mjs` decodes
the film in Chromium as WebGL uploads it and keeps it thresholded at 16 levels (.02 to .50, the
shader's `smoothstep` with its .03 floor, the film's 1024 texels averaged four by four to 3.9 mm)
as a 4 by 4 atlas of 1 m tiles, with the film's colour, normal and occlusion-roughness in the same
places; the export cuts the stripes into half-metre squares of the world and the bars into metre
squares (each of the game's quads whole, its corners' own normals carried along), each piece
reading the tile of the level the game's noise gives its square's middle at its own place in the
metre, (x, -z) as the asphalt reads its scan (`wornPaintPart`). The stripes' 2,100 triangles
become 39,000 and the bars' 32,600 become 122,000; the city file grows by 16 MB. The shader evens
the chips out farther off (`paintFar`: once a pixel spans more than 4 mm of road the cover moves
toward `1.05 - paintWorn`, wholly by 3 cm), so a stripe or bar a few metres ahead reads as an even,
slightly see-through coat and only the paint near the eye shows its chips. A picture's own mip
levels, averaged, would keep the film's blotches to the horizon, so `capture-road-paint.mjs` makes
the opacity's levels itself (`paintOpacityMips`): level L, which the GPU reads where a pixel spans
2^L texels, is the film's durability averaged over that texel and put through the tile's
threshold, as the shader thresholds the film its GPU has already filtered (so a chip wider than
the pixel stays a sharp hole and a finer one fills, where averaging the worn picture, the bake
before Dec 18, turned every chip a pixel spans grey), then moved to its level's far cover by
`paintFar` at that span (level 1 by .06, level 2 by .41, level 3 on wholly), down to a pixel a
tile so no level mixes two levels of wear. The city file carries them as `opacityMips`, and the app makes the paint's
opacity one texture from them (a RealityKit `LowLevelTexture` filled by one blit; `-paintFarFade
NO` lets RealityKit average its own), read by the larger of a pixel's two spans as the game's
`length(fwidth(uv))` measures it. A desk preview of the 1800 Montgomery bike lane beside the
game's own picture showed the same chips within a few metres and the same even green beyond.
Not carried: the ragged bite the shader takes out of the paint's edges (up to 3 cm where the film
is thin), so the edges are straight; the crosswalks' shade apart (the bars take their mean colour,
as before); and, as with the road wear, the GPU's own `sin` in the noise's hash. A desk preview
beside the game's own picture of the crosswalk at the Ferry Building showed the same chipped,
streaked bars.

The rest of the game's lane paint is worn the same way, as the stripes (wear .2 give or take .22,
see-through at .92): every other mesh the game paints in `fc:lane-paint` comes from the game's own
modules run in Node (`export-scene.mjs` `gameLanePaint`): markings.js
`createNeighborhoodMarkings`, the side streets' 250 m cells it puts up round the cab, stepped
every 100 m along the course, the park ride and the held trials' courses (since Dec 22: North
Point St's lane lines on the Ghirardelli trial), every cell
kept (the game keys a street to the cell of its middle point and drops the cell once its camera
is two cells off, so a long street loses its lane lines while the cab is still on it: Park
Presidio Bypass Dr's last 150 m, from ride metre 7,640, has none in the game; the headset keeps
them, a difference of choice); street-fixes' `addStreetFixes`
(the Embarcadero bike lane at 1800 Montgomery, white lines and its green `#4f9a63`, and the Pier 39
crossing and lane lines) over the side streets' kerb stream as main.js gives it; and Marina Blvd's
lane paint (`createMarinaBoulevard`). Their triangles within 75 m of the road (the capture's reach)
join the route's stripes in the `lanes` layer, white, gold or green by the game's own vertex
colour, and the scenery capture leaves every `fc:lane-paint` out (it had kept 1,080 m² of it flat).
The layer holds 1,860 m² of paint in 77,000 triangles (the route's own stripes alone had made
39,000).

The Embarcadero's green bike lanes are the game's own (`waterfront/street-repairs`): the 934
green stripes `paint.mjs` lays for the northbound lane, the plaza's lane (since Dec 24) and the
Don Chee pocket, beside
the first 2 km of the course, as the very quads main.js's `addStreetRepairs` makes (index.js
`greenMesh` over `paintGeometry`: uv in the stripe's own metres, across from its centre line, +
toward the kerb, and along). `wear.mjs` `greenLaneMaterial` wears them in its shader from noise in
world metres: paler along two wheel lines with the asphalt showing through in spots, darker toward
the kerb and its drains, a mottled film and chipped edges. `green-lane.mjs` runs that shader texel
by texel (3 cm) over each stripe's own patch of one 2048 by 2040 atlas, colour and opacity, as
`road-wear.mjs` does for the wear, and the city's `bike` layer lays it see-through (roughness
.78). The shader also looks at how far off the paint is (close up the chips and bare spots in
full, far off a clean edge and fewer bare spots); a picture has one look, here the one the cab
sees about 8 m ahead (`length(fwidth(w))` = 4 cm), the mips averaging it further off. The street
repairs' other paint (the lane's white lines, buffer hatching and stencils, the Don Chee arrows,
the Pier 35 crosswalk and stop line, the red kerbs; 899 m², index.js `paintMesh`) goes through
`wearPaint` like the route's stripes (wear .18 give or take .22, see-through at .94), so the
export cuts it into metre squares over the same film (8,300 triangles become 30,000). The scenery
capture leaves both meshes out: it had kept them flat, the green whole and unworn. The city file
grows by about 9 MB.

The game paints a double yellow down the middle of every road ribbon 8.5 to 15.5 m wide, the
Embarcadero's own carriageways among them, from about ten metres off (`waterfront/city-air/
shaders.js` `ROAD_AIR`, in the tile roads' own shader; the waterfront cuts that shader's grey
centre dashes and pale kerb strips, `city/surface.js`, so those are not drawn). Per pixel, two lines
.04 to .15 m either side of the ribbon's middle (u .5 of its kerb-to-kerb uvs), from 9 m along,
filtered over the pixel's own width, times .85 `smoothstep(.1, .22, px)` with px the pixel's
footprint on the road: none close up, the lines' share of their pixel far off, in (.62, .42, .07).
`road-air.mjs` cuts each of the two lines as a band of its own down each such ribbon from its
triangles in their uvs (the drawn ribbon's, draped where the drape cut it: the export now carries
the uvs through `drapePavement`), 2 cm over it (under the junctions' patches and the lane paint, as
the game's lies in the road under them), in the city's `air` layer. Each road triangle cuts its own
piece of a band; pieces of a line that meet edge to edge are then joined (`mergeBands`) where the
whole stays convex once corners within 1 cm of their neighbours' line are dropped, the road under it
is flat to 3 mm and it spans at most 60 m, and only then lifted, so joined corners stay shared: a
straight, even run takes one quad a line. 140,000 triangles on the slice (234,000 unjoined); scene.json
records how many joins each test refused.
The lines' edges are geometry, so far off a pixel's share of a line is its multisampled coverage, as
the game's filtered cover. The bands' see-through picture, 4 by 128 texels at 32 a metre, holds only
the fade: each mip level L the game's fade at a footprint of 2^L / 32 m all over (nothing at levels
0 and 1, .85 from level 3, 25 cm), so the GPU's own choice of level from the pixel's footprint gives
the game's fade-in (as the paint's far fade, one `LowLevelTexture`; with `-paintFarFade NO` the
bands show nothing). A first try with one strip half a metre wide whose picture held the lines read
as a soft smear far off: its coarse levels averaged the lines and the gap into one.

The same shader darkens the far road: `diffuse *= 1 - .24 smoothstep(.05, .45, px) (1 -
smoothstep(.2, .45, lum))`, where lum is the colour's brightest channel, so asphalt (every scanned
road colour is) up to 24 % darker from about 5 cm a pixel to 45 cm, and pale paint not at all. The
app bakes it into the asphalt scan's own mip levels (`road-air.mjs` `darkPictures`): each level the
one before averaged 2 by 2 in linear light, times 1 - .24 `smoothstep(.05, .45, px)` at the
footprint the level stands for. A road is read with 8 samples along a pixel's long side
(`FCMeshBuilder.Options.anisotropy`), so the GPU picks level L where that long side is about
texel 2^L 8 (the scan is 3 m over 1,024 texels): level 1 not darkened, 2 by .8 %, 3 by 6.6 %, 4 by
22 %, 5 on by 24 %. Only the tiles' own road ribbons with kerb-to-kerb uvs wear them (materials
`road-N-air`, the game installs the shader on those alone); the junctions' patches, the freeways
and the roads without uvs keep the plain picture, as in the game. Swift makes the picture with
those levels as one `LowLevelTexture` (`FCMeshBuilder.mippedColour`, 16 bits a channel holding
linear light, so no sRGB picture and no half floats, which the Intel Macs' Metal lacks); with
`-paintFarFade NO` the road takes the plain picture with mips the GPU makes. No extra geometry.

Close to the eye the road shows its saw-cut repairs as the game's do. The game's road shader
(`waterfront/city/asphalt-wear.mjs` `installAsphaltWear`, on the tile roads, the junctions' patches
and the freeways) lays a patch in most 10 m squares of the world (`fcRand(cell + 17) > .24`): a
rectangle 0.7 to 7 m long with cut corners, turned along the waterfront or the city grid, its edge
wobbling with the road's grain noise, filled 13 to 35 % darker and sealed round its edge by a darker
line, all of it gone once a pixel spans more than 16 cm of road (`1 - smoothstep(.055, .16, px)`),
and only on flat asphalt (the vertex colour's brightest channel under .08, its channels within .015
of each other). `tools/road-patches.mjs` works out every patch along the course, the park ride
and the held trials' courses from the shader's own numbers and hash (its noise in 32-bit floats, as the GPU's: on Chromium's
software GPU, running the shader's own lines, all 16,384 cells' seeds came out the same bit for
bit and the patches' numbers within 5e-8) and cuts each from the road's own triangles, on the top
one where two roads overlap, 4 mm above it: a fan from the middle and a ring 32 cm wide round the
edge whose picture is the shader's darkening across the edge, 2 cm a texel, each mip level the
shader at that level's footprint, so the patches fade out at the headset's pixel size as the game's
at the screen's (an opacity picture with its own levels, read by the larger of a pixel's spans, as
the shader's px). The fill's darkness is held at five steps (15 to 33 %), a material each, black
and see-through. 2,824 patches lie on road the shader wears (812k triangles), in their own file
(`road-patches.fcm`, 30 MB) in 100 m squares the app draws within 60 m of the cab (about 16 to 36k
triangles at once); `-roadPatches NO` leaves them out (with `-paintFarFade NO` RealityKit averages
their levels itself and they no longer fade). Desk previews at ride metres 7,700 and 8,300
beside the game's own pictures showed the same patches in the same places, the same corners and
seal line, the lane dashes over them. Not carried: the edge's fine grain (48 a metre), the seal's
strength along the edge (its mean here), the age tone (a drift of the asphalt's colour every
ten-odd metres), the wheel polish along the lanes, and the road's own grain and hairline cracks.

The buildings wear the game's own facades. The web game draws every wall with its shared building
material (`src/render/materials.ts`, made by `waterfront/city/surface.js` `createCityMaterials`),
wrapped by the facade kit (`facade-textures.ts`: scanned limestone, terracotta, brick, stucco, lap
siding and precast, by the parcel's family) and the window atlas (`window-atlas.ts`: a room behind
each window), and its shader paints a wall from the numbers `building-character.ts`
`characterizeBuildings` gives its building: the parcel's finish colour and sash, the storey
height, glazing and year, the family and a seed. `facade-styles.mjs` runs the game's own tile
loader and `characterizeBuildings` over the slice's tiles and sorts the 42,426 buildings into the
looks that change the picture: the kit layer the shader picks, the glazing class (none, wide-spaced,
plain, with the shop band from 0.35, with the tall shop band from 0.8), a home's dark trim, arched
heads, a tower's glass stock (bronze, green, blue or grey, which also tints its reflection) and the
narrower windows from before 1910; looks under 0.75 % of the wall fold into the nearest of their
layer (22 looks). `capture-facades.mjs` renders the game's material itself in Chromium over a
piece of wall that repeats (a whole number of window columns, at least two floors, starting a floor
up, or above the shop band, with a separate ground piece for a look with one), carrying its
representative building's attributes, and reads back what the shader hands the light: its colour,
its glow (the sky the glass reflects, `fcDayReflection`, and the few rooms the clear look lights),
its roughness and metal, and its shaded normal (reveals, sills, frames, mullions, the kit's bumps).
A picture keeps one eye where the shader reads it per pixel: a street viewer looking up 15 degrees
from 30 degrees off the wall, and for a shop floor's piece 9.5 degrees (`GROUND_EYE`, Dec 23). The
game's glass reflects the sky by how far up its viewer looks (the street hides the sky below 0.42
of reflected height, `skyline`) and more the more obliquely (`veil`), so one picture is right for
one view. Measured over the drive's own views (rays from the cab's eye every 20 m of the assisted
drive, 75 degrees either side of ahead and 9 down to 45 up, into the slice's walls by their
footprints, weighted by solid angle; scratch `window-views.mjs`), the game's day reflection
averages 0.037 over a whole wall and the 15-degree viewer gives 0.038: right on the whole, though a
ground floor seen near eye level reflects half as much as drawn (0.020) and the floors above a
little more (0.047). A shop band's display glass, which only the six looks with a ground piece
have (the downtown towers' lobbies and the deco blocks at metres 2,300 and 2,900), averages a viewer
at 9.5 to 10 degrees below its 7.5 to 8.5 m; drawn at 15, it reflected half as much again as the
game's (the ground pieces' glow is now 0.7 of what it was). The kit's repeat is stretched by a few percent to fit the piece a
whole number of times. The export lays each look on its buildings at their own column width and
storey height (u along the wall, v up from the piece's first floor), cuts a shop look's walls where
its band ends, and tints each building by the nearest of a few of its look's finish colours (the
picture is painted in the look's brightest finish so every tint is at or under one). Until Dec 23
the slice's 40-odd tints were shared by wall area, at most 6 a look, so a look of few buildings in
wide colours had one tint for all: the brick block left of Pier 39, ochre in the game, was drawn in
its look's red. Now 56 are shared in two steps (`allotTints`): first to the looks whose typical
miss passes a threshold, the widest first, then where they cut the walls' summed miss most. Since
Dec 23 (after the bay) the tints are clustered in Oklab with its two colour axes weighted twice its
lightness (`TINT_SPACE`). Clustered in linear light, the near-grey walls took tints of another hue:
a green-grey Marina block at metre 3,900 (finish 0.30/0.32/0.29) and the teal-grey one at 3,100
were drawn in their look's taupe, and 18% of the tinted wall area was turned more than 60 degrees
of hue from its own finish; now 2.5% (`scene.json` `city.facades.hueTurned`), for a little more
lightness miss. A building's own colour against its tint (the largest channel's difference in
levels of 255, over the wall area; `city.facades.tintMiss`): 10.3 at the median and 19.6 at the
90th percentile (18.0 clustered in linear light; 14.4 and 23.2 before city-air's repaint below, and
the share by area gave 13.2 and 26.7). At most 65 facade parts in a 1 km chunk (was about 40); 96
tints would bring the median lower at up to 109 parts, which waits on a headset's timing. Measured
again on Dec 23 against the game's own shots: a clapboard look's three tints draw a tan block at
metre 1,500 (finish 0.40/0.36/0.31) and a lavender one at 2,900 (0.40/0.36/0.38) in the same near
grey, which the shade's sky light turns blue-grey where the game's reads warm grey and violet. In
Oklab (x100, over the wall area) the miss is 1.8 at the median and 3.6 at the 90th percentile;
112 tints (12 a look) give 1.1 and 2.1 at 2,810 facade parts over the slice against 1,348 (123 in
the busiest chunk against 65); each chunk's own tints at its present number of parts only 1.7 and
3.3; and weighting the walls by how much of the drive sees them (wall area over the distance from
the drive's ways) moves nothing. A building's exact colour needs either those parts or a vertex
colour, which RealityKit's physically based material does not read (a shader graph material
would): both wait on the headset's draw-call timing (hardware item 77).

The game repaints its walls and roofs once more. Its city-air module
(`waterfront/city-air/shaders.js`, wrapped round the same shared building material last, by
`city.js` `createCityAir`) moves homes and the masonry flats from before 1945 toward North Beach's
whites, creams and greys by each building's seed (`fcAirWall`: a light cream-grey, a grey, a brown,
or the building's own colour greyed by a third and darkened), right after the shader sets the wall
to its parcel's finish; and it gives every characterized roof one of six finishes by its seed
(`fcAirRoof`: white membrane, light or aged cap sheet, torch-down, tan gravel, red-brown coating)
whatever its tile colour. Until Dec 23 the app had neither: on Bay St at course metre 3,500 a corner
block of flats the game draws in grey stucco stood pink-tan, and most of the Marina's houses were
off the same way. Now `facade-styles.mjs` `airWall` carries the repaint in each building's finish
(a colour per building, so a tint, and the pictures are drawn without it), and the export gives a
characterized building's roof its finish at one of two shades (`airRoofClass`, `airRoofShade`:
the finish's lightness by the seed and its stains' mean; `scene.json` `city.facades.airRoofs`).
The facade capture checks both against the game's own shader: it draws the largest building of
each repaint in both families it touches, and one family it leaves, through a second material with
`installCityAir` round it and with the carried finish through the plain one (within 0.0021 of
each other at every pixel, linear, held under 0.006), and a 64 m square of roof in each of the six
finishes (means within 3 %, held under 5 %; `facades.json` `air`).

Not carried: each building's own sash (the slice holds 11 window divisions, and
four fifths of the wall is drawn in its look's representative's, not its own), glass
stock (but the towers'), seed-dependent rooms and lit windows (a look shows its representative's,
seen from the picture's one eye: at a glancing view the game's room goes dark where the picture
keeps its back wall, and one room of the stucco looks shows a dark curtain shape);
the cornice at a roof's edge and the plinth at a wall's foot; the reflection following the eye;
the roofs' joints, patches, stains and gravel grain (each roof is one colour).

Where the game draws a model of its own on a site, the city leaves the site's plain building out,
as the game does. The game hides those DataSF buildings in its tiles (`tile-streamer.ts`
`hideBuildings`, by `city.js`'s list of sites: Hillstone at 1800 Montgomery, the Rincon
restaurants, the Audiffred, the old Mira site, the exhibition halls, and by the Marina's and
others' modules as they load), and it hides one by pointing every index of its range in the tile's
mesh at one vertex. The scenery capture reads those collapsed ranges at every station (`scenery.json`
`hiddenBuildings`, 225 along the course's tiles); the city export leaves out each one with any
corner within the capture's reach of a station (37), where the pack holds the game's own model.
Farther ones keep the city's plain building (`scene.json` `city.gameModels.beyondReach`), where the
game draws its model. Before this, the app drew the plain block over the captured model, so at
1800 Montgomery a white clapboard box stood where the game shows Hillstone's glazed dining room.

The game also cuts into the buildings it keeps, and adds to them. Along the Embarcadero it mounts
fronts of its own on the plain blocks (the piers' bulkheads, 640 Davis's brick front, the
Agriculture Building's corner, the harbour office, Pier 17, the half passage: `waterfront/city.js`
`prepareBuildingGeometry` and the fronts' mount) and takes out the walls they stand in front of,
collapsing those triangles as it hides a whole building; some of those modules cut a wall short
and splice triangles and corners of their own into the building's range; and
`src/render/street-spans.ts` takes a building that spans a street out of the tile's mesh and draws
it again in pieces with its columns (Embarcadero Center's bridges over Davis and Drumm, Pier 39
over the Embarcadero). The city export had none of this, so the app drew the plain walls where the
scenery holds the game's fronts: 640 Davis's brick flickered in stripes where the plain wall and the
front lie in one plane, and the warehouse past Pier 19 showed city brick through the game's pale
grey front. `tools/capture-building-cuts.mjs` runs the game, stands the taxi at every third
scenery station (52 stops along the course, the park ride and the held trials), and reads each
tile's building meshes once they have settled; against the tile's file, loaded with the game's own
loader, it works out building by building which of the file's triangles the game leaves out and
which triangles the game has that the file has not, with their corners as the game has them
(`Scenery/<id>/building-cuts.json`, committed; `--check` in the Node job fails when the game's
files change: 11,840 triangles out and 10,528 in, in 33 tile meshes). The export makes a building's
cut where it comes within the scenery's reach of a station, where the pack holds the front (as with
the buildings hidden whole), and a street-spanning building's wherever it stands, since its pieces
are all in the record (`scene.json` `city.buildingCuts`: 103 buildings). `building-cuts.spec-node.mjs`
runs the game's own 640 Davis module on its tile and holds the record to it, and checks that no
city wall is left on 640 Davis's surveyed face.

The land round the bay stands past the city as the game draws it. The web game's atmosphere
(`waterfront/atmosphere.js`, on its full-quality path) draws eight landform masses
(`waterfront/art/landforms.js`: the Marin headlands from their elevation grid, Angel Island,
Alcatraz with its buildings, Yerba Buena, the East Bay hills, Mount Diablo, the hills south of the
Mission and San Bruno Mountain) in a shader of their own that colours them by height, slope, the
Marin cover's scrub and rock scans, the far air and the fog, all seen from the camera. Its vertex
shader lowers each vertex by the Earth's curve (with refraction) and, past a knee, pulls it toward
the eye along its own view ray so that all the land stands inside the far plane (`uLandFit`, set
each frame from the camera's far: the water's disc reaches 0.985 of it, the land 0.955, the knee
0.63 of that). `capture-landforms.mjs` runs the game's own atmosphere, look (`look/day.js`
`applyDay`: the clear day at 16:30, its sun, the land's clearer air; the weather's haze on the fog)
and land material in Chromium, at four eyes evenly along the course, 3 m up, and reads back what
the material makes: for each mass a picture from above (the shader's colour at each point of the
land as the eye sees it from there, the view's direction taken from that eye: 6 to 80 m a texel by
the mass's size and distance, JPEG) and, for Alcatraz, whose buildings stand on steep faces a
picture from above cannot hold, a colour for each of its 52,874 triangles (a palette PNG). Each
picture carries the shader's light, air and fog for that eye; the game also fades the land into the
fog's colour round the compass, which the picture holds as it was toward the mass. 32 pictures,
3.1 MB, committed under `Resources/Landforms`. `far-land.mjs` packs the game's geometry with them
(`far-land.fcm`, 14 MB, one node a mass, one unlit picture a mass and eye). The app's
`FarLandView` places every vertex for the eye as the game's vertex shader does (`FarLandFit`, the
game's fit worked from the app's far plane, which is where its sky's dome stands: the water
reaches 0.99 of the dome's radius), on the CPU into one `LowLevelMesh` a mass, again whenever the
eye has moved far enough for the old placing to be off by a third of a pixel (Alcatraz, all
within the knee, every 500 m; the far hills every 1.5 to 2 m; at most 100,000 vertices a frame),
and blends the pictures of the two eyes either side of the cab by how far along it is between
them: the first eye's on the mass, the second's over it, see-through by that share, 0.05 % nearer
the eye. With the land, the bay is the game's round water (128 sides) out to the land's water
line, 8.9 km round the eye; `-farLand NO` leaves the bay the old square open to the sky. The
tiles' own ground on the water plane is left out as the game's streamer leaves it out (the game's
`dropWaterTriangles` from `src/render/tile-streamer.ts`, run by the exporter on each tile as surveyed,
before its conform, as the streamer runs it before `city.js` conforms the tile: 1,449 triangles over
25 tiles); until Dec 17 it lay on the bay in the tiles' own paler blue, 500 m squares with straight
edges out in the water, the bay's deep colour only past them. Desk
previews from the Embarcadero and from the Marina (`preview-scene.mjs`, which places and blends the
land as the app does; `--no-far-land`) matched the game's own picture at full quality
(`&quality=high`: on SwiftShader the game picks its low path, which draws no land) to within 7
levels of 255 a channel on Marin, Alcatraz and Angel Island. Not carried: the game's surveyed Yerba Buena
(`surveyedIsland`, off by default), the Marin cover's and the scans' detail finer than a texel,
the colour changing with the eye between the four eyes (it blends). The Golden Gate Bridge, Sutro
Tower and the far city are the next paragraph's.

The rest of the city stands round the course as the game's far skyline draws it. Past its streamed
500 m tiles the web game draws the whole city in 2.5 km far cells (`src/render/far-layer.ts`: each
building a simplified hull, the ground a 100 m lattice), in one material finished by a stack of the
waterfront's own edits (the park terrain, the ground cover, the city air, the far city's windows,
roofs, streets, trees and shade in `waterfront/far-city/`, the open water by the wharf), after
`city.js` trims the hulls its landmarks replace and tints the cells; it masks a cell out under its
streamed tiles (`FAR_DISCARD`) and, in street view, draws the cells its skyline picks round the
camera (`far-selection.ts` `selectFarCells` with `far-budget.js` `STREET_SKYLINE`: within 3.8 km,
nearest first, at most 18, a picked cell kept to 4.9 km). Until Dec 17 the app drew only the
course's own 37 tiles, so past them (Nob Hill, Russian Hill, Pacific Heights, Twin Peaks) it showed
the bay and the sky. `capture-far-city.mjs` runs the game itself in Chromium (its page with a review
camera, told a GPU's name so that it draws a player's skyline and the far city shader, not
SwiftShader's few cells), reaches its scene through three's devtools hook, and renders its far
material with every edit onto each of the 18 cells the skyline picks somewhere along the drive that
hold anything above the water: what faces up (the ground and the roofs) from straight above, 3 to 8 m
a pixel by how near the cell comes to the course (JPEG), and the walls a colour a triangle (each
drawn into a block of its own and averaged, PNG), at the same four eyes as the land. The capture's
changes to the game's shader are the eye (the material reads it per pixel: air, fog, light off the
glass), for the walls the face's own normal and the block's place, and the tile mask left out; the
fog's colour is the game's own for a view from that eye toward the cell. It also writes the cells'
geometry as the page had it (`far-city.geo`, after the game's trims). `far-city.mjs` cuts each
cell on the 500 m tile grid: what lies off the course's tiles is one piece, drawn while the game's
skyline picks the cell (the app's `FarCellSelection`, the game's picking over the game's 33 cells);
what lies on a tile of the course is a piece for that tile's square of the city, drawn only while
the app does not draw that square (past the city's 2.5 km reach: from the Marina, downtown stands as
the game draws it from there). The app's `FarLandView` places the far city's vertices for the eye
with the land's fit, without the Earth's curve (the game's far city has none), so that the far
city and the land stand in the same order along every view ray, and blends the eyes' pictures as it
does the land's. `-farCity NO` leaves it out.

The landmarks the course sees from well past the land's knee are placed the same way. The slice now
carries the game's whole skyline (`waterfront/city/landmarks.js` `SKYLINE_LANDMARKS`, the game's
landmarks for the whole route: the Golden Gate Bridge and Sutro Tower joined the slice's own), and
the scene records how near and far each landmark comes to the course (`reachM`). A landmark pulled in
by more than 25 m at its farthest (the Golden Gate Bridge, Sutro Tower, the Bay Bridge's west span,
the ballpark) is drawn by `FarModelView`: its own lit materials on one `LowLevelMesh`, each vertex
placed for the eye as the far city's are. Drawn where it stands, it would stand behind what is
behind it: from the Ferry Building the bridge's north end stands 8.7 km off, farther than the land
is ever drawn (8.64 km), so the Marin headlands behind it would cover it.

The ground grows grass and scrub where the game grows it. The game turns every vertex of a near
tile's ground that is not road, sidewalk, plaza or under a building cover green as the tile loads
(`waterfront/city/ground-cover.js` `tintNear`, after the streamer's water drop and `parks.ts`
`tintParks`, whose Presidio reaches the Marina's west end), and its shared
ground material draws grass and scrub over that green in `fcGroundCover` (its scrub scan, slow noise
patches, dry ground on sunny slopes, darker brush on north ones) as much as the colour says (its
`cover`), and shades all ground by slope. Until Dec 17 the app laid the paving on every bit of ground:
on the course's tiles 16,374 ground vertices the game turns green (2,809 of them the Presidio's) drew
grey. `ground-cover.mjs` runs the game's own drop and tints on the course's tiles, with the roads and
buildings the game hands its city, and lays out one picture: every 10 m cell holding a triangle with
a green corner gets a place, at 0.25 m a texel within 40 m of the course, 0.5 m within 150 m, 1 m
within 400 m, and farther cells share a 50 m block at 2.5 m (13,384 places, 2048 x 2916).
`capture-ground-cover.mjs` runs the game's page in Chromium, takes its `fc:ground` material with every
edit on it and draws the course's tiles with it from straight above, place by place with a 2 texel
border of the ground round it; its only changes to the shader read out what `fcGroundCover` makes
(the grass with its shade, made also where the cover is nil, and the cover's amount) and write it
before the light. The scene keeps the paving and lays the triangles with a green corner 1 cm over it
in the `ground-cover` material: the grass picture (JPEG) blended by the amount (a grey picture at half
the size). The game's lawn beds (`src/render/grass.ts`, DataSF's lawns draped 2 cm up and pulled
forward) come in the scenery capture and lie over the cover, as in the game; at 2 cm the cover had
fought them for the same depth. Checked at the desk against the game by the Ferry Building: the lawn's
outline matches and sunlit grass is within 8 of 255 of the game's; `ground-cover.spec` holds every
place within 20 of 255 of the cover the ground's colours give, but for the 0.8 % the game's own
pictures of the wharf, Pier 39 and the plazas paint over. Not carried: the blade scan the game adds
within a few metres of the cab, and its slope shade on the paving.

The open ground by the Marina is the game's photographed coastal ground. The game lays each site of
`waterfront/landscape/surfaces.json` and Fort Mason's (Crissy Field's east end, Marina Green, the
Great Meadow, Upper Fort Mason; the Washington campus is off the course) as one mesh on its 10 m
lattice 4.5 cm over the drawn ground, with its NAIP photograph whose alpha is the traced outline
(`ground.js`), blended over the city's ground without writing depth, and its coastal shader
(`coastal-shader.mjs`) turns the turf a live green, varied by slow noise and the blade scan's broad
scale, and gives paths, plazas and sand their grain. Until Dec 17 the app drew the plain ground
there: the Great Meadow grey-brown where the game draws lawn. `capture-coastal-ground.mjs` runs the
game's page in Chromium, finds each site's own mesh by its name and draws it with its own material
from straight above at its photograph's texel over the part over the course's tiles (four sites:
0.3 m texels at the Great Meadow, 0.625 m at Upper Fort Mason, 0.75 m on Crissy Field and Marina
Green), its only edits to the shader reading out the colour before the light, as the game shows the
turf beyond the first metres (the blade scan's fine scale and the thatch among drawn blades out,
its broad scale and the blades' sides at grazing angles in), and keeps the site's mesh (`.geo`,
cut to the course's tiles). The scene lays each site's part in the city's chunks in its own
`coastal-<site>` material: the colour (JPEG) blended by the outline (a grey picture). RealityKit's
blend writes depth, so a triangle carrying none of the outline is left out and one at its edge is
halved twice (2.5 m legs) and kept where it carries any, and the cover and lawn beds under the rest
stay seen, as in the game. Where two sites overlap the game draws the later over the earlier (the
Great Meadow over Upper Fort Mason, Marina Green's west edge over Crissy Field's): the later one is
raised 1 cm more so the depth keeps that order, and what lies under its whole outline is left out.
The four meshes' 19,674 triangles over the course's tiles become 32,824. Checked at the desk
against the game over the Great Meadow: outline, paths and lawn match, the lawn's colour to the
paths' and the road's as in the game (the desk preview's light is darker than the game's
everywhere there); before the overlap was ordered, Upper Fort Mason's forecourt picture showed over
the meadow's lawn, and before the empty triangles went, the grass field beside the meadow drew grey. The blades near the cab and the thatch darker among
them are carried since Dec 22 (above). Not carried: the shader's light on wet turf, and the
Marina's sand at the waterline lit as the game lights it.
Re-drawn Dec 18 with the game's texture gate off in the page (`texGate=0`, as the scenery capture
has it; `waterfront/air-perf/texture-gate.js` holds pictures of 128 px and more back until a draw
asks for them, and one a shader holds in a uniform of its own, as the coastal shader holds the
blade scan and the turf share, drew as three's empty texture until then): each site came out 10 to
26 sRGB levels lighter, the blade scan's broad grain and the turf share now in. The capture now
waits for each such picture to be on the GPU (its texture's version past 0), as do the ground
cover's (whose pictures had been there: unchanged) and the park's below.

Golden Gate Park's own ground is drawn along the park ride's last 1.9 km (Park Presidio Bypass
Dr, Crossover Dr, MLK Dr). The game lays the park as seven patches (`waterfront/golden-gate-park/
index.js`: five 1,020 m bands, the Conservatory valley and the Music Concourse), each a 10 m lattice
7.5 cm over its ground (9.5 cm for the two detailed ones) in its park ground material
(`waterfront/ggp-ground/ground-material.js`): the patch's aerial cut out by its alpha (the park's
outline, its roads left out) at an alpha test of 0.18, and a shader that draws a living mown lawn
within 170 m of the eye from the park's mask (`mask.png`: paved and dirt paths, litter under the
crowns, the hard and wet areas that keep the photograph), worn earth at the path edges and rough
grass toward the groves, giving way by 520 m to the aerial graded greener. Until Dec 18 the
scenery capture took these patches as a material's colour and photograph: the app drew the raw
aerial near the road and, past the capture's reach, the city's plain ground, grey and blue. Now
`capture-park-ground.mjs` runs the game's page in Chromium, finds each patch by its name and draws
it with its own material from straight above in 50 m blocks, at 0.25 m a texel within 40 m of the
drive's roads, 0.5 m within 150 m, 1 m within 450 m and 2.5 m beyond, in both looks (its only edits
fix how near it is and read out the colour before the light), mixes the two per texel as the game
does by distance, with the distance from the ride standing in for the eye's, and keeps each patch's
lattice where its outline covers a block. A patch's blocks are packed into one atlas (4,096 wide;
14.5 M texels in all, 2.4 MB), the colour under the cut-out filled from the lawn round it so
filtering never shows what the photograph keeps under the roads. The scene lays each patch's
triangles in the city's chunks in its own `park-<patch>` material, cut out by the outline (a grey
picture) at the game's 0.18; a cut-out writes no depth where it is cut, so no triangle need be
left out as the coastal lawns' are, only those under none of the outline (66,808 triangles over
the six patches). The scenery capture leaves the patches out (`PARK_GROUND`). Not carried: the
grass clumps' slope light in the shader's normal, and the light falling through the groves.

The park's edges are the game's too. Inside the park the game dresses the side streets' raised
strips (`waterfront/ggp-ground/kerbs.js` `dressParkWalks`, which `roadside.js` calls for every chunk
its curb stream puts up): a walk over the strip's top, scored concrete where the park has a sidewalk
on that side (OpenStreetMap, `walks.json`) and otherwise a planted verge behind a 15 cm precast kerb
band, the kerb's face carried down under the asphalt, and a verge of lawn from the back of the walk
down to the ground over 2 m; and it lays every park drive's shoulders, turf from just under the
asphalt's edge down to the lawn over 1.6 m, in 256 m tiles near the eye. The walks are drawn in the
park's walk material (`walk-material.js`), the verges and shoulders in its ground material reading
the park overview where a patch reads its aerial. Until Dec 18 the app drew the dressed strips as
plain poured concrete (a grey band beside the lawn by Park Presidio Bypass Dr) and the shoulders in
the scenery's flat colour. Now `park-edges.mjs` runs the game's `kerbs.js` itself in Node, over the
same world, strips and drives the game gives it (the curb stream's chunks the cab can have up, and
the shoulder tiles the game builds with the eye along the ride, their triangles within the scenery's
75 m corridor): 6,104 strip segments in 171 chunks and 40,199 shoulder triangles from 48 tiles, the
game's own meshes. `capture-park-ground.mjs` draws each family with the game's material in its page
(the module the page has, `parkWalkMaterials`) from straight above in 10 m blocks at the patches'
texels and looks (shoulders 1,138 blocks, verges 2,278, walks 2,212; 5.7 M texels), the kerb's
upright face from a flat swatch of the walk material at the face's kind, by height up the face. The
kerb band, the precast stone's top along the walk's front, is 15 cm across, finer than the walks'
nearest texel (0.25 m), and the first bake blurred it into the lawn behind: the walks are now drawn
from above without it, the scene cuts the walk's top along the band's back edge (`park-edges.mjs`
`bandSplit`, by the walk's metres across from the kerb line) and the band and its chamfered nose read
a swatch of the stone by those metres, as the face does. The
scene cuts each family's triangles at the blocks' lines: the walks and verges go with their chunk in
`side-curbs.fcm` (`park-edge-walks`, roughness 0.88; `park-edge-verges`, 1), in place of the strip's
own concrete (all hidden under the walk in the game), and the shoulders into the city's tiles
(`park-edge-shoulders`); the scenery capture leaves the game's shoulders out. Cut at the blocks'
lines they come to 85,158 walk (the band and face among them) and 104,937 verge triangles in the side kerbs' chunks (drawn only
while the core's stream has the chunk up) and 67,364 shoulder triangles in 9 of the city's tiles; the
scenery lost 43,812 with the game's shoulders. The export makes the shapes again and holds them to
the pictures' record by a hash. The pictures are drawn into a target of one sample a pixel: the
game's canvas is multisampled, and its resolve blended a strip's edge with the clear black, which
the first bake took as the strip's colour (dark teeth along every verge). Not carried: the gutters' grime (a
see-through film on the road at the kerb's foot) and the joints and grit the walk shader draws within
a few metres of the eye (finer than the 0.25 m texel).

The sky, the sun and the bay's colour are the game's in the look's own time of day. The web game
lays its look's time of day over the weather presets before it makes the atmosphere (look/index.js,
`look/day.js` `applyDay`: the clear look's 16:30 sun, compass 264.6 and 43.7 degrees up, and the
bay's deep colour `#113a40`), so the afternoon sun it drives under is not the raw preset's (compass
232, 36 degrees up). Until Dec 17 the app took the raw preset's sun and the iOS app's sky picture
baked from it (`ios/FogCity/Assets/MarinaSky.png`): its shadows fell 33 degrees round from the
game's and its sky's bright side stood south of the game's. Now the scene's sun and water come
from the presets with the look's day laid over them, in Node (`capture-sky.mjs` `skyDay`), and the
dome wears the game's own sky shader (`waterfront/art/sky.js`) drawn in that day in Chromium:
gradient, sun glow and disc, both cloud layers and the bank outside the Gate, tone-mapped as the
game shows it, the horizon band blended into the fog colour the game shows when looking each way
(`atmosphere.js` `updateFogColour` run for 1,024 headings with the game's 56-degree camera), 4096 x
2048 (11 pixels a degree, twice the old picture), 0.5 MB as JPEG, `Resources/Sky/VisionSky.jpg`.
Not carried: the clouds drifting (the picture is the game's first frame), the fog colour turning
with the eye (the band holds each heading's colour).

The sun's shadows reach as far ahead as the game's (Dec 23). The game's look fits its one shadow map
to what the camera sees out to a reach (look/index.js `applyShadow`: `look/shadow-fit.js`
`shadowReach` for the camera's height over the ground, 80 m at street level on its High and Medium
levels, the level Safari runs every Mac at), so the buildings shade the street well ahead of the car.
The app's sun cast its shadows within 45 m, a first guess that stood from the first commit: on the
park ride at metre 5,530 the game's street lay in its trees' and houses' shade where the app's was
lit, past the nearest trees. The export now records the game's reach for the driver's eye (scene.json
`atmosphere.sunShadow`, from the game's own look modules and the cab's eye height) and the app's sun
takes it as its `maximumDistance` (RealityKit's automatic projection fits the map to the camera's
frustum within it, as shadow-fit.js fits the game's); `-sunShadowM 45` casts them as before. The desk
preview fits its map with the game's own `fitShadow` to that reach (`--sun-shadow-m=45` for another).
The cost: the same map spread over more ground, so the shadows near the cab are softer (in the
preview, 7.4 cm texels over a map 302 m across at a 90 degree view; the game's are 5 cm at its 3,072
texels), which is how the game's read too: its trees' shade lies on the road as soft pools, not leaf
by leaf.

The light beside the sun is the game's own (Dec 23). The web game lights its world with the sun, a
hemisphere light (the preset's pale sky colour from above, its warm ground colour from below) and a
street reflection map (`vehicle.js` `addReflection`: since Dec 2026 `phone-race/looks/reflection.webp`,
`urban_street_01_512.hdr` in one byte a colour, steps of light equal for the eye, read back as half
floats by `load-time/street-mirror.mjs`) as
`scene.environment` at main.js's 0.34, with the look's multipliers (`look/settings.js`
`weatherLook`); its sky shader only draws the sky. Until Dec 23 the app lit its world from the sky's
own picture: from above it was the drawn sky's deep blue (4.4 times as blue as red, where the game's
light is 1.9 since its sky light went bluer, `#90bff8` at 1.75), and from below it was the horizon's blue haze, brighter than the light from above
where the game's is a warm quarter of it. So walls, streets and the undersides of things in shade
took a blue light the game never gives them; a grey Bay St block read blue (picture
`bay-st-light-game-vs-vision.png`). `tools/sky-light.mjs` now paints the game's light round the
sphere: at each direction the hemisphere light's colour (sky above the horizon, ground below)
times its intensity over pi, plus the reflection map's radiance times the environment intensity,
read in the app's mapping as three's equirectangular lookup reads the map (the map's light as the
game reads it: the .hdr put into `scripts/assets/phone-reflection.py`'s steps, each step's light as
`reflection.mjs` `lightOf` in a half float; the full run holds those steps to the WebP's every byte
as a browser decodes it for the game). It is scaled so that its
light from above has the sky picture's luminance, the level the app lit at before, with the map's
sun clipped at white (0.5% of the values). The result is `Resources/Sky/VisionLight.jpg`, 1024 x
512 and 0.08 MB, with a record `light.json` that `--check` holds to the game's files, the map and
the sky's picture. The scene names it (`atmosphere.light`, with its `scale`, the picture's light for
one unit of the game's). The app lights its world, the cab and every later model from it, and the
bay alone from the sky's picture, as the game's water reflects its own sky (`bay-light`). The light
picture holds the game's light times its scale, so the bay's sky is at the sky's own level when its
exponent is log2 of the scale (1.5) below the world's: at the world's level the desk preview's bay
read white by the Ferry Building, at this one it reads the pale blue of the sky's horizon. The desk preview lights its page from it at `1 / scale` with the look's sun, so its
light beside the sun is the game's (`--sky-lit` draws the old light). `tests/sky-light.spec-node.mjs`
recomputes the game's light from above and below from its terms and holds the picture to them.
Not carried: the game's post grade (contrast 1.12, saturation 1.05) and its ambient occlusion. The
sun's level against this light on the headset is unmeasured (hardware item 3).

The ground is cut and painted where the game's is (Dec 23). After the city's own ground shader the
waterfront edits the tiles' shared ground material in place (`waterfront/city/surface.js`), and two
kinds of edit change what the ground is beside the course. Cuts: `fishermans-wharf/shore.js` hides
the ground seaward of three surveyed shorelines (Piers 1 to 7, Fisherman's Wharf, Pier 39; one
mask picture at 2 px a metre) and `city/rincon-paving.js` beyond Rincon Park's seawall, so the bay
shows where the 10 m lattice stands over it. Paints, laid after the grass: Pier ½'s concrete panels
north of the Ferry Building (`city/pier-half-paving.js`), Pier 27's surveyed plaza with its paving,
turf, planting and red kerbs (`embarcadero/plaza-paving.js`) and Rincon's promenade pavers. Until
Dec 23 the app drew none of them: north of the Ferry Building its lattice stood over the basin as
pale-blue saw teeth and grass grew where the game lays Pier ½'s beige panels (picture
`pier-half-ground-game-vs-vision.png`). `tools/capture-ground-edits.mjs` runs the game's page in
Chromium and draws, with its own `fc:ground` material, a flat square over each edited place from
straight above (five windows round the game's own bounds, 2 to 20 texels a metre); its edits to the
shader set the ground's colour to black and then white just before the first paint and read out
the colour the paints leave and their roughness before the light, so the two draws give how much
each paint covers and its own colour, and a pixel the game cuts is never written. The pictures
(`Resources/GroundEdits`, 0.35 MB) and their record go with a `--check`. The scene
(`tools/ground-edits.mjs`) cuts the lattice where the game draws under half: a triangle the cut
crosses is quartered down to five times (0.31 m legs) and each piece kept or dropped, in its
parent's colour and grass (1,298 triangles dropped, 1,348 cut into 62,720 pieces over 12 tiles,
counting the shore's blended pieces below); the
pieces' grass keeps its places. Each paint lies 1.5 cm over the ground (over the grass at 1 cm,
under the lawn beds at 2 cm) on the ground's own triangles in a `ground-paint-<place>` material, its
colour (JPEG) cut out at half by how much the game paints (a grey picture), with the paint's
roughness, and the grass under a paint is cut away as a cut cuts the ground (RealityKit's depth
would otherwise decide between two layers 5 mm apart). `tests/ground-edits.spec-node.mjs` holds
the cuts to the game's own mask read as its shader reads it (over 99.5% of texels agree in each of
the three boxes) and the scene's ground to them. Not carried: Torpedo Wharf's cut and Fort Point's
photograph (both off the slice), the paints' fine relief.

Two more things about the ground at the water's edge came out of the same look at the seawalls. The
game draws the lattice with its vertices' colours blended across each triangle, so a triangle from a
seawall's sand to a corner in the water's colour fades from one into the other; RealityKit's
materials take no vertex colours, so the app gives a triangle one colour (its first corner's) and
the shore stood out in pale saw teeth along Pier 27 and the basins. Each triangle with corners both
in and out of the water's blues is now cut where the corner colour nearest the game's blend
changes, and each piece takes that corner's colour (`ground-edits.mjs` `blendShore`, before the
cuts): the blend is linear across a triangle, so between sand and water that is the straight line
where the game's fade is half-way, and a triangle becomes about three (3,804 triangles over 25
tiles into 12,640 pieces). A piece keeps one of the
game's own colours because the export draws the ground in eight colour materials clustered over the
slice: a first try that gave 1.25 m pieces the blend's own in-between greys moved those (one landed
where no paving picture is made) and would have drawn some as the grass's green, and it made 240,000
pieces. The clusters are now counted on the tiles' own triangles, before the blend and the cuts
split them. And the ground in the
water's colours itself (the wet edges the tiles carry) was drawn glossy (roughness 0.12) like the
bay since the first export; the game draws it as any ground, matte with no paving, so it is now
plain ground at roughness 0.95.

The bay is drawn as the game's water shader draws it (Dec 23). The game draws its bay with one
shader over a disc round the eye (`waterfront/art/water.js` with the bay's detail,
`bay-water/shader.js`, and the look's far water, `look/air.js`). Its colour is the water's own body,
which no light falls on: the preset's deep colour, green-grey within a few hundred metres of the
shore and blue-grey offshore by a baked distance from the shore (`shore-distance.png`), lighter on
the wave faces turned to the wind, mixed with the sky it reflects by the water's Fresnel term. Its
waves are three scrolling layers of one slope picture (63, 17 and 4.6 m) with a long swell, calm and
rough patches and wind streaks; past 250 m the clear look caps the mirror's share, down to a third at
4.5 km, so the far bay keeps its blue-green instead of turning white toward the horizon. Until Dec 23
the app drew the bay as one smooth glossy disc in the deep colour, reflecting the sky in full: glass,
mid-blue close in and pale far off, where the game's bay is textured, green by the piers and dark
blue-green far out. RealityKit runs no shader of the game's, so `tools/bay-water.mjs` bakes what the
shader works out from the place alone. The waves: the game's own slope picture
(`art/noise.js` `waterSlopeTexture`, made on the CPU as the game makes it) summed as the shader sums
its layers, each at a whole fraction of a 252 m tile (the 63 m swell exactly, the others within a
few metres), as a normal picture that repeats without a seam (`VisionWaves.png`, 1024 square, 25 cm a
texel), and the wave faces' light as a grey picture (`VisionWaveLight.png`). The body: the shader's
own sums for it (the shallows' and offshore tints, the near and far colours, the Golden Gate's tint,
the silt off the west) at every 20 m square of the field round the course, 14.8 by 11.2 km, read in
the game's shore field as its shader reads it, gathered into 12 colours (a square is on average half
a level of 255 off its own colour, at most 5) laid as 11,128 rectangles. The sky the bay reflects:
the game mixes its sky into the water in its scene's light, before its tone curve, where the sky
picture is the sky after it, so each pixel is taken back through the curve (`tonemap.js`
`acesFilmicInverse`; mixed after it, the first try's bay read a dull grey-green beside the game's
blue); then lowered above the horizon where the game caps its mirror, by the distance at which the
water reflects each height of the sky from an eye 5 m over it, less the body the glow already draws,
and mirrored below the horizon as the game turns every reflected ray up. It is held at half (the
clouds' scene light reaches past white) and lit twice as high (`Resources/Sky/VisionBaySky.jpg`,
`bay.sky.scale`). The record `Resources/Bay/bay.json` holds the game's files,
the sky picture and the tool by their hashes, and the game's lines the tool mirrors must still be
in its files (`--check`, in the Node CI job). The export lays the squares in `bay.fcm` (node
`bay-levels`, a part a level, 22,256 triangles, 4.3 MB), each level's material black, glowing with
its body times the wave light (emissive), wearing the waves' normal picture at uv (x, -z) / 252,
reflecting with the game's F0 of 0.02 (`specular` 0.25) and its near roughness 0.06; the scene
records it as `bay`. The app (`BayWaterView`) draws the squares where the bay's disc stood (y =
-0.05) and a disc of the far body past them, 25 cm under, out to the water's reach, set on a whole
number of wave tiles round the eye so its waves stay on the water. It lights both from the bay's
own sky picture at the game's level (`bay-light`), so the body plus its reflection is the game's
mix of the two. The desk preview gives RealityKit's `specular` as three's index of refraction for
the same F0 (three's `specularIntensity` would dim the grazing reflection too). The waves drift with the look's low wind as the game's swell does (1.07 m/s east
and 0.15 north, `BayWaves`: every picture's uv offset, set twenty times a second); with Reduce
Motion they stand. `-bayWater NO` draws the old disc. The desk preview draws the same file
(`--no-bay`: the old disc). `tests/bay-water.spec-node.mjs` holds the waves to the game's slopes
texel by texel, the tile's edges to each other, the levels to the field, the sky's cap to the game's
sums and the scene to the file; the kit's `BayWaterTests` hold the file, the drift and the disc.

The surf along the seawalls (Dec 23). The game's bay shader also mixes a band of foam into the water
along every shore (`bay-water/shader.js` BAY_FOAM): an edge against the wall broken up by two reads
of the slope picture (7.3 m and a turned 23 m), and a line a few metres out that surges in and out,
wider toward the Golden Gate, in a pale foam light (0.7, 0.73, 0.74 on a clear day). From the cab
it is the white seam between the Embarcadero's seawall and the water; the app had none. The tool
works out the same sums at the shader's first frame (its clock and drifts at 0, near the eye: no
whitecaps, which start 60 m out, and no wakes) on a 50 cm grid over each 20 m square of the body's
field that is within 18 m of the game's shore on its water side (`shore.mjs`) and within 1 km of
the course's tiles, the noise read through its mips as a GPU reads it over a texel. The 1,782
squares that hold any foam are cells of one grey picture (`Resources/Bay/VisionSurf.png`, 2064 by
2016, a 4-texel (2 m) gutter of the world round each cell) with four mip levels made within the cells, and
the export lays them in `bay.fcm` as node `bay-surf`, a quad a square 1.5 cm over the body, its own
material black, see-through by the picture, glowing in the foam light, writing no depth (`bay.surf`
in the scene; `bay.fcm` 7.1 MB). The app adds it to `BayWaterView` outside the waves' drift and the
bay's light. The game's line surges with its clock; the app's stands as the game's first frame
draws it.

The boats' wakes (Dec 23). The same shader draws a wake behind every boat it is handed
(`bay-water/index.js` wakesFrom: each boat's place, bow, length, speed, beam and strength; BAY_WAVES:
a stern wash down the track, two Kelvin arms 19.5 degrees off it, a bow wave; BAY_FOAM: their foam,
mixed in as the surf's). The ferries' white trails to Oakland and Sausalito, the container ships'
kilometre-long ones and the launches' and sloops' short ones were missing: the app's boats slid over
clean water. The shader reads nothing of the world for a wake but the foam's noise, so a wake is a
shape in its boat's own frame that moves and turns with it. The core's boat rows now carry each
boat's speed as the game's lanes give it (`lanes.mjs` boatState: a pingpong lane's boat turns at its
ends at 0.15 of its speed; 0 for the catamaran at its float, which the game's water passes over as
it lies still; `BOAT_ROW` gains `speed`, CORE_VERSION 49), and the tool bakes one picture for each
kind at each speed its lanes sail it (19: two ferry speeds, two ship, seven sloop, eight launch) in
the boat's frame: a texel's place across is its share of the wedge's half width (the shader's own
cut-off, 0.42 a metre behind plus 1.5 beams) and along is (reach + 2) v^2 - 2 metres behind the bow
(finer near the boat), each the mean of 16 reads of the port of BAY_WAVES's loop (the tests check it
line for line against the GLSL), the foam's noise read as from 500 m and more, where every boat stays
(its picture's mean; the factor is 1.01). Cells of 128 by 256 in `Resources/Bay/VisionWakes.png`
(896 by 768, with four mip levels made within the cells, 0.16 MB) and the export lays each shape as a
node `bay-wake-<n>` of 48 rows of four quads over its wedge, 2 cm over the body (and 5 mm over the surf), in its
own material (`bay-wake`: as the surf's, black, see-through by the picture, the foam light, no depth
written). The kit picks a boat's shape (`BoatWakes.cell`: its kind's at its speed) and lays it
(`BoatWakes.matrix`: the boat's place on the water, turned to its heading alone, as the shader reads
only the bow); `BayWaterView.updateWakes` carries one under each boat every frame, where the boats
are drawn. GLSL leaves pow of a negative base undefined; the game's `pow(x, 2.0)` is read as x
squared, as the browser's own GL draws it (checked in Chromium). Not carried: the wakes' slope (the
arms' ridges and the transverse waves inside the wedge that ruffle the water's light), the foam's
noise near a boat, and where two wakes cross (the game takes the larger; the app's two see-through
layers add).

Not carried: the chop's and ripples' own slower drifts on their turned frames (all drift at the
swell's), the patches' drift over kilometres, the whitecaps in the Golden Gate's tide rip, the
body's change with the view's angle (taken at a middle angle), the far water's roughness growing to
0.17, and the game's far water's haze.

Junctions are drawn as the web game's street-detail layer draws them: the asphalt patch over
each junction box, crosswalks and stop bars, built by `src/render/street-markings.ts` from the
corrected junction records the slice carries. At Washington St and Broadway those patches are
what covers the median the tile ribbons leave open. The route's kerbs and sidewalk slabs are
`waterfront/curbs.mjs` `curbGeometry` over the same curb segments the core's tyres touch, in the
game's poured concrete (above); the side streets' kerbs are drawn chunk
by chunk while the game's stream of them has them up round the cab (above). Lane
stripes are main.js's `addRoadMarkings` over the route, clipped at the corrected junctions.
