# Out of a moving car

F (E in another car, B on a pad) gets the driver out at any speed. A standing car is still left through its door
(`../driver-door/`).

| Speed | What happens |
|---|---|
| to 0.9 mph | the door |
| to 10 mph | a step out beside the car; the stride runs on for 0.8 s, or the player walks at once |
| faster, or in the air | a dive out of the driver's door (the far one, or over the roof, with no room), a tumble at the speed of the car (72 mph at most), and up again without help within four seconds, at any speed and on any hill (`BAIL.stop`) |

The tumble is the skateboard's falling body (`../skateboard/ragdoll.mjs`, `body.js`). It moves the walker as a board does
(`../on-foot.js` `mount`), so streaming, people and traffic go on as for a walk. Nobody on foot is touched and no injury
is shown.

**The empty car** keeps its own physics (`main.js`: `empty`): it coasts, then slows, hits what it meets, and is parked at
rest. On its roof it is set on its wheels. In the bay it comes back on the nearest street. Below 7 mph the driver can hop
back in. Taking another car stops it where it is.

Not in a race (the race keeps its own rule for the door), and not on a streetcar or a cable car.

Files: `bail.mjs` (pure: the choice, the way out, the dive, the empty car), `index.js` (the drawn driver),
`bail.spec-node.mjs` (the test). The browser test is the last part of `tests/e2e/waterfront-skateboard.spec.ts`.
