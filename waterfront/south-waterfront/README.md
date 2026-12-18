# The south waterfront: Ferry Building to South Beach Harbor

The Embarcadero south of the Ferry Building, as you pass it on the road to Oracle Park. The
module adds the parts the city tiles do not draw, at their mapped positions:

- **Ferry Building, bay side.** The 8 m apron along the bay wall, the Ferry Plaza deck, the
  2020 Embarcadero Plaza over the old south lagoon with its slatted shade pergola, and the East
  Bayside Promenade. Gates E, F and G (2018-2020) and the two north basin berths get their
  gangways, floats and canopies. Six flagpoles stand on the roof behind the street front, as in
  the Library of Congress photo. The landmark model is not changed.
- **Pier 14.** The 638 ft walkway with its round end, railings, twin-lantern lamps and benches.
- **Pier 3 and Pier 1½.** Hornblower Landing, the smaller adjacent pier, and boarding floats follow OpenStreetMap outlines. The two passenger shelters, parking rows and vessel berths follow the federal orthophoto. The vessels depict their photographed configuration. Occupancy, deck heights and minor fittings are estimated. [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) · [USDA NAIP imagery via USGS](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer) · [City Cruises at Pier 3](https://citycruises.com/san-francisco/our-fleet/pier-3-hornblower-landing/)
- **The promenade (Herb Caen Way).** A deck over the game's coarse shore slope from Pier 14 past
  Rincon Park, at Brannan Street Wharf and along South Beach Harbor: the seawall face, a raised
  coping, a railing, twin-lantern lamps every 30 m and benches. Where the game's ground runs on
  past the real seawall, a riprap revetment with loose rocks covers it.
- **Greens against the seawall.** Raised turf beds on the Rincon Park lawns and the Brannan
  Street Wharf lawn.
- **Historic piers.** Mission Revival bulkhead fronts on Piers 26 and 28 (1912-1913) and the
  Mediterranean front of Pier 38, with pier numbers. The slip-side shed walls of Piers 26, 28,
  38 and 40 get cargo doors, windows and a cornice; the slips get aprons, fascia, pile bents and
  bollards. The east half of Pier 30-32 and the Pier 40 deck, which the game draws as water.
- **South Beach Harbor.** Seven main docks with fingers, the headwalk, the south walkway and
  the breakwater, with about 600 boats (72% sloops with masts) on the Marina harbor's original
  hull models.

It does not draw: the stadium, the Portwalk or McCovey Cove (`waterfront/ballpark/`); any public
art (`waterfront/public-art/`, Cupid's Span); street lamps along the route (`roadside.js`).

## Use

```js
import { createSouthWaterfront } from './south-waterfront/index.js';

const south = createSouthWaterfront(scene, { world, ground, roads, waterY: sky.waterY, quality, shadows });
// cab step: obstacles: [..., ...south.nearby(car)]
// each frame: south.update(car, seconds, camera)
// weather: south.setWeather(id)
// walkers and tyres on decks: south.deckHeight(x, z)  // deck top or null
```

| Member | Meaning |
| --- | --- |
| `nearby(car)` | Static `Circle`s (lamp posts, benches, bollards, pergola posts, railings on drawn land) in the 3 x 3 16 m cells round the car. Returns `[]` on bad input, after `dispose()` or when collision is off. Never throws. |
| `deckHeight(x, z)` | The top of the walkable deck at a point (promenade, Ferry decks, Pier 14, pier decks), else `null`. |
| `setCollision(on)` | Turns `nearby()` off and on at run time. |
| `suppressBuildingIds` | City records to hide here (two phantom lidar towers, a stale record, Gate E's box). `sites.mjs` `SUPPRESS` has the evidence. |
| `stops` | DataSF node ids on The Embarcadero for a southbound route. |
| `walkable`, `plan` | The placed decks and every placed part. |
| `info()` | Counts, triangles, draws, visible zones, plan stats, errors. |
| `dispose()` | Removes everything and frees its GPU memory. |

Options: `world` (or `ground`), `roads` (keeps every solid part 1 m off the carriageways),
`waterY`, `quality` (`'low'` drops shadows), `shadows`, `collide`, `labels` (pier numbers),
`include` (turn parts off by name: `ferry`, `pier14`, `seawall`, `piers`, `pier30`, `greens`,
`harbor`, `flags`).

## Budget

About 240,000 triangles and 22 draw calls with everything in view, built in about 0.1 s.
Static parts are merged per material in four zones (Ferry Building, Rincon, piers, South
Beach); a zone is hidden past 2.4 km. Lamps, piles, bollards and rocks are instanced. Boats use
the harbor's near and far models (at most 90 near boats within 140 m) and its vertex-shader
swell. No textures except a small canvas atlas for the pier numbers, no lights, no render targets.

## How the placements were made

- **Photo.** USDA FSA NAIP natural-colour orthophoto, USGS The National Map ImageServer
  `USGSNAIPImagery`, public domain, requested in the game's projection (`sites.mjs` `PHOTO`
  keeps each crop's box and SHA-256). Not shipped.
- **Seawall.** An edge tracer reads the photo along rays from the game's own shore line every
  1.5 m: the strongest bright-to-dark step with photo water for 4 m on its bay side. Then a
  9-point median, a 3-point mean and Douglas-Peucker (0.3 m). South Beach Harbor's edge is read
  by hand because moored boats hide it. Accuracy 1 to 1.5 m.
- **Ferry Building.** The deck's inner edge is the DataSF footprint `201006.0000058` as placed by
  `content/landmarks.json`; the outer edge, the gate landings and the floats are read from the
  photo at 0.3 m. Gates E, F and G and the plaza: Port of San Francisco release of 2020-08-13.
  Flagpoles: Library of Congress photos LC-DIG-highsm-20935 and highsm-20634 (public domain).
- **Pier 14.** Traced root and end, 194.8 m apart (the published length is 638 ft, 194.5 m).
- **Piers.** Fronts and slip walls are DataSF footprint edges (Pier 38's front follows its
  wall's bend and stands 0.65 m out to clear the wall's jogs). Styles: Mission Revival for
  Piers 26 and 28, Mediterranean for Pier 38 (BCDC San Francisco Waterfront Special Area Plan).
- **Decks.** Pier 30-32's east half and Pier 40 from the photo (2 m).
- **Harbor.** Dock lines read by hand from the 0.3 m photo; slips every 4.6 m on both sides,
  86% occupied, by a seeded hash. Boats must sit on drawn water at every hull corner.
- **Heights.** Every added surface stands at least 4 cm above the drawn ground under it, and no
  two added surfaces share a plane. Promenade level is the upper quartile of the drawn ground
  6 to 26 m inland; the deck reaches inland until the ground is back within 10 cm of it.

All geometry and materials are original and built in code. No brands; the only lettering is
the pier numbers. Flags are plain colours with no emblem.

## Check

```sh
node --test waterfront/south-waterfront/south-waterfront.spec-node.mjs
```

13 checks on the shipped SF files: determinism; every deck, strip and green above the drawn
ground; no two surfaces on one plane; nothing solid within 1 m of a carriageway, south of the
ballpark line or on Cupid's Span; seawall orientation; Pier 14's length; gangway roots on the
deck; pier fronts and walls on the DataSF footprints with no wall vertex through a front; boats
on water and apart; suppressed records and nav stops present; the build budget and every API
guard.

## Limits

- The game's 10 m shore lattice is coarse. The revetment hides the slope that runs past the
  seawall; the slope itself is the pipeline's.
- Pier 30-32's drawn west half sits at 1.3 m, about 2 m under the Embarcadero. The new east half
  matches it, and the Brannan Street promenade ramps from it.
- The city hides the two surveyed lidar tower records above Pier 26 and Pier 24 Annex in the streamed tiles and far skyline. The Bay Bridge layer relocates the separate Beale Street anchorage that the imported mesh had placed on top of Pier 26.
- Gate canopies and float shelters use simplified geometry. WETA Plaza’s open granite seating and center stairs follow the [Port site plan](https://www.sfport.com/media/9504/download) and the [Echoes installation photographs](https://www.bigartloop.org/echoes-a-voice-from-uncharted-waters).


### Pier 7 at Broadway

The public fishing pier uses the captured DataSF plan outline and meets the promenade at a deck elevation of 3.06 game metres. The planks run across its 259-metre length. The railings, benches and single-lantern posts follow [Michael Rowe’s photograph looking inland](https://commons.wikimedia.org/wiki/File:Pier_7,_the_Embarcadero.jpg) and the [Port’s waterfront design photographs](https://www.sfport.com/media/7794/download). The wood texture is generated locally. Furniture spacing and deck elevation are estimates.

## Northern pier fronts

The street-facing details follow the existing DataSF envelopes. The freight sheds use roll-up doors, the historic parapets use pilasters and arched fanlights, Pier 33 has a green ferry entrance band, and the current Pier 27 terminal uses a glazed screen. Their roof lines and primary walls remain on the surveyed masses. [Port historic district photos](https://sfport.com/files/2022-12/EmbarcaderoRegisterNominationPhotos.pdf) · [Port Northeast Waterfront map](https://www.sfport.com/media/7794/download) · [Pier 27 and Pier 35 cruise terminals](https://www.sfport.com/maritime/cruise)

The Pier 39 garage and waterfront shops meet via an open pedestrian bridge. Two necks in the DataSF footprint locate its ends. The steel girders, exposed cross braces, metal pickets and paired concrete columns follow the June 2022 street photographs. The game estimates the girder underside at 9.5 m and the walking surface at 10.4 m in local coordinates. The bents are placed at the south approach, central reservation and north approach along the surveyed bridge. Both carriageways retain vehicle clearance. [Pier 39 directory](https://www.pier39.com/wp-content/uploads/2025/05/P39-2402-PIER-Map-for-Website-MR1.pdf) · [East approach, GoProMAX3M / Mapillary](https://www.mapillary.com/app/?pKey=173417152035140&focus=photo&x=0.57&y=0.442&zoom=0.24) · [West approach, GoProMAX3M / Mapillary](https://www.mapillary.com/app/?pKey=493696452738802&focus=photo&x=0.04&y=0.438&zoom=0.26)

The Pier 39 marina has 84 moored small craft digitized from the 0.6 m National Map orthoimagery, 81 in the east basin and three in the west basin. The hulls are 6.6–15.6 m long. Each location was checked against the mapped dock edges, neighboring hulls and the game's water surface. Hull class, bow direction, canvas, mast and cabin details are inferred at this resolution. The survey depicts occupancy on the imagery date. [USDA NAIP imagery served by USGS](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer)


### Embarcadero bulkheads at Piers 1, 1½, 3 and 5

The current bulkheads replace two combined DataSF envelopes and their inferred rooftop boxes. Their street elevations follow the Port's photograph 13 and the register description of the separate pavilions. Recessed wood-sash windows, segmental side entrances, wheel guards, flagpoles and tapered gable piers follow those sources. The restored arcade has projected warm lighting at dusk. The heights, glazing divisions, three-centre doors and flag patterns are interpreted. The original survey polygons govern collision. [Port photograph 13, PDF page 10](https://sfport.com/files/2022-12/EmbarcaderoRegisterNominationPhotos.pdf#page=10) · [Port architectural descriptions](https://sfport.com/files/2022-12/EmbarcaderoRegisterNominationSec7.pdf) · [National Register district record](https://npgallery.nps.gov/GetAsset/d2f2efab-74ad-432e-ad10-4d27ffc6e593) · [Port post-rehabilitation dusk photograph, PDF page 199](https://www.sfport.com/media/9230/download#page=199).
