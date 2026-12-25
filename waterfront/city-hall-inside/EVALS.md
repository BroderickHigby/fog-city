# San Francisco City Hall from the inside: pass or fail tests

Written 2026-12-25, before any code of the inside. A test that fails is fixed in the building, not in the test.
Broderick asked: "make the buildings, like especially the big buildings ..., walkable and allow me to walk into them."

What is real, and the test holds the game to it (City and County pages, seen 2026-12-25):
the rotunda is 68 by 80 feet and open up to the dome; a marble grand staircase goes from its floor to the ceremonial
landing in front of the Board of Supervisors' chamber; the Mayor's balcony is across from it; the North Light Court is
53 by 123 feet under a 22 foot glass ceiling, and the South Light Court has the city's history in it; pink Tennessee
marble floors, pale stone walls, oak in the chamber.

## In the simulation (`inside.spec-node.mjs`, runs in CI)

1. **In and out.** From the sidewalk of Polk Street up the steps, through the street door, into every room on both floors
   and out again, with the walking controls only, at a jog and at a sprint.
2. **Rooms.** An entrance hall, the rotunda, the North and the South Light Court; upstairs the gallery around the rotunda
   and the Supervisors' chamber.
3. **True size.** The rotunda's open floor is 68 by 80 feet or larger, each light court 53 by 123 feet, both within 5
   percent. The space over the rotunda is open for at least 150 feet up.
4. **Grand staircase.** At a sprint it takes less than 6 s up or down, and the walker never stops on a step.
5. **Gallery.** A walker can go once around the rotunda upstairs and never falls through or over the balustrade.
6. **Walls.** 60 walkers sprint in random directions for 40 s each. None gets out except by the street door, none ends in
   a wall, none falls under a floor.
7. **Camera.** On the whole tour the camera is in a room or in the open air.
8. **No holes.** From the middle of every room, 300 lines of sight end on the front side of a drawn surface, or go out
   through the open street door.
9. **Nothing sticks out.** No part of the inside shows on the outside of the walls, the roofs or the dome.
10. **Size.** At most 110,000 triangles and 14 draw calls, no file to download, built only when the player is near.
11. **Cars.** The building stays solid for cars.

## In the browser (`scripts/qa/waterfront/interiors/walk-in.mjs --house=city-hall`)

12. **Real keys.** With W, A, D and Shift only: in, up the grand staircase to the landing, down and out.
13. **Pictures.** Every room by day and at night, looked at by a person: no black surface, no sky through a wall, no rain
    or fog in a room. From the foot of the stairs one sees the landing and, looking up, the dome.
14. **Door.** No picture takes longer than 0.1 s while the player walks up to the door and in (Mac).
15. **Sign.** From the plaza a sign shows the way in. It is gone inside.
16. **Frame rate** (Mac). Outside: no loss against main. Inside: 60 pictures a second.
