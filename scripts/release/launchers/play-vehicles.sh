#!/bin/sh
# The macOS archive names this file play-vehicles.command.
cd "$(dirname "$0")" || exit 1
fail() {
    echo "$1" >&2
    if [ -t 0 ]; then
        printf 'Press Return to close. '
        read -r answer
    fi
    exit 1
}

command -v python3 >/dev/null 2>&1 || fail 'Install Python 3 from python.org and open this launcher again.'
if [ "${1-}" = "--dry-run" ]; then
    exec python3 scripts/setup-assets.py --vehicle-playtest --dry-run
fi
python3 scripts/setup-assets.py --vehicle-playtest || fail 'Vehicle asset setup stopped. Run this launcher again to resume.'
if [ "${1-}" = "--install-only" ]; then exit 0; fi

spawn=--ride-bicycle
for argument do
    if [ "$argument" = "--drive-boat" ]; then spawn=; fi
done
if [ -n "$spawn" ]; then set -- "$spawn" "$@"; fi
launcher=./play.sh
case "$0" in *.command) launcher=./play.command ;; esac
exec "$launcher" --vehicle-entry --vehicle-occupants --npc-life "$@"
