# Guns and robots

Owner, 2026-12-24: "add in shooting, add some guns, make it more fun ... press 1 to pull a gun, or Y ... if they pull a
gun, then have everyone turn into a zombie robot, and then attack them, kind of like iRobot", with "a morphing animation".

**Play.** Website only, outside a race. `1` pistol, `2` shotgun, `3` ray gun; the same number again puts it away. On a
controller D-pad left or right pulls the last gun and changes it, D-pad down puts it away (since 2026-12-25 Y gets the
player out of the car, `pad-buttons.mjs`). Mouse or right stick aims. Click or X shoots; RT on foot, LB in the car. A driver with both hands on the keys shoots at the nearest
robot in front. The change spreads out from the player at 13 m/s. A broken robot puts itself together again, faster as the
count goes up. At no health "They got you" shows the count and the best, and everyone turns back. No cash is won or lost.
`?guns=0` turns it all off. Not offered in the Apple apps (`inApp()`; age rating) or on a touch screen.

**Ray gun.** The owner's own model. Hold click or X: six rounds a second, each a separate blue dash that is gone before
the next one, never a beam. The sixth hit breaks a fresh robot. The trigger stays down from one robot to the next. A round
hurts the robot it was shot at and no other, whoever crosses its way. `Z`, the wheel or D-pad up changes the shot (D-pad up
puts the car back only when the screen asks for that, or with no ray gun out: `pad-buttons.mjs` `padUp`): fast
rounds, one heavy charged round, a spread. Shots drain the drum; it charges by itself, and packs that float about the city
(`packs.mjs`) fill it. Parts come off a robot as it is hit; the last hit throws the rest.

**Every attack is announced.** Before the robots strike they stop, all turn to him, tilt their heads together, their eyes
glare, and the edges of the picture beat red (`state.stare`, 0 to 1 in 3.4 s, `#gun-alarm`). Then they sprint.

**Too many robots bring him down.** Four within about 6 ft for 1.2 s, or no health left, and he falls with weight, lies,
and stands up again in about three seconds (`fall.js`; the body model is that of the skateboard falls). The third fall in
one wave ends the fight. In the car there is no fall: at no health it ends.

**How he holds it.** `HOLD` in `pose.js`: the stock against the jacket at his right shoulder, anchored to the chest bone and
not to the shoulder joint, which swings as he runs. `ray-hands.mjs` holds the hands fitted to this gun, written by
`fit-hands.mjs`; run it again when the model changes. `tests/render/ray-gun-hold.test.ts` measures 54 cases: no part of the
gun goes through him, and the stock touches the right shoulder, standing, jogging and sprinting.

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
| `packs.mjs`, `fall.js` | battery packs; the player's fall |
| `ray-hands.mjs`, `fit-hands.mjs` | the hands on the ray gun, and what writes them |
| `ray-model.js`, `ray-effects.js`, `tracer-sound.mjs` | shoulder gun, tracer ribbons, fire, smoke and film recordings |
| `index.js` | `createGunplay`: joins them; `main.js` calls it |

**The seam with the crowd.** This module never writes to a person's record. While a person is a robot, `robots.has(id)` is
true: the crowd view leaves them out and draws `robot.body`, a copy with the robot's place. The record walks on unseen, and
the robot walks back to it. So everyone offered in `people()` needs an `id` of their own.

**Traps.** No light may be added (three.js then rebuilds every material). Every program is compiled ahead by `warm()` while
nothing happens. The patches in `skin.js` hang on shader chunk names and one line of the walking crowd's shader:
`robot-uprising.spec-node.mjs` fails when one is gone. A ray round keeps its muzzle place and
the first robot on its path from the launch on; the impact meets that robot, even if the player has moved the sight.

Tests: `*.spec-node.mjs` here; `tests/e2e/waterfront-guns.spec.ts`, `tests/e2e/flame-shots.spec.ts` (the look of the shots
and the fire, measured), `tests/render/ray-gun-hold.test.ts`. Hook: `__waterfront.guns` (`info`, `key`, `fire`, `aim`,
`hurt`, `robots`); `__waterfront.film({ robot: id, side: [right, front], dist, y, lookY })` looks at one robot.
