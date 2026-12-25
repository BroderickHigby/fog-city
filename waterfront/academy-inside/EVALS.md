# California Academy of Sciences from the inside: pass or fail tests

Written 2026-12-25, before any code of the inside. A test that fails is fixed in the building, not in the test.
Broderick asked: "make the buildings, like especially the big buildings ..., walkable and allow me to walk into them."

What is real (the Academy's fact sheet, the Society of Architectural Historians' page and the landmark's own plan, seen
2026-12-25): a central piazza under a glass web; to one side the planetarium in a closed sphere, to the other the
rainforest in a glass one, each about 90 feet across, with a ramp that climbs through the trees and a lift; the aquarium
across from the entrance behind the old classical front, with a deep coral reef; the African Hall in the old limestone
wing with penguins at its end; a pendulum; the living roof on top. In the real building the aquarium is one floor down.
Here it is on the same floor, so that a player on foot finds it.

## In the simulation (`inside.spec-node.mjs`, runs in CI)

1. **In and out.** From the porch through the street door, into every room and out again, with the walking controls only, at
   a jog and at a sprint.
2. **Rooms.** The hall with the piazza, the planetarium, the rainforest, the whale hall, the African Hall, the aquarium.
3. **True size.** Both spheres are 75 to 90 feet across; the whale's skeleton is 80 to 90 feet long; nothing drawn is over
   the piazza, so that one sees the sky through its roof.
4. **Rainforest ramp.** From the floor to the treetops (at least 26 feet up) without a stop, at a sprint in less than 15 s,
   and down again. A walker who runs at the railing never falls.
5. **Lift.** Floor, treetops, living roof and floor again; from the roof one can walk on the deck and never falls off it.
6. **Walls.** 60 walkers sprint in random directions for 40 s each. None gets out except by the street door, none ends in
   a wall or a tank, none falls under a floor.
7. **Camera.** On the whole tour the camera is in a room (shared test).
8. **No holes.** From the middle of every room, 300 lines of sight end on the front side of a drawn surface, or go out
   through the front glass or the roof of the piazza.
9. **Nothing sticks out.** No part of the inside is above the living roof or outside the walls, but the deck on the roof.
10. **Size.** At most 130,000 triangles and 14 draw calls, no file to download, built only when the player is near.
11. **Cars.** The building stays solid for cars (shared test).

## In the browser (`scripts/qa/waterfront/interiors/walk-in.mjs --house=academy`)

12. **Real keys.** With W, A, D and Shift only: in, into the rainforest and out.
13. **Pictures.** Every room by day and at night, looked at by a person: no black surface, no sky through a wall, no rain
    or fog in a room.
14. **Alive.** Fish swim in the reef tank, butterflies fly in the rainforest and the pendulum swings: two pictures a
    second apart are not the same.
15. **Door and frame rate** (Mac). No picture over 0.1 s on the way in; inside 60 pictures a second.
