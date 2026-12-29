# fog-city
A drivable, satirical near-future San Francisco in the browser. Three.js + Rapier, real SF open data.

Contributors and coding agents should start with the [shared Fog City rules](AGENTS.md).

## Play the waterfront game

[Play Fog City](https://fogcity.fun/). The [Waterfront release workflow](.github/workflows/waterfront-pages.yml) builds and boots the public game on pull requests. A successful release build on `main` publishes to GitHub Pages and records cold and warm driving tests against the Cloudflare-managed domain. The deployed [revision](https://fogcity.fun/release.json) identifies the source commit.

The runner tests at 480 × 320 with low graphics and SwiftShader. It runs the same probe on the built artifact before publishing and the public domain afterward. To measure your own browser at full quality, run `WATERFRONT_BROWSER_CHANNEL=chrome node scripts/qa/waterfront/live.mjs https://fogcity.fun/ ./latency-results`. The JSON records the graphics profile, timing, and distance driven.

Install the pinned dependencies with `pnpm install --frozen-lockfile`, then run `pnpm dev` and open [the waterfront](http://localhost:5173/waterfront/). The [waterfront controls and game guide](./waterfront/README.md) covers driving, walking, fares and starting locations.

To build the standalone waterfront game for a static web host, choose an empty output directory and serve it at the site's root or in a directory such as `/waterfront/`.

```sh
pnpm build:waterfront ./dist-waterfront
python3 -m http.server 8080 --bind 127.0.0.1 --directory ./dist-waterfront
```

Open [the standalone game](http://localhost:8080/). The directory contains the game, San Francisco tiles, models, textures, audio and attribution pages. The standard `pnpm build` command packages the original Fog City campaign.
