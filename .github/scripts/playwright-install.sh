#!/usr/bin/env bash
# Run one Playwright install command, and try again when it hangs, crawls or fails.
#
#   .github/scripts/playwright-install.sh install-deps chromium firefox webkit
#   .github/scripts/playwright-install.sh install --with-deps chromium
#
# A normal run takes 30 to 60 seconds. Its system package part (apt) failed two ways on 2026-12-24:
# from 01:43 to 02:20 UTC it hung for 30 minutes on two pull requests (271 and 326), until the job's
# own time limit cancelled the whole job; at 10:19 UTC GitHub's first Ubuntu mirror sent one machine
# 0.2 MB/s of the 222 MB it needs, and three tries of four minutes each were not enough (338).
#
# A try ends when nothing moves for PLAYWRIGHT_STALL_SECONDS (default 120): no new output and no new
# byte in the files that it downloads. It also ends after PLAYWRIGHT_TRY_SECONDS (default 240), except
# the last one of PLAYWRIGHT_TRIES (default 3), which goes on as long as something moves. The next try
# asks another Ubuntu mirror first, after a pause of PLAYWRIGHT_PAUSE_SECONDS times the try number
# (default 20), and apt keeps the packages that it already has. All of it ends after
# PLAYWRIGHT_TOTAL_SECONDS (default 1200: keep the step's own time limit above it).
set -uo pipefail

tries="${PLAYWRIGHT_TRIES:-3}"
limit="${PLAYWRIGHT_TRY_SECONDS:-240}"
stall="${PLAYWRIGHT_STALL_SECONDS:-120}"
pause="${PLAYWRIGHT_PAUSE_SECONDS:-20}"
total="${PLAYWRIGHT_TOTAL_SECONDS:-1200}"
# GitHub's images name three Ubuntu mirrors in this file, a line each: address, tab, priority:N.
mirrors="${PLAYWRIGHT_MIRRORS:-/etc/apt/apt-mirrors.txt}"
# Where the downloads grow: package lists, packages, browsers.
downloads="${PLAYWRIGHT_DOWNLOADS:-/var/lib/apt/lists /var/cache/apt/archives $HOME/.cache/ms-playwright ${TMPDIR:-/tmp}/playwright-download-*}"

log="$(mktemp)"
trap 'rm -f "$log"' EXIT

# apt: give up on a download that sends nothing for 30 s and fetch it again (the default waits
# 120 s), and wait up to 2 minutes for a package lock that another program holds.
if [ -d /etc/apt/apt.conf.d ]; then
  printf '%s\n' 'Acquire::Retries "3";' 'Acquire::http::Timeout "30";' 'Acquire::https::Timeout "30";' \
    'DPkg::Lock::Timeout "120";' | sudo tee /etc/apt/apt.conf.d/80-playwright-install > /dev/null || true
fi

# One try of at most $1 seconds, its output shown as it comes. $why says what stopped it.
run_try() {
  local most="$1" pid size shown=0 now mark="" moved="$SECONDS" alive=1
  shift
  why=""
  : > "$log"
  timeout --kill-after=20 "$most" pnpm exec playwright "$@" >> "$log" 2>&1 &
  pid=$!
  while [ "$alive" -eq 1 ]; do
    sleep 1
    kill -0 "$pid" 2> /dev/null || alive=0
    size="$(stat -c %s "$log")"
    if [ "$size" -gt "$shown" ]; then
      tail -c "+$((shown + 1))" "$log" | head -c "$((size - shown))"
      shown="$size"
    fi
    # shellcheck disable=SC2086 # (several paths, one with a star)
    now="$size $(sudo du -sk $downloads 2> /dev/null)"
    if [ "$now" != "$mark" ]; then
      mark="$now"
      moved="$SECONDS"
    elif [ -z "$why" ] && [ "$((SECONDS - moved))" -ge "$stall" ]; then
      why="nothing moved for $stall s"
      kill "$pid" 2> /dev/null || true # (timeout passes it on to everything it started)
    fi
  done
  wait "$pid"
  code=$?
  if [ -z "$why" ] && { [ "$code" -eq 124 ] || [ "$code" -eq 137 ]; }; then why="not finished after $most s"; fi
  if [ -z "$why" ] && [ "$code" -ne 0 ]; then why="exit code $code"; fi
}

for try in $(seq 1 "$tries"); do
  left="$((total - SECONDS))"
  if [ "$left" -le 0 ]; then break; fi
  most="$limit"
  if [ "$try" -ge "$tries" ] || [ "$most" -gt "$left" ]; then most="$left"; fi
  echo "::group::playwright $* (try $try of $tries, at most $most s)"
  run_try "$most" "$@"
  echo "::endgroup::"
  if [ -z "$why" ]; then exit 0; fi
  echo "::warning::playwright $*: $why (try $try of $tries)"
  if [ "$try" -ge "$tries" ]; then break; fi
  # A stopped try can leave apt-get running and a package install half done.
  sudo pkill -x apt-get || true
  sleep "$((pause * try))"
  timeout 120 sudo dpkg --configure -a || true
  # The mirror that this try asked first (the lowest number) goes behind the others.
  if [ -f "$mirrors" ]; then
    asked="$(grep -oE 'priority:[0-9]+' "$mirrors" | sort -t: -k2 -n | head -n 1)"
    sudo sed -i "s/$asked\$/priority:$((10 * try))/" "$mirrors" || true
  fi
done
echo "::error::playwright $* did not finish: $try of $tries tries in $SECONDS s"
exit 1
