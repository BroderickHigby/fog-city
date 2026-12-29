# Reel builder (Dec 2026 Instagram recut)

Cuts the Instagram reels from postcard films (`../postcard-film.mjs`) and the launch trailer
(`fog-city-launch-trailer-x-v4.mp4`) with ffmpeg. Overlays (banners, place labels) are pre-made PNGs;
`make-overlays.py` (Pillow, Inter fonts) remakes them from `text.json`.

    python3 build-reel.py wide.json     <clips dir>          <out.mp4> wide     <trailer-x-v4.mp4> overlays-wide     <scratch dir>
    python3 build-reel.py vertical.json <clips-vertical dir> <out.mp4> vertical <trailer-x-v4.mp4> overlays-vertical <scratch dir>

Use a fresh output folder for each postcard film and a new file name for each recorded shot.
Both recorders refuse existing frame directories, including earlier takes. The film uses the
current game's review camera with the scenery clock enabled. Still postcards keep their fixed time.

Segments are cached by index in `<scratch>/seg-<mode>/`: use a new scratch dir when a plan or the overlays change,
or set `"force": true` in the plan to render every segment again.

Wide: full 16:9 shots over a blurred fill, banners above and below. Vertical: postcards filmed natively at
1080x1920 (`--size 1080x1920 --fov-scale 1.6`), trailer shots inset at full width.

## v7 (owner's review, Dec 5: fewer words, slower cuts, the field over the cable car, steady water)

- One line of text throughout: `text-v7.json` ("SAN FRANCISCO, SIMULATED 1:1" + fogcity.fun / play free in your
  browser), no place labels. `python3 make-overlays.py text-v7.json overlays-wide-v7` (and `VERT=1 ... overlays-vertical-v7`).
- `wide-v7.json` / `vertical-v7.json`: postcards and v4 shots of 2.0 to 2.5 s, the recorded jump 6.4 s and Marina finish
  4.0 s, and the vertical's last postcard 3.0 s; postcards need clips of 3.2 s (`--frames 96`).
- `{"src": "file", "path": "x.mp4", "in": s}` cuts a recorded 16:9 shot from `$SHOTS` (default `shots/` beside the
  clips dir). v7 uses three, recorded in `?quality=cinema` after the every-frame water mirror fix:
  - `jump-field-front.mp4`: `?perf&tune=race&trailer=california-jump&shot=field&cam=front` (the taxi, then Dax and
    the six rivals over the cable car at California and Powell).
  - `taxi-wins.mp4`: `?perf&tune=race&trailer=taxi-wins&angle=line` (the Marina Green finish; the v4 take has the
    old stepping harbor mirror baked in).
  - `drift-palace.mp4`: `?perf&tune=race&trailer=drift-palace&angle=palace` (the Palace lagoon, same reason).
