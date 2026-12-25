# The hall of the Palace of Fine Arts from the inside: pass or fail tests

Written 2026-12-25, before any code of the inside. A test that fails is fixed in the building, not in the test.
Broderick asked: "make the buildings, like especially the big buildings ..., walkable and allow me to walk into them."

What is real, and the test holds the game to it (SAH Archipedia and the page of the Palace itself, seen 2026-12-25): the
exhibition hall is one long curved building behind the rotunda and the colonnade, about 135 feet deep, with a frame of
steel arches and no columns in the middle. It showed paintings at the fair of 1915. Later it was a museum of hands-on
machines, and it has a theater of about 1,000 seats, with a stage tower on the roof. The outline and the height are the
city survey's (`../palace/site.json`).

The rooms, machines and pictures are our own. No museum or company is named and no real picture is copied.

## In the simulation (`inside.spec-node.mjs`, runs in CI)

1. **In and out.** From Palace Drive through the street door, through every room, out by the door to the rotunda, and back,
   with the walking controls only, at a jog and at a sprint.
2. **Rooms.** A foyer, a picture gallery, a theater with a stage one can stand on, a hall of machines, and a hall about the
   fair of 1915.
3. **True size.** At least 125 feet deep, at least 700 feet of rooms along the middle of the curve, at least 40 feet high under the
   roof, and no column in the middle of a hall.
4. **Seats.** Between 900 and 1,050 seats in the theater, and a walker reaches the stage from the back row by an aisle.
5. **Machines.** At least five machines that move, each to be seen from the walk through the hall. None moves through
   a wall, the floor or a place where a walker can stand.
6. **Walls.** 60 walkers sprint in random directions for 40 s each. None gets out except by a door, none ends in a wall,
   none falls under a floor.
7. **Camera.** On the whole tour the camera is in a room or in the open air.
8. **No holes.** From the middle of every room, 300 lines of sight end on the front side of a drawn surface, or go out
   through an open door.
9. **Nothing sticks out.** No part of the inside shows on the outside of the walls or the roof.
10. **Size.** At most 120,000 triangles and 18 draw calls with what moves, no file to download, built only when the player is near.
11. **Cars.** The building stays solid for cars, and no lane is changed.

## In the browser (`scripts/qa/waterfront/interiors/walk-in.mjs --house=palace`)

12. **Real keys.** With W, A, D and Shift only: in, through the halls and out.
13. **Pictures.** Every room by day and at night, looked at by a person: no black surface, no sky through a wall, no grass
    in a room, no word in mirror writing.
14. **Door.** No picture takes longer than 0.1 s while the player walks up to the doors and in (Mac).
15. **Signs.** From the street and from the rotunda a sign shows the way in. They are gone inside.
16. **Frame rate** (Mac). Outside: no loss against main. Inside: 60 pictures a second.
