# The baked street of the small phone race

The small race ([waterfront/phone-race](../../../waterfront/phone-race/README.md)) does not load the city. It draws a copy of what one sees from its course: three files in `waterfront/phone-race/street/`. These scripts make them. The full game's city is the source, so bake again when the city beside the course, the course or the curbs changed.

```sh
node scripts/assets/phone-route.mjs                                  # the course, and the part of the map that the cars need
node waterfront/build.mjs --public-release SITE                      # the full game
export NODE_OPTIONS=--max-old-space-size=9000
node scripts/assets/phone-street/capture.mjs SITE CAPTURE            # 1. every shape beside the course, out of the running game (15 minutes, 900 MB)
node scripts/assets/phone-street/cut.mjs CAPTURE CUT                 # 2. only what one sees from the road (4 minutes)
node scripts/assets/phone-street/pack.mjs CAPTURE CUT FULL           # 3. three files (40 seconds)
node scripts/assets/phone-street/finish.mjs FULL STREET              # 4. lighter, the right signs, the places of people and things (2 minutes)
```

STREET is the new `waterfront/phone-race/street/`. All steps work on the first piece of the street. With `FC_COURSE=gate` in the environment they work on the second one, whose files are in `waterfront/phone-race/gate/` ([phone-course.mjs](../phone-course.mjs) has the facts of both); its far shores come from `phone-far-land.mjs`. `CHROMIUM_PATH` names the browser when Playwright's own is not there. A computer without a graphics chip is fast enough. Steps 3 and 4 need `python3` with Pillow and numpy. Then run `pnpm test:waterfront`: the tests look for people, cars and things on the road, for walls without a picture, and for files that do not belong together.

## Good to know

- Any change of the ground gives all people new places. So step 4 leaves them where they are; `--new-people` moves them, for a new course or new things on the sidewalks.
- The far city's plain blocks lie over the loaded tiles: a tile that is loaded leaves them out. A place that is captured before its tile is there keeps both.
- `looks/walls.js` takes parts of the city's wall program by the names of its functions. When one of them gets another name, a test in `looks/walls.spec-node.mjs` finds it; on the screen all houses would be gone.
- Real brand names on the city's signs stay out (`BRAND` in `phone-strip-street.mjs`).
