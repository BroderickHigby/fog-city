# Fort Mason Great Meadow ground

The Great Meadow at Upper Fort Mason is federal park land. The San Francisco Recreation and Parks lawn survey (`public/tiles/sf/street-grass.json`) does not cover it, so the city drew the hillside east of Laguna St with its default paving. This folder adds the meadow in the coastal ground format of [`../surfaces.json`](../surfaces.json): one site, `great-meadow`, with its turf outlines and a local photograph.

| File | Contents |
| --- | --- |
| `surfaces.json` | Site `great-meadow`: `bounds` of the photograph and 12 `meadow` areas. The paths, the statue plaza and the restroom are cut out, so they keep the pavement material. |
| `great-meadow.webp` | Colour photograph of the open ground, 954 × 1233 pixels at about 0.30 m. Its alpha is the meadow outline. |
| `paths.json` | The paved surfaces inside the cover: the registered NPS paths with their widths, the statue plaza and the streets and buildings that were cut out. |
| `turf.json` | The road segments that keep grass off each carriageway and sidewalk, in the format of [`../turf.json`](../turf.json). |
| `spawns.mjs` | Named start views: `meadow-road`, `meadow-bay` and `meadow-lawn`. |
| `make-great-meadow.py`, `make-turf.mjs` | The generators. |
| `fort-mason.spec-node.mjs` | Node tests, including the shared driving surface with this site added. |

## Sources

| Source | Request | SHA-256 |
| --- | --- | --- |
| USDA NAIP colour, USGS National Map `USGSNAIPImagery` ImageServer, bands 1-3 | [exportImage](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?bbox=-13629126.918527184%2C4551655.86188632%2C-13628621.356161978%2C4552176.31095034&bboxSR=3857&imageSR=3857&adjustAspectRatio=false&size=1330%2C1370&format=jpg&compressionQuality=93&bandIds=0%2C1%2C2&interpolation=RSP_BilinearInterpolation&f=json) | `b12f94f92d2823461a58a17b35b7f0f908ae725b8f55bc7e17374d1628cfd3e1` |
| USDA NAIP colour infrared, same request with `bandIds=3,0,1` | as above | `02ac6831e5b6bf5090ec623e14f6c60f3ae6f2a79068cd71bd42827eba49af51` |
| NPS trails ("NPS Trails Update 03/2026"), USGS National Map Transportation `MapServer/37` | [query](https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer/37/query?geometry=-122.4340%2C37.8025%2C-122.4235%2C37.8100&geometryType=esriGeometryEnvelope&inSR=4326&outSR=4326&spatialRel=esriSpatialRelIntersects&outFields=*&returnGeometry=true&f=json) | `5721fd9262a5eedfae1f1768666277c07297e17927f12746e7417983f591cd86` |

All three were downloaded on November 26, 2026. NAIP and NPS data are US federal works in the public domain. The service credit is "USGS, USDA, The National Map: Orthoimagery". No OpenStreetMap data is used.

The National Park Service [Fort Mason map](https://www.nps.gov/goga/planyourvisit/upload/foma-map-2017-508.pdf) confirms the extent: the Great Meadow lies between Laguna St, Bay St and the Upper Fort Mason buildings, with the community gardens and the Burton statue. The [Great Meadow trail page](https://www.nps.gov/goga/planyourvisit/fort-mason-great-meadow-trail.htm) gives the surface (asphalt), the 8 ft average width and the loop along Laguna St and Bay St.

## Method

- **Frame.** The NAIP extent is converted to the project frame with the constants of `src/geo/project.ts`, as [`../make-surfaces.py`](../make-surfaces.py) does. Pixels map linearly onto that extent.
- **Edges.** The outline follows visible changes in cover on the photograph. Where it meets a street, the game's own carriageway and its 2.35 m sidewalk are removed, plus 0.45 m, as in `../turf.mjs`. So the lawn always starts at the drawn sidewalk. Four DataSF building footprints at the edge are removed with a 0.5 m margin.
- **Paths.** Every NPS trail line in the cover is a path: the Great Meadow paths (asphalt) and the Bay Trail (asphalt and compacted gravel). The NPS lines are registered to the photographed paths with one smooth displacement field (14 m radius). The median shift is 0.8 m. Widths are measured on the photograph at half maximum: 3.0 m for the meadow paths and 4.2 m for the Bay Trail. One paved connector to the headquarters drive is traced from the photograph. The statue plaza is a circle of 6.3 m radius.
- **Turf.** The turf areas are the cover minus the paths, the plaza and the buildings. They are traced at 0.15 m and simplified to 0.15 m. One hole is joined to its outer ring by a zero-width cut, so every area stays one ring.
- **Photograph.** The game has no trees at Fort Mason. Tree crowns, their shade, kerbside cars and street paving inside the cover are filled from the surrounding turf with a pull-push pyramid, plus grain from the plainest open patch. The export is hazier than [`../marina.webp`](../marina.webp). A constant haze of (52, 54, 61) is removed, with a 1.25 gain and 1.15 saturation. The paths are evened toward one asphalt tone.

## Rebuild

```sh
python3 waterfront/landscape/fort-mason/make-great-meadow.py <source-dir>
node waterfront/landscape/fort-mason/make-turf.mjs
node --test waterfront/landscape/fort-mason/fort-mason.spec-node.mjs
```

`<source-dir>` holds `great-meadow.jpg`, `great-meadow-cir.jpg`, their response manifests (`great-meadow.json`, `great-meadow-cir.json`: `sha256` and `mapResponse`) and `nps-trails.json`. The generator needs Pillow and refuses inputs that do not match the hashes. `--measure` prints the photographed width of each NPS path.

- **Trims made after the build (2026-12-25).** Both pictures lose a few strips by the northwest corner, where the hill falls to the lower lawn: scraps of tree shade in `upper.webp` (x under -3285, z over -1175) and the outer 3 m of `great-meadow.webp` there (x under -3292, z from -1160 to -1092). They showed as a gray and brown band between two lawns. Only the alpha changed; do it again after a rebuild.

## Limits

- The meadow's slopes are summer-dry in this NAIP mosaic. They render golden, with the green irrigated lawn in the centre.
- The eucalyptus grove, the community garden, the Fort Mason Center lot and the strip south of the Upper Fort Mason lot are outside the cover. They keep the city ground.
- The meadow's trees are not placed. [`../canopy.json`](../canopy.json) ends west of Fort Mason.
- Along Bay St, the DataSF centreline is about 4 m south of the photographed street. Between the drawn sidewalk and the photographed lawn, the turf is filled from the adjacent lawn.
- The Bay Trail's gravel uses the pavement material, the only firm material the drive has.
