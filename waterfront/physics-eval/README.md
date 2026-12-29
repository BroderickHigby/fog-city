# Physics evaluation

Asked for by the owner on 2026-12-24: does the game get its physics right? These files drive the game's own code
(no browser, no copy of the formulas) and put each number next to a real one.

    node waterfront/physics-eval/eval.mjs          the table
    node waterfront/physics-eval/eval.mjs --race   and two minutes of a real race: the rivals against the player
    node --test waterfront/physics-eval/physics-eval.spec-node.mjs

- `rig.mjs` the test car, stepped as `main.js` steps it. Three cars: the taxi, the player's race car, a rival.
- `driving.mjs`, `hits.mjs`, `wrecks.mjs`, `rivals.mjs` the measurements.
- `eval.mjs` the rows and their real ranges.
- The spec holds every right row. Known faults are on its `KNOWN` list; take a row off when it is fixed.
- The wreck rows run only where the wreck engine (`waterfront/physics/engine.mjs`) is in the game.

0 to 60 mph in 1.5 to 2 seconds is the owner's wish. It is not a row.

## Where the real numbers come from

| Rows | Real number | Source |
|---|---|---|
| stop | 109 ft from 60 mph (Tesla Model 3 Performance); the range allows ordinary tires | [Edmunds](https://www.edmunds.com/car-news/2024-tesla-model-3-performance-full-rating.html) |
| corner | 0.96 g (Model 3 Performance), 1.08 g (Model S Plaid) on a skidpad | [Model 3](https://autos.yahoo.com/tested-2019-tesla-model-3-190200890.html), [Plaid](https://autos.yahoo.com/tested-2021-tesla-model-plaid-140000565.html) |
| rollover slide, wreck roll, wreck slide | 0.36 to 0.65 g for a rolling car; about 0.5 for a body sliding on asphalt | [J.S. Held](https://www.jsheld.com/uploads/Development-of-a-Variable-Deceleration-Rate-Approach-to-Rollover-Crash.pdf) |
| wall-5, wall-40 | restitution 0.39 at 5.8 mph, 0.28 at 13 mph, and lower as the speed rises | [barrier tests](https://assets.noviams.com/novi-file-uploads/tbtla/Documents/Biomechanics_Defense_Experts_Referenced_Materials/tann_trb-704e881c.pdf), [SAE 1999-01-0097](https://saemobilus.sae.org/papers/determination-mechanisms-motor-vehicle-structural-restitution-crash-test-data-1999-01-0097) |
| bounce | 0.5 to 1.5 Hz for road cars | [OptimumG spring notes](https://www.lfs.net/attachment/32094) |
| cart-hit, cart-moves | a hot dog cart weighs 200 to over 1,000 lb; the car keeps what the momentum of the parts it strikes leaves it | [Wikipedia](https://en.wikipedia.org/wiki/Hot_dog_cart) |
| hills, jumps, momentum, side hits, knocked objects, driven wreck, blast | Newton's laws: g sin(angle), free flight, momentum kept, a rigid body hit off its middle | mechanics |

Ranges are wider than the sources, to leave room for other cars and tires. A few limits are judgment, not a source: the
time a braked slide takes, the slowing of a knocked object, the 20% allowed on side hits, the 3 to 80 ft a stall's table may go, and the 3 mph a wreck may lose in one tick.
Not judged, because no good source was found: body roll (4.6 degrees per g) and pitch (2.0 degrees per g).
Not measured: water. A car in the water bursts and comes back on the road at once, which is a choice of the game.
