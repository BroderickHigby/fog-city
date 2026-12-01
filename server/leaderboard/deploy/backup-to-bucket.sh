#!/bin/bash
# One backup of the leaderboard database to the backup bucket (fog-city-board-backup.service).
#
# backup.mjs writes a consistent copy that holds only the rows that exist now; the copy is
# compressed and uploaded as board/leaderboard-<UTC time>.sqlite.gz. The bucket deletes objects
# after 30 days (its lifecycle rule), so a player who deleted their data is gone from every
# backup 30 days after the delete. The instance's role may write objects and nothing else: it
# cannot read, list or delete backups.
#
# The settings come from /etc/fog-city/board.env (EnvironmentFile).
set -euo pipefail

: "${LEADERBOARD_DB:?}" "${BACKUP_BUCKET:?}" "${AWS_REGION:?}"

work=/var/lib/fog-city/backup-work
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
copy="$work/leaderboard-$stamp.sqlite"

if [ ! -f "$LEADERBOARD_DB" ]; then
  echo "backup: no database yet, nothing to copy"
  exit 0
fi

# (a copy left by a run that was stopped half-way)
find "$work" -maxdepth 1 -type f -name 'leaderboard-*' -delete
trap 'rm -f "$copy" "$copy.part" "$copy.gz"' EXIT

/opt/fog-city/node/bin/node --no-warnings /opt/fog-city/app/server/leaderboard/backup.mjs "$LEADERBOARD_DB" "$copy" >/dev/null
gzip -9 "$copy"
aws s3 cp "$copy.gz" "s3://$BACKUP_BUCKET/board/leaderboard-$stamp.sqlite.gz" \
  --region "$AWS_REGION" --only-show-errors
echo "backup: uploaded board/leaderboard-$stamp.sqlite.gz"
