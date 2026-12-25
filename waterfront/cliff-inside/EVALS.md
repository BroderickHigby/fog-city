# The Cliff House of 1896 from the inside: pass or fail tests

Written 2026-12-25, before any code of the inside. A test that fails is fixed in the building, not in the test.
Broderick asked: "I should be able to go inside the Cliff House". The game's Cliff House is the Victorian one of
1896 beside the Sutro Baths, so the inside is of that time.

## In the simulation (`inside.spec-node.mjs`, runs in CI)

1. **In and out.** A walker starts on Point Lobos Avenue, goes up the front steps, through the street door, visits every
   room on both floors and the tower, and walks out again. It uses only the walking controls, at a jog and at a sprint.
2. **Rooms.** There are a stair hall, a grand dining room, a parlor and a gallery on the ground floor, a landing and a
   sitting room over the ocean upstairs, and the tower room.
3. **Two doors.** The ocean door of the dining room opens on the west veranda. A walker can go out there, walk around
   the veranda and come back in by the street door.
4. **Staircase.** At a sprint it takes less than 4 s, up or down, and the walker never stops on a step.
5. **Walls.** 60 walkers sprint in random directions for 40 s each. None gets out except through a door, none ends in a
   wall, none falls under a floor.
6. **Ocean.** From the middle of the dining room and of the sitting room, at least 8 windows show the open ocean, with no
   wall, tower or rock of the game nearer than the veranda's railing in the way.
7. **Camera.** On the whole tour the camera is in a room or in the open air: never in a wall, above a ceiling or under a
   floor.
8. **No holes.** From the middle of every room, 600 lines of sight end on the front side of a drawn surface, or go out
   through a window or an open door.
9. **Nothing sticks out.** No part of the inside shows on the outside of the walls.
10. **Tower.** The lift takes the walker to the tower room and back. The view is open on all four sides.
11. **Size.** At most 60,000 triangles and 12 draw calls, and no file to download. It is built only when the player is
    near.
12. **Cars and the Baths.** The hotel stays solid for cars. The walk to the Sutro Baths and the walk around the veranda
    still pass their own tests (`waterfront/sutro-baths/*.spec-node.mjs`).

## In the browser (`scripts/qa/waterfront/interiors/walk-in.mjs --house=cliff-house`)

13. **Real keys.** With W, A, D and Shift only, the player goes up the steps, into the dining room and out again.
14. **Pictures.** Every room by day and at night. The sea is in the dining room's windows. No black surface, no sky
    through a wall, no rain or fog in a room. A person looks at them.
15. **Door.** No picture takes longer than 0.1 s while the player walks up to the door and in (Mac).
16. **Sign.** From the foot of the steps a sign shows the way in. It is gone inside.
17. **Frame rate** (Mac, measured by the frame rate thread). Outside: no loss against main. Inside: 60 pictures a second.
