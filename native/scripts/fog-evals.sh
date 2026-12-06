#!/bin/sh
# The Fog City evals: race, fare, Ride Along, city map, Bay FM, the solids, ghosts, progress,
# race traffic, the live race (a local server on 127.0.0.1 and two clients), and
# the checks ported from the browser game's QA: handling (reverse whip, grip back),
# junctions (no car stands in one) and four seeded Ride Along drives,
# played offscreen on the real city with the real renderer (eo-app
# src/play/fog_sim.rs). One summary line per eval (`EVAL <name> PASS|FAIL`).
#
#   native/scripts/fog-evals.sh [out-dir] [eval,eval,...] [eo-app switches...]
#
# The traffic runs in lockstep with the game (`--traffic-lockstep`, on here):
# two runs on one build give the same lines. `--no-traffic-lockstep` after the
# eval list runs it threaded, as the game does.
#
# Exit 0: every eval passed (an eval that failed after an UPSTREAM traffic
# jam gets one retry). Exit 1: an eval failed (or the run broke).
# Exit 2: no eo-app release build. Key frames and logs: <out-dir>/fog/<eval>/.
set -u
here=$(cd "$(dirname "$0")/.." && pwd)
bin="$here/target/release/eo-app"
out=${1:-"$here/bench-out/fog-evals"}
evals=${2:-fog_all}
[ $# -ge 2 ] && shift 2 || shift $#
if [ ! -x "$bin" ]; then
  echo "no $bin: run cargo build --release -p eo-app in native/" >&2
  exit 2
fi
mkdir -p "$out"
"$bin" --play --bench --segments "$evals" --width 1920 --height 1080 --out "$out" "$@" > "$out/run.log" 2>&1
code=$?
grep -E '^(EVAL |  FAIL )' "$out/run.log"
if ! grep -q '^EVAL ' "$out/run.log"; then
  tail -20 "$out/run.log"
  echo "fog evals: FAIL (exit $code, no eval ran), see $out/run.log"
  exit 1
fi
# An eval that failed after the street traffic jammed round the car (an
# upstream traffic fault, logged as UPSTREAM) gets one more try, alone.
failed=0
if [ $code -ne 0 ] && ! grep -qE '^EVAL [a-z_]+ FAIL' "$out/run.log"; then
  failed=1 # it broke with no failed eval to blame: never a pass
  tail -20 "$out/run.log"
fi
for name in $(grep -E '^EVAL [a-z_]+ FAIL' "$out/run.log" | awk '{print $2}' | sort -u); do
  if grep -q 'UPSTREAM traffic' "$out/fog/$name/log.txt" 2>/dev/null; then
    echo "retry $name: it failed after an upstream traffic jam"
    "$bin" --play --bench --segments "$name" --width 1920 --height 1080 --out "$out/retry" "$@" > "$out/retry-$name.log" 2>&1
    grep -E '^(EVAL |  FAIL )' "$out/retry-$name.log"
    grep -qE "^EVAL $name PASS" "$out/retry-$name.log" && continue
  fi
  failed=1
done
if [ $failed -ne 0 ]; then
  echo "fog evals: FAIL, see $out/run.log"
  exit 1
fi
if [ $code -ne 0 ]; then
  echo "fog evals: PASS (an eval passed on its retry after an upstream traffic jam)"
else
  echo "fog evals: PASS"
fi
exit 0
