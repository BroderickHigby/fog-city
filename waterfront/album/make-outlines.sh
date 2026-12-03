#!/bin/zsh
# The grey outlines of the album's empty frames (waterfront/album/outlines/<postcard id>.webp), drawn from
# game pictures of each postcard camera (scripts/qa/waterfront/capture.mjs with the cameras of
# menu-postcards/postcards.json, clear weather). Needs ImageMagick 7.
#   zsh waterfront/album/make-outlines.sh <folder of <id>.png captures>
src=${1:?folder of captures}; out=${0:A:h}/outlines; mkdir -p $out
for f in $src/*.png; do
  id=${f:t:r}
  magick "$f" -resize 400x225^ -gravity center -extent 400x225 -colorspace gray -blur 0x1.1 \
    -morphology Convolve Sobel:0 \( +clone -morphology Convolve Sobel:90 \) -compose plus -composite \
    -negate -level 58%,96% +level 32%,100% -quality 50 -define webp:method=6 "$out/$id.webp"
done
