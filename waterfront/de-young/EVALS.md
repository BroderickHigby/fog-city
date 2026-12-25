# The de Young Museum from the inside: pass or fail tests

Written 2026-12-24, before any code of the inside. A test that fails is fixed in the building, not in the test.

## In the simulation (`inside.spec-node.mjs`, runs in CI)

1. **In and out.** A walker starts on the Music Concourse path, walks through the front door, visits every room on
   both floors, and walks out again. It uses only the walking controls. It passes at a jog and at a sprint.
2. **Stairs.** At a sprint the grand staircase takes less than 4 s, up or down, and the walker never stops on a step.
3. **Walls.** 60 walkers sprint in random directions for 40 s each. None gets out except through the front door, none
   ends in a wall, none falls under a floor.
4. **Cars.** The building stays solid for cars. The world that cars use does not change.
5. **Camera.** On the whole tour the camera is in a room or in the open air: never in a wall, above a ceiling or under a
   floor.
6. **No holes.** From the middle of every room, 600 lines of sight end on the front side of a drawn surface, or go out
   through a window.
7. **Nothing sticks out.** No part of the inside shows on the outside of the copper walls.
8. **Tower.** The lift takes the walker to the observation floor and back. The view is open on all four sides.
9. **Size.** At most 4 MB, 70,000 triangles and 12 draw calls. Nothing of it is asked for until the player is near.
10. **Art.** At least 24 pictures. Each one is listed in `ART.md` with its source and license.

## In the browser (`scripts/qa/waterfront/interiors/walk-in.mjs`)

11. **Real keys.** With W, A, D and Shift only, the player goes from the path into the lobby and out again.
12. **Loading.** At the Ferry Building the game asks for no file of the inside. At the museum it does.
13. **Pictures.** Lobby, court, gallery, tower and front door, by day and at night. No black surface, no sky through a
    wall, no rain in a room. A person looks at them beside photos of the real rooms.
14. **Door.** No picture takes longer than 0.1 s while the player walks up to the door and in (Mac).
15. **Sign.** From the path in front of the museum a sign shows the way in. It is gone inside.
16. **Frame rate** (Mac, measured by the frame rate thread). Outside: no loss against main. Inside: 60 pictures a second.
