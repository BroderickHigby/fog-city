# The leaderboard on Cloudflare

The same server as the local one (`../app.mjs`), as one Cloudflare Worker with one D1 database.
`worker.mjs` translates between a Worker request and the Node request that `app.mjs` reads;
`../store/d1.mjs` is the store.

| | Board | Test copy |
|---|---|---|
| Worker and database | `fog-city-board` | `fog-city-board-test` |
| Deployed from | `main` | a pull request, or a manual run on a branch |

The workflow "Leaderboard on Cloudflare" (`.github/workflows/board-cloudflare.yml`) runs the tests
on both stores, finds or makes the database, applies `migrations/`, deploys, and runs `smoke.mjs`
against the deployed address. It uses the repository secrets `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID`. The token must be allowed to edit Workers and D1.

## What differs from the local server

- **No secret to set.** The key that signs run tokens is made inside the database on the first
  request (`meta.run_secret`). No person handles it.
- **Rate limits.** New players and email links are counted in the database, so every instance
  shares the count. The per-minute limits (any request, signed-in request) are counted by each
  instance: they are a flood brake, not an exact limit.
- **Email is off until a mail service is connected** (see [Mail](#mail)). Until then
  `PUT /players/me/email` answers `503 email_off`, and desktop-link requests from the phone page are
  stored and wait. Names, times, the daily board and delete-my-data all work.
- **Client address.** From `CF-Connecting-IP`, which Cloudflare sets on every request.
- **Clean-up.** An hourly schedule deletes run tokens that can no longer be used, mails the
  desktop links that are waiting and deletes the sent ones after 30 days.

## Mail

The Worker sends mail through whichever of these it finds (`mailerOf` in `worker.mjs`), from
`MAIL_FROM` (a variable; default `Fog City <hello@fogcity.fun>`):

- **Resend** (resend.com; the free plan covers 3,000 mails a month and 100 a day). Verify
  `fogcity.fun` there (it lists the DNS records to add), make an API key, and save it as the
  repository secret `RESEND_API_KEY`. The deploy workflow hands it to the Worker as a secret on the
  next run on `main` (run "Leaderboard on Cloudflare" by hand to do it at once).
- **Cloudflare Email Service** (beta; needs the Workers Paid plan to mail any address, and
  `fogcity.fun` as a domain in the Cloudflare account). Onboard the domain under Email Service >
  Email Sending, then add `"send_email": [{ "name": "EMAIL" }]` to `wrangler.jsonc`. A binding
  wins over the Resend key.

Once either is set, the desktop links stored so far go out within the hour. Set `data-email="on"`
on the game page's board tag to also show the update-email sign-up.

## Which pages may use it

`ALLOWED_ORIGINS` in `wrangler.jsonc`: `https://fogcity.fun` and the Cloudflare preview. Local
pages (loopback) are always allowed.

## How the game uses it

`waterfront/index.html` names the board in `<meta name="fog-city-board" content="https://...">`.
A hosted page that has the tag shows the leaderboard panel to every player; `?board=0` hides it.
A page on this machine ignores the tag and needs `?board=1` with a local board (`pnpm board`),
so development and tests never write to the public board. A player is made on the board only
when someone opens the panel or starts a race. Set `data-email="on"` on the tag when a mail
service is connected.

## Look at or fix the data

```bash
pnpm dlx wrangler@4.165.0 d1 execute fog-city-board --remote --command "SELECT name, ms FROM bests b JOIN players p ON p.id = b.player_id WHERE course_id = 'wharf' ORDER BY ms LIMIT 20"
pnpm dlx wrangler@4.165.0 d1 execute fog-city-board --remote --command "DELETE FROM players WHERE name = 'SomeName'"   # removes the player and their times
```

D1 keeps 30 days of point-in-time restore (`wrangler d1 time-travel`).

## Run it locally in the Cloudflare runtime

```bash
cd server/leaderboard/cloudflare
pnpm dlx wrangler@4.165.0 d1 migrations apply fog-city-board --local
pnpm dlx wrangler@4.165.0 dev --port 8792
node smoke.mjs http://127.0.0.1:8792
```
