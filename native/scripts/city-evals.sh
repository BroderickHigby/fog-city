#!/bin/sh
# The city evals: road holes, pass-through, floating or sunken objects,
# missing textures and frame time, on scripted routes across the city
# (eo-app --city-survey; see native/eo-app/src/city_survey.rs).
#
# Usage: native/scripts/city-evals.sh [--no-build] [--out DIR] [survey switches...]
#   --no-build   use the release eo-app as built
#   --out DIR    where findings.json, the captures and contact-sheet.png go
#                (default native/bench-out/city-survey)
#   anything else goes to eo-app, e.g. --survey-routes market_street
#
# Prints one line per eval: "EVAL <name>: PASS|FAIL|SKIP (...)".
# Exit codes: 0 every eval passed; 1 an eval found a new defect (one not in
# native/eo-app/data/city-survey-baseline.json); 2 the evals could not run
# (build, data, GPU or arguments).
set -u
NATIVE=$(cd "$(dirname "$0")/.." && pwd)
cd "$NATIVE" || exit 2
BUILD=1
OUT="$NATIVE/bench-out/city-survey"
while [ $# -gt 0 ]; do
  case "$1" in
    --no-build) BUILD=0; shift ;;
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
./target/release/eo-app --city-survey --survey-out "$OUT" "$@" >"$OUT/survey.log" 2>&1
CODE=$?
grep -E '^EVAL |^survey: [0-9]+ findings' "$OUT/survey.log"
case $CODE in
  0|1) ;;
  *) grep -q '^EVAL city_survey: ERROR' "$OUT/survey.log" || echo "EVAL city_survey: ERROR (eo-app exited $CODE; see $OUT/survey.log)"; CODE=2 ;;
esac
echo "city evals: exit $CODE; report $OUT/findings.json, log $OUT/survey.log"
exit $CODE
