# fog-city
A drivable, satirical near-future San Francisco in the browser. Three.js + Rapier, real SF open data.

## Play the waterfront game

Install the pinned dependencies with `pnpm install --frozen-lockfile`, then run `pnpm dev` and open [the waterfront](http://localhost:5173/waterfront/). The [waterfront controls and game guide](./waterfront/README.md) covers driving, walking, fares and starting locations.

To build the standalone waterfront game for a static web host, choose an empty output directory and serve it at the site's root or in a directory such as `/waterfront/`.

```sh
pnpm build:waterfront ./dist-waterfront
python3 -m http.server 8080 --bind 127.0.0.1 --directory ./dist-waterfront
```

Open [the standalone game](http://localhost:8080/). The directory contains the game, San Francisco tiles, models, textures, audio and attribution pages. The standard `pnpm build` command packages the original Fog City campaign.
