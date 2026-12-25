# Buildings the player can walk into

One list (`houses.mjs`), one hook in `main.js` (`index.js`), one folder a building.

To add a building:
1. `waterfront/<building>/house.mjs`: `createHouse({...})` with, in the landmark's model frame (meters, +y up from the ground at `at`):
   - `id`, `landmark` ('landmark:<id>'), `at` {x, z}, `heading` (degrees), `ground` (world height, only if it is not the terrain at `at`)
   - `reach`: half the side of the square that holds the house; `records`: the solid records it opens for walkers; `wallTop`
   - `rooms`: { name: outline }, any polygons; where two overlap there is no wall
   - `doors`: [{ at, out: unit vector to the street, half, height, steps: [[meters out, height], ...], stepsHalf }]
   - `solids`: [{ id, ring, top, under?, bottom? }], what stops a walker
   - `decks`: [{ ring, floor, thick? }], floors over other floors (leave the stairs' hole out of `ring`); `stairs`: [{ from: [u, v, height], to: [u, v, height], half }]
   - `spirals`: [{ at, r0, r1, start, sweep (radians), from, to (heights) }], round ramps; give their undersides and railings as `solids`
   - `levels`: [{ rooms, floor, thick, wallTop, decks: [ring, ...] }], whole floors above the ground floor, lowest first: rooms that overlap are open
     to each other, `decks` are what one stands on (every room, less the holes)
   - `lift`: [{ name, at, floor, out }], the cars of one lift, a stop each (`lift.mjs`)
   - `dug`: [rectangle, ...], where a hill would come up through the floor: the drawn ground is cut open there (`ground.js`)
   - `signOut`, `signUp`: where the sign that shows the way in hangs, meters out of the first door and over its head (`marker.js`); `signs`: the doors that get one, when it is not only the first
   - `plan`: { floor, tour }: `tour` is the walk the tests take, from the street through every room and out
   - `model` (public/), `budget` { bytes }, `hide` (meshes or materials of the outside model to take away), `rig` (camera)
2. A look (`inside.js` says what it gives): doors to turn, how the inside is built and lit. Put it in `LOOKS` in `index.js`.
3. Add the house to `houses.mjs`, and a business the city lists inside it to `INDOOR_SHOPS`. A file `walk-in-<id>.spec-node.mjs` (two lines, see its neighbors) holds it to every test in `walk-in.evals.mjs`.
4. Rooms drawn in code: `pen.mjs` (walls, vaults, turned pieces, with their light) and `drawn.js` (its meshes, built a few ms a picture). `../city-hall-inside/` is an example.

Cars never see the open house: they keep the solid records.
