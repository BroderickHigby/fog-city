# Hawk Hill ride: sources

The ride from the Golden Gate Bridge Welcome Center over the bridge's west sidewalk and up Conzelman Road to the top
of Hawk Hill ([issue 877](https://github.com/BroderickHigby/fog-city/issues/877)). Every shipped file here is made by
`make-data.mjs` from the three inputs below; run it again rather than editing the outputs by hand.

| File | Made from | Licence and credit |
|---|---|---|
| `welcome.json` | OpenStreetMap, Overpass API, 2026-12-30: ways 112072207 (Round House), 164569681 (Welcome Center), 1560016307/308/316/317 (planted beds) and node 6467168692 (Joseph Strauss statue), in local metres | ODbL, as above |
| `osm-lines.json` | OpenStreetMap highway ways, Overpass API, 2026-12-30. The query is in the file. | ODbL. "© OpenStreetMap contributors" (in the game's Sources and credits) |
| `route.json` | `osm-lines.json` (the line, `make-route.mjs`) and the two below (its heights) | ODbL for the line, as above |
| `public/hawk-hill/ground.bin` | USGS 3DEP bare-earth DEM, [ImageServer `exportImage`](https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer), bbox −122.545, 37.808, −122.470, 37.842, 3300 × 1890, float32. SHA-256 of the GeoTIFF: `0aad6a42f3274e0765262a070b73fd27d8cf8b5b0b2f719d0e02fba4d34076ab` | Public domain (USGS, 17 U.S.C. §105). "USGS National Map 3D Elevation Program (3DEP)" |
| `public/hawk-hill/cover.webp` | USGS NAIP orthophoto, [ImageServer `exportImage`](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer), the same bbox, 3300 × 1890 PNG | Public domain (USDA Farm Service Agency NAIP, distributed by USGS) |

Choices taken from the real place:

- **Which sidewalk.** Bikes use the west sidewalk on weekday evenings and weekends, when it is for bikes only, and the
  east one on weekdays from 5:00 to 15:30 (goldengate.org). The race is on the west sidewalk.
- **Conzelman Road.** OpenStreetMap tags its lower part one-way downhill; it is ridden uphill here, as the race
  route has it (`make-route.mjs` `TWO_WAY`).
- **The north viaduct.** The bridge model ends 40 m past the north end of the main span; US 101 then stands about
  50 m over the Fort Baker road on a viaduct, which `view.js` draws along the ride's line.

Run: `node waterfront/hawk-hill/make-data.mjs <3dep.tif> <naip.png>` (needs ImageMagick for the WebP).
