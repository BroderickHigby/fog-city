# Out of a moving car

F (E in another car, Y or B on a controller) gets the driver out at any speed. A standing car is still left through its door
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
(`ragdoll.mjs`) with muscles that never add speed or spin of their own (`pull`): the knees up and the arms ahead while it falls, the
legs running (`running`), down on the shoulder, and over and over at the pace of the street: small, with the back round
(`curlOf`), while one arm or leg after the other is thrown out and drawn in again (`rolling`). The muscles are slack, so the
street bends the body too. It is never straight: a spec counts how much the hips and knees bend in every half second. As it
slows, it stops on the chest, one knee drawn up, the arms limp. Up by hands and knees, one foot, and
standing (`riseKeys`, 1.25 s). Something in the way of the jump: the driver waits up to 0.35 s for a gap (`BAIL.wait`).

It moves the walker (`../on-foot.js` `mount`), so streaming, people and traffic go on as for a walk. Nobody on foot is
touched and no injury is shown.

**The empty car** keeps its own physics (`main.js`: `empty`): it coasts, then slows, hits what it meets, and is parked at
rest. On its roof it is set on its wheels. In the bay it comes back on the nearest street. Below 7 mph the driver can hop
back in. Taking another car stops it where it is.

**In a race** only the leap and the crash get the driver out (`empty.race`). At most 3.6 s later (`BAIL.back`) the race's own
reset (`recover()` in `main.js`) puts driver and car back on the course, rolling. Any other call of `recover()` ends a tumble the same way.
Not on a streetcar or a cable car.

**Off the bike** (`../trainer/`) a rider who is thrown off is put back in the same way, also in a free drive (`putBack`): the
legs on the trainer go on, and no hand is at a key. Until then the bike lies on its side where it slid to
(`../trainer/bike-view.js`), and nothing of a car comes off it (`bike` in `../wrecks/index.js`). A rider who gets off with the
key walks.

Files: `bail.mjs` (pure: the choice, the side, the course of a dive, the empty car), `moves.mjs` (pure: the poses and the
muscles), `ragdoll.mjs`, `points.mjs`, `things.mjs`, `body.js` (the drawn body), `index.js` (all of it joined to the game),
`thuds.js`. Tests: `bail.spec-node.mjs`, `tests/e2e/waterfront-moving-exit.spec.ts`. To see it without the game:
`node scripts/qa/waterfront/bail-lab/look.mjs [folder] [mph30 ...]` films it from outside.
