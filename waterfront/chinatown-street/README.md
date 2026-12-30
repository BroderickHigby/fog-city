# Chinatown: Grant Ave and Waverly Pl

Grant Ave read as any downtown street behind the Dragon Gate: plain fronts and the city's small
icon signs. This module adds what people know Chinatown by. It is render only: no collision, the race
road on Grant keeps its width and walls, and no city building is hidden or replaced.

## What it draws

| Piece | Where |
|---|---|
| A bilingual board over every shop (over the city's own name sign for a mapped shop): the mapped shop name in English with Chinese above it (the shop's own Chinese name where we have a source, otherwise the word for its trade, 酒家, 珠寶金行, 餅家 ...) | every shop that faces Grant (Bush to Broadway) or Waverly (Washington to Sacramento) |
| Upright red and gold blade signs in Chinese | about one front in three, above the board |
| Red balconies with gold rails and rows of red lanterns that glow at night | upper floors of most fronts |
| Green glazed-tile eaves with yellow ridges and curled tips | tops of the taller fronts |
| Produce and dried-goods crates on the sidewalk | grocery and specialty-food shops |
| Tin How Temple (天后古廟): red and gold top-floor balcony, lanterns, board and eave | 125 Waverly Pl, footprint `201006.0022321` (best match: four storeys, Waverly just north of Clay) |
| The name on entering now reads **Chinatown 華埠** in LXGW WenKai TC, a brush hand with the traditional characters the street signs use (Ma Shan Zheng has no 華) | `district-name/` |

Left alone: the Dragon Gate and its tablet, Sing Chong and Sing Fat, Chinese Six Companies and Tosca
(`LEAVE_ALONE`), and the dragon lamps and lantern strings of `city-lamps/chinatown.js`.

## How it fits the city

- `sites.mjs` (no three.js): the stretches, the fronts of the packed houses near Chinatown, the shops on
  each front (a named shop mapped on its side-street wall within 15 m is moved onto the front), the words.
- `make-shops.mjs` writes `shops.json`, the 96 storefronts on these fronts (36 named), so the game does not
  load the city's whole storefront files for this. Rerun it when `storefronts.json` changes; a test checks.
- `index.js`: `chinatownStreetSteps(scene, world, { quality, ground, roads })`, a late site of the start queue
  (`LATE_SITES.chinatown`). Three parts along Grant (gate to California, California to Washington, Washington
  to Broadway, Waverly with its stretch), each four meshes (matte, metal, lit, signs); a part more than 380 m
  from the camera is not drawn, and all of it is hidden beyond 700 m of Grant and Clay. No shadows cast. One
  2048x1024 sign atlas (half on low). About 25,000 triangles. Everything stands on `ground(x, z)`, so a change of
  the ground height on Grant moves it with the road.
- A mapped shop's board goes over the city's own lettered sign for it (4.16 x 0.78 m, 3.58 m up at the door), a
  little bigger, so the shop has one sign, not two.
- `pictures.mjs`: before/after pictures and frame times from four fixed spots (the evals of the PR).
