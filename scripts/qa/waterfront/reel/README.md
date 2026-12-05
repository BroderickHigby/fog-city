# Reel builder (Dec 2026 Instagram recut)

Cuts the Instagram reels from postcard films (`../postcard-film.mjs`) and the launch trailer
(`fog-city-launch-trailer-x-v4.mp4`) with ffmpeg. Overlays (banners, place labels) are pre-made PNGs;
`make-overlays.py` (Pillow, Inter fonts) remakes them from `text.json`.

    python3 build-reel.py wide.json     <clips dir>          <out.mp4> wide     <trailer-x-v4.mp4> overlays-wide     <scratch dir>
    python3 build-reel.py vertical.json <clips-vertical dir> <out.mp4> vertical <trailer-x-v4.mp4> overlays-vertical <scratch dir>

Wide: full 16:9 shots over a blurred fill, banners above and below. Vertical: postcards filmed natively at
1080x1920 (`--size 1080x1920 --fov-scale 1.6`), trailer shots inset at full width.
