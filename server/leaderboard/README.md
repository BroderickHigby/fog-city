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

## What hosting needs (not done)

1. **A host for one Node 22.18+ process** with a persistent disk for the SQLite file, or a managed
   database behind a new store adapter. Several instances also need a shared rate limiter.
2. **Secrets**: `LEADERBOARD_SECRET` (32+ random characters) in the host's secret store.
3. **HTTPS** at a public URL; set `LEADERBOARD_PUBLIC_URL` to it.
4. **The game page**: add `<meta name="fog-city-board" content="https://board.example">` to
   `waterfront/index.html` and set `ALLOWED_ORIGINS` to the page's origin.
5. **A mail provider adapter**: an object with `send({ to, subject, text, headers })` passed to
   `startServer({ mailer })`. It needs a verified sending domain (SPF, DKIM, DMARC), and the
   provider key as a secret. Every update mail must carry the player's unsubscribe link and the
   `List-Unsubscribe` headers; sending update mail (not only the confirm mail) is not built.
6. **Privacy**: a privacy notice that names the data above and the retention, and an owner
   decision on how long unconfirmed addresses are kept (they are kept until replaced, withdrawn,
   unsubscribed or deleted today).
7. **Backups** of the database, and a check that deletes also reach the backups within the
   retention period.
8. **Course floors**: tune `courses.mjs` from real fastest runs before the board is public.
