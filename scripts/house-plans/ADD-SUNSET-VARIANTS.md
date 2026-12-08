# Two more stucco-row (Outer Sunset tract house) plans

Edit `plans.json` in place: ADD the two stucco-row plans below, keep every other plan exactly as
it is (same ids, same content), same schema as the four existing `sunset-*` plans. Draw
`plans/<id>_L<n>.svg` for the new plans and add them to `NOTES.md` with the same rule checks.
Run `python3 validate.py plans.json` and fix the new plans until it reports 0 errors for them.

Why: the game fits these templates to real houses. Many real Sunset houses have their front
stair porch in the MIDDLE of the front (garage on one side, a room on the other), and some lots
are short. The existing four all put the porch at one side and are 16 m deep.

Copy the conventions of `sunset-classic` exactly where they apply (the game's fitter relies on
them):
- Street level L0 2.77 m, living level L1 2.71 m. Exterior walls 0.28 m, partitions 0.12 m,
  party walls both sides, windows only front and back.
- The front entry: on L0 an `entry_bottom` landing (kind landing) at the front wall (y 0.28 to
  about 1.22) and an `entry_stair` (kind stair) behind it, the front stair `s01` in it rising +y,
  15 risers, from_room entry_stair, bottom_landing entry_bottom, to_level 1, top_landing
  entry_top, upper_void entry_void; an `outside -> entry_bottom` open_passage at the front.
- On L1 above them, void rooms `street_recess` (over entry_bottom) and `entry_void` (over the
  stair), same x range, then the landing `entry_top` (kind landing) right behind the void, the
  front door from entry_top into the house (an `entry` type door, width 0.91).
- An interior service stair `s02` (at least 0.97 m wide, 15 risers) from L0 to L1 with a
  `service_bottom` landing at least 1.05 m long at its foot, `service_top` landing on L1, and a
  `service_void` (void) over it on L1.
- Halls at least 0.99 m wide. Swinging doors at least 0.81 m (0.76 only for a closet).

## 1. `sunset-center-entry` (8.0 x 16.0 m, 2 storeys)
The porch in the middle of the front: the entry column (entry_bottom, entry_stair, and on L1
street_recess, entry_void, entry_top) at x 3.45 to 4.55 (1.1 m clear). L0: a one-car garage on
one side at the front (x 0.28 to 3.33, door on the front), a front room on the other side (a
den or in-law bedroom, x 4.67 to 7.72, with a front window and a small bath behind it), the
utility/laundry, storage and the service stair behind, a back door to the yard. L1: the front
door from entry_top opens into a small foyer or hall; the living room across one front half,
a front bedroom or the dining room across the other; kitchen, dining, two bedrooms and one
bath behind, off a hall. `fits`: width_m [7.6, 12.5], depth_m [14.8, 21.0].
`selection_weight` 0.08, `archetype` "stucco-row", `storeys` 2.

## 2. `sunset-short-lot` (8.0 x 11.0 m, 2 storeys)
A short (corner or shallow) lot: the porch at one side as in sunset-classic (entry column x 6.62
to 7.72). L0: garage at the front, utility, a small storage room and the service stair behind
it, a back door. L1: living room at the front, kitchen with a dining area at the back, ONE
bedroom and one bath, a short hall; still the service stair to L0. `fits`: width_m [7.6, 12.5],
depth_m [9.0, 13.5]. `selection_weight` 0.05.

Give both the same `finishes` lists as sunset-classic (copy them). Keep every number in metres.
