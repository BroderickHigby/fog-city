# Reviewing the waterfront drive

Run the repeatable local check from the repository root. Use the same quality settings and leave Chrome in the foreground during both captures. Set PYTHON to a Python executable with Pillow and NumPy.

```sh
node scripts/qa/waterfront/check.mjs "$REFERENCE_URL" "$CANDIDATE_URL" "$QA_DIR"
```

The summary records the tests, district and tile audit, protected image differences, matched-camera frame times, four seeded drives, manual reverse steering and grip recovery, two water crashes, music rotation and four location-specific host breaks. A flagged image or timing is a prompt to review the scene. Keep the reference intact for reruns. The water tests drive from the Palace lagoon bank and Ocean Beach, verify the three flashes and measure the respawn distance.

After accepting the street-photo comparisons and gameplay checks, publish that same build into the local preview. The command reads both captured bundle names, checks the shared city assets, installs the files, and switches the entry page last. It can resume an interrupted copy.

```sh
python3 scripts/qa/waterfront/publish.py "$STAGED_BUILD" "$QA_DIR" "$LOCAL_PREVIEW"
```

If intentional art changes trigger the protected-image check, have an independent reviewer inspect each flagged region in the actual reference and candidate captures. Pass their JSON receipt with `--visual-review FILE`. The receipt identifies the reviewer, gives SHA-256 hashes of `reference/capture.json`, `candidate/capture.json` and `comparison/results.json` under `hashes`, and lists each accepted `scene`, `region` and `observation` under `accepted`. The original failures stay recorded. Gameplay, performance and capture failures still block publication.

Build and serve the candidate locally. Capture both builds with the same Chrome installation, GPU and viewport. Each capture requires a new output directory. The camera and the daylight or night preset are pinned per scene.

```sh
node scripts/qa/waterfront/capture.mjs "$REFERENCE_URL" "$QA_DIR/reference"
node scripts/qa/waterfront/capture.mjs "$CANDIDATE_URL" "$QA_DIR/candidate"
python3 scripts/qa/waterfront/compare.py "$QA_DIR/reference" "$QA_DIR/candidate" "$QA_DIR/comparison"
node scripts/qa/waterfront/drive.mjs "$CANDIDATE_URL" "$QA_DIR/drives" 20261127
```

For the five city views, pass `scripts/qa/waterfront/city-views.json` as the third argument to both capture commands. Use `scripts/qa/waterfront/taillight-views.json` to check the two rear lamp assemblies and centre stop on the convertible in daylight and at night. The two cameras in [third-street-views.json](third-street-views.json) check the entrance at 311 Third Street and the reverse view across Folsom. [Museum Parc](museum-parc-views.json) covers the apartment corner, its curved windows, and the view from the 311 sidewalk.

The [Pier 39 cameras](pier39-paving-views.json) cover the pedestrian apron by the flags, the adjacent taxi lane, and the paving outside the gift shop in daylight and at night.

The [gift shop views](pier39-shop-views.json) track the glazed entrances and signs from both sides of the plaza and after dark. The [doorway walking test](../../../waterfront/pier39/entrance-colliders.spec-node.mjs) takes a player through each bank of doors and back out.

The [Lincoln Boulevard cameras](lincoln-views.json) look along the asphalt, lane paint and sidewalks in the Presidio. Pair them with the [road grade checks](../../../waterfront/city-surfaces/city-surfaces.spec-node.mjs) and the [low- and high-speed hill tests](../../../waterfront/hill-crest.spec-node.mjs).

The comparison uses NumPy and Pillow. Exit code 1 means at least one protected region changed. Open the generated index.html to inspect the images and difference maps. A matching picture can still look unrealistic. Compare the street photo with the render and review the drive between cameras before accepting a reference. Keep the original reference directory.

The drive script exercises the normal Ride along control. It records four seeded neighborhood drives, including their distance and frame samples. Reuse the seed when investigating a report. Change it to sample other streets.

`node scripts/qa/waterfront/phone-visit.mjs <site url> <out dir> [chromium|chrome|webkit]` opens the small race (`race/`) as a phone does, taps Race and drives. The site has it when it is built with `--small-race`.

Use `pnpm test:waterfront` for the native waterfront suite. To verify portable hosting, run `pnpm build:waterfront ./dist-waterfront` with a fresh output directory, then `node scripts/qa/waterfront/portable-subpath.mjs ./dist-waterfront`. The browser check enters driver mode and verifies the city assets and credits links under a nested URL. It uses Playwright Chromium by default. Set `WATERFRONT_BROWSER_CHANNEL=chrome` to use installed Chrome.
