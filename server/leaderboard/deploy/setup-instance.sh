#!/bin/bash
# Sets up the Fog City board instance: Amazon Linux 2023 on arm64 (t4g.micro), Node 22.
#
# Run as root, from the checkout at /opt/fog-city/app, with the settings below in the
# environment. The stack's first-boot script (fog-city.yaml, UserData) does exactly that. It is
# safe to run again: every step checks what is already there, and it never formats a volume
# that holds a file system.
#
#   FOG_DOMAIN          the domain: the game is play.<domain>, the board is board.<domain>
#   FOG_REGION          us-west-2
#   FOG_BOARD_PORT      the port the board listens on (8788)
#   FOG_DATA_VOLUME_ID  the EBS volume for the SQLite file (vol-...)
#   FOG_BACKUP_BUCKET   fog-city-board-backup-<account>
#   FOG_MAIL_SENDER     resend or ses
#   FOG_MAIL_FROM       the sender, "Fog City <updates@mail.<domain>>"
#
# What it does:
#   1. turns on automatic security updates (dnf-automatic, plus a weekly restart when one needs it)
#   2. installs the pinned Node release, checked against its published SHA-256
#   3. makes the service user "fogcity" (no login, no shell)
#   4. mounts the data volume at /var/lib/fog-city
#   5. writes /etc/fog-city/board.env (no secret is in it)
#   6. installs the systemd units and the log shipping, and starts the board
#
# No secret is read, written or printed here. The two secrets live in Parameter Store
# (/fog-city/board/LEADERBOARD_SECRET, /fog-city/board/MAIL_KEY); start-board.sh reads them at
# each start. Access to the instance is through Session Manager only: no SSH key is installed
# and sshd is switched off.
#
# To put a newer server on the instance later (through Session Manager):
#   sudo git -C /opt/fog-city/app fetch --depth 1 origin <branch, tag or commit>
#   sudo git -C /opt/fog-city/app checkout --detach FETCH_HEAD
#   sudo systemctl restart fog-city-board
set -euo pipefail

NODE_VERSION=22.23.5
# From https://nodejs.org/dist/v22.23.5/SHASUMS256.txt (node-v22.23.5-linux-arm64.tar.xz).
NODE_SHA256=2babb9eb5264860d540849f4b064a6fbdebcdc323657d9d382ce23d313fd5e09

APP=/opt/fog-city/app
DEPLOY="$APP/server/leaderboard/deploy"
DATA=/var/lib/fog-city

say() { echo "setup: $*"; }
die() { echo "setup: $*" >&2; exit 1; }

# ---- checks -----------------------------------------------------------------------------------
[ "$(id -u)" -eq 0 ] || die "run as root"
. /etc/os-release
[ "${ID:-}" = amzn ] && [ "${VERSION_ID:-}" = 2023 ] || die "this script is for Amazon Linux 2023"
[ "$(uname -m)" = aarch64 ] || die "this script is for arm64 (aarch64)"
[ -f "$DEPLOY/fog-city-board.service" ] || die "the checkout is not at $APP"

: "${FOG_DOMAIN:?}" "${FOG_REGION:?}" "${FOG_BOARD_PORT:?}" "${FOG_DATA_VOLUME_ID:?}" "${FOG_BACKUP_BUCKET:?}" "${FOG_MAIL_SENDER:?}" "${FOG_MAIL_FROM:?}"
[[ "$FOG_DOMAIN" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] || die "FOG_DOMAIN does not look like a domain"
[[ "$FOG_REGION" =~ ^[a-z]{2}(-[a-z]+)+-[0-9]$ ]] || die "FOG_REGION does not look like a region"
[[ "$FOG_BOARD_PORT" =~ ^[0-9]{4,5}$ ]] || die "FOG_BOARD_PORT is not a port"
[[ "$FOG_DATA_VOLUME_ID" =~ ^vol-[0-9a-f]+$ ]] || die "FOG_DATA_VOLUME_ID is not a volume id"
[[ "$FOG_BACKUP_BUCKET" =~ ^[a-z0-9][a-z0-9.-]+[a-z0-9]$ ]] || die "FOG_BACKUP_BUCKET is not a bucket name"
[[ "$FOG_MAIL_SENDER" =~ ^(resend|ses)$ ]] || die "FOG_MAIL_SENDER must be resend or ses"
[[ "$FOG_MAIL_FROM" =~ ^[A-Za-z0-9\ ._-]*\<?[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\>?$ ]] || die "FOG_MAIL_FROM must look like: Fog City <updates@mail.example>"

# ---- 1. automatic security updates ---------------------------------------------------------------
# Amazon Linux 2023 stays on the release it was launched with unless told otherwise, so follow
# the newest release, then let dnf-automatic install security updates as they appear.
say "updates"
echo latest > /etc/dnf/vars/releasever
dnf -y -q upgrade
dnf -y -q install dnf-automatic dnf-utils amazon-cloudwatch-agent logrotate xfsprogs tar xz
sed -i -e 's/^upgrade_type *=.*/upgrade_type = security/' -e 's/^apply_updates *=.*/apply_updates = yes/' /etc/dnf/automatic.conf
grep -q '^upgrade_type = security$' /etc/dnf/automatic.conf || die "could not set upgrade_type in /etc/dnf/automatic.conf"
grep -q '^apply_updates = yes$' /etc/dnf/automatic.conf || die "could not set apply_updates in /etc/dnf/automatic.conf"
systemctl enable --now dnf-automatic.timer

# Session Manager is the only way in.
systemctl disable --now sshd.service >/dev/null 2>&1 || true

# ---- 2. Node --------------------------------------------------------------------------------------
node_dir="/opt/fog-city/node-v$NODE_VERSION"
if [ ! -x "$node_dir/bin/node" ]; then
  say "Node $NODE_VERSION"
  tmp="$(mktemp -d)"
  curl -fsSL --retry 5 --retry-delay 3 -o "$tmp/node.tar.xz" "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-arm64.tar.xz"
  echo "$NODE_SHA256  $tmp/node.tar.xz" | sha256sum --check --quiet || die "the Node download does not match its checksum"
  rm -rf "$node_dir.new"
  mkdir -p "$node_dir.new"
  tar -xJf "$tmp/node.tar.xz" -C "$node_dir.new" --strip-components=1 --no-same-owner
  mv "$node_dir.new" "$node_dir"
  rm -rf "$tmp"
fi
ln -sfn "$node_dir" /opt/fog-city/node
/opt/fog-city/node/bin/node -e '
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 18)) { console.error("Node 22.18 or newer is needed, this is " + process.version); process.exit(1); }
  process.removeAllListeners("warning");
  require("node:sqlite");
' || die "Node is too old or has no node:sqlite"

# ---- 3. the service user --------------------------------------------------------------------------
id fogcity >/dev/null 2>&1 || useradd --system --no-create-home --home-dir /nonexistent --shell /sbin/nologin fogcity

# ---- 4. the data volume ---------------------------------------------------------------------------
# The volume is attached a little after the instance starts: wait for it. Its device is found by
# the volume id, so no other disk can be taken for it.
device="/dev/disk/by-id/nvme-Amazon_Elastic_Block_Store_${FOG_DATA_VOLUME_ID/-/}"
say "waiting for the data volume $FOG_DATA_VOLUME_ID"
for _ in $(seq 1 120); do [ -b "$device" ] && break; sleep 5; done
[ -b "$device" ] || die "the data volume did not appear at $device"
if ! mountpoint -q "$DATA"; then
  kind="$(blkid -o value -s TYPE "$device" || true)"
  if [ -z "$kind" ]; then
    # Format only a volume with no signature of any kind on it.
    [ -z "$(wipefs --no-act --output TYPE --noheadings "$device")" ] || die "the data volume holds something that is not a file system: not touching it"
    say "new volume: making the file system"
    mkfs.xfs -q -L fogcity-data "$device"
  fi
  uuid="$(blkid -o value -s UUID "$device")"
  [ -n "$uuid" ] || die "the data volume has no file system id"
  mkdir -p "$DATA"
  grep -q "UUID=$uuid " /etc/fstab || echo "UUID=$uuid $DATA xfs defaults,nofail,nodev,nosuid,noexec 0 2" >> /etc/fstab
  mount "$DATA"
fi
mountpoint -q "$DATA" || die "$DATA is not mounted"
install -d -m 0700 -o fogcity -g fogcity "$DATA/board" "$DATA/backup-work"

# ---- 5. settings (no secret) ----------------------------------------------------------------------
# CLIENT_IP_HEADER: CloudFront writes the address it saw as the last entry of X-Forwarded-For,
# after anything the visitor sent, and the board takes the last entry. Only CloudFront can reach
# the port (the security group), so that entry cannot be forged.
install -d -m 0755 /etc/fog-city
umask 027
cat > /etc/fog-city/board.env <<SETTINGS
NODE_ENV=production
HOST=0.0.0.0
PORT=$FOG_BOARD_PORT
LEADERBOARD_DB=$DATA/board/leaderboard.sqlite
LEADERBOARD_PUBLIC_URL=https://board.$FOG_DOMAIN
ALLOWED_ORIGINS=https://play.$FOG_DOMAIN
CLIENT_IP_HEADER=x-forwarded-for
MAIL_SENDER=$FOG_MAIL_SENDER
MAIL_FROM="$FOG_MAIL_FROM"
MAIL_REGION=$FOG_REGION
AWS_REGION=$FOG_REGION
BACKUP_BUCKET=$FOG_BACKUP_BUCKET
SETTINGS
umask 022
chown root:fogcity /etc/fog-city/board.env
chmod 0640 /etc/fog-city/board.env

# ---- 6. units, logs, start ------------------------------------------------------------------------
install -d -m 0750 /var/log/fog-city
cat > /etc/logrotate.d/fog-city-board <<'ROTATE'
/var/log/fog-city/board.log {
  weekly
  size 20M
  rotate 4
  copytruncate
  compress
  missingok
  notifempty
}
ROTATE

for unit in fog-city-board.service fog-city-board-backup.service fog-city-board-backup.timer \
            fog-city-reboot-if-needed.service fog-city-reboot-if-needed.timer; do
  install -m 0644 "$DEPLOY/$unit" "/etc/systemd/system/$unit"
done
chmod 0755 "$DEPLOY/start-board.sh" "$DEPLOY/backup-to-bucket.sh"
systemctl daemon-reload
systemctl enable --now fog-city-board-backup.timer fog-city-reboot-if-needed.timer
systemctl enable fog-city-board.service
systemctl restart fog-city-board.service

/opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl -a fetch-config -m ec2 -s -c "file:$DEPLOY/cloudwatch-agent.json"

say "done. The board starts once both secrets are in Parameter Store:"
say "  /fog-city/board/LEADERBOARD_SECRET and /fog-city/board/MAIL_KEY"
say "Check it with: systemctl status fog-city-board ; curl -s http://127.0.0.1:$FOG_BOARD_PORT/health"
