# Playground areas: more things to do round the whole city

The first 43 challenges (`../challenges.mjs`) and the ones the new kinds bring (`../kinds/`) sit mostly in the
north-east. The areas fill the rest of the city, one module per part of town:

| Module | Part of town |
| --- | --- |
| `west.mjs` | the Richmond, Sea Cliff, the Sunset, Lake Merced, Twin Peaks and round them |
| `east.mjs` | the Mission, SoMa, Chinatown, Bayview and the south-east |

An area module is data only: `{ id, districts, challenges }`.
- `districts`: the city districts it fills, in id order, with the city's own ids and names from
  `public/tiles/sf/districts.json` (print a line with the command in `../kinds/README.md` "Districts"). A district
  belongs to one area only, and never repeats one of `DISTRICTS` or `MORE_DISTRICTS` in `../challenges.mjs`.
- `challenges`: plain challenge data of any registered kind (`../kinds/README.md` "A challenge"), each in one of
  the area's own districts, with an id that is new and unchanged forever.
  - A photo hunt's `targets` can name the sights of `../kinds/photo.mjs` `SIGHT` by id, or bring a new sight as an
    object `{ id, name, lat, lon, range }`. A new sight is also drawn on the map as a landmark.
  - A time trial can bring its own `bounds` (`[x0, x1, z0, z1]` round its stops): `race/courses.mjs` only routes
    inside `COURSE_RULES.bounds` without it (the Sunset, Lake Merced, Bayview are outside). Small bounds also keep
    start-up fast.

`areas.spec-node.mjs` checks every area challenge on the real city: it places, it starts inside its own district,
on or beside a street, on dry ground, apart from every other challenge; trials build, traps have their straight,
deliveries find their doors, hill jumps fly; and all the areas resolve in a short time at start-up.
