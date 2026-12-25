# Hill runs on a skateboard

Owner, 2026-12-24: "add in like a skateboard or something like that, and then some physics to if you fall."
One run down a real San Francisco hill, no brakes. Points for air, close passes and speed. It cannot be lost: a fall costs
points and time, the rider gets up and rides on.

- **Play it:** the mission `skate` of the shared mission start (`waterfront/missions`), or `__fogSkate.start({ hill: 'hyde' })`
  in the console. `?skate=off` turns it off.
- **Keys:** left and right steer, up tucks (faster), Space jumps. Pad: left stick and Y. Phone: the walking stick and Jump.
- **Loaded at the first run.** Between runs there is one small file (`attach.mjs`) and nothing in the scene.

| File | What it does |
|---|---|
| `ride.mjs` | The board: gravity on the slope, drag, steering, jumps, flight, what ends a ride. Pure, 60 steps a second |
| `ragdoll.mjs`, `../bail/ragdoll.mjs` | The fall: fourteen joints with fixed bones, thrown at the board's speed, sliding and rolling on the real street; then `rise` |
| `poses.mjs`, `../bail/points.mjs` | The stance on the board as the same fourteen joints, so riding, falling and getting up run into each other |
| `hills.mjs` | The hills (Hyde, Taylor), their plywood kicker ramps, and where a point is on the course |
| `score.mjs` | Points, stars, cash |
| `run.mjs` | One run: ride, fall, get up on a clear spot, ride on, roll out. Pure |
| `index.js` | The run in the game: the player's body, the board, camera, sound. `../bail/body.js`, `board.js`, `props.js`, `sound.js` are its parts |
| `mission.js` | The run as a mission |

**How it joins the game.** `on-foot.js` `mount(rider)` lets the board move the walker, so streaming, traffic that yields,
people and the map go on as for a walk. `main.js` `mountBoard` takes the player out of the car first.

**Getting off.** F ends the run at any moment: a step off up to 10 mph, a tumble when faster, then on foot (`run.leave()`).

**Rules.** Nobody on foot is touched: the rider falls short of them, and a close pass of a person pays nothing. No injury is
shown. A ramp folds flat while a car drives over it.

**Traps.** The drawn street lies 0.15 m over the ground's mesh, and crossings overlap it by up to 0.08 m: a step inside the
roadway is never a curb, and the slope is read over a stretch, not one step, or every crossing throws the board. Broderick
Street was tried and left out: houses close it at its top, and it gives no natural air.

**Look at it fast:** `node scripts/qa/waterfront/skate-lab/look.mjs out.jpg` draws every stance and fall in 6 seconds, without the city.
