#!/usr/bin/env python3
"""Draw centred lines of Overpass for `market_fonts.render_text_lines` (run under a Python
with Pillow; Blender's own may lack it).

Reads one JSON job on stdin:
  {"width": W, "height": H, "max_width_frac": f, "fonts": {weight: path},
   "lines": [[text, weight, size_px, y_centre_frac, [r, g, b]], ...]}
and writes W*H*4 bytes of straight-alpha RGBA (top-down) to stdout: each line in its colour,
alpha its coverage. A line wider than `W * max_width_frac` is set smaller to fit; a line's
ascent-to-descent box is centred on `y_centre_frac * H`.
"""

from __future__ import annotations

import json
import sys

from PIL import Image, ImageDraw, ImageFont


def main() -> None:
    job = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    w, h = int(job["width"]), int(job["height"])
    max_w = w * float(job.get("max_width_frac", 0.80))
    fonts = job["fonts"]
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    for text, weight, size, y_frac, rgb in job["lines"]:
        if weight not in fonts:
            raise SystemExit(f"market_text.py: no Overpass '{weight}' in {sorted(fonts)}")
        sz = max(1, int(round(float(size))))
        font = ImageFont.truetype(fonts[weight], sz)
        line_w = font.getlength(text)
        if line_w > max_w and line_w > 1.0:
            sz = max(1, int(float(size) * max_w / line_w))
            font = ImageFont.truetype(fonts[weight], sz)
            line_w = font.getlength(text)
        asc, desc = font.getmetrics()
        baseline = h * float(y_frac) + (asc - desc) * 0.5
        x0 = (w - line_w) * 0.5
        cover = Image.new("L", (w, h), 0)
        ImageDraw.Draw(cover).text((x0, baseline), text, font=font, fill=255, anchor="ls")
        col = tuple(max(0, min(255, int(round(float(c) * 255.0)))) for c in rgb)
        layer = Image.new("RGBA", (w, h), col + (0,))
        layer.putalpha(cover)
        out = Image.alpha_composite(out, layer)
    sys.stdout.buffer.write(out.tobytes())


if __name__ == "__main__":
    main()
