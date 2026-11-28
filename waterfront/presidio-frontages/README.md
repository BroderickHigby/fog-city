# Presidio frontages: Mason St past the Marina Gate to Crissy Field

West of Lyon St and Yacht Rd, the drive enters the Presidio. This module draws and makes
physical the places on both sides of Mason St there:

- **The 1917 warehouse row** on the south side (Presidio Trust "Eleven-Eighty Old Mason
  Street": seven wood-frame Army warehouses). Original stylised architecture: vertical board-and-batten siding, stucco on selected elevations, paired sash windows, sliding freight doors beside glazed infill, continuous Mason Street loading docks, and the stepped clay-capped east screens on 1182 and 1188.
- **The Crissy Field Center campus** includes the historic commissary at 603 Mason Street and the Field Station and Learning Labs across the courtyard. The education wings have wall collision.
- **The store at 1188**, drawn as the fictional **Fast Pet**: a painted wall sign on the Mason St
  wall, a second one on the west gable, the glazed entry in the notch with its deck, timber posts,
  canopy and the `1188` number plate.
- **The Crissy Field East Beach lot**: the beach strip with 205 stalls, the central and west
  blocks, a beach curb, bollards and a few parked cars. The lot streets have no raised sidewalks.
- **Three real curb cuts**: the east and west drives from Mason St into the lot, and the drive
  south into the lot at the route end. Each has a flared cut. The 12 m to 16 m gaps that the route
  curbs left there are refilled where no drive exists.
- **Paths**: the Bay Trail behind the Mason St north curb, its link to Yacht Rd, and the East
  Crissy Trail from the gate to the lot.
- **A welcome sign** on the north verge just past Lyon St and Yacht Rd.

The East of Lyon St work (Marina Blvd, the Safeway block) is a separate module.

## Sources

| What | Source |
|---|---|
| Walls | DataSF Building Footprints (`ynuv-fyni`) records `201006.0000173` and `201006.0000910`, as the game's collider pack carries them. The game already collides with these records; every drawn wall lies within 0.45 m of them. |
| Crissy Field Center campus | DataSF footprint `201006.0006616` for the commissary. [USDA NAIP orthophoto](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?bbox=-122.4560554,37.80336539,-122.45501084,37.80413121&bboxSR=4326&imageSR=4326&size=736,680&format=jpg&adjustAspectRatio=false&f=image) for the new footprints. [EHDD project photographs](https://ehdd.com/project/presidio-tunnel-tops/) for the facades, glazing and roofs. |
| Warehouse elevations and roofs | [Historic American Buildings Survey CA-2916](https://www.loc.gov/pictures/item/ca4242/), the [east Mason rehabilitation photographs](https://tefarch.com/projects/presidio-east-mason-warehouses/), and the Presidio Trust press release of April 15, 2021. |
| The store | presidio.gov attraction page (1188 Old Mason St, across from East Beach), its entrance photograph (form only), a map listing at 37.8046833, -122.449275, and `storefronts.json` record `sf-8c2d1100ba94` (NAICS 459910, pet supplies) on the same warehouse |
| Lot | NPS Public POIs 21934 "EAST BEACH PARKING LOT", NPS Public Roads (East Beach Rd loop 25957, 26326, 26630), USDA NAIP orthophoto (USGS ImageServer, 0.15 m) for the paved outline and stall rows |
| Route-end drive | NAIP (0.12 m) and NPS Public POIs 22682 "Parking" |
| Paths | NPS Public Trails: Bay Trail 18640 and 20935, East Crissy Trail 16141 |

NPS, USGS and USDA data are US federal works (public domain). DataSF data is PDDL. No text,
image, logo or trademark from a source is used; the store name is fictional. No OpenStreetMap
data is used.

The welcome sign has no source. It is a design choice, and its wording is a place name.

## The aligned frame

The row, the lot and the beach run 9.17 degrees off east. `site.mjs` keeps its data in an
aligned frame: `u` along the row (eastward), `v` across it (southward), from the bearing of the
DataSF north wall of `201006.0000173`. `toUV` and `fromUV` convert.

## Files

| File | Role |
|---|---|
| `site.mjs` | Data, sources and physics. No three.js. `createPresidioSite`, `curbRoads`, `correctEastBeachStreetDetail`, `correctFrontageStorefronts`. |
| `view.js` | `createPresidioFrontagesView`: material-batched architecture and canvas-painted textures. Building shells appear within 3 km of East Beach and street details within 1.1 km. |
| `surfaces.json` | Driving surfaces in the coastal `surfaces.json` format, made by `make-surfaces.mjs`. |
| `presidio-frontages.spec-node.mjs` | Checks on the shipped files and the waterfront's own world. |

## Integration

`main.js`, `world.mjs`, `city.js` and `landscape/driving-surface.mjs` wire this module. The full
list with each call and its order is in the QA folder's `API.md`. One step is not wired yet:
`correctFrontageStorefronts` for `storefronts.json` (the blank sign slot and icon blade of the
pet store still show on the 1188 wall).

## Check

```sh
node --test waterfront/presidio-frontages/presidio-frontages.spec-node.mjs
node waterfront/presidio-frontages/make-surfaces.mjs   # after a change to site.mjs or the road graph
```

The spec drives a cab with the game's car, suspension and curb physics from Mason St through
each lot drive into a free stall between parked cars, with no contact and no curb strike.

The south lot at the Old Mason route terminus follows the [USGS NAIP aerial imagery](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer) around NPS parking POI 22682. Both driveway mouths, the asphalt footprint, angled and perpendicular stall rows, raised planting islands and trees use that layout. Parked cars come from the street fleet. Tree heights, individual stall spacing and occupancy are approximations.

## Limits

- The south lot of the warehouse row on Girard Rd is outside this model.
- The Mason St crosswalks at the two drives come from the shipped junction paint, so the south
  walk still has a crosswalk gap opposite each drive.
- Glazing and door spacing on the south elevations are approximate. The material assignments follow the individual HABS elevations.
- From the north walk, a route street lamp can stand in front of part of the Fast Pet sign. From
  the driving lane the sign is clear.
- The welcome sign is not mapped. Move it with `WELCOME` in `site.mjs`.
