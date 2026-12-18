#!/bin/bash
# Draws the Apple Vision Pro app icon from the game's loading-screen logo (src/ui/loading/logo.svg)
# with make-vision-icon.swift, into the app's asset catalog, when its layers are missing or older
# than the logo or the tool. The Xcode build runs it before it compiles the catalog (project.yml's
# pre-build script) and the hosted Mac CI runs it too; the layers are not committed, as the
# exported scene is not: the logo is their one source and its fonts are the Mac's (Futura first).
# Run from anywhere on a Mac:  visionos/tools/draw-vision-icon.sh [--force]
set -e
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
LOGO="$ROOT/src/ui/loading/logo.svg"
TOOL="$ROOT/visionos/tools/make-vision-icon.swift"
STACK="$ROOT/visionos/FogCityVision/Assets.xcassets/AppIcon.solidimagestack"
LAYERS="Front Middle Back"
fresh=yes
for layer in $LAYERS; do
  png="$STACK/$layer.solidimagestacklayer/Content.imageset/$(echo "$layer" | tr '[:upper:]' '[:lower:]').png"
  if [ ! -f "$png" ] || [ "$LOGO" -nt "$png" ] || [ "$TOOL" -nt "$png" ]; then fresh=no; fi
done
if [ "$fresh" = yes ] && [ "$1" != "--force" ]; then
  echo "the app icon's layers are newer than the logo and the tool: kept"
  exit 0
fi
# An Xcode build runs this with the visionOS SDK in its environment (SDKROOT and the rest), which
# would build the AppKit tool for the headset: run it as a plain Mac script instead, with the same
# Xcode as the build.
env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin HOME="$HOME" ${TMPDIR:+"TMPDIR=$TMPDIR"} \
  ${DEVELOPER_DIR:+"DEVELOPER_DIR=$DEVELOPER_DIR"} \
  /usr/bin/xcrun --sdk macosx swift "$TOOL" "$LOGO" "$STACK"
