# Fog City Strava Worker

Sends trainer rides from the game to Strava (`waterfront/trainer/strava.mjs`). It is one stateless Cloudflare Worker,
`fog-city-strava` (https://fog-city-strava.broderickhigby.workers.dev):

- `POST /token` trades a Strava sign-in code (or a refresh token) for tokens, with the Strava app's client secret, which
  must not be in the browser. The tokens go back to the player's browser and stay there; nothing is stored here.
- `/api/…` passes four Strava API calls on with the player's own bearer token: `POST uploads`, `GET uploads/:id`,
  `POST activities`, `GET athlete`. Every other path is refused.
- Browsers may call it only from fogcity.fun, the `fog-city-*` test Workers and a local dev server.

## Setting up the Strava app (once)

1. On https://www.strava.com/settings/api create an app: any name (e.g. "Fog City"), category "Virtual Ride" or "Other",
   website `https://fogcity.fun`, **Authorization Callback Domain `fogcity.fun`** (for a local dev server, `localhost`
   always works). A new app is in Strava's single-player mode: only its owner can connect. To let other riders' own Strava accounts connect through it, the owner upgrades it to 10 athletes in the same API settings (no review).
   Since June 2026 Strava asks new API developers for a Strava subscription.
2. Give the Worker the app's **Client ID** and **Client Secret**, either way:
   - as repository secrets `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET` (the workflow
     `.github/workflows/strava-cloudflare.yml` sets them on the Worker each deploy), or
   - in the game: the start menu's "Connect your Strava" (or Menu → Trainer → Strava → "Set up Strava"), on each computer (kept in that browser only).

## Tests

`node --test server/strava/worker.spec-node.mjs`
