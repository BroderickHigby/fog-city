# Runners

The promenade's joggers: real running clothes up close, the same colours far away, and a
runner's way of moving on a narrow sidewalk. Marina Green has the most runners (40 % of its
people); every area with `joggers` in `places.mjs` uses the same models and motion.

## Files

| File | What it is |
|---|---|
| `index.js` | Render side. `createRunnerBodies(bytes, shadows, state.people)` (a `CrowdHumans` over the ten models), `addRunnerOutfits(meta)` and `runnerVatLook(vat, w)` (the far tier in the same colours), `RUNNERS`. |
| `gait.mjs` | Sim side. `jogSteer` steps one jogger on its strip; `jogCarry`, `runAhead`, `JOG`. Pure and deterministic. |
| `models/*.glb` | The ten runners (MIT, see below). |
| `build/` | How the models are made: `runners.json` (sources and clothes), `fetch.py`, `convert.py`, `wardrobe.py`, `leg-profile.json`. |
| `runners.spec-node.mjs` | Tests: motion on the real Marina strip, a pass, the models, the far-tier palette. |

## Integration (the only lines outside this folder)

- `crowd.mjs`: imports `gait.mjs`; in `steer()`, a jogger goes to `jogSteer` and returns; in the
  `'wait'` case, a jogger crosses at once, at the pace it arrived, when the same crossing check
  (`canCross`) is clear; `endOfRun` keeps a jogger's pace into `'wait'`; jog pace is 2.75 to
  3.25 m/s. The dodge, `threatened()` and the passenger code are unchanged.
- `view.js`: builds the runner bodies beside the walkers' `CrowdHumans`, adds the runner outfits
  to the VAT palette, gives joggers their runner's far-tier palette, and draws a near jogger
  with `runners.add(w.id, ..., runners.drawSpeed(w, speed), ...)`. A slowed jogger's far-tier
  cadence follows its speed. Stats: `pedestrians.runners`, `pedestrians.loadedRunners`.
- `src/render/crowd-humans.ts` is unchanged: the runners are a second instance of it.

## How a runner moves (`gait.mjs`)

- Looks 16 m ahead and picks a line by the time it would take to close on whoever is in it, at
  the pace it wants to run, so it starts to pass about 6 m back and rarely brakes.
- Holds a new line for 0.8 s and changes only for a clearly better one; never steps across
  someone beside or just behind it; returns to keep right once 1.4 m past.
- Sideways speed and acceleration scale with pace (at most 0.85 m/s, 1.2 m/s²): the heading,
  taken from the motion, swings smoothly and never points sideways at low speed.
- Pace changes with limited acceleration (1.25 m/s²), deceleration (2.2 m/s²) and jerk; it
  follows a slower person at a 0.55 s gap when it cannot pass. Only a near contact brakes hard.
- Runs straight through a driveway gap (under 4 m) when the crossing check is clear; eases to
  1.3 m/s at a street crossing; slows to a stop before a dead end and turns round in about 1 s.
- The near body keeps its running stride down to 1.85 m/s and walks only below that (runs again
  from 2.4 m/s), so it does not flick between clips.

## Assets and licence

All ten are Microsoft Rocketbox avatars, MIT, copyright (c) 2020 Microsoft
(<https://github.com/microsoft/Microsoft-Rocketbox>, commit
`0943055db6ec570bcef9f2c8b41c9e5467c808f9`, the crowd's own pin). The notice is in `LICENSE.md`
and embedded in each GLB's `asset.copyright`. They are generic library characters, not real
people. No brand, logo or number is on any garment (the football kits' sponsor, crest and numbers
are painted out).

| Model | Source | Clothes |
|---|---|---|
| `singlet-blue` | `Sports_Male_04` | blue singlet, white running shorts, running shoes (as authored) |
| `tee-orange` | `Sports_Male_03` | orange technical tee, black shorts, white compression socks, charcoal shoes |
| `tee-red` | `Sports_Male_02` | red technical tee, navy shorts, black compression socks, grey shoes |
| `tank-tights` | `Sports_Female_02` | grey running tank, black tights (cargo trousers drawn in), white trainers, watch |
| `tee-tights` | `Male_Adult_09` | slate-blue tee, black tights (jeans drawn in), grey running shoes |
| `tank-berry` | `Female_Adult_03` | berry tank, black tights, white and berry running shoes |
| `jacket-tights` | `Male_Adult_17` | its own blue and white running jacket, black tights, white trainers |
| `tee-teal` | `Female_Adult_17` | teal fitted tee, charcoal tights with a seam stripe, grey and coral shoes |
| `shirtless-shorts` | `Sports_Male_01` | bare torso, slate shorts and charcoal running shoes on Marina Boulevard |
| `tank-shorts` | `Sports_Female_01` | teal training tank, fitted running shorts and coral shoes on Marina Boulevard |

How the clothes are made (`build/wardrobe.py`): every body texel is mapped back to the rest-pose
surface under it (position, normal and dominant bone). A garment is a region of the body (bones,
and heights along the leg or arm), filled with a plain colour that keeps the authored folds
(a blurred luminance ratio), with the normal map flattened where heavy fabric became light.
Tights draw loose trousers in to the leg profile of a bare-legged library character
(`leg-profile.json`, measured from `Sports_Female_01` and `Sports_Male_01`). Football studs are
pressed into the sole. Every skin weight, the rig and the triangle count are unchanged; the
textures follow the crowd's 512-pixel layout.

## Rebuild

From the repository root (Blender 4.5 LTS or 5.x, Python 3):

```sh
python3 waterfront/promenade/runners/build/fetch.py /tmp/fog-runners
for s in $(python3 -c "import json;[print(c['source']+':'+c['id']) for c in json.load(open('waterfront/promenade/runners/build/runners.json'))['characters']]"); do
  "$BLENDER" -b --factory-startup --python waterfront/promenade/runners/build/convert.py -- /tmp/fog-runners "${s%%:*}" "waterfront/promenade/runners/models/${s##*:}.glb"
done
```

`leg-profile.json` is committed. To measure it again, add `"measureProfile": "<note>"` to a
bare-legged character's `wardrobe` and convert it.

## Test

`node --test waterfront/promenade/runners/runners.spec-node.mjs`

## Known limits

- The far (VAT) tier has one adult body with long sleeves and only a walk clip: a far runner
  wears its runner's colours (shorts runners have skin-coloured legs) and walks at running
  cadence. A run clip would need a change to `public/models/humanoid-vat*` (Assets).
- No older runner: the library's athletic characters are young adults.
- The ten models add about 17 MB of downloads, loaded in the background; the far tier stands in
  until each loads.
