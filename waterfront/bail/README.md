# Out of a moving car

F (E in another car, Y on a controller) gets the driver out at any speed. A standing car is still left through its door
(`../driver-door/`).

| Speed | What happens |
|---|---|
| to 0.9 mph | the door |
| to 10 mph | a step out beside the car; the stride runs on for 0.8 s, or the player walks at once |
| faster | out like a stunt performer (below), a roll at the speed of the car (72 mph at most), and up again without help within four seconds, at any speed and on any hill (`BAIL.stop`) |

**In the air** (0.15 s or more off the street, `BAIL.air`) F is a leap: up and out of the car, on with its speed, a
tumble where the driver lands, and up again within four seconds of landing. **A very hard crash** throws the driver out
without a key (`thrownOut`: a hit that takes 45 mph of the car's speed, or a heavy thing met at 54 mph), over cars, past
walls, trees and people (`throwWay`). Jumps, landings, curbs, scrapes and a 30 mph crash never do. It needs the walking
body loaded (on a computer it loads during the first drive).

**How it looks** (`moves.mjs`). 0.46 s on the car, which drives on: a hand on the door's top, the feet up under the body, one
shoe on the seat and one on the door, the back turning to the way ahead, and a push off the door. A car with a roof is left
through its door, which the driver throws open and the wind shuts again. The street's own cars have no
doors that swing: there the picture begins with the driver outside the door, about to push off (`shut`). Then the body falls by its own weight
(`ragdoll.mjs`) with muscles that never add speed or spin of their own (`pull`): arms out in the air, then the fists
under the chin, the elbows in and the legs together, down on the back of the shoulder, and over and over like a log at the
pace of the street. As it slows, the arms and legs go out and stop it on the chest. Up by hands and knees, one foot, and
standing (`riseKeys`, 1.25 s). Something in the way of the jump: the driver waits up to 0.35 s for a gap (`BAIL.wait`).

It moves the walker (`../on-foot.js` `mount`), so streaming, people and traffic go on as for a walk. Nobody on foot is
touched and no injury is shown.

The floor under the body is what a walker stands on or the street with its curbs, whichever is higher (`things.mjs` `floorUnder`).
Where the highway goes through a hill or over a street it is the road at the body's own height, not the hill over the tunnel.

**The empty car** keeps its own physics (`main.js`: `empty`): it coasts, then slows, hits what it meets, and is parked at
rest. On its roof it is set on its wheels. In the bay it comes back on the nearest street. Below 7 mph the driver can hop
back in. Taking another car stops it where it is.

**In a race** only the leap and the crash get the driver out (`empty.race`). At most 3.6 s later (`BAIL.back`) the race's own
reset (`recover()` in `main.js`) puts driver and car back on the course, rolling. Any other call of `recover()` ends a tumble the same way.
Not on a streetcar or a cable car.

Files: `bail.mjs` (pure: the choice, the side, the course of a dive, the empty car), `moves.mjs` (pure: the poses and the
muscles), `ragdoll.mjs`, `points.mjs`, `things.mjs`, `body.js` (the drawn body), `index.js` (all of it joined to the game),
`thuds.js`. Tests: `bail.spec-node.mjs`, `highway.spec-node.mjs` (tunnels and bridges), `tests/e2e/waterfront-moving-exit.spec.ts`. To see it without the game:
`node scripts/qa/waterfront/bail-lab/look.mjs [folder] [mph30 ...]` films it from outside.
