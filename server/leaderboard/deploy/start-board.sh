#!/bin/bash
# Starts the leaderboard for systemd (fog-city-board.service), as the service user.
#
# Reads the two secrets from Parameter Store with the instance's role and hands them to the
# server in its environment only. They are never written to disk and never printed: this script
# does not trace its commands and echoes neither value. When a secret cannot be read the script
# stops, the AWS CLI's own error line goes to the log, and systemd tries again in a few seconds.
#
# The settings that are not secret come from /etc/fog-city/board.env (EnvironmentFile).
set -euo pipefail

: "${AWS_REGION:?AWS_REGION is not set (see /etc/fog-city/board.env)}"

read_secret() {
  aws ssm get-parameter --region "$AWS_REGION" --name "$1" --with-decryption \
    --query Parameter.Value --output text
}

LEADERBOARD_SECRET="$(read_secret /fog-city/board/LEADERBOARD_SECRET)"
MAIL_KEY="$(read_secret /fog-city/board/MAIL_KEY)"
export LEADERBOARD_SECRET MAIL_KEY

exec /opt/fog-city/node/bin/node /opt/fog-city/app/server/leaderboard/main.mjs
