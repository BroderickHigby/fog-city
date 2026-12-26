# Sources and credit

Every position in this module comes from public data or a public-domain photograph. No
OpenStreetMap data is used or committed (the project's ODbL rule, `docs/data-sources.md`). No
photograph, logo or texture is shipped; photographs were looked at for form and colour only.

## Geometry

| What | Source | Licence | How it is used |
| --- | --- | --- | --- |
| Building footprints (pier sheds, storehouses, Building A, the store, the clubhouse, the field house) | DataSF *Building Footprints* [`ynuv-fyni`](https://data.sfgov.org/d/ynuv-fyni), as already decoded into `public/tiles/sf/world.colliders.bin` | PDDL 1.0 | Corners copied into `sites.mjs`; the test checks each against the shipped record. The ids are the records the landmarks replace. |
| Courts, ball fields, play areas, golf, dog area, paths, dugouts, bleachers, fitness areas, gangways, boat docks, the Gashouse Cove sea wall | DataSF *Functional Areas maintained by Recreation and Parks Department* [`38b7-6db3`](https://data.sf.gov/d/38b7-6db3) | PDDL 1.0 (metadata read 2026-11-26) | `survey.mjs`, generated; see below. |
| Pier aprons, the store's parking rows and planters, the four ball diamonds (skinned circle, home plate), the fitness court's colours | USDA Farm Service Agency NAIP orthophoto from the USGS National Map ImageServer [`USGSNAIPImagery`](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer) | Public domain (US Government work) | Measured on crops resampled into each site's frame; not shipped. |
| Ground heights, streets, the harbor's floats and boats | The game's own world (`meshGroundHeight`, prepared `roads.json`, `../harbor` plan) | Project data | Everything is placed on the drawn ground and checked against the streets and the harbor plan. |

NAIP crops (Fog City metres `[x0, z0, x1, z1]`, metres per pixel, SHA-256 of the returned JPEG),
all requested 2026-11-26 with `bboxSR=3857`, `imageSR=3857`, `adjustAspectRatio=false`, `bandIds=0,1,2`:

| Crop | Box | m/px | SHA-256 |
| --- | --- | --- | --- |
| fort-mason | -3480, -1540, -3120, -1180 | 0.30 | `349bd9baa58b25d3cca436c914ba8f31f35732c84d84ac24202f1dfba3bffbb5` |
| grocery | -3560, -1080, -3360, -900 | 0.25 | `b67c249983eb6049b331b5b28b1b5cc4425b0342bf134ea5198d3cd4bbe42a58` |
| moscone | -3640, -860, -3310, -610 | 0.30 | `81d0e16282fb45c1717250393b2f5170b5d547fd30cb4d957a87e58e7f1d5d67` |
| fitness | -3760, -1260, -3620, -1160 | 0.20 | `610e3f5316abea4564da714bee245ae37448c35a16a42fc8832684ed2e596bc3` |
| harbor-east | -3730, -1420, -3390, -1100 | 0.40 | `4b1750018bc8b53234d5ccfdbe09d6c867541023ac162a23606d54779248e29f` |
| harbor-west | -4720, -1470, -4090, -1100 | 0.50 | `2fe611de7f22de80cb480ef0c5ef5854117ff6feba673ec4f72f16c74920e2a9` |

`survey.mjs` is generated from the response to
`https://data.sf.gov/resource/38b7-6db3.json?$limit=5000&$where=within_box(shape, 37.8125, -122.4450, 37.7985, -122.4270)`
(481 rows, SHA-256 in the file's header). The generator keeps the Moscone Rec Center's outdoor areas
and roofs and the Marina Green fitness areas, gangways, boat docks and East Harbor sea wall, drops
lawns (the city's street-detail layer draws them already), converts to Fog City metres with the
constants in `src/geo/project.ts` and rounds to 5 cm. It was run from outside the repo:

```sh
node <tools>/make-survey.mjs <response.json> waterfront/marina-landmarks/survey.mjs
```

## Form, bays and colour

- **Fort Mason Center.** National Park Service, *San Francisco Port of Embarkation Historic
  Structure Report*, Golden Gate National Recreation Area, prepared by Architectural Resources
  Group, February 1991, pages 20-27
  ([PDF](https://www.nps.gov/goga/learn/historyculture/upload/SF-Port-of-Embarkation-HSR_forweb.pdf)).
  Used for: the sheds' steel-truss gable roofs with ridge monitors and copper vents, parapets,
  battered concrete walls painted light yellow with red-painted steel, factory sash, roll-up doors,
  bay counts per elevation (Pier 1: 23/3, Pier 2: 22/5/4, Pier 3: 32/6), the south elevations'
  segmental-arch top windows and Quartermaster insignia medallions, Pier 1's disused radar mast;
  the storehouses' three storeys, hipped mission-tile roofs with a one-bay monitor, 12 x 3 bays,
  sill courses, loading docks and awnings, and the paired elevated passages; Building A's single
  storey, tile gable stepping down twice to the north, 19 bays and north chimney. Facts only; no
  image from the report is used. Herbst Pavilion's 52 ft clerestory ceiling:
  [Architectural Record](https://www.architecturalrecord.com/articles/13272-fort-mason-center-for-arts-culture-by-leddy-maytum-stacy-architects).
- **The grocery store at 15 Marina Blvd.** Opened June 24, 1959, designed by Wurster, Bernardi &
  Emmons: a barrel roof, a glazed arched front, stone-faced side walls and mosaic panels by the
  east entrance. From public reporting:
  [Groceteria](https://www.groceteria.com/store/national-chains/safeway/safeway-history/4/),
  [ABC7](https://abc7news.com/20027098/), and the San Francisco Chronicle's opening report of
  June 25, 1959 (two entrances, flanking murals). The mosaic panels here are an abstract tesserae
  pattern, not a copy of the murals. The sign slot is empty (CLAUDE.md storefront rule).
  Typology reference only: a public-domain photograph of the same store type in Montana
  ([Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Marina_Safeway,_Hamilton,_MT.JPG)).
- **Moscone Recreation Center clubhouse.** Tudor Revival: cream stucco, dark half-timbering, grey
  shingle gables facing Chestnut St, brick chimney and brick-edged entrance steps. Reference
  photograph by Ragesoss,
  [Wikimedia Commons, CC BY-SA 4.0](https://commons.wikimedia.org/wiki/File:George_R._Moscone_Recreation_Center_in_San_Francisco,_2017-02-10_%E2%80%94_01.jpg)
  (looked at only; not shipped).
- **The fitness court.** Placed from the survey's 1,706 sq ft Fitness Area in the east triangle of
  Marina Green, the blue court in the photo. Sizes follow
  published plans of this kind of court (2 ft tiles, 1 ft edge ramp, 6 ft wall under a 9 ft 11 in
  header, boxes in three heights: [installation bid, Gadsden State](https://www.gadsdenstate.edu/skins/userfiles/files/PW%2024-06%20Assembly%20and%20Installation%20of%20Outdoor%20Fitness%20Court%20Equipment.pdf)).
  Equipment forms are generic, the mural (bay, headlands, bridge) is our own and the letters name
  the park: the program's name, sponsors and graphics are not used.

## Gashouse Cove fuel dock

The East Fuel Dock uses municipal survey polygon `rpd:8153`. The parking-lot hinge and shore edge follow the USDA NAIP orthophoto. The operator’s photograph shows the floating office, fuel service platform, a pedestrian gangway and the west quay of Building A. The bridge rail profile, office fittings and quay piles are visual approximations. [SF Recreation and Park feature survey](https://data.sf.gov/d/38b7-6db3) · [Gashouse Cove operator and photograph](https://www.citysf.com/) · [SF Marina project](https://sfrecpark.org/1160/Marina-Improvement-and-Remediation-Proje)

## Assets

Parked cars use the game's own vehicle models (`public/models/vehicles/*.glb`), loaded through
`../family-models.js`. No other model, texture or sound is used.

### Marina Harbormaster’s Office

DataSF footprint 201006.0153126 sits on the shore at the Fillmore Street alignment. San Francisco Recreation and Park identifies the former naval degaussing station as the 720-square-foot office at 1 Marina Green Drive. SF Planning’s photograph shows the single row of windows, pale clapboards, shallow reddish hip roof and raised cupola. The model uses the city footprint and the documented 18-foot silhouette. Window spacing and trim are approximated from the street photograph taken before the office renovation. [SF Recreation and Park project history](https://recpark.sf.gov/1160/Marina-Improvement-and-Remediation-Proje) · [SF Planning exterior photo 10.15](https://sfplanning.s3.amazonaws.com/default/files/plans-and-programs/planning-for-the-city/sea-level-rise/SLRVCA_Report_10.pdf#page=14) · [SF Planning location map and height](https://sfplanning.s3.amazonaws.com/sfmea/2002.1129E_FEIR_Adm2.pdf#page=3)

## Marina and Crissy Field shore (`shore.js`, `shore-sites.mjs`)

Seven buildings replace their DataSF records (footprints copied and checked by `shore.spec-node.mjs`):
the St. Francis Yacht Club (201006.0000571 and its LiDAR "-tower" part, the roof's high point, not
a tower), the Golden Gate Yacht Club (201006.0006494), the Crissy Field East Beach restrooms
(201006.0013330 and its 18.7 m "-tower" part, the cypress row beside it), the Crissy Field Center
building at East Beach (201006.0003626), the Little Marina Green restrooms (201006.0018728), the
East Beach picnic building (201006.0116536) and the Marina Green restrooms (201006.0142539).

- Roof forms, roof colours, the solar arrays and the parts of each footprint: USDA NAIP orthophoto
  (USGS National Map `USGSNAIPImagery`, public domain), crops at 0.2 m per pixel requested 2026-11-29.
- Walls, roofs, decks and details: Wikimedia Commons photographs, CC0 or CC BY, looked at only:
  [Aerial view of The Palace of Fine Arts](https://commons.wikimedia.org/wiki/File:Aerial_view_of_The_Palace_of_Fine_Arts.jpg)
  (Sasha • Stories, CC0), [St. Francis Yacht Club](https://commons.wikimedia.org/wiki/File:St._Francis_Yacht_Club.jpg)
  (Simon Cobb, CC0), [St. Francis Yacht Club DSC02514](https://commons.wikimedia.org/wiki/File:St._Francis_Yacht_Club_-_San_Francisco,_CA_-_DSC02514.jpg)
  (Daderot, CC0), [Golden Gate Yacht Club](https://commons.wikimedia.org/wiki/File:Golden_Gate_Yacht_Club.jpg)
  (Syced, CC0), [San Francisco, CA. (28926647101)](https://commons.wikimedia.org/wiki/File:San_Francisco,_CA._(28926647101).jpg)
  (Rodrigo Paredes, CC BY 2.0).
- Identity and use: [Golden Gate National Parks Conservancy, Crissy Field](https://www.parksconservancy.org/projects/crissy-field)
  (the 2010 Crissy Field Center building at East Beach, the East Beach restrooms),
  [Presidio Trust, East Beach](https://presidio.gov/explore/attractions/crissy-field-east-beach),
  [SF Recreation and Park, Marina Green West](https://sfrecpark.org/890/Marina-Green---West-Little-Marina).
- No word marks: the club burgees are plain two-colour pennants; restrooms carry the public
  pictograms only. Walls use the game's existing CC0 stucco scan (`../marina-houses`); the clay tile
  is a shader. No new image or model file.
