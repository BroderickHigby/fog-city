# Fog City leaderboard

A small race leaderboard for the waterfront game (`waterfront/`): players with friendly names,
best times per course, an optional update email with double opt-in, and a delete-my-data path.
Plain Node (no framework, no new dependency), SQLite through Node's built-in `node:sqlite`.

Nothing here is deployed. The game only talks to the board when the page URL has `?board=1`,
and it runs as before when no board answers.

## Run it locally

```bash
pnpm board                     # http://127.0.0.1:8788, data in server/leaderboard/data/ (gitignored)
pnpm dev                       # in another terminal
# open http://127.0.0.1:5173/waterfront/?board=1
pnpm test:leaderboard          # server tests (loopback only)
node --test waterfront/profile/profile.spec-node.mjs   # client tests (also in pnpm test:waterfront)
```

Mail goes to the server's console (the console mailer). Open the confirm link it prints to
finish the double opt-in. `?boardUrl=http://127.0.0.1:<port>` points the page at another local
board; it accepts loopback addresses only, so a shared link cannot send a player's name or
email to someone else's server.

## What the player sees (`waterfront/profile/`)

- **Start menu panel** ("Leaderboard · FogRunner-4821"): rename, an optional email with an
  unticked consent box (the button stays off until it is ticked), "Remove my email" and
  "Delete my data".
- **Results card** after a race: your time, your best, your rank on that course.
- **No server**: the panel says the board is offline, times are kept on this device
  (`localStorage`), and the card says "Saved on this device".

The hook in `waterfront/main.js` is one import and one call behind `?board=1`. The client reads
the race through `race.info()` (phase, course id, the player's crossing time) and does not
change the race code.

## API

`auth` = `Authorization: Bearer <player id>.<player secret>` (returned once by `POST /players`;
the server stores only a SHA-256 of the secret).

| Method and path | Auth | What it does |
|---|---|---|
| `GET /health` | | `{ ok: true }` |
| `POST /players` | | New player with a friendly name: `{ id, name, token }` |
| `GET /players/me` | yes | Name and email status (address masked) |
| `PATCH /players/me` `{ name }` | yes | Rename: 3 to 20 of `A-Z a-z 0-9 _ -`, profanity filter, unique ignoring case and `_ -` |
| `DELETE /players/me` | yes | Deletes the player, their times, run tokens and email |
| `PUT /players/me/email` `{ email, consent: true, consentVersion, consentText }` | yes | Stores the address as pending with the consent time and text version, mails a confirm link |
| `DELETE /players/me/email` | yes | Withdraws the email |
| `POST /runs` `{ courseId }` | yes | At race start: a signed, single-use run token |
| `POST /runs/finish` `{ runToken, courseId, timeMs }` | yes | Submits a time: best, rank, players on the course |
| `GET /courses/:id/top` | | Top 20 (names and times only) |
| `GET /courses/:id/me` | yes | This player's best and rank |
| `GET /email/confirm?token=` | | Page with a Confirm button |
| `POST /email/confirm` | | Confirms (a POST, so a mail scanner that opens links cannot opt someone in) |
| `GET /email/unsubscribe?token=` | | One click: deletes the address |
| `POST /email/unsubscribe?token=` | | RFC 8058 one-click (mails carry `List-Unsubscribe` and `List-Unsubscribe-Post`) |

### Race-time checks

A run token is `base64url(run id, player id, course id, issued at) + "." + HMAC-SHA256`. The
finish is refused when the signature, player or course does not match, the token is older than
30 minutes, the token was used before, the time is under the course floor
(`courses.mjs`), or the time is longer than the wall clock since the token was issued (plus
3 s slack). A refused finish still spends the token, so a client cannot probe for the floor.

These checks stop casual cheating (edited requests, replays, impossible times). They do not stop
a modified client that waits the real time and then submits a good one. A server-side replay check
would need the game's inputs and the deterministic sim, which this board does not have.

### Rate limits (per process, in memory)

| Bucket | Key | Limit |
|---|---|---|
| any request | IP | 120 a minute |
| signed-in request | player | 60 a minute |
| new player | IP | 10 an hour |
| email sign-up | player | 5 an hour |
| confirm and unsubscribe links | IP | 20 an hour |

A refused request gets `429` with `Retry-After`.

## Configuration (environment)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8788` | Listening port (the relay uses 8787). |
| `HOST` | `127.0.0.1` | Interface. |
| `LEADERBOARD_DB` | `server/leaderboard/data/leaderboard.sqlite` | SQLite file. |
| `LEADERBOARD_SECRET` | random each run | HMAC key for run tokens, 32+ characters. Required when `NODE_ENV=production`. Without it, tokens issued before a restart stop working. |
| `LEADERBOARD_PUBLIC_URL` | `http://HOST:PORT` | The base of the links in mail. |
| `ALLOWED_ORIGINS` | (none) | Comma-separated game page origins. Loopback pages are always allowed; other origins get `403`. |
| `CLIENT_IP_HEADER` | (none) | Trusted proxy header for the client IP (last entry is used). Set it only behind a proxy that overwrites the header. |

## Storage

`store/interface.mjs` lists the methods; every one returns a Promise, so a managed database can
stand behind it with no change to `app.mjs`. `store/sqlite.mjs` is the local implementation. The
store contract test in `test/units.spec-node.mjs` shows what a new adapter must do. Stored data:
player id, name, secret hash, creation time; best time per course; the email address, its status,
consent time and consent text version, and hashes of the mailed tokens. No IP addresses are
stored. Unsubscribe and delete remove the rows; they are not soft-deleted.

## What hosting needs

Nothing is hosted, and nothing below has been created, planned or sent to any provider. The
files are written and tested offline; each production step waits for the owner's yes (the
gates at the end of this section).

Stage 1 is good to about 10,000 players: the built game in a private S3 bucket behind
CloudFront, and this server on one small instance behind a second CloudFront distribution.
One picture of it: [`docs/hosting/diagram.svg`](../../docs/hosting/diagram.svg).

### The stage 1 list

All of it is declared in one file, [`deploy/fog-city.yaml`](deploy/fog-city.yaml)
(CloudFormation), in region `us-west-2`, with the certificate in `us-east-1`. The file is used
for two stacks: created in `us-east-1` it makes the certificate only, created in `us-west-2`
it makes everything else. Every name starts with `fog-city`, and the buckets, distributions,
network, instance, disk, roles and log group are tagged `Project=fog-city`.

| # | What | Name or setting |
|---|---|---|
| 1 | Private, versioned S3 bucket for the game, public access blocked | `fog-city-game-<account>` |
| 2 | CloudFront distribution for the game, reading the bucket through origin access control | `fog-city-play` |
| 3 | One response-headers policy and two cache policies | `fog-city-security-headers`, `fog-city-game`, `fog-city-board-top` |
| 4 | ACM certificate for `play.<domain>` and `board.<domain>` | in `us-east-1` |
| 5 | DNS records | none are created: the domain is a parameter, and the records to add at the DNS host are stack outputs |
| 6 | VPC with 1 public subnet, 1 internet gateway, 1 route table | `fog-city-vpc`, `10.60.0.0/24` |
| 7 | Security group: inbound only from the CloudFront origin prefix list on the board port, no SSH | `fog-city-board-sg` |
| 8 | EC2 instance, Amazon Linux 2023 arm64 | `fog-city-board`, `t4g.micro` |
| 9 | Encrypted gp3 EBS volume for the SQLite file | 8 GB, kept when the stack or the instance goes |
| 10 | 1 public IPv4 address | on the instance |
| 11 | CloudFront distribution for the board; caching off except `GET /courses/:id/top` and `GET /daily/:day/top`, kept for 2 seconds | `fog-city-board` |
| 12 | Two SecureString parameters, made by hand: no value is in any file | `/fog-city/board/LEADERBOARD_SECRET`, `/fog-city/board/MAIL_KEY` |
| 13 | IAM role for the instance: Session Manager, read the 2 parameters, write the backup bucket (and its own logs and metrics) | `fog-city-board-instance` |
| 14 | IAM role for publishing: write the game bucket under `releases/`, change the origin path, invalidate `index.html` | `fog-city-deploy` |
| 15 | Private S3 bucket for backups, objects deleted after 30 days | `fog-city-board-backup-<account>` |
| 16 | CloudWatch log group (14 days) and 3 alarms: errors, full disk, process down | `/fog-city/board`, `fog-city-board-errors`, `fog-city-board-disk-full`, `fog-city-board-process-down` |
| 17 | AWS Budget with alerts at $25 and $100 | `fog-city-monthly` |
| 18 | The mail sender | a parameter, `resend` or `ses`; no resource |

The file also declares the parts those need to work and nothing else: the bucket policy and
origin access control for (1) and (2), the gateway attachment, route and subnet association
for (6), the instance profile for (13), the address and volume attachments for (8) to (10),
and the log filter the errors alarm counts. `test/deploy.spec-node.mjs` pins the full list.

### The instance

[`deploy/setup-instance.sh`](deploy/setup-instance.sh) sets it up on first boot (Amazon Linux
2023 arm64, Node 22.23.5 checked against its published SHA-256), and
[`deploy/fog-city-board.service`](deploy/fog-city-board.service) runs the server as the
non-root user `fogcity` and restarts it on failure.

| Setting | Value |
|---|---|
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `LEADERBOARD_DB` | `/var/lib/fog-city/board/leaderboard.sqlite`, on the EBS volume |
| `LEADERBOARD_PUBLIC_URL` | `https://board.<domain>` |
| `ALLOWED_ORIGINS` | `https://play.<domain>` |
| `CLIENT_IP_HEADER` | `x-forwarded-for`: CloudFront writes the address it saw as the last entry, after anything the visitor sent, and the server takes the last entry |
| `MAIL_SENDER`, `MAIL_FROM` | `resend` or `ses`, and the sender on the mail domain. In production the console mailer is refused |
| `LEADERBOARD_SECRET`, `MAIL_KEY` | read from the two parameters at each start, kept in memory only |

- Instance metadata version 2 only. No key pair and no SSH (`sshd` is switched off): access is
  through Session Manager.
- Security updates install themselves (`dnf-automatic`), and a weekly check restarts the
  instance when an update needs it.
- The server's output goes to the log group; the three alarms read that log and two
  measurements from the instance. Give the stack `AlarmTopicArn` to be told when one fires.

### What is built for it

| File | What it does |
|---|---|
| [`mailer-resend.mjs`](mailer-resend.mjs), [`mailer-ses.mjs`](mailer-ses.mjs) | Mail adapters with `send({ to, subject, text, headers })`. Each takes the key and a `fetch` function. The `List-Unsubscribe` headers go through, a failed send is a logged error and a `500` for that one request, and the key, the address and the mailed link are never logged. |
| [`mailer-env.mjs`](mailer-env.mjs) | Picks the mailer from `MAIL_SENDER` (`console` by default; `resend` or `ses` with `MAIL_KEY` and `MAIL_FROM`). |
| [`backup.mjs`](backup.mjs) | `node server/leaderboard/backup.mjs <sqlite file> <copy path>`: a consistent copy that holds only the rows that exist now. |
| [`deploy/backup-to-bucket.sh`](deploy/backup-to-bucket.sh) | The daily backup on the instance: copy, compress, upload. With the 30-day rule on the bucket, a deleted player is gone from every backup 30 days after the delete. |
| [`tools/floors.mjs`](tools/floors.mjs) | `node server/leaderboard/tools/floors.mjs <sqlite file>`: the fastest stored time for each course beside its floor, for tuning `courses.mjs`. |
| [`scripts/deploy/upload-plan.mjs`](../../scripts/deploy/upload-plan.mjs) | `node scripts/deploy/upload-plan.mjs <built folder>`: the upload plan for the game as JSON (key, type, encoding, cache rule, bytes). A dry run: it uploads nothing. |

### The owner's gates

Each production step waits for the owner's yes. None has been given.

| Gate | What a yes allows |
|---|---|
| The account | An AWS account for Fog City alone, apart from any other company's. Nothing can be created before it exists. |
| The domain | Choosing and registering the domain. `play.<domain>` and `board.<domain>` follow from it. |
| The buckets and distributions | The `us-east-1` stack (the certificate, with its validation records added at the DNS host), then the `us-west-2` stack: the two buckets, the two distributions and the policies. |
| The instance | The same `us-west-2` stack starts the instance, its disk and its address. Before it: the two SecureString parameters, made by hand. |
| The mail domain | Resend or SES, a verified sending domain (SPF, DKIM, DMARC), and the provider key in `/fog-city/board/MAIL_KEY`. |
| The budget | The alert address for `fog-city-monthly`, and the monthly cost itself. |
| The public link | The DNS records for `play.<domain>` and `board.<domain>`, `<meta name="fog-city-board" content="https://board.<domain>">` in the game page, and telling people. |

### Still open before the public link

1. **Privacy**: a privacy notice that names the stored data and its retention (backups: 30
   days; logs: 14 days), and an owner decision on how long unconfirmed addresses are kept (they
   are kept until replaced, withdrawn, unsubscribed or deleted today).
2. **Course floors**: tune `courses.mjs` from real fastest runs (`tools/floors.mjs`).
3. **Update mail**: only the confirm mail is sent today. Every update mail must carry the
   player's unsubscribe link and the `List-Unsubscribe` headers.
4. **One instance**: the rate limiter is per process and the database is one file, so stage 1
   is exactly one instance. More than that needs a shared limiter and a managed database behind
   a new store adapter.
5. **The hop from CloudFront to the instance** is plain HTTP on the board port (visitors always
   reach CloudFront over HTTPS). Encrypting that hop needs a certificate on the instance.
6. **The board port** is open to all of CloudFront's origin-facing servers, so someone else's
   distribution could be pointed at it and skip this one's cache rules. A shared secret header
   that the server checks would close that; it needs a change in `app.mjs`.
