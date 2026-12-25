# Golden Gate Park and Conservatory Valley

The base is USDA National Agriculture Imagery Program RGB imagery from the [USGS NAIP image service](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer). Five west-to-east crops cover the park. Each spans 1,020 × 1,200 local metres with a metre per pixel. The west edge is x = −10,320, and the north edge is z = 2,300. A sixth crop covers Conservatory Valley from (−5,970, 2,470) to (−5,700, 2,670), at four pixels per metre. Game coordinates use the existing Ferry Building origin. Terrain follows the city's existing height field.

The park and building masks are derived from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), using the Golden Gate Park boundary and local building polygons. The game road centerlines and widths supply gaps for its drivable road meshes. Paths in the formal parterre were traced on the valley crop. The summer planting layout follows the visible circles and straight beds. Colors and growth vary by season in the [city's Conservatory Valley and Dahlia gardens](https://sfrecpark.org/1868/Golden-Gate-Park-Gardens).

Groves use the [2022 California Urban Tree Canopy classification](https://tiles.arcgis.com/tiles/gGHDlz6USftL5Pau/arcgis/rest/services/UrbanTreeCanopy_CA2022/MapServer) from 0.6 m NAIP imagery. Representative crowns were sampled inside the canopy mask after clearance for buildings, water, roads, footpaths and existing city street trees. Crown heights, trunk locations inside dense groves, and tree forms are approximations. The seven date palms around the Conservatory use locations read directly from the aerial crop and archive photographs.

The [Conservatory model generator](../../assets/blender/models/conservatory.py) uses the city's recorded footprint and LiDAR height. The [restoration architect](https://www.argcreate.com/portfolio/conservatory-of-flowers/) describes the seasonal glass whitewash. The exterior study includes Oren Rozen’s [south approach](https://commons.wikimedia.org/?curid=148673353), [drum and timber ribs](https://commons.wikimedia.org/?curid=21005410), and [roof cresting](https://commons.wikimedia.org/?curid=21005447). All glazing, timberwork and flower geometry were modeled for the game. Service range roof heights and profiles are approximate. No source photograph is embedded in the glasshouse mesh.

The Music Concourse detail patch (`concourse.webp`, 2.5 px per metre over x −6,790 to −6,250, z 2,550 to 2,990) is redrawn from the same NAIP crop by [`waterfront/ggp-concourse/make_site.py`](../ggp-concourse/make_site.py): the bowl floor is reclassified into lawn and decomposed granite with crisp walks, the central lawn circle and the three fountain plazas, photographed tree crowns are removed from the floor, and the aerial's holes under the de Young, the Academy of Sciences and the Temple of Music become paving. The plane-tree grid, benches, fountains and lamps are placed by `waterfront/ggp-concourse/layout.mjs`. The Conservatory model's depth pass (sash bars in relief, translucent wall sashes, the planting inside, shading) and the stair's cheek walls and urns follow the same exterior photographs as above.

The park ground near the camera (2026-11-29, `waterfront/ggp-ground/`): the lawn, the paths, the worn earth and the
litter under the trees are drawn from the park's own [OpenStreetMap](https://www.openstreetmap.org/copyright) paths
and areas (ODbL; surface and width tags, water, sand, play areas, parking, flower beds, courts, woodland) baked into
`mask.png` by `make-mask.mjs`; the aerial above stays as the far look, graded toward the lawn green of photographs of
the park. The sidewalks along the drives dress the game's raised strips (concrete panels, expansion joints, a precast
kerb, gutter grime, kerb ramps, a turf verge down to the lawn). The trees at the canopy samples are the game's
eucalyptus, cypress, pine and broadleaf models, with companion trees in the dense groves (`grove-infill.json`).
Reference photographs: `ai-output/fog-city-asset-pass-claude-2026-11-27/work/ggp-ground/SOURCES.md`.

## Holes for buildings that are not drawn

The pictures' alpha also cuts out building footprints. `fill-holes.py` fills the small holes that no
building in the street tiles covers (about 50 in the park), so no bare square shows in a lawn. Run it
again after a picture is replaced.
