# Brief: interior floor plans for San Francisco houses (no furniture)

You are an architect drafting FLOOR PLANS (blueprints) for a city-scale simulation of San
Francisco's residential buildings. The buildings' outsides already exist (footprint, storeys,
front openings); we need believable ROOM LAYOUTS inside them. No furniture: walls, doors,
windows, stairs, and per-room finishes only.

## What exists (measured from the city's building records; metres)
| type (key) | buildings | width p10/p50/p90 | depth p10/p50/p90 | floor area p50 | height p10/p50/p90 | storeys (most common) | storey height p50 ground / upper | built (median) |
|---|---|---|---|---|---|---|---|---|
| stucco-row | 60,205 | 7.6 / 8.0 / 12.5 | 10.3 / 16.0 / 21.0 | 122 m2 | 5.5 / 6.1 / 8.8 | 2 (50k), 3 (7.6k), 1 (2k) | 2.77 / 2.71 | 1940 |
| edwardian-flats | 35,859 | 7.3 / 8.0 / 14.0 | 10.9 / 17.5 / 23.8 | 126 m2 | 5.7 / 8.1 / 10.0 | 2 (15k), 1 (13k), 3 (7.6k) | 3.10 / 3.88 | 1914 |
| midcentury-stucco | 22,773 | 7.0 / 8.2 / 19.2 | 8.8 / 16.3 / 26.7 | 128 m2 | 5.8 / 8.0 / 12.0 | 2 (7.6k), 3 (7.0k), 1 (5.7k) | 3.40 / 3.02 | 1970 |
| victorian-row | 16,084 | 7.0 / 8.0 / 16.3 | 10.5 / 19.1 / 26.9 | 134 m2 | 6.3 / 9.3 / 12.0 | 2 (7.9k), 3 (4.7k), 1 (3.3k) | 3.63 / 3.25 | 1900 |
| cottage-garage | 13,651 | 2.9 / 5.8 / 11.9 | 3.3 / 6.7 / 18.5 | 35 m2 | 3.0 / 3.2 / 4.6 | 1 | 3.00 | 1928 |
| bay-window-apartment | 11,894 | 7.6 / 10.9 / 28.5 | 11.9 / 21.3 / 35.0 | 198 m2 | 6.2 / 12.0 / 16.0 | 3 (5k), 4 (3k), 2 (1.8k) | 3.60 / 3.12 | 1910 |

All figures are real metres (1:1): the width is the building's own width across its frontage
(not the lot), the depth is front to back, the height is the surveyed building height above
the ground, and the storey heights are floor to floor. A San Francisco lot is typically 25 ft
(7.62 m) wide; a house fills it wall to wall. Draw each plan at its type's MEDIAN width, depth
and storey heights; the p10/p90 give the range it must stretch to. Many "cottage-garage"
records are small backyard cottages or garages (35 m2); plan it as a one-room cottage with a
bath, and say in NOTES.md that the smallest ones are sheds.

Facts about the stucco-row (Outer Sunset / Parkside tract house, the most common):
storey heights 2.77 m (street level) and 2.71 m (living level); exterior walls 0.28 m thick; the
street level holds a one-car garage (opening 2.55 m wide x 2.15 m high) on one side and an
entry stair on the other side that climbs about 2.85 m (15 risers of 0.19 m) from the sidewalk
to the front door on the living level; the living level has a front picture window or a
curved/canted bay over the garage. Party walls on both sides (no side windows) on most lots.
Edwardian flats: one flat per floor, a front door per flat at street level (one leads to an
interior stair up to the upper flat), a long side hallway ("railroad" plan) from a front parlor
to a kitchen at the back, light wells cut into one side. Victorian rows: single family, side
hall with a straight stair, front and back parlors, kitchen at the back, bedrooms upstairs.

## Rules (California Residential Code minimums; real SF practice)
- Interior doors 0.76-0.86 m wide x 2.03 m high; front/unit entry doors 0.91 m x 2.03 m.
- Stairs at least 0.91 m wide; risers at most 0.196 m, treads at least 0.254 m; headroom at
  least 2.03 m; a handrail on one side, guards on open sides. Landings at least 0.91 m deep.
- Hallways at least 0.91 m wide. Bedrooms at least 6.5 m2 and 2.13 m in every direction, with
  a window. Bathrooms about 1.5 x 2.4 m. Every habitable room has a window on an outside wall
  or a light well; party walls have no windows.
- Interior partitions 0.12 m thick; walls between units 0.15 m.

## Deliverable (write these files in the current directory)
1. `plans.json`: an array of 10 plan TYPES that together cover the table above (weight them by
   how common each building type is: e.g. 3-4 variants for stucco-row, 2 for edwardian-flats,
   1-2 for victorian-row, 1 each for midcentury-stucco, cottage-garage, bay-window-apartment).
   Each plan:
   - `id`, `name`, `archetype` (a key from the table), `era`, `units` (dwellings), `storeys`
     (count), `front_width_m`, `depth_m` and `height_m` it is DRAWN at (use the type's medians, above), and
     `fits`: the width and depth ranges it can be stretched to.
   - `levels`: one per storey, bottom up, each with `height_m` (the type's storey heights above), `rooms` and `stairs`.
     `rooms`: `{id, name, kind, rect: [x0, y0, x1, y1]}` in metres; x runs ALONG the front
     from the left party wall (0) to the right (front_width_m), y runs INWARD from the front
     face (0) to the back (depth_m); rects are the clear room inside walls (leave the 0.28 m
     exterior wall and 0.12 m partitions between rects). kinds: garage, entry, hall, stair,
     living, dining, kitchen, bedroom, bath, laundry, storage, utility, lightwell, landing.
     `doors`: `{from, to, at: [x, y], width_m}` (from/to are room ids or "outside").
     `windows`: `{room, wall: front|back|left|right, at: [x or y along that wall], width_m,
     sill_m, head_m}`. `stairs`: `{rect, rises_from_level, run: "+y"|"-y"|"+x"|"-x",
     risers, riser_m, tread_m, width_m}`.
   - `stretch`: which rooms absorb extra width and which absorb extra depth, and whether the
     plan mirrors left-right (the garage/entry side follows the outside).
   - `finishes`: 2-3 finish SETS for the plan's era and later remodels, each giving per room
     kind a floor (e.g. oak strip 57 mm, carpet, sheet vinyl, ceramic tile 0.3 m, sealed
     concrete), a wall paint colour (sRGB hex, matte), a ceiling colour, a base/trim colour and
     height, so the city can mix plans x finishes x wall colours.
2. `plans/<id>_L<n>.svg`: a clear blueprint of every level of every plan at 50 px per metre:
   walls thick black, partitions thinner, doors with swing arcs, windows as thin double lines,
   stairs with tread lines and an arrow, every room labelled with name and area (m2), overall
   dimensions along two sides, a north/front marker ("STREET" at y = 0).
3. `NOTES.md`: for each plan, two sentences on what real San Francisco building it follows,
   and a table checking every door, stair, hallway and bedroom against the rules above.

Check your own arithmetic: rooms must not overlap, must fit inside the footprint minus walls,
every room must be reachable by doors from an entry, stairs must climb exactly the storey
height with risers <= 0.196 m and must fit in their rect (risers x tread <= rect length).
Do not invent addresses or people. Do not name any company or product.
