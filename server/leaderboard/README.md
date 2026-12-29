# Fog City leaderboard

A small race leaderboard for the waterfront game (`waterfront/`): players with friendly names,
best times per course, a daily board (each player's best shift total per San Francisco day), an
optional update email with double opt-in, and a delete-my-data path.
Plain Node (no framework, no new dependency), SQLite through Node's built-in `node:sqlite`.

The hosted board runs on Cloudflare ([`cloudflare/README.md`](cloudflare/README.md)). A hosted game page
uses it when the page names it; a page on this machine talks to a board only with `?board=1`.
The game runs as before when no board answers.

## Run it locally

```bash
pnpm board                     # http://127.0.0.1:8788, data in server/leaderboard/data/ (gitignored)
pnpm dev                       # in another terminal
# open http://127.0.0.1:5173/waterfront/?board=1
pnpm test:leaderboard          # server tests (loopback only), on the local store and on the D1 store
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

The hook in `waterfront/main.js` is one import and one call (`boardSetup` in `waterfront/profile/api.mjs` decides if the page uses a board). The client reads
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
| `GET /players/me/settings` | yes | The game's driver name and menu settings kept with this player: `{ settings, at }` (`settings` null when none) |
| `PUT /players/me/settings` `{ settings }` | yes | Replaces them: one JSON object, at most about 4 KB; only this player reads it; deleted with the player |
| `DELETE /players/me` | yes | Deletes the player, their times, daily totals, run tokens and email |
| `PUT /players/me/email` `{ email, consent: true, consentVersion, consentText }` | yes | Stores the address as pending with the consent time and text version, mails a confirm link |
| `DELETE /players/me/email` | yes | Withdraws the email |
| `POST /runs` `{ courseId }` | yes | At race start: a signed, single-use run token |
| `POST /runs/finish` `{ runToken, courseId, timeMs }` | yes | Submits a time: best, rank, players on the course |
| `GET /courses/:id/top` | | Top 20 (names and times only) |
| `GET /courses/:id/me` | yes | This player's best and rank |
| `PUT /courses/:id/ghost` `{ timeMs, data }` | yes | The packed run of this player's best time on the course: see [Ghost runs](#ghost-runs) |
| `GET /courses/:id/ghost?who=leader\|ahead\|me` | `me` only | A run to race: `{ ghost: { name, ms, data, me } \| null }` |
| `GET /daily`, `POST /daily/runs`, `POST /daily/finish`, `GET /daily/:day/top`, `GET /daily/:day/me`, `GET /players/me/history` | | The daily board: see [Daily board](#daily-board) |
| `GET /email/confirm?token=` | | Page with a Confirm button |
| `POST /email/confirm` | | Confirms (a POST, so a mail scanner that opens links cannot opt someone in) |
| `GET /email/unsubscribe?token=` | | One click: deletes the address |
| `POST /email/unsubscribe?token=` | | RFC 8058 one-click (mails carry `List-Unsubscribe` and `List-Unsubscribe-Post`) |

### Ghost runs

The game records every race (`waterfront/ghost/`): the car's place 10 times a second from the green
light to the line, 8 bytes a sample, sent as base64url text (a 90 s race is about 10 KB). When a
finish is a new best on the board, the game sends that run with `PUT /courses/:id/ghost`. The board
keeps one run per player and course and takes it only when `timeMs` is the time it holds for that
player, so the finish checks below have passed for it. It checks the shape (`ghosts.mjs`: header,
version, a sample count that matches the time within one sample, at most 15 minutes) and does not
replay the drive. A faster time retires the old run until its own arrives.

`GET /courses/:id/ghost` hands a run out with the driver's name and time, which the board's top list
shows anyway: `who=leader` is the fastest time that has a run; `who=ahead` (signed in) is the next
time faster than this player's, their own run when nobody is ahead, and the leader when they have no
time yet; `who=me` is their own. "Delete my data" deletes the player's runs with everything else.
Uploads are limited to 20 per player per 10 minutes.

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
| new player | IP | 60 an hour |
| email sign-up | player | 5 an hour |
| confirm and unsubscribe links | IP | 20 an hour |
| daily shift start | player | 60 in 10 minutes |

A refused request gets `429` with `Retry-After`. Every route counts against its address (the
preflight too), and every signed-in route against its player. An IPv4 address is its own key. An
IPv6 address counts by its /64, so a client cannot get a new limit from the next address in its
own block.

## Daily board

Every player drives the same seeded shift each San Francisco calendar day. The board keeps each
player's best total of the day and shows the day's top 20. The server names the day, takes
totals and ranks them. It does not make the shift and it does not drive it, so it cannot check a
total: it can only refuse one that no shift could reach. Like the rest of this server it runs on
loopback only. The game side of the daily shift is not in this repository yet.

| Method and path | Auth | What it does |
|---|---|---|
| `GET /daily` | | `{ day, dataVersion, endsAt }`: the server's day, the version of the city data the shift is seeded from, and when the day ends (epoch ms) |
| `POST /daily/runs` `{ day }` | yes | At shift start: `{ runToken, issuedAt, day }`, a signed, single-use run token for that day. `day` must be the server's day |
| `POST /daily/finish` `{ runToken, day, totalCents, parts }` | yes | Stores the player's best of the day. Answers `{ accepted, day, totalCents, improved, best, rank, players, top }` in one answer |
| `GET /daily/:day/top` | | `{ day, entries }`: the top 20 of that day, each `{ rank, name, totalCents }`. Sent with `Cache-Control: public, max-age=2` |
| `GET /daily/:day/me` | yes | `{ day, best, rank, players }`: this player's best and rank that day (`null` when they have none) |
| `GET /players/me/history` | yes | `{ today, streak, days }`: the last 30 days this player drove, newest first, each `{ day, best, rank, players }` |

`best` is `{ totalCents, parts, at }`. `parts` is `{ fares, race }` in whole cents: the fares of the
shift and the race money. The parts must add up to `totalCents`. A page that reads the top list
every 2 seconds uses 30 of its address's 120 requests a minute; after a finish it needs no second
request, because the answer carries the rank and the top list. A finish:

```json
{ "runToken": "eyJy...", "day": "2026-12-01", "totalCents": 61250, "parts": { "fares": 11250, "race": 50000 } }
```

### The day

The day is the calendar day in `America/Los_Angeles`, written `YYYY-MM-DD`, from
`Intl.DateTimeFormat`. It turns at San Francisco midnight, whatever the player's own clock or
time zone says. The day the clocks go forward is 23 hours long and the day they go back is 25;
`endsAt` is right on both. A client should ask `GET /daily` for the day and never work it out
itself.

### Checks on a finish

In this order (`daily.mjs` and `app.mjs`):

1. The token's signature is good, it belongs to this player, and it is a daily token (a race
   token does not work here, nor a daily token on a race). If not: `400 bad_token`. Nothing is
   spent, because this player has no token of their own in the request.
2. The token is 30 minutes old at most (`400 token_expired`). An expired token never works again.
3. The token was not used before (`409 token_used`). **From here the token is spent, and every
   refusal below costs it**, so a client cannot try other numbers on the same token.
4. `day` is the token's day (`422 wrong_day`).
5. The token's day is the server's day. A shift that started before midnight may finish up to
   10 minutes after it and still counts for its own day (`422 wrong_day` after that).
6. `totalCents` is whole cents from 0 up (`422 bad_total`); `parts` has exactly `fares` and
   `race`, whole cents from 0 up, adding up to the total (`422 bad_parts`); neither part nor the
   total is over its ceiling (`422 over_ceiling`).
7. The wall clock since the token was issued is not shorter than the shortest possible shift
   (`422 too_fast`).

The same total again, or a lower one, changes nothing (`improved: false`). The board orders a day
by the higher total; of equal totals the earlier finish ranks higher. A player's `rank` is their
place in that list, so two players never share a rank.

### The ceiling and the floor

The numbers are named constants in `daily.mjs`. Change one there and the ceiling and the floor
follow; `test/daily.spec-node.mjs` pins the results.

| Constant | Value | Where it comes from |
|---|---|---|
| `FARE_BASE_CENTS`, `FARE_CENTS_PER_METRE` | 1,250 and 1.25 | `waterfront/taximeter.mjs` `quoteRide` |
| `LONGEST_RIDE_M` | 3,000 m | above any ride `waterfront/city-dispatch.mjs` books |
| `BEST_FARE_CENTS` | 5,000 | 1,250 + 3,000 x 1.25 |
| `TOP_MULTIPLIER` | 4 | the top fare multiplier |
| `MOST_FARES` | 12 | **assumed**: the most fares one shift can hold |
| `FIRST_PLACE_CENTS` | 50,000 | `waterfront/race/field.mjs` `PURSE[0]` |
| `PART_CEILINGS.fares` | 240,000 | 12 x 5,000 x 4 |
| `PART_CEILINGS.race` | 50,000 | first place |
| **`DAILY_CEILING_CENTS`** | **290,000 ($2,900.00)** | 240,000 + 50,000 |
| `SHORTEST_FARE_MS` | 5,429 | 240 m (`waterfront/journey.mjs`) at 70 m/s, and a 1 s stop at each end |
| `FEWEST_FARES` | 1 | **assumed**: the fewest fares in a shift that reaches its end |
| `SHORTEST_RACE_MS` | 25,000 | the lowest course floor in `courses.mjs`; **assumed**: every finished shift has driven its race |
| **`DAILY_MIN_SHIFT_MS`** | **30,429** | 1 x 5,429 + 25,000 |

The three assumed numbers are this server's reading of the shift, because the game's daily shift
is not on GitHub yet. Check them against the game before the board is public. Three choices of
this server to check there too: the parts are named `fares` and `race`, the $1,000 stake against
Dax is not counted in the race part, and totals below zero are refused.

### History and the streak

`GET /players/me/history` lists the days of the last 30 (today included) on which the player has
a stored shift, with the rank they hold on each now. `streak` is the server's count of days in a
row with a stored shift, counting back from today. A day not played yet does not break it: with
nothing stored today the count starts at yesterday. The streak is counted over all stored days,
not only the 30 listed.

### What the checks do not stop

- **A made-up total.** A modified client can start a shift, wait 31 seconds and send any total
  up to $2,900.00. The server cannot tell it from a driven one. The ceiling is far above a normal
  good shift, so a made-up total can top the board.
- **A made-up split.** The parts only have to add up and stay under their own ceilings.
- **Many players for one person.** There are no accounts. Each new player is a new name on the
  board, and the only brake is 60 new players an hour for each address. A refused or deleted
  player can come back as a new one.
- **Practice and shared routes.** A player can drive the day's shift as often as they like and
  send only the best one, and the shift is the same for everyone, so a good route can be passed
  around. The board keeps the best total; it does not know how it was reached.
- **Someone else driving.** A token is tied to a player, not to a person or a device.

Stopping the first two needs the server to replay the shift from the day's seed and the player's
inputs in the game's deterministic sim. This board has neither the seed nor the sim. Until then
the top of the board needs a person to look at it before anything rides on it.

## Security

What the server holds to. Each has a test in `test/security.spec-node.mjs` (the console mailer's
is in `test/units.spec-node.mjs`):

- **Body size**: a body over 4 KB is refused with `413` on every route that reads one; a request
  that declares a larger body is refused before it is read, and the connection closes.
- **Rate limits**: the table above, on every route.
- **Responses**: the public lists hold names and results only. No response holds an email
  address, a location, a device id, another player's id or the secret. One exception by design:
  `GET /players/me` and `PUT /players/me/email` show the signed-in player their own address
  masked (`r***@example.com`).
- **Logs**: a normal session logs nothing. An unexpected error is logged as one line of text with
  email addresses and the secret replaced, never as the error object. The console mailer masks
  the address it prints. The secret, sign-in tokens and client addresses are never logged.
- **Bad requests**: a request whose address is not a URL gets `400`. An error in the request
  listener is logged; it cannot end the process.
- **Delete**: `DELETE /players/me` leaves no row in any table, and SQLite overwrites the deleted
  content in the database file (`PRAGMA secure_delete`).

Left open, because each is more than a small fix:

- Results are not verified (see "What the checks do not stop", and the same for race times).
- Rate limits live in the memory of one process: a restart clears them and several processes do
  not share them. There is no cap on connections or on the number of players in total.
- Nothing is pruned but run tokens: players who never came back and old daily rows stay until
  the player deletes their data. How long to keep them is an owner decision.
- Names are unique ignoring case and `_ -`, but lookalikes (`O` and `0`, `l` and `1`) are
  different names, so one player can imitate another's name.
- The sign-in token is a bearer token: on anything but loopback it needs HTTPS.
- Delete reaches the database file only. Copies outside it (backups, disk snapshots) are not
  touched, and a database file made before `secure_delete` was set keeps its old free pages
  until it is vacuumed.
- The race top list shows when each best time was set (`at`); the daily top does not.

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
| `LEADERBOARD_ADMIN_TOKEN` | (none) | The owner's review routes (`/admin/…`), 24+ characters. Without it they answer 404. The Worker reads the secret `ADMIN_TOKEN` instead: see [Reports and the owner's review](#reports-and-the-owners-review). |

## Storage

`store/interface.mjs` lists the methods; every one returns a Promise, so a managed database can
stand behind it with no change to `app.mjs`. `store/sqlite.mjs` is the local implementation. The
store contract test in `test/units.spec-node.mjs` shows what a new adapter must do. Stored data:
player id, name, secret hash, creation time; best time per course; the best shift total per
San Francisco day with its two parts and its finish time; the email address, its status,
consent time and consent text version, and hashes of the mailed tokens. No IP addresses are
stored. Unsubscribe and delete remove the rows; they are not soft-deleted.

## Hosting

The board runs on Cloudflare (a Worker and a D1 database): see [`cloudflare/README.md`](cloudflare/README.md).
The list below is what a Node host would need; on Cloudflare, items 1 to 3 and 7 are covered.

## What a Node host needs (not done)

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

## Reports and the owner's review

A player can report another player's name on a list (`POST /reports` `{ name, why, courseId? }`, auth)
and say why: `name` (the name is offensive), `cheating` (the time) or `other`. Each report is kept as one
row: the reported player, the name reported, the reporter's player id, the reason, the place (a course's
list, the daily list or the board) and the time. A player may send 20 reports an hour. Deleting a player
deletes the reports about them and the ones they sent.

A name that three different players report as offensive goes back to a friendly name at once
(`REPORTS_TO_RESET` in `app.mjs`). Only reports sent by players at least a day old count
(`REPORTER_AGE_MS`), so new players made to gang up on a name do nothing. The reports stay on the owner's list until he closes them. Apple asks
for a timely response to reports (App Review Guideline 1.2), so look at the list often.

The review routes (`GET /admin/reports?limit=`, and `POST /admin/moderate` `{ id | name, action }` with
`reset-name`, `delete` or `dismiss`) are on only when the Worker has the secret `ADMIN_TOKEN`. The owner
sets it himself, once, signed in to Cloudflare (`npx wrangler login`):

    npx wrangler secret put ADMIN_TOKEN --config server/leaderboard/cloudflare/wrangler.jsonc

Wrangler asks for the value: a long random string (24 characters or more; `openssl rand -hex 32` makes
one; not the multiplayer one) that he keeps in his password manager or Doppler. The secret stays set
across deploys. Without it, or with any other token, the routes answer 404 like an unknown address. The
local server reads `LEADERBOARD_ADMIN_TOKEN`.

The review tool, `scripts/moderation/reports.mjs`, reads the token from `BOARD_ADMIN_TOKEN` (and the
multiplayer one from `MP_ADMIN_TOKEN`), never prints it, and groups the board's reports by player:

    pnpm moderation                                # open reports on both servers, newest first, in Pacific time
    pnpm moderation board reset-name <player id>   # also: delete, dismiss (closes the reports); or --name <name>

Put `doppler run --` in front to take the tokens from Doppler. `BOARD_URL` points the tool at another
board, such as the local one (`http://127.0.0.1:8788`). More in
[the multiplayer README](../multiplayer/README.md#reports-and-the-owners-review).
