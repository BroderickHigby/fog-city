# Coastal ground and trees

The tide marsh, beach and former airfield at Crissy Field and the lawns of Marina Green use locally bundled colour crops of USDA National Agriculture Imagery Program orthophotography. Only the open ground is included. The outlines follow visible changes in cover. Buildings, the marina berths and the open bay use their own geometry. The [National Park Service](https://www.nps.gov/prsf/planyourvisit/crissy-field-marsh-and-beach.htm) describes the restored marsh and its promenade. The [USGS National Map](https://www.usgs.gov/national-map-supporting-themes) describes the public-domain imagery.

| Image | Source request | SHA-256 of downloaded JPEG |
| --- | --- | --- |
| west | [USGS NAIP export](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?bbox=-13633221.97368534%2C4551452.766873774%2C-13630833.19150975%2C4552709.480888528&bboxSR=3857&imageSR=3857&adjustAspectRatio=false&size=2520%2C1320&format=jpg&compressionQuality=93&bandIds=0%2C1%2C2&interpolation=RSP_BilinearInterpolation&f=json) | `8ce142913513444b92e95a5923914826160f65239203468dd4f3ec749a8d4a05` |
| marina | [USGS NAIP export](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?bbox=-13630921.664923659%2C4551744.7172008%2C-13628823.581108062%2C4552671.396415396&bboxSR=3857&imageSR=3857&adjustAspectRatio=false&size=2213%2C973&format=jpg&compressionQuality=93&bandIds=0%2C1%2C2&interpolation=RSP_BilinearInterpolation&f=json) | `9953c6246c37dbae8bf5a2a3eb5203cb38b73a10fce9508e5d661642acec2187` |

The images were acquired on November 26, 2026. [The crop script](make-surfaces.py) uses the returned Web Mercator extent to project the images into Fog City’s local coordinates. Give it a directory containing the original JPEGs and matching response manifests.

[San Francisco Planning’s urban tree canopy survey](https://data.sf.gov/d/ni2e-vpbg) provides [public-domain canopy polygons](https://opendatacommons.org/licenses/pddl/1-0/). These are the survey used for the city’s 2013 urban forest plan. Within the Marina and Presidio area, 1,291 source polygons of at least 200 square feet were queried. Candidate crowns had to fall inside a polygon and coincide with green canopy in the newer colour imagery. Candidates on roads, in buildings or water, or too close to a mapped tree were excluded. The remaining 162 crowns use representative heights and the game’s broadleaf model. The same records place their visible trunks and their collision bodies. [Survey methodology](https://sfplanning.org/sites/default/files/resources/2018-08/Urban%20Tree%20Canopy.pdf)

The car samples the ground separately under each loaded tyre. Meadow, sand and marsh have different rolling resistance and grip. Paved travel lanes keep their asphalt surface. The locally drawn lawns elsewhere in the city use the same grass polygons as the wheel sampler. The material coefficients are game tuning values.

Near the tyres, the meadow adds blade-scale luminance and surface relief from a dense mown-lawn scan, re-synthesised into a two-metre tile so no clump repeats. The two channels of the normal map and the local luminance of the diffuse map share one texture. [Grass004 on ambientCG, CC0](https://ambientcg.com/a/Grass004)

## Grass at the end of Mason Street

The crops keep the photograph's 0.75 m pixels, and the cut edge softens over 1.5 m. A wider edge let the city's uniform park ground show for about 13 m inside each outline.

Two outlines in Fog City metres were added in [the crop script](make-surfaces.py) from the same NAIP image:

- A roadside meadow between Mason St and the marsh. It starts 6 m from the DataSF centreline, under the drawn sidewalk, and meets the traced wetland. Its `grass` field gives a taller, unmown height range.
- A photo-only `cover` south of Mason St: the parking lot, plazas, planting beds and lawns at the Crissy Field Center. It is not a driving material and has no grass. Without it, the city's park tint drew this paved and planted ground as uniform lawn.

[turf.mjs](turf.mjs) decides where grass grows. The meadow outlines give the area. The photograph removes paths, pavement and mud: a path is paler than the turf around it, and pavement and mud are neutral grey. Every road of the corrected road graph clears its carriageway, its 2.35 m sidewalk and a margin. [make-turf.mjs](make-turf.mjs) writes those road segments to [turf.json](turf.json). [blades.js](blades.js) draws instanced clumps of grass blades near the cab on that turf, coloured from the photograph. The ground shader in [coastal-shader.mjs](coastal-shader.mjs) adds the lawn scan at two scales, patchy growth and lighter blade sides at grazing angles. Bare ground takes the soil of the same scan. Each layer fades by the ground size of a screen pixel, so the far field does not shimmer.

Regenerate after changing an outline:

```sh
python3 waterfront/landscape/make-surfaces.py <directory with west.jpg, west.json, marina.jpg, marina.json>
node waterfront/landscape/make-turf.mjs
node --test waterfront/landscape/grass.spec-node.mjs
```

The beach detail packs the OpenGL normal XY channels and diffuse luminance of ambientCG’s trampled dry beach sand [Ground054](https://ambientcg.com/a/Ground054), released under [CC0](https://docs.ambientcg.com/license/), re-synthesised at its real scale with a few shell chips and dark pebbles added. The waterfront uses the scan on Aquatic Park sand and the mapped Crissy Field beach.

## Rincon Park and Brannan Street Wharf

The planted outlines and lawn colour come from the [Rincon NAIP crop](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?bbox=-13624465.63352,4549892.875445116,-13624259.61685618,4550132.745896281&bboxSR=3857&imageSR=3857&size=652,756&format=png&adjustAspectRatio=false&f=image) and the [Brannan NAIP crop](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?bbox=-13624172.40734818,4548880.150032597,-13624101.628617054,4549051.468836355&bboxSR=3857&imageSR=3857&size=224,540&format=png&adjustAspectRatio=false&f=image). The orthophoto colour was softened and balanced for ground-level lighting. The sculpture and its shadow were removed from the lawn texture. The render and the walkable ground share the same estimated mound profile. The low seat walls follow the landward curve documented by [OLIN, the landscape architect](https://theolinstudio.com/projects/rincon-park/). Nearby blades draw from the same [CC0 grass scan](https://ambientcg.com/a/Grass004) as the Marina meadows.
