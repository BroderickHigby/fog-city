# Guns and robots

Owner, 2026-12-24: "add in shooting, add some guns, make it more fun ... press 1 to pull a gun, or Y ... if they pull a
gun, then have everyone turn into a zombie robot, and then attack them, kind of like iRobot", with "a morphing animation".

**Play.** Website only, outside a race. `1` pistol, `2` shotgun, `3` ray gun; the same number again puts it away. On a
controller D-pad left or right pulls the last gun and changes it, D-pad down puts it away (since 2026-12-25 Y gets the
player out of the car, `pad-buttons.mjs`). Mouse or right stick aims. Click or X shoots; RT on foot, LB in the car. A driver with both hands on the keys shoots at the nearest
robot in front. The change spreads out from the player at 13 m/s. A broken robot puts itself together again, faster as the
count goes up. At no health "They got you" shows the count and the best, and everyone turns back. No cash is won or lost.
`?guns=0` turns it all off. Not offered in the Apple apps (`inApp()`; age rating) or on a touch screen.

**Ray gun.** Hold click or X to fire six rounds per second. Each blue dash travels for five simulation ticks,
then the gap lasts another five. A fresh robot breaks on the sixth hit. A burst stays on its first robot and
pauses if the line is blocked. Release or swing the sight to pick another target. The blast and fire are visual
effects only. The robot that took the fatal hit supplies the location and the body parts.

**Audio.** The nine cues are edits of the OpenAI Sound effects from the Fog City Tracers film. The five shot
variations combine the heavy report and the electric crack. Other cues cover each metal hit, ignition, the
explosion with fire and bouncing metal, and the recharge. `tracers.json` holds start frames and frame counts at
48 kHz for `tracers.mp3`. The sprite loads once per audio context and plays through the game's sound bus.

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
| `aim.js`, `hud.js`, `gun-models.js`, `sound.mjs` | controls, sight, health, gun models and sound |
| `ray-model.js`, `ray-effects.js`, `tracer-sound.mjs` | shoulder gun, tracer ribbons, fire, smoke and film recordings |
| `index.js` | `createGunplay`: joins them; `main.js` calls it |

**The seam with the crowd.** This module never writes to a person's record. While a person is a robot, `robots.has(id)` is
true: the crowd view leaves them out and draws `robot.body`, a copy with the robot's place. The record walks on unseen, and
the robot walks back to it. So everyone offered in `people()` needs an `id` of their own.

**Traps.** No light may be added (three.js then rebuilds every material). Every program is compiled ahead by `warm()` while
nothing happens. The patches in `skin.js` hang on shader chunk names and one line of the walking crowd's shader:
`robot-uprising.spec-node.mjs` fails when one is gone. A ray round stores the muzzle position and the first robot on its path at launch.
The impact checks that exact robot again, even if the player has moved the sight.

Tests: `*.spec-node.mjs` here; `tests/e2e/waterfront-guns.spec.ts`. Hook: `__waterfront.guns` (`info`, `key`, `fire`, `aim`,
`hurt`, `robots`); `__waterfront.film({ robot: id, side: [right, front], dist, y, lookY })` looks at one robot.
