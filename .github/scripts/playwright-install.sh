#!/usr/bin/env bash
# Run one Playwright install command with a time limit, and try again after a pause when it hangs
# or fails. Its system package part (apt) hung for 30 minutes on 2026-12-24, on two pull requests
# (271 and 326, from 01:43 to 02:20 UTC), until the job's own time limit cancelled the whole job
# after its unit tests had passed. A normal run takes 30 to 60 seconds.
#
#   .github/scripts/playwright-install.sh install-deps chromium firefox webkit
#   .github/scripts/playwright-install.sh install --with-deps chromium
#
# Each try is stopped after PLAYWRIGHT_TRY_SECONDS (default 240). The next try starts after a pause
# of PLAYWRIGHT_PAUSE_SECONDS times the try number (default 60: one minute, then two), at most
# PLAYWRIGHT_TRIES tries (default 3). At the defaults a hang ends the command in about 15 minutes.
set -uo pipefail

tries="${PLAYWRIGHT_TRIES:-3}"
limit="${PLAYWRIGHT_TRY_SECONDS:-240}"
pause="${PLAYWRIGHT_PAUSE_SECONDS:-60}"

# apt: give up on a download that sends nothing for 30 s and fetch it again (the default waits
# 120 s), and wait up to 2 minutes for a package lock that another program holds.
if [ -d /etc/apt/apt.conf.d ]; then
  printf '%s\n' 'Acquire::Retries "3";' 'Acquire::http::Timeout "30";' 'Acquire::https::Timeout "30";' \
    'DPkg::Lock::Timeout "120";' | sudo tee /etc/apt/apt.conf.d/80-playwright-install > /dev/null || true
fi

for try in $(seq 1 "$tries"); do
  echo "::group::playwright $* (try $try of $tries, stopped after $limit s)"
  timeout --kill-after=20 "$limit" pnpm exec playwright "$@"
  code=$?
  echo "::endgroup::"
  if [ "$code" -eq 0 ]; then exit 0; fi
  if [ "$code" -eq 124 ] || [ "$code" -eq 137 ]; then
    echo "::warning::playwright $* hung: stopped after $limit s (try $try of $tries)"
  else
    echo "::warning::playwright $* failed with exit code $code (try $try of $tries)"
  fi
  if [ "$try" -ge "$tries" ]; then break; fi
  # A stopped try can leave apt-get running and a package install half done.
  sudo pkill -x apt-get || true
  sleep "$((pause * try))"
  timeout 120 sudo dpkg --configure -a || true
done
echo "::error::playwright $* did not finish in $tries tries"
exit 1
