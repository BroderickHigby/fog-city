# Fog City for Apple Vision Pro

A native visionOS drive: you sit in the open-top taxi at the Ferry Building and drive The
Embarcadero to Pier 39 in a full immersive space, looking anywhere (behind the cab too) while the
road and the city stay level and still.

## One source of truth

The visionOS app does not carry its own copy of the city or of the driving rules.

- **Rules.** `tools/build-core.mjs` bundles the web game's own driving modules (the car body
  step, surface and kerb contact, grounding, suspension, collisions and jolts, knockable props,
  race progress, respawn and stuck help, the Ride Along driver used for assisted driving) into
  one plain script, `FogCityVision/Resources/DriveCore.js`. The app runs it in JavaScriptCore at
  the game's fixed 60 Hz. `core/drive-core.mjs` is only glue: it wires those modules together
  the way `waterfront/main.js` does and adds no rule of its own.
- **City.** `tools/export-slice.mjs` loads the full game world (`waterfront/world.mjs`) and cuts
  the strip along the game's own north route: terrain and water tiles, buildings, kerb walls,
  street props, road graph, lawns, the opening grid pose, landmark placements, gameplay
  constants and audio ids. It writes `FogCityVision/Resources/embarcadero.slice.json` with a
  content hash (`sliceVersion`) and hashes of every source file it read.
- **Input.** The same pad mapping as the web game's `manualInput` (stick dead zone, RT/LT,
  RB handbrake, kickdown on the stick click, eased digital steering). A drift guard test fails
  if `main.js` changes that mapping without this core.

Only rendering, head tracking, comfort and native input live in Swift.

## Commands

```sh
node visionos/tools/export-slice.mjs          # re-export the slice after a game change
node visionos/tools/build-core.mjs            # rebuild DriveCore.js after a game change
pnpm test:visionos                            # all checks below
```

`--check` on either tool fails when the committed file is out of date.

## Automated checks (run in the cloud, no Apple hardware)

- `tests/slice.spec-node.mjs`
  - the committed slice equals a fresh export from the current game;
  - the start is on the Ferry Building grid, the finish is at the North piers, the route is The
    Embarcadero all the way, and the skyline includes the Ferry Building and Bay Bridge;
  - static parity: every 3 m along the slice at 11 lateral offsets, ground height, surface
    height, building and wall blocking, nearby props and wall segments match the full city;
  - a representative drive (pad, keyboard and assisted driving, kerb strikes, a knocked tree,
    a hard crash, reversing, a recovery, the finish) gives identical positions, grounding,
    wheel contact, collisions and events tick for tick on the full city and on the slice.
- `tests/bundle.spec-node.mjs`: the committed bundle equals a fresh build and holds no three.js;
  the bundle, in a bare script context like JavaScriptCore's, drives identically to the source
  modules; interpreter-only (no JIT) timing stays within budget.
- `tests/drift-guard.spec-node.mjs`: the mirrored input mapping and contact wiring still match
  `waterfront/main.js`.

## Known gaps in this first slice

These are wired in the web game's scene code rather than in shared modules, so the slice does
not have them yet: the F-line median and streetcar contact, the Ferry Building forecourt
apron's tyre height, pier decks, side-street kerbs off the route, knockable lamp posts and
street furniture along the route, traffic, parked cars and people, and driving into the water.
