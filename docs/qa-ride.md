# QA ride

The QA ride drives the camera through every drivable street of the game's San Francisco. You watch the
buildings and record notes. Each note is one task for an agent. The code is in `waterfront/qa-ride/`.

## Start a ride

1. Run the dev server from the checkout: `pnpm dev` (or `node_modules/.bin/vite --host 127.0.0.1`).
   Only the dev server saves notes to disk.
2. Open `http://127.0.0.1:<port>/waterfront/?qa=ride`. You can also click **QA ride** on the start screen
   or **QA ride · check every street** in the menu (Explore).
3. The ride starts where the last ride stopped. With no saved place, it starts on the street nearest the taxi.

URL settings (first start only):

| Setting | Effect |
| --- | --- |
| `qaAt=<metre>` | Start at this ride metre (a note's "reproduce" link has it) |
| `qaDistrict=<id>` | Start at a district, for example `marina`, `mission`, `north-beach` |
| `qaView=ahead\|left\|right\|high` | Start in this view |
| `qaSpeed=<m/s>` | Start speed, 10 to 60 (default 25) |
| `qaSpeech=0` | Audio only: no speech service |
| `weather=clear\|morning\|dusk\|blue-hour\|night\|fog` | The game's weather and time of day |

## What the ride covers

- 15,281 street blocks in 41 districts: every street block that a car can use. Freeways, ramps, paths and
  stairs are not in the ride. The camera has no traffic, so it does not keep one-way directions.
- 1,847 km of street and 232.5 km of repeated driving (11.2 %), with 551 cuts. A cut jumps to the next
  street when the way there is longer than 300 m (600 m between districts).
- At 25 m/s the whole ride takes 23.1 hours. At 60 m/s it takes 9.6 hours. Key X skips the repeated
  stretches.
- The route is in `waterfront/qa-ride/tour.json`. After a road change, run
  `node scripts/qa/waterfront/qa-ride-tour.mjs`. The spec `waterfront/qa-ride/tour.spec-node.mjs` fails
  while the stored route misses a street.

The panel at the top left shows the district, the street, the cross streets, the street count, the per
cent done and the time left. The panel at the top right shows the thing in the centre of the view (or under
the mouse pointer): the building id, its kind (generic footprint, hero front or landmark), the module that
draws it, the street and cross streets, the triangle count, the height and the shop types on the footprint.
The city data has no street numbers, so the panel gives the street and the cross streets.

## Keys

| Key | Action |
| --- | --- |
| Space | Pause or ride on |
| ↑ ↓ | Faster or slower (10 to 60 m/s) |
| ← → | Look left or right at the building fronts (press again to look ahead) |
| C | Next view: ahead, left, right, high |
| H | High view (32 m up) |
| Drag | Look around |
| O | Stop and orbit the building at the pointer or the centre (drag to turn, wheel to zoom, O to ride on) |
| K | Skip to the next street |
| J | Jump to a district |
| L | Start here: the ride street nearest the taxi |
| X | Skip or drive the repeated stretches |
| N | Hold to record a voice note. A short tap records until you press N again. The red button does the same |
| T | Write a note (Enter saves, Esc cancels) |
| 1 to 9 | Quick note with a tag. During a voice note, the key sets the note's tag |
| Delete | Delete the last note |
| A | Speech to text on, or audio only |
| Z | Download the notes as a zip (only when they are not on disk) |
| ? | Keys and privacy |
| Esc | Leave the ride (it remembers where you stopped) |

Tags: 1 wrong building, 2 missing building, 3 bad texture, 4 floating or sunk, 5 gap, 6 wrong height,
7 missing sign, 8 road fault, 9 other.

## Where the notes go

On the dev server each note is saved at once to:

    ~/workspace/ai-output/fog-city-qa-notes/<date>-<ride id>/
      NOTES.md               every note of the ride, in order
      ride.json              the ride's start time
      n001-183512/           one folder for each note (number and time)
        note.json            all the fields below
        screenshot.png       the full view, at full resolution, at the start of the note
        clip.webm            the view for 8 to 16 s before the note and during it (640 x 360)
        voice.webm           the spoken note
      _deleted/              notes removed with Delete

The endpoint is a Vite plugin (`waterfront/qa-ride/notes-server.ts`). It exists only on the dev server,
never in a preview or a build. It writes only under the folder above. It accepts requests only from
127.0.0.1 and only from the game's own page.

Without the endpoint (a built game or another server), the notes stay in the page. Key Z downloads them as
one zip with the same layout, and the page downloads the zip when you leave the ride.

Size of one note at 1280 x 720: screenshot 1.7 MB, clip about 25 kB for each second (0.3 MB for 13 s),
voice about 3.5 kB for each second. A larger window gives a larger screenshot.

## Privacy

- The notes stay on this Mac. The game code uploads nothing and has no analytics.
- The microphone is on only while a note records. The red mark at the top shows it.
- The view clip is a rolling 8 to 16 s in the page's memory. The page keeps it only with a note.
- Speech to text is done by the browser, not by the game. Chrome sends the audio of a spoken note to
  Google's speech service, Edge to Microsoft's, Safari to Apple's. Press A (or use `qaSpeech=0`) for audio
  only. Then no audio goes to a speech service. The page keeps the audio file in both cases.

## How an agent picks up the notes

1. Read `NOTES.md` in the ride folder. Each `##` section is one note, and one note is one task. Do the
   notes in order.
2. Each section has these lines:
   - `id`: the note folder, and a link to `note.json`.
   - `time`: the local time and the ride clock.
   - `tag`: the quick tag, or none.
   - `text`: the written text and the speech-to-text text. When the text is empty, listen to `voice.webm`
     or transcribe it again (for example `ffmpeg -i voice.webm voice.wav`, then a local speech model).
   - `place`: the street, the cross streets, the district, latitude and longitude, game x and z (metres,
     origin at the Ferry Building clock tower, +x east, +z south), the heading, and the ride metre.
   - `building`: the footprint id, the kind (generic footprint, hero front, landmark), the module that
     draws it, the name, the triangle count, the distance and the frontage street.
   - `camera`: the eye, the target, the field of view and the view (ahead, left, right, high, orbit).
   - `weather`: the game's weather and time of day.
   - `files`: the screenshot, the clip and the voice, with sizes and lengths.
   - `reproduce`: a URL that starts the ride at the same place and view, and a capture pose
     `[ex, ey, ez, tx, ty, tz, fov]` for `scripts/qa/waterfront/capture.mjs`.
3. Find the code: a generic footprint comes from the city tiles (`public/tiles/sf/`, `src/render/`); a
   hero front from the module named in `building`; a landmark from `content/landmarks.json` and
   `assets/blender/models/`.
4. When a note is done, write `DONE.md` in its folder: what you changed, the files, and a picture. The
   endpoint never writes `DONE.md`, so it stays there.

## The ride for an agent (no person)

    node scripts/qa/waterfront/qa-ride.mjs --district marina --every 40 --out ~/workspace/ai-output/qa-ride-marina
    node scripts/qa/waterfront/qa-ride.mjs --all --every 80 --out <dir> --resume

The script starts this checkout's dev server on a free port (or uses `--url`), opens a headless, muted
browser, and drives the same route. It records no sound and opens no microphone. For each district it
writes:

- `stations.jsonl`: one line for each stretch: the place (street, cross streets, district, latitude and
  longitude, x, z, heading), the left and the right screenshot, the building in the centre of each, the
  triangle and draw-call count of each view, and the findings.
- `shots/`: the screenshots (JPEG; `--format png` for PNG). Keep `--out` outside the game checkout.
- `sheets/`: one contact sheet for each street, left and right side by side.
- `findings.jsonl` and `FINDINGS.md`: one finding for each thing, with the stations that saw it and a
  picture aimed at it in `evidence/`.

The automatic checks (`waterfront/qa-ride/checks.mjs`, measured by `probe.js`):

| Check | Fails when |
| --- | --- |
| `missing-building` | A footprint 3 m or taller has nothing drawn over it |
| `floating` | The street wall of a building starts more than 0.3 m above the pavement, at 2 or more of 3 points |
| `missing-texture` | A drawn material asks for a texture that never loaded |
| `sidewalk-gap` | 4.5 m or more of the sidewalk strip is at road level, with kerb on both sides, away from junctions and side streets |
| `over-budget` | A view has more than 3,000,000 triangles or 800 draw calls (the facade harness caps) |

The checks do not find a building that sinks into the ground: buildings on a slope sink on purpose, and
no simple measure separates the two.

A run over the Marina (1,210 stations every 40 m, 42 minutes) gave 3 findings that a check judged: 2
floating fronts and 1 sidewalk step. A close, low camera confirmed all 3. It gave no missing building and
no missing texture over 13,316 footprint checks and 6,695 textures, and 73 views over the budget. The
checks do not say what they miss.

## Tests

    LC_ALL=C node --test waterfront/qa-ride/*.spec-node.mjs

The specs check the route (every street once, nothing missing, the repeated share), the note record and
`NOTES.md`, the endpoint (path guard, local-only rule, dev server only), the automatic checks on fixtures
and the fallback zip.
