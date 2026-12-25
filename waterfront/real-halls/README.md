# Real halls

Places where the city's generator drew homes with bay windows and garages, or a lawn, and something else stands there.

| File | Role |
|---|---|
| `pier-70.mjs` | Data: 29 halls of the Pier 70 shipyard, drawn by `../crissy-buildings/model.js`. |
| `japan-center.mjs` | Data: the two halls beside the Peace Plaza. |
| `peace-plaza.mjs`, `peace-plaza.js` | The plaza: heights for shoes and tires, planters, walls and trees; and its picture. |
| `yards.mjs` | Paved open ground that must not turn into lawn. |
| `index.js` | The build steps for the start queue (`main.js`). |

`street-life/plan.mjs` (`inShipyard`) keeps bays, garages and stoops off every building between Illinois Street, 19th and 23rd Street.

## Sources

- Plans and heights: DataSF footprints (`ynuv-fyni`) and their laser heights, as in the collider pack.
- Pier 70: the Port's [National Register form](https://sfport.com/sites/default/files/FileCenter/Documents/1085-F-%20NR%20Registration%20Form%20%28Sections%201%20thru%208%29_web.pdf): materials, roofs, stories and heights of buildings 2, 6, 11, 12, 14, 16, 19, 21 and 25.
- Peace Plaza: the city's [landmark report of 2015](https://default.sfplanning.org/Preservation/peacepagoda/PeacePagodaDraftLandmarkDesignationReport_4-13-15.pdf): size, stone paving with half circles, obelisk, lanterns, planters, wall and stairs at Geary Boulevard.

## Not known

- Which footprint carries which building number follows from place, plan and height (building 14 is 66 ft in the form and 20.8 m in the survey, building 2 79.5 ft and 27.5 m with its roof house). 36, 38, 66, 103, 105, 108, 109, 115 and 116 are matched by place alone; their colors, windows and doors are estimates.
- The outsides of the Japan Center halls were not checked against a photo: the report does not describe them.
- The plaza is drawn as it was from 2001 to 2024. The city is rebuilding it; no drawing of the new one with sizes was found. The sunken south end is left out.
