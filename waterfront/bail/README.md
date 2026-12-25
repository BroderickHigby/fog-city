# Out of a moving car

F (E in another car, B on a pad) gets the driver out at any speed. A standing car is still left through its door
(`../driver-door/`).

| Speed | What happens |
|---|---|
| to 0.9 mph | the door |
| to 10 mph | a step out beside the car; the stride runs on for 0.8 s, or the player walks at once |
| faster | a dive out of the driver's door (the far one, or over the roof, with no room), a tumble at the speed of the car (72 mph at most), and up again without help within four seconds, at any speed and on any hill (`BAIL.stop`) |

**In the air** (0.15 s or more off the street, `BAIL.air`) F is a leap: up and out of the car, on with its speed, a
tumble where the driver lands, and up again within four seconds of landing. **A very hard crash** throws the driver out
without a key (`thrownOut`: a hit that takes 45 mph of the car's speed, or a heavy thing met at 54 mph), over cars, past
walls, trees and people (`throwWay`). Jumps, landings, curbs, scrapes and a 30 mph crash never do. It needs the walking
body loaded (on a computer it loads during the first drive).

The tumble is the skateboard's falling body (`../skateboard/ragdoll.mjs`, `body.js`). It moves the walker as a board does
(`../on-foot.js` `mount`), so streaming, people and traffic go on as for a walk. Nobody on foot is touched and no injury
is shown.

**The empty car** keeps its own physics (`main.js`: `empty`): it coasts, then slows, hits what it meets, and is parked at
rest. On its roof it is set on its wheels. In the bay it comes back on the nearest street. Below 7 mph the driver can hop
back in. Taking another car stops it where it is.

**In a race** only the leap and the crash get the driver out (`empty.race`). At most 3.6 s later (`BAIL.back`) the race's own
reset (`recover()` in `main.js`) puts driver and car back on the course, rolling. Any other call of `recover()` ends a tumble the same way.
Not on a streetcar or a cable car.

Files: `bail.mjs` (pure: the choice, the way out, the dive, the empty car), `index.js` (the drawn driver),
`bail.spec-node.mjs` (the test). The browser test is the last part of `tests/e2e/waterfront-skateboard.spec.ts`.
