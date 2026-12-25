# Crissy Field buildings

The left side of Mason Street on the drive to the bridge is a row of airplane hangars, Army workshops, a barracks and
offices from 1921 on. The city's generator dressed those lots as San Francisco houses with bay windows and garages
(owner, 2026-12-24). This module draws the real ones, and the old Coast Guard station across the field.

| File | Role |
|---|---|
| `plans.mjs` | Data: every lot as blocks with wall and roof heights and rows of openings. No three.js. `REPLACED` lists the city records that hide. |
| `model.js` | Draws a lot with the Marina houses' kit: walls with real openings, sliding doors, roofs, raised strips, Mission tops, letters. |
| `index.js` | Two parts, each a shell (seen to 3.2 km) and small parts (420 m, 220 m at Low). Built by the start queue (`main.js`, `LATE_SITES.crissy`). |

## Sources

- Plans and heights: DataSF footprints (`ynuv-fyni`) and their laser heights, as in the collider pack. The game collides with the same records, so every wall stands where the car stops.
- Use, year and size: [Presidio building fact sheet](https://wp.presidio.gov/wp-content/uploads/2024/12/Presidio-Building-Rehab-Fact-Sheet_Dec2024_accessible.pdf) (924, 926, 933, 640), [NPS on the hangars](https://www.nps.gov/prsf/learn/historyculture/crissy-field-historic-airplane-hangars.htm), [Mid-Crissy guidelines](https://wp.presidio.gov/wp-content/uploads/2023/07/PLN-342-MCGuidelines_20111208.pdf) ("white walls and red roofs"; 610 and 653).
- Looks: photos on Wikimedia Commons read by eye, listed with colors in the project's `graphics-round/real/courses/crissy-field/facts.md`. No photo is used in the game. 643: [NPS](https://www.nps.gov/goga/learn/historyculture/rehabilitation-of-a-crissy-field-airplane-hangar.htm) and [its architects](https://www.siegelstrain.com/project/presidio-historic-hangars-bldg/). 926's glass door: [Architect](https://www.architectmagazine.com/design/buildings/house-of-air_o/).

## Not known

- Numbers follow the order of a Library of Congress caption and the plans' sizes: 643 is the 102 m (335 ft) lot, 640 the 889 m2 lot (9,300 sq ft), 933, 934 and 935 stand between the two hangars.
- 643's new roof color, the doors of 937, the backs, and the fronts of 644, 649 and 640 close up are guesses in the style of the rest. So is 653, which may be gone, and the Coast Guard houses.
- The hangars' slopes bend a little near the eaves in the photos; here they are straight.
