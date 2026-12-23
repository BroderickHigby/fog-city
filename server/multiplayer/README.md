# Multiplayer rooms

The server for live multiplayer in the Waterfront game (`waterfront/multiplayer/`): up to eight
drivers in a room see each other's cars and race each other.
Everyone joins the lobby (the open rooms OPEN1, OPEN2, ...: 24 drivers each, the fullest first) when they start
driving, so they see each other's cars with names above them; a private room (8, by code or link) is for friends.
In the lobby a car says where it is 6 times a second instead of 15, and a race takes the first 8 who say "in". Each browser drives its own car and
says where it is fifteen times a second; the room passes that on and runs the race (who is in, the
grid, the green light, the finish times, the result). No physics runs on the server.

fogcity.fun has it on: `waterfront/index.html` names the room server in
`<meta name="fog-city-multiplayer" content="https://fog-city-mp.broderickhigby.workers.dev">`. Empty content
turns it off again. A page on this machine ignores the meta and needs `?mp=1` (below).

## Parts

- `room.mjs`: one room and its race. Pure: the host hands it a clock and the sockets' messages.
- `directory.mjs`, `auth.mjs`: accounts, sessions, results and the open rooms with space. A device
  gets a guest account the first time it plays. "Sign in with Google" turns the guest into a Google
  account that follows the player to other devices. The server keeps Google's id for the person and
  the driver name: no email address and no picture.
- `app.mjs`: the HTTP routes under `/mp/`. `seat.mjs`: one WebSocket's life in a room. A connection
  without a valid session sits in as a visitor under a friendly name: a name a player chose shows only
  with an account behind it, which reports and bans can reach.
- `main.mjs`: the Node host (`pnpm rooms`, port 8790). `cloudflare/`: the Cloudflare Worker host,
  with a Durable Object per room and one for the directory.
- `bot.mjs`: a scripted driver for tests. `cloudflare/smoke.mjs`: a check of a running server from outside.

The messages and the rules both ends share are in `waterfront/multiplayer/protocol.mjs`.

## Run it here

    pnpm rooms                      # the room server on 127.0.0.1:8790
    pnpm dev                        # the game
    # open http://127.0.0.1:5173/waterfront/?mp=1 in two windows; add &room=ABCDE to meet in one room

`pnpm test:multiplayer` runs the server tests. The client tests run with `pnpm test:waterfront`.

## Friends, messages and rematches

- A friend who opens an invite link (`?room=CODE`) or types a private room's code is put on the street beside
  the driver who was there first (`waterfront/multiplayer/meet.mjs`), once they are free (no fare, in a car).
  "Go to" in the panel does the same for any driver in the room who is not racing.
- Drivers talk in preset lines (`SAY` in `protocol.mjs`), sent by id: there is no free text.
- "Race again" on the result card proposes the same course. When two press it at once, both are in one race.
- One address may make 60 new accounts an hour. A device coming back with its own account is not counted, and
  past the limit the game still seats new players, as visitors without an account.

`node scripts/qa/waterfront/multiplayer-friend.mjs` plays all of this in a browser against a scripted friend.

## Tag

`tag.mjs`: a game for the open city with no course and no start line. One driver starts it from the panel, the
others get an offer (Y joins and brings them beside a player). One driver is "it" and passes it on by getting
within 7 m of another; whoever has been free the longest after 3 minutes wins. The room decides who is tagged
from the places the cars send anyway. A driver in a race cannot join, and a race takes its drivers out of tag.
The numbers are `TAG` in `waterfront/multiplayer/protocol.mjs`.
`node scripts/qa/waterfront/multiplayer-tag.mjs` plays a round in a browser against a scripted driver.

## Computer drivers

A race with fewer than four people gets computer drivers up to four cars (`waterfront/multiplayer/fillers.mjs`).
The room knows nothing about them: where each one is comes only from the course, the race's id and the room's
clock, so every browser in the race draws the same cars and gets the same times. They keep to their line and
cannot be pushed. Their names end in "(computer)", and the results the room keeps count people only.

## Who is online

Every open game (not only those in a room) keeps one more socket, to `/mp/online` (`online.mjs`; client
`waterfront/multiplayer/online.mjs`). It says where the car is every 3 seconds and gets back everyone
else's place, which the L map and the minimap draw as blue arrows (`online-store.mjs`). On Cloudflare
this is one Durable Object, `Online`, whose sockets use the Hibernation API: it is billed only while it
answers, and a player costs about one request a minute (20 incoming messages count as one).

## Production

The `Multiplayer rooms` workflow (`.github/workflows/multiplayer-cloudflare.yml`) tests the server and
deploys it from main with `cloudflare/wrangler.prod.jsonc` as the Worker `fog-city-mp`: rooms only, no game
files, open to pages on https://fogcity.fun. It then runs `cloudflare/smoke.mjs` against it.

On the Workers Free plan the rooms share the account's daily limits (Durable Objects: 100,000 requests,
where 20 incoming socket messages count as one, and 13,000 GB-s). A driver sends 15 places a second, so
roughly 2,000 driver-minutes a day fit. Past a limit, rooms fail until 00:00 UTC and the game shows
multiplayer as offline; the drive itself is unaffected. Workers Paid lifts it.

## The dev site

The `Multiplayer dev site` workflow (`.github/workflows/multiplayer-dev.yml`) builds the game,
turns multiplayer on in that copy (`cloudflare/stamp-dev.mjs`) and deploys the copy and the room
server together as the Worker `fog-city-mp-dev`. The Worker has no route and no custom domain, so
it cannot change fogcity.fun. The dev copy sends nothing to analytics.

## Sign in with Google

Off until the Worker has a client id. In the Google Cloud console make an OAuth client of type
"Web application" with the dev site's address as an authorised JavaScript origin, then set
`GOOGLE_CLIENT_ID` in `cloudflare/wrangler.jsonc` (a client id is public, not a secret). Without it
players are guests and their results stay with the device.

## Reports and the owner's review

A player can report another driver with Report beside the driver's name, in a room or on the map, and
say why: the name, the driving, cheating or something else. For each reported account the directory
keeps the number of reports, the count for each reason, each name that was reported with its count and
the drivers who reported it (their account ids, up to 20), the time of the first and the last report,
and where the last one came from (a room, a race or the map). A record keeps up to 12 different names
(`REPORTS.names`); past that, a report with a new name counts under the driver's name now. A driver may
send 20 reports an hour, and only from a live account: a deleted or banned one cannot report, and a
banned one cannot rename itself (it can still delete its data).
Deleting an account deletes the reports about it and takes its id off the reports it sent (they stay,
with their counts). A record that falls off the review list (500 accounts) is deleted.

A name that three different drivers report as offensive goes back to a friendly name at once
(`REPORTS.toReset` in `directory.mjs`). Only drivers whose accounts were at least a day old when they
reported count (`REPORTS.reporterAgeMs`), so new accounts made to gang up on a name do nothing. After
three such resets the account keeps its friendly name (name locked; `unlock` undoes it). Either way the reports stay on the owner's list until he closes them. Apple asks for a
timely response to reports (App Review Guideline 1.2), so look at the list often.

The review routes (`GET /mp/admin/reports`, `POST /mp/admin/moderate` in `app.mjs`) are on only when the
Worker has the secret `ADMIN_TOKEN`. The owner sets it himself, once, signed in to Cloudflare
(`npx wrangler login`):

    npx wrangler secret put ADMIN_TOKEN --config server/multiplayer/cloudflare/wrangler.prod.jsonc

Wrangler asks for the value: a long random string (24 characters or more; `openssl rand -hex 32` makes
one) that he keeps in his password manager or Doppler. The secret stays set across deploys. Without it,
or with any other token, the routes answer 404 like an unknown address. The dev site is a separate
Worker (`--config server/multiplayer/cloudflare/wrangler.jsonc`), and the local server reads
`MP_ADMIN_TOKEN`.

The review tool is `scripts/moderation/reports.mjs`. It takes the tokens from the environment only
(`MP_ADMIN_TOKEN` here, `BOARD_ADMIN_TOKEN` for the leaderboard), never prints them, and skips a server
whose token is not set:

    pnpm moderation                  # open reports on both servers, newest first, in Pacific time
    pnpm moderation mp ban <pid>     # also: unban, reset-name, unlock, dismiss (dismiss closes the reports)

With Doppler, put `doppler run --` in front: it adds the tokens to the environment. Without it,
`read -rs MP_ADMIN_TOKEN && export MP_ADMIN_TOKEN` and paste the token: nothing shows, and it stays out
of the shell history. `--json` prints the raw answers and `--help` the rest. `MP_URL` points the tool at
another server, such as the local one (`http://127.0.0.1:8790`). Its tests (`scripts/qa/moderation/`,
part of `pnpm test:waterfront`) run it against both servers on loopback.
