# Postcard check

About 30 fixed cameras across the city ("postcards"). After a change to the game, capture the same views and
compare them with the accepted baseline. A change in a place nobody looked at shows at once.

The cameras are in [`scripts/qa/waterfront/postcards.json`](../scripts/qa/waterfront/postcards.json). The tool is
[`scripts/qa/waterfront/postcards.mjs`](../scripts/qa/waterfront/postcards.mjs).

## The three commands

Run them from the game folder, with the game on a dev server
(`node_modules/.bin/vite --port <port> --strictPort --host 127.0.0.1`).

```sh
# 1. Capture every view (headless Chrome, muted).
node scripts/qa/waterfront/postcards.mjs capture --url http://127.0.0.1:<port>/waterfront/ --out <dir>

# 2. Compare with the baseline. Exit code 1 stops an apply.
node scripts/qa/waterfront/postcards.mjs compare \
  --baseline ~/workspace/ai-output/fog-city-postcards/baseline --candidate <dir> --out <dir>-compare

# 3. Make the candidate the new baseline (after you looked at every flagged view and agree with it).
node scripts/qa/waterfront/postcards.mjs accept --candidate <dir> --note "<what changed>"
```

`run --url <game url> --out <dir>` does 1 and 2 in one step (`<dir>/candidate`, `<dir>/compare`) and prints the
time. Other options: `--only id,id`, `--jobs <n>` (pages that load at once, default 2), `--per-page <n>` (views
in one page load, default 8; `1` loads a fresh page for each view), `--views <file>`, `--baseline <dir>`.
Keep the output folders outside the game tree: the sheets are `.jpg`, and the repository has no `.jpg` file.

## Where the baseline is

`~/workspace/ai-output/fog-city-postcards/baseline/`: one PNG for each view, `capture.json`
(triangles and draw calls of each view, how it was captured) and `baseline.json` (when it was accepted, from which
capture, the note, and the game folder's change list: the git commit, branch and changed files, or a fingerprint
of the source files when the folder has no git). `accept` moves the old baseline to `baseline-history/<time>/`
and keeps the newest three.

## How to read the report

`compare` writes into its `--out` folder:

- `report.md`: one table, the largest change first. Each view has a verdict:
  - **same**: under 0.05 % of the pixels changed, triangles moved less than 1 %, draw calls less than 2 %.
  - **changed**: more than that. Look at it.
  - **much changed**: 2.5 % or more of the pixels, or triangles or draw calls 20 % or more. Exit code 1.
  - **missing content**: no picture (the capture failed), or the detail or the triangles fell by half or more
    (for example a sight that did not load). Exit code 1.
  - **new**: the view is not in the baseline yet.
  A view over the triangle budget (3,000,000 in the drawn frame) also sets exit code 1.
- `sheet.jpg`: baseline, candidate and difference for every view that is not "same" (cells 480 px wide).
- `all.jpg`: every candidate view.
- `diff/<view>.png`: the candidate in grey, changed pixels in red, masked areas in blue.
- `results.json`: the same numbers for scripts.

A pixel counts as changed when one colour channel moves by more than 24 of 255. Two captures of the same build
differ by a few pixels at most (0.0003 % in the first test), so a "changed" view is a real change. The red areas in the
difference picture show where it changed. A change you made on purpose is fine: accept it. A triangle or draw-call
change with no pixel change is a cost change (for example culling that stopped working).

## How the pictures stay the same

The capture adds `postcard=1` to the game URL and runs
[`scripts/qa/waterfront/postcards/page-hold.js`](../scripts/qa/waterfront/postcards/page-hold.js) before the game
code. It changes nothing in the game's files:

- `Math.random` is seeded (the seed of the game's own `capture.mjs`).
- The wall clock (`Date`) reads 2026-06-21 13:10, so the landmark clock hands are the same.
- `performance.now()` is a frame clock: 1/60 s for each frame, still within a frame. Work the game spreads over
  frames by a time budget (tiles, street detail, culling cells, grass) runs in the same order on every load,
  whatever the load on the machine. The wet-road mirror's frame-time governor never steps down, and the GPU timer
  it also reads is hidden.
- Game time is held from the first frame with the game's own `window.__waterfront.film({ clock: true })`: every
  frame gets 0 s, so people, traffic, boats, streetcars, clouds and the sky hold still. Before each shot the capture
  steps game time twice by 0.2 s (`tick`), so the lagoon and harbor mirrors draw the settled scene.
- Shader time (`fcUniforms.fcTime`: water, tree wind, grass) reads a fixed value.
- Each view waits until the city reports settled, no request is in flight and the triangle and draw counts stay
  the same; then the culling lists the scene again (it does so every 120 frames on its own), and the shot waits for
  20 frames with the same counts. On a wet road (dusk, fog, night) it first lets 200 frames run, so the wet-road
  mirror's plane and fade come to rest.
- The shot is taken twice, two frames apart, and kept only when both match (up to five tries): a screenshot
  caught while the canvas is presented can mix two frames.

Views with the same weather share one page load: the page opens at the first view's camera, and
`window.__waterfront.reviewPose(pose)` (one line in `waterfront/main.js`, in the `?perf` hooks after `advance`)
moves the review camera and its streaming centre to the next view. So a view's picture can depend on the views
before it in the same page (a ground patch that streamed in for an earlier view). It is the same on every run;
when you add or move a view, re-capture and accept. `--per-page 1` loads a fresh page for each view (slower).

Things that still differ between two captures can be hidden by name (`MOVERS` in `postcards/capture.mjs`, empty
today), and a view can mask an area (`mask` in `postcards.json`, with the reason in `maskWhy`; none today).

## How to add a view

1. Find the camera: fly there in the game, or reuse a pose from a review. A pose is
   `[eye x, eye y, eye z, target x, target y, target z, vertical fov]` in metres (origin at the Ferry Building clock
   tower, +x east, +y up, +z south).
2. Add a line to `postcards.json`: `{"id": "...", "pose": [...], "weather": "clear|night|fog|dusk"}`.
   Optional: `"show": ["race:turn-boards"]` (objects to show), `"hide": [...]` (name prefixes to hide),
   `"mask": [[x0, y0, x1, y1]]` (pixels of the 1120 x 660 picture not to count) with `"maskWhy"`,
   `"params": {...}` (extra URL parameters; such a view loads in its own page).
3. Capture only that view (`--only <id>`) twice and look at the picture: it must show finished content, not sky or
   a wall. Compare the two captures: the view must stay "same".
4. Capture all views, compare, and `accept` them as the new baseline (the new view shows as "new" until then).
