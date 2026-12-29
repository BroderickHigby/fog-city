# Haight Street: Haight-Ashbury's character

The Upper Haight, Haight St from Masonic Ave to Stanyan St, read as any row of Victorians: grey
fronts and the city's small icon signs. This module adds what people know the street by. It is
render only: no collision, and no city building is hidden or replaced.

## What it draws

| Piece | Where | Building (DataSF footprint) |
|---|---|---|
| **Love on Haight**: the whole street wall in rainbow tie-dye, a big peace badge, rainbow lettering, rainbow and peace flags, string lights | 1400 Haight, at Masonic | `201006.0004145` |
| **Piedmont Boutique**: purple front, pink sign, and the giant legs in fishnet stockings and red heels hanging out of the upstairs window | 1452 Haight | `201006.0009890` |
| **Ben & Jerry's** on the corner of Haight and Ashbury: the city's own lit scoop-shop front, plus a sky-and-hills projecting sign and the corner clock that reads 4:20 | 1480 Haight | `201006.0014903` |
| **The Red Victorian**: every street-front wall and bay painted red with white trim, windows, cornice, a fascia sign and a "RED VIC" blade | 1665 Haight | `201006.0013092` |
| **Amoeba Music**: the long low former bowling alley with a big parapet sign, shop windows and posters | 1855 Haight | `201006.0001020` |
| Four original murals (flower sun, rainbow camper van, peace wave, mushroom garden) | ground-floor walls | `MURALS` in `sites.mjs` |
| Awnings or painted fascia bands, prayer flags, rainbow and peace flags on poles, string lights | every other street-front building of the stretch (about 66) | `dressedBuildings()` |
| Clothing racks on the sidewalk | five vintage and thrift shops that face Haight | `RACK_SHOPS` |
| Hand drummers and a dancer on the north sidewalk (park-life's `sidewalk-drummers`) | in front of Love on Haight and San Francisco Mercantile | `park-life/places.mjs` |

The city's own storefront signs (with the mapped shop names, `storefront-names.json`) stay. They
already name Gus's Community Market, Pork Store Cafe, The Booksmith, Decades of Fashion, Cha Cha Cha
and the rest.

## How it fits the city

- `sites.mjs` (no three.js): the data, `streetFront()` (a building's front on Haight: a line parallel to
  the street at the footprint's front-most point) and `frontEdges()` (the footprint edges that make the
  front, bays included).
- `index.js`: `haightStreetSteps(scene, world, { quality, ground, roads })`, built by the start queue
  (`LATE_SITES.haight`). One 2048 × 2048 canvas atlas (2048 × 1024 at half size on Low) holds every
  painted piece. Draw calls: signs (glow at night), paint, and the matte, metal, glass and lit kit
  batches, so six at most. About 23,000 triangles for the whole street; hidden beyond 900 m.
- `setWeather('night' | 'blue-hour')` lights the signs, the shop interiors and the string lights.

## Checks

`haight-street.spec-node.mjs` checks the placements against the shipped city files: every hero
footprint fronts Haight on the side its street number says (even north, odd south), the mapped
storefront names agree for Love on Haight and Ben & Jerry's, the racks match `storefronts.json` and
face the street, the cameras stand outside every wall, and the game wires the build.

Sources and estimates are in [SOURCES.md](SOURCES.md).
