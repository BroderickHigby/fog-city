#!/bin/sh
# The city evals: road holes, pass-through, floating or sunken objects,
# missing textures and frame time, on scripted routes across the city
# (eo-app --city-survey; see native/eo-app/src/city_survey.rs); then the
# postcard gate: eight fixed landmark views at the hyper tier compared with
# their baselines, the triangles and objects drawn per view, the load time and
# the memory over the tour (eo-app --shots with EO_POSTCARD_GATE; see
# native/eo-app/src/bench/postcards.rs and native/eo-app/data/postcards/).
#
# Usage: native/scripts/city-evals.sh [--no-build] [--out DIR] [--no-postcards]
#        [--postcards-only] [--update-baselines] [survey switches...]
#   --no-build          use the release eo-app as built
#   --out DIR           where findings.json, the captures and contact-sheet.png go
#                       (default native/bench-out/city-survey); the postcards go
#                       to DIR/postcards
#   --no-postcards      the survey only (the postcard evals print SKIP)
#   --postcards-only    the postcard gate only (the survey's evals do not run)
#   --update-baselines  write the postcard baselines and their counts from this
#                       build (native/eo-app/data/postcards/), on purpose, after a
#                       change that is meant to change a landmark; review and
#                       commit the PNGs and gate.json. Load time and memory are
#                       still judged.
#   anything else goes to the survey, e.g. --survey-routes market_street
#
# Prints one line per eval: "EVAL <name>: PASS|FAIL|SKIP|UPDATED (...)".
# Exit codes: 0 every eval passed; 1 an eval found a new defect (one not in
# native/eo-app/data/city-survey-baseline.json) or a postcard eval failed;
# 2 the evals could not run (build, data, GPU or arguments).
set -u
NATIVE=$(cd "$(dirname "$0")/.." && pwd)
cd "$NATIVE" || exit 2
BUILD=1
OUT="$NATIVE/bench-out/city-survey"
SURVEY=1
POSTCARDS=1
UPDATE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --no-build) BUILD=0; shift ;;
    --no-postcards) POSTCARDS=0; shift ;;
    --postcards-only) SURVEY=0; shift ;;
    --update-baselines) UPDATE=1; shift ;;
    --out) [ $# -ge 2 ] || { echo "--out needs a folder"; exit 2; }; OUT="$2"; shift 2 ;;
    *) break ;;
  esac
done
mkdir -p "$NATIVE/bench-out" || exit 2
if [ "$BUILD" = 1 ]; then
  command -v cargo >/dev/null 2>&1 || { echo "EVAL city_survey: ERROR (cargo is not on PATH; add the Rust toolchain to PATH or pass --no-build)"; exit 2; }
  cargo build --release -p eo-app >"$NATIVE/bench-out/city-evals-build.log" 2>&1 || {
    echo "EVAL city_survey: ERROR (cargo build --release -p eo-app failed; see bench-out/city-evals-build.log)"
    exit 2
  }
fi
[ -x ./target/release/eo-app ] || { echo "EVAL city_survey: ERROR (no ./target/release/eo-app)"; exit 2; }
mkdir -p "$OUT" || exit 2
CODE=0
if [ "$SURVEY" = 1 ]; then
  ./target/release/eo-app --city-survey --survey-out "$OUT" "$@" >"$OUT/survey.log" 2>&1
  CODE=$?
  grep -E '^EVAL |^survey: [0-9]+ findings' "$OUT/survey.log"
  case $CODE in
    0|1) ;;
    *) grep -q '^EVAL city_survey: ERROR' "$OUT/survey.log" || echo "EVAL city_survey: ERROR (eo-app exited $CODE; see $OUT/survey.log)"; CODE=2 ;;
  esac
else
  echo "EVAL city_survey: SKIP (--postcards-only)"
fi
if [ "$POSTCARDS" = 1 ]; then
  PC="$OUT/postcards"
  GATE="$NATIVE/eo-app/data/postcards/gate.json"
  rm -rf "$PC" && mkdir -p "$PC" || exit 2
  # a fresh process: the load time counts from its start. No traffic or people:
  # their simulation is not repeatable to the pixel from run to run (the parked
  # cars, which are props, stay).
  EO_POSTCARD_GATE="$GATE" EO_POSTCARD_UPDATE="$UPDATE" ./target/release/eo-app \
    --shots "$NATIVE/eo-app/data/postcards/postcards.shots.json" --out "$PC" \
    --width 1920 --height 1080 --quality hyper --no-agents >"$PC/postcards.log" 2>&1
  PCODE=$?
  grep -E '^EVAL |^  postcard ' "$PC/postcards.log"
  case $PCODE in
    0) ;;
    1) if grep -qE '^EVAL (postcard_|load_time|memory)' "$PC/postcards.log"; then [ "$CODE" = 2 ] || CODE=1; else echo "EVAL postcards: ERROR (eo-app exited 1 before a verdict; see $PC/postcards.log)"; CODE=2; fi ;;
    *) echo "EVAL postcards: ERROR (eo-app exited $PCODE; see $PC/postcards.log)"; CODE=2 ;;
  esac
  [ "$UPDATE" = 1 ] && echo "postcards: baselines rewritten in native/eo-app/data/postcards/; look at each PNG and review the gate.json diff before committing"
else
  echo "EVAL postcard_images: SKIP (--no-postcards)"
  echo "EVAL postcard_geometry: SKIP (--no-postcards)"
  echo "EVAL load_time: SKIP (--no-postcards)"
  echo "EVAL memory: SKIP (--no-postcards)"
fi
echo "city evals: exit $CODE; report $OUT/findings.json, log $OUT/survey.log, postcards $OUT/postcards"
exit $CODE
