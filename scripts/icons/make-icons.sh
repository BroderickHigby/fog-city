#!/usr/bin/env bash
# Build every Fog City icon from the two drawings in assets/brand (made by scripts/icons/draw-icon.mjs):
#   fog-city-icon.svg        the full icon (app stores, home screen, link preview)
#   fog-city-icon-small.svg  the same picture without the thin wires, cropped to the sun and tower (browser tab)
# Needs rsvg-convert and ImageMagick 7 (brew install librsvg imagemagick). From the repository root:
#   scripts/icons/make-icons.sh
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
brand=$root/assets/brand icons=$root/waterfront/icons
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkdir -p "$icons"

# render SVG -> square PNG of the given size. The drawing is rendered with a margin and cropped, so blurs reach the edges.
render() { # svg viewbox size out
  local margin=$(( $3 / 10 ))
  local vb; read -r x y w <<<"$2"
  local m=$(echo "$w / 10" | bc -l)
  sed -E "s/viewBox=\"0 0 1024 1024\" width=\"1024\" height=\"1024\"/viewBox=\"$(echo "$x-$m" | bc -l) $(echo "$y-$m" | bc -l) $(echo "$w+2*$m" | bc -l) $(echo "$w+2*$m" | bc -l)\" width=\"$(( $3 + 2*margin ))\" height=\"$(( $3 + 2*margin ))\"/" "$1" > "$tmp/r.svg"
  rsvg-convert "$tmp/r.svg" -o "$tmp/r.png"
  magick "$tmp/r.png" -crop "$3x$3+$margin+$margin" +repage "$4"
}
render "$brand/fog-city-icon.svg" "0 0 1024" 2048 "$tmp/full.png"
render "$brand/fog-city-icon-small.svg" "162 168 700" 512 "$tmp/small.png"
opaque() { magick "$1" -filter Lanczos -resize "$2x$2" -background '#171A42' -alpha remove -alpha off -strip "$3"; }

opaque "$tmp/full.png" 1024 "$root/ios/FogCityGame/Assets.xcassets/AppIcon.appiconset/icon-1024.png"
opaque "$tmp/full.png" 512 "$icons/icon-512.png"
opaque "$tmp/full.png" 192 "$icons/icon-192.png"
opaque "$tmp/full.png" 180 "$icons/apple-touch-icon.png"
opaque "$tmp/small.png" 32 "$icons/favicon-32.png"
for s in 16 32 48; do opaque "$tmp/small.png" $s "$tmp/f$s.png"; done
magick "$tmp/f16.png" "$tmp/f32.png" "$tmp/f48.png" "$icons/favicon.ico"

# Mac: the macOS icon shape, an 824 px rounded square with a soft shadow on a clear 1024 canvas.
magick "$tmp/full.png" -filter Lanczos -resize 824x824 \
  \( -size 824x824 xc:black -fill white -draw "roundrectangle 0,0 823,823 185,185" \) -alpha off -compose CopyOpacity -composite "$tmp/tile.png"
magick -size 1024x1024 xc:none \( "$tmp/tile.png" -background black -shadow 40x14+0+12 \) -geometry +72+80 -compose over -composite \
  "$tmp/tile.png" -geometry +100+90 -composite -strip "$root/waterfront/mac/app-icon.png"

# Link preview, 1200 x 630: the icon on a blurred, darkened copy of itself.
magick "$tmp/full.png" -resize 1200x1200 -gravity center -crop 1200x630+0+0 +repage -blur 0x40 -fill '#120f2e' -colorize 35 "$tmp/bg.png"
magick "$tmp/full.png" -filter Lanczos -resize 500x500 \
  \( -size 500x500 xc:black -fill white -draw "roundrectangle 0,0 499,499 112,112" \) -alpha off -compose CopyOpacity -composite "$tmp/og-tile.png"
magick "$tmp/bg.png" \( "$tmp/og-tile.png" -background black -shadow 50x18+0+14 \) -gravity center -geometry +0+10 -compose over -composite \
  "$tmp/og-tile.png" -gravity center -compose over -composite -strip "$icons/og-image.png"
echo "Icons written to waterfront/icons, waterfront/mac/app-icon.png and the iOS app icon."
