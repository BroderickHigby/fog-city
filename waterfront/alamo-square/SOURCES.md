# Alamo Square and Postcard Row: sources

No photograph, logo or downloaded texture is shipped. Photographs were looked at for form, order and colour only.
Every model and texture in this folder is drawn by code in this folder.

## Data in the game files

| What | Source | Licence |
|---|---|---|
| Lot widths, depths and the replaced footprints (`site.mjs`) | DataSF building footprints in `public/tiles/sf/world.colliders.bin` (dataset `ynuv-fyni`) | PDDL 1.0 |
| Street frame, park corners | DataSF street centrelines in `public/tiles/sf/roads.json` (dataset `3psu-pn9h`) | PDDL 1.0 |
| Lawn outlines (prior for the ground classes) | DataSF RPD lawn polygons in `public/tiles/sf/street-grass.json` | PDDL 1.0 |
| Tree crowns and ground classes (`park-survey.json`, `park-classes.png`) | USDA NAIP aerial, RGB and near infrared, exported for the park from the [USGS NAIP image service](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer) (extent lon -122.43680 to -122.43220, lat 37.7752 to 37.7778). Crowns: a canopy mask (dark in the near infrared), then greedy disks. Paths: grey, low NDVI. | Public domain (US government work) |
| Playground, restroom, tennis court, flower bed positions (`park-plan.mjs`) | Read from the same NAIP crop | Public domain |
| Tree and furniture models | The game's own `public/models/vegetation/`, `public/models/street/`, `public/textures/vegetation/` | Project assets |

OpenStreetMap was opened once to confirm what the playground, restroom and court in the aerial are. No OpenStreetMap
coordinate or record is in these files (the project's ODbL rule, `docs/data-sources.md`).

## Reference photographs (Wikimedia Commons, not shipped)

| Photograph | Author | Licence | Used for |
|---|---|---|---|
| [Painted Ladies 2022 3055](https://commons.wikimedia.org/wiki/File:San_Francisco_(CA,_USA),_Painted_Ladies_--_2022_--_3055.jpg), [3059](https://commons.wikimedia.org/wiki/File:San_Francisco_(CA,_USA),_Painted_Ladies_--_2022_--_3059.jpg), [3060-2](https://commons.wikimedia.org/wiki/File:San_Francisco_(CA,_USA),_Painted_Ladies_--_2022_--_3060-2.jpg), [3063](https://commons.wikimedia.org/wiki/File:San_Francisco_(CA,_USA),_Painted_Ladies_--_2022_--_3063.jpg) | Dietmar Rabich | CC BY-SA 4.0 | Order and paint of the seven houses, storey heights, trim, stairs, garages |
| [Alamo Square with Painted Ladies](https://commons.wikimedia.org/wiki/File:Alamo_Square_with_Painted_Ladies,_SF,_CA,_jjron_26.03.2012.jpg), [1](https://commons.wikimedia.org/wiki/File:Alamo_Sq_Painted_Ladies_1,_SF,_CA,_jjron_26.03.2012.jpg), [2](https://commons.wikimedia.org/wiki/File:Alamo_Sq_Painted_Ladies_2,_SF,_CA,_jjron_26.03.2012.jpg), [3](https://commons.wikimedia.org/wiki/File:Alamo_Sq_Painted_Ladies_3,_SF,_CA,_jjron_26.03.2012.jpg) | jjron | GFDL 1.2 | The postcard view: camera, lens, skyline |
| [Steiner Street (panoramio)](https://commons.wikimedia.org/wiki/File:San_Francisco,_CA_USA_(Alamo_Square_-_Steiner_Street)_-_panoramio.jpg) | MARELBU | CC BY 3.0 | Stairs, bays and porches seen along the street |
| [Postcard Row 4994608381](https://commons.wikimedia.org/wiki/File:Postcard_Row_(4994608381).jpg) and four more of the series | Mack Male | CC BY-SA 2.0 | Lawn, flower bed, skyline |
| [Painted Ladies and skyline, night](https://commons.wikimedia.org/wiki/File:The_Painted_Ladies_and_San_Francisco_skyline,_night,_March_2015_(145593201).jpg) | Viephoto Studio | CC BY 3.0 | Night light on the fronts |
| [AlamoSquaresunset](https://commons.wikimedia.org/wiki/File:AlamoSquaresunset.jpg) | Davidlud | CC BY-SA 3.0 | Park lamps at dusk |
| [Fulton and Steiner](https://commons.wikimedia.org/wiki/File:Alamo_Square,_intersection_of_Fulton_Street_and_Steiner_Street,_San_Francisco_(December_2018).jpg) | Simon Cobb | CC0 | Edge wall and the corner stair |
| [Playground](https://commons.wikimedia.org/wiki/File:Alamo_Square_Playground,_outside,_San_Francisco_(August_2014)(14965257176).jpg) | Luca Nebuloni | CC BY 2.0 | Stone wall, play tower, fence |
| [Lawn](https://commons.wikimedia.org/wiki/File:Alamo_Square_lawn.jpg), [hill](https://commons.wikimedia.org/wiki/File:Alamo_Square_hill.jpg), [panorama](https://commons.wikimedia.org/wiki/File:Alamo_Square_park_panorama.jpg) | Runner1928 | CC BY-SA 3.0 | Paths, willows, cypress groves |
| [Scott St.](https://commons.wikimedia.org/wiki/File:Alamo_Square,_Scott_St..jpg) | Artsuaga | CC BY-SA 3.0 | Willows on the Scott side |
| [Alamo Square Park (panoramio)](https://commons.wikimedia.org/wiki/File:Alamo_Square_Park_-_panoramio.jpg) | Peter K. | CC BY-SA 3.0 | Cypress trunks, lamp posts |
| [From the air, May 2010](https://commons.wikimedia.org/wiki/File:Alamo_Square,_San_Francisco_from_the_air_in_May_2010.jpg) | Edward Betts | CC BY-SA 3.0 | Canopy from the air |

## Second pass (v2)

| What | Source | Licence |
|---|---|---|
| Houses on Fulton, Scott and Hayes facing the park (`neighbours.json`): lots, widths, depths, heights | DataSF building footprints in `public/tiles/sf/world.colliders.bin` | PDDL 1.0 |
| Canopy fill crowns and the path distance field (`park-survey.json`, `park-paths.png`) | The same USDA NAIP crop as above | Public domain |
| Paint of 710 to 722 | Sampled on the 1 July 2022 photographs by Dietmar Rabich (above) | CC BY-SA 4.0 (not shipped) |

Westerfeld house references (not shipped): [Westerfeld House (HABS)](https://commons.wikimedia.org/wiki/File:Westerfeld_House_(San_Francisco).jpg),
Jet Lowe, public domain; [August 2014](https://commons.wikimedia.org/wiki/File:William_Westerfeld_House_(San_Francisco)_(August_2014)(14801558399).jpg),
Luca Nebuloni, CC BY 2.0; [William Westerfeld House (San Francisco, CA)](https://commons.wikimedia.org/wiki/File:William_Westerfeld_House_(San_Francisco,_CA).JPG),
Sanfranman59, CC BY-SA 3.0; [2012-09-09](https://commons.wikimedia.org/wiki/File:William_Westerfeld_House_2012-09-09_13-04-04.jpg), jdlrobson, CC BY-SA 3.0.
