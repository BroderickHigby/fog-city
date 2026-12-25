# Grace Cathedral from the inside: pass or fail tests

Written 2026-12-25, before any code of the inside. A test that fails is fixed in the building, not in the test.
Broderick asked: "make the buildings, like especially the big buildings ..., walkable and allow me to walk into them."

What is real, and the test holds the game to it (Wikipedia's page on the cathedral and sacred-destinations.com, seen
2026-12-25): the building is 329 feet long, with a nave, aisles, transepts and chapels; the great doors on Taylor Street
are bronze with ten panels; a 35 foot labyrinth after the one in Chartres lies in the back of the nave; there are 7,290
square feet of stained glass, murals along the aisles, an organ, and the Chapel of Grace, drawn after the
Sainte-Chapelle. The floor is level, and Nob Hill rises around the back of the building.

Every picture, window and mural here is our own drawing. No real person is shown and no real art is copied.

## In the simulation (`inside.spec-node.mjs`, runs in CI)

1. **In and out.** From the sidewalk of Taylor Street up the stairs, through the bronze doors, into every room and out
   again, with the walking controls only, at a jog and at a sprint.
2. **Rooms.** The nave, two aisles, the transept, the choir with the altar, the Chapel of Grace, the Chapel of the
   Nativity, and a chapel under each tower.
3. **True size.** From the doors to the end of the choir at least 280 feet; the vault at least 85 feet over the floor;
   the labyrinth 35 feet wide, within 5 percent, with nothing on it.
4. **Labyrinth.** A walker can follow its path from the edge to the middle: the path is one line, with no crossing and no
   dead end.
5. **Steps to the altar.** A walker goes up and down them at a sprint and never stops on a step.
6. **Walls.** 60 walkers sprint in random directions for 40 s each. None gets out except by the bronze doors, none ends
   in a wall, none falls under a floor.
7. **Camera.** On the whole tour the camera is in a room or in the open air, not lifted by the hill outside.
8. **The hill.** No ground of Nob Hill is drawn inside, and none is missing outside the walls.
9. **No holes.** From the middle of every room, 300 lines of sight end on the front side of a drawn surface, or go out
   through the open doors.
10. **Nothing sticks out.** No part of the inside shows on the outside of the walls or roofs.
11. **Glass.** At least 7,290 square feet of stained glass.
12. **Size.** At most 120,000 triangles and 14 draw calls, no file to download, built only when the player is near.
13. **Cars.** The building stays solid for cars.

## In the browser (`scripts/qa/waterfront/interiors/walk-in.mjs --house=grace-cathedral`)

14. **Real keys.** With W, A, D and Shift only: in, to the altar and out.
15. **Pictures.** Every room by day and at night, looked at by a person: no black surface, no sky through a wall, no
    grass or hill in a room. The windows glow by day.
16. **Door.** No picture takes longer than 0.1 s while the player walks up to the doors and in (Mac).
17. **Sign.** From the stairs a sign shows the way in. It is gone inside.
18. **Frame rate** (Mac). Outside: no loss against main. Inside: 60 pictures a second.
