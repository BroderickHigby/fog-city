#!/bin/sh
# Reconstruct the reviewed limestone, shaft, paving, soffit and room materials.
# All paths written here are private build scratch. The caller decodes final
# RGB once into lossless PNG and discards these intermediate encodings.
set -eu
facades="$1/facades"
surfaces="$1/surfaces"
out="$2"
mkdir -p "$out"

# The covered ceiling was originally dressed from the 768px stone study.
magick "$facades/facade-kit-albedo.webp" -crop 1024x1024+0+0 +repage -resize 768x768 \
    -colorspace gray -colorspace sRGB -fill '#c7c3b9' -colorize 28% -quality 91 "$out/early-stone.jpg"
magick "$out/early-stone.jpg" -crop 132x60+171+12 +repage \
    '(' +clone -flop ')' +append '(' +clone -flip ')' -append -quality 88 "$out/early-cut.jpg"
magick "$out/early-cut.jpg" -resize 256x128 -write mpr:stone +delete -size 256x512 tile:mpr:stone \
    -colorspace gray -colorspace sRGB -fx 'u*(.43+.28*(j/h))' -quality 88 "$out/portico-soffit.jpg"
magick "$surfaces/concrete_albedo.webp" -resize 512x512 -write mpr:stone +delete -size 512x1024 tile:mpr:stone \
    -colorspace gray -colorspace sRGB -fx 'u*(.34+.66*(j/h)^1.55)' -quality 88 "$out/portico-paving.jpg"

# Final ashlar uses the full-resolution limestone cell of the authored kit. Rebuild
# the tangent-space blue channel from XY; mirrored crops invert the matching axis.
magick "$facades/facade-kit-albedo.webp" -crop 1024x1024+0+0 +repage \
    -colorspace gray -colorspace sRGB -fill '#c7c3b9' -colorize 28% -quality 90 "$out/stone.jpg"
magick "$facades/facade-kit-detail.webp" -crop 1024x1024+0+0 +repage \
    -channel B -fx '(1+sqrt(max(0,1-(2*r-1)^2-(2*g-1)^2)))/2' +channel -depth 8 "PNG24:$out/stone-normal.png"
magick "$out/stone.jpg" -crop 176x80+228+16 +repage \
    '(' +clone -flop ')' +append '(' +clone -flip ')' -append -quality 88 "$out/cut-stone.jpg"
magick "$out/stone-normal.png" -crop 176x80+228+16 +repage \
    '(' +clone -flop -channel R -negate +channel ')' +append \
    '(' +clone -flip -channel G -negate +channel ')' -append "PNG24:$out/cut-normal.png"
magick "$out/stone.jpg" -colorspace sRGB -evaluate multiply .38 -fill '#343832' \
    -colorize 13% -quality 90 "$out/sheltered-stone.jpg"
magick "$out/stone.jpg" '(' "$facades/macro_weathering.webp" -resize '1024x1024!' -colorspace gray ')' \
    -fx 'u*(1-(.45+.25*v)*exp(-8*(1-j/h))-(.18+.15*v)*exp(-2.6*(1-j/h)))' -quality 92 "$out/splash-course.jpg"
magick -size 96x192 xc:black \
    -fx 'exp(-((i/(w-1)-.5)/(.155+.105*(1-j/(h-1))))^2)*(.38+.57*(j/(h-1))^.85)' \
    +level-colors 'black,#ffdfa8' -depth 8 -quality 95 "$out/column-graze.jpg"

# Four existing office cells followed by the original circulation study.
magick "$facades/window-atlas-day.webp" -crop 1024x256+0+1280 +repage -resize 768x192 \
    -colorspace RGB -evaluate multiply .48 -colorspace sRGB -quality 88 "$out/four-day.jpg"
magick "$facades/window-atlas-night.webp" -crop 1024x256+0+1280 +repage -resize 768x192 \
    -colorspace RGB -evaluate multiply 3.8 -colorspace sRGB -quality 90 "$out/four-night.jpg"
magick "$out/four-day.jpg" '(' "$facades/window-atlas-day.webp" -crop 256x256+768+1536 +repage \
    -resize 192x192 -colorspace RGB -evaluate multiply 1.45 -colorspace sRGB ')' +append -quality 91 "$out/rooms-day.jpg"
magick "$out/four-night.jpg" '(' "$facades/window-atlas-night.webp" -crop 256x256+768+1536 +repage \
    -resize 192x192 -colorspace RGB -evaluate multiply 1.16 -colorspace sRGB -fill '#f6c68d' -colorize 5% ')' \
    +append -quality 92 "$out/rooms-night.jpg"
