# Guns and robots

Owner, 2026-12-24: "add in shooting, add some guns, make it more fun ... press 1 to pull a gun, or Y ... if they pull a
gun, then have everyone turn into a zombie robot, and then attack them, kind of like iRobot", with "a morphing animation".

**Play.** Website only, outside a race. `1` pistol, `2` shotgun, `3` arc gun; the same number again puts it away. Y on a
controller pulls the last gun and puts it away, D-pad left and right change it. Mouse or right stick aims. Click or X
shoots; RT on foot, LB in the car. On foot A jumps (Y did). A driver with both hands on the keys shoots at the nearest
robot in front. The change spreads out from the player at 13 m/s. A broken robot puts itself together again, faster as the
count goes up. At no health "They got you" shows the count and the best, and everyone turns back. No cash is won or lost.
`?guns=0` turns it all off. Not offered in the Apple apps (`inApp()`; age rating) or on a touch screen.

**No person is hurt.** A person is never a target: only a finished robot (`morph > .6`) can be hit, a car pushes one who is
still turning aside, and at the end every person walks on. Children, dogs, riders, seated people and park groups
(`park-life/`) do not change.

| File | What |
| --- | --- |
| `uprising.mjs` | the robots: wave, change, chase, blows, breaking, mending, going home. Pure, seeded, stepped at DT |
| `guns.mjs` | the three guns as data, and what a shot meets. Pure |
| `skin.js` | the change, in the crowd's own shaders: plates by plates from the chest out, no second model, no extra draw |
| `pose.js` | arms, head and hands moved over the clip that played, and put back before the next |
| `crowd-robots.js` | the hook `promenade/view.js` calls: a robot is drawn as its person's own body, near or far |
| `effects.js` | parts, sparks, shots, eyes: fixed pools, no lights |
| `aim.js`, `hud.js`, `gun-models.js`, `sound.mjs` | mouse and stick; the line at the top left, sight, health; the models; sounds made in code |
| `index.js` | `createGunplay`: joins them; `main.js` calls it |

**The seam with the crowd.** This module never writes to a person's record. While a person is a robot, `robots.has(id)` is
true: the crowd view leaves them out and draws `robot.body`, a copy with the robot's place. The record walks on unseen, and
the robot walks back to it. So everyone offered in `people()` needs an `id` of their own.

**Traps.** No light may be added (three.js then rebuilds every material). Every program is compiled ahead by `warm()` while
nothing happens. The patches in `skin.js` hang on shader chunk names and one line of the walking crowd's shader:
`robot-uprising.spec-node.mjs` fails when one is gone. A shot is worked out in the step and drawn in the next frame, from
where the hand is then.

Tests: `*.spec-node.mjs` here; `tests/e2e/waterfront-guns.spec.ts`. Hook: `__waterfront.guns` (`info`, `key`, `fire`, `aim`,
`hurt`, `robots`); `__waterfront.film({ robot: id, side: [right, front], dist, y, lookY })` looks at one robot.
