# Guns and robots

Owner, 2026-12-24: "add in shooting, add some guns, make it more fun ... press 1 to pull a gun, or Y ... if they pull a
gun, then have everyone turn into a zombie robot, and then attack them, kind of like iRobot", with "a morphing animation".

**Play.** Website only, outside a race. `1` pistol, `2` shotgun, `3` ray gun; the same number again puts it away. On a
controller D-pad left and right pull and change it, down puts it away (Y is for the car: `pad-buttons.mjs`). Mouse or right stick aims. Click or X
shoots; RT on foot, LB in the car. On foot an unused gun hangs in his hand: a short click raises it (a longer press turns the
camera); while robots are after him, the press itself does, and fires for as long as it is held. A gun that he put away on foot comes up only by a click or its key. On foot A jumps (Y did). A driver with both hands on the keys shoots at the nearest
robot in front. `R` (X on a controller) changes the drum; an empty gun does it by itself. With no health left he is beaten (below).
`?guns=0` turns it all off. Not offered in the Apple apps (`inApp()`; age rating) or on a touch screen.

**Ray gun.** The heavy gun, `public/models/robot-uprising/raygun.glb` (1.3 MB, 11,160 triangles, fetched when a gun is first in hand or once
the drive runs quietly; until it is there, and if it fails, the owner's own `ray-model.js` is drawn). Its wear is baked;
`heavy-model.js` adds what a picture cannot hold: the sky on the steel at its real strength, the blue fire and the light it
throws on the gun, and the drum that comes out. No light is added to the scene. In first person his own body is drawn without
its head, so that his arms hold the gun. Hold click or X: six rounds a second, each a separate blue dash that is gone before
the next one, never a beam. The third hit breaks a fresh robot, one heavy round does it alone. The trigger stays down from one robot to the next. A round
hurts the robot it was shot at and no other, whoever crosses its way. `Z`, the wheel or D-pad up changes the shot (D-pad up
puts the car back when the screen asks for that: `padUp`): fast
rounds, one heavy charged round, a spread. Shots drain the drum; it does not charge by itself, and packs that float about the city
(`packs.mjs`) fill it. Parts come off a robot as it is hit; the last hit throws the rest.

**Limited ammo.** (Owner, 2026-12-29: "I should have a limited amount of ammo as well"; issue 821.) Every gun has a magazine and
spare ones (`AMMO` in `guns.mjs`): pistol 12 / 36, shotgun 6 / 18, ray gun 18 / 72. An empty magazine changes by itself from the
spare; with nothing left the trigger clicks dry. Nothing charges by itself: a blue pack fills every gun, and with the gun in hand low
one is put near. Being beaten gives full guns back. The count stands beside the sight and goes with it (`ammoLine`): the magazine
large, the spare small, amber when low or changing, a red EMPTY when nothing is left.

**Robot night.** After 30 minutes of play, a minute more or less, it comes by itself (`nightfall.mjs`; the count goes on from
visit to visit): a slow tune, the sky borrows the weather `night` in 2.5 s, robots after 6 s, for three minutes, whether a gun
is out or not. Then the light and everyone come back, and "You made it" says how many he beat and what they paid. It waits
for a race, a mission, a rider in the car or a tram to end and for 20 s after that; a race or a mission that begins ends it.
"Start Robot night" in the side list of the city map begins it at once (`map-layer.js`).

**Money.** Each robot he beats pays $50, by gun or by car, once a person a wave (`pay.mjs`). It goes to the wallet at once under
a line id of its own (`happening:robots-...`), and what is owed is kept, so that a closed page neither loses nor doubles it.

**The radio calls it.** The first time, up to four lines, each only while it is still to do: they come, get out, the ray gun,
shoot (`calls.mjs`), with the key on the caption. From the second time only the first line, and only by night. The voice is
recorded (`voice/`, `call-voice.js`): in the car over its radio, on foot plain. A line that is not loaded is silent and its
caption stands. No tone of a real emergency alert is used, and none may be added.

**The change.** The first wave begins with up to five people near him and in the picture, one after another: they stop, bend,
shake, are pulled straight, and the plates run over them (2.7 s each, phase `change` in `waves.mjs`). The rest change
farther off. Nobody strikes before the last of the five is done.

**The sprint.** 8.3 to 10 m/s (19 to 22 mph) until they are close, never two of them in step, some distance apart; at most
four stand still to shoot at one time, the first about a second after the attack begins. They shoot also while they wait for their turn to run. When nobody has shot for a
second, because all of them are beside him and strike, the farthest off of them fires a single bolt that burns less (`lull`, `quick`): a shot comes at
least every two seconds (issue 462), and he is beaten no sooner. These bolts do not stop him from getting well: a beginner in a slow car wins the first waves as before. If all of them still run to him, the farthest off stops and shoots, but the last one of
all runs on: with only one left up to 2.8 s go by. At a car that moves, up to 50 mph, and for 3 s after it has stopped (`chase`), one of those within 34 m stops and
shoots when nobody has shot for .6 s (`lullCar`), also with bolts that burn less (`weak`): the farthest off, and none that stands in the car's way as long as there is another.

**The explosion.** `explosions.js` draws one of three sheets of pictures (48 moments each: heat, sky light, cover), larger
about once in eight, never the same kind twice in a row. `effects.js` adds the flash, ring, dust, burning metal, sparks
and the burnt patch, `main.js` the slow moment and the kick of the camera. Of the metal that burns every third piece drops
close by, and each burns for two to three seconds more where it lies, with a flame that stands on it. On a hill it lies on the street, and the burnt patch
leans with the street (`lean.mjs`). One spot light, registered with the light balance
(`uprising:boom-light`), falls on everything near: it hangs in the middle of the fire and goes up with it, so the houses beside
it glow too, up to the second floor (`FIRE`). The sheets come from our own simulation: `make-explosions.py KIND
OUT_DIR` (it writes a PNG and the raw numbers), stored as WebP at quality 90. They load once the drive runs quietly, never
with the first load. Until all three are on the graphics chip (`first-fire.spec-node.mjs`) an explosion has the older fire, to its end.

**Where it comes from.** Each robot is heard from its own side, also from behind, and a hit turns the edge of the screen on
that side red (`from-side.mjs`, `#gun-side`).

**Every attack is announced.** Before the robots strike they stop, all turn to him, tilt their heads together, their eyes
glare, and the edges of the picture beat red (`state.stare`, 0 to 1 in 3.4 s, `#gun-alarm`). Then they sprint.

**When the robots win.** No health left, and he goes down like a rag doll (`fall.js`), unhurt: time runs slow, the picture turns
gray under one big word of our own, and three seconds later he stands beside his car, whole, every gun charged, nobody a robot
(`defeat.mjs` holds the times and the places it tries beside the car; `main.js` `comeBack` takes the first that is free).
Beaten at the wheel he stays at the wheel. Nothing begins for the next 6 s. It costs no cash.

**Whoever he shoots at was a robot.** A shot that meets somebody on the street (`strollers` in `main.js`: walkers, people at the
stops, visitors, the run club, whoever stands in a park) harms no person: `show()` in `uprising.mjs` tears the skin off in an
eighth of a second, there is metal under it, and that robot blows up at .2 s. Later they are that person again. It works in a wave and between
waves. Never a child, an animal, or anyone seated or with a walking aid (`canShow`). The sight never helps to find a person.

**Aim help.** On a controller a half press of RT raises the gun: the picture comes nearer, the stick turns less, the aim finds the
nearest robot and goes along with it a little (`aim.js`); a stick pushed hard has its will. "Aim help" in the menu's
settings turns it off. `aim.spec-node.mjs` plays an average hand: it must hit at least twice as often as without.

**How he holds it.** `HOLD` in `pose.js`: the stock against the jacket at his right shoulder, anchored to the chest bone and
not to the shoulder joint, which swings as he runs. `ray-hands.mjs` holds the hands fitted to this gun, written by
`fit-hands.mjs`; run it again when the model changes. `tests/render/ray-gun-hold.test.ts` measures 54 cases: no part of the
gun goes through him, and the stock touches the right shoulder, standing, jogging and sprinting.

**Audio.** The nine cues are edits of the OpenAI Sound effects from the Fog City Tracers film. The five shot
variations combine the heavy report and the electric crack. Other cues cover each metal hit, ignition, the
explosion with fire and bouncing metal, and the recharge. `tracers.json` holds start frames and frame counts at
48 kHz for `tracers.mp3`. The sprite loads once per audio context and plays through the game's sound bus.

**No person is hurt.** What a shot hits is metal: a robot, or one who shows to be a robot before it breaks (above); a car pushes one who is
still turning aside, and at the end every person walks on. Children, dogs, riders, seated people and park groups
(`park-life/`) do not change.

| File | What |
| --- | --- |
| `uprising.mjs` | the robots: wave, change, chase, blows, breaking, mending, going home. Pure, seeded, stepped at DT |
| `fair-time.spec-node.mjs` | holds the time a player has to shoot: `TUNE.start/backing/fair/turnOf/strikes` in `uprising.mjs`, `front` in `waves.mjs` |
| `defeat.mjs`, `fall.js` | how he is beaten and comes back: the times and places (pure), and the rag doll |
| `guns.mjs` | the three guns as data, and what a shot meets. Pure |
| `skin.js` | the change, in the crowd's own shaders: plates by plates from the chest out, no second model, no extra draw; at night the steel does not burn out to white in the car's headlights |
| `pose.js` | arms, head and hands moved over the clip that played, and put back before the next |
| `crowd-robots.js` | the hook `promenade/view.js` calls: a robot is drawn as its person's own body, near or far |
| `effects.js`, `lean.mjs` | parts, sparks, shots, eyes: fixed pools; how the street leans under them |
| `aim.js`, `hud.js`, `gun-models.js`, `sound.mjs` | controls, sight, health, gun models and sound |
| `from-side.mjs` | the ear and the edge of the screen for a thing at a place. Pure |
| `packs.mjs`, `fall.js` | battery packs; the player's fall |
| `ray-hands.mjs`, `fit-hands.mjs` | the hands on the ray gun, and what writes them |
| `heavy-model.js`, `heavy-hands.mjs` | the heavy ray gun: steel, blue fire, drum; and the hands on it (written by `fit-hands.mjs`) |
| `ray-model.js`, `ray-effects.js`, `tracer-sound.mjs` | shoulder gun, tracer ribbons, fire, smoke and film recordings |
| `explosions.js`, `boom-*.webp`, `make-explosions.py` | the fireballs, their pictures, and what makes them |
| `blast.js`, `sky-light.mjs` | smoke, dust, sparks, flames, burnt patches: fixed pools; how much of the sky's light the smoke takes: by day all, at night a third (and the patches of light on the street are then three times as strong) |
| `waves.mjs` | change, stare, attack, rest |
| `nightfall.mjs`, `map-layer.js`, `pay.mjs` | when Robot night comes; its button on the map; the money for each robot. The first and last are pure |
| `calls.mjs`, `call-voice.js`, `voice/` | which line comes when (pure); its recording; the twelve recordings |
| `index.js` | `createGunplay`: joins them; `main.js` calls it |

**The seam with the crowd.** This module never writes to a person's record. While a person is a robot, `robots.has(id)` is
true: the crowd view leaves them out and draws `robot.body`, a copy with the robot's place. The record walks on unseen, and
the robot walks back to it. So everyone offered in `people()` needs an `id` of their own.

**Traps.** No light may be added except through `registerSpot` (three.js otherwise rebuilds every material). Every program is compiled ahead by `warm()` while
nothing happens. The patches in `skin.js` hang on shader chunk names and one line of the walking crowd's shader:
`robot-uprising.spec-node.mjs` fails when one is gone. A ray round keeps its muzzle place and
the first robot on its path from the launch on; the impact meets that robot, even if the player has moved the sight.

Tests: `*.spec-node.mjs` here; `tests/e2e/waterfront-guns.spec.ts`, `tests/e2e/flame-shots.spec.ts` (the look of the shots
and the fire, measured), `tests/render/ray-gun-hold.test.ts`. Hook: `__waterfront.guns` (`info`, `key`, `fire`, `aim`,
`hurt`, `robots`); `__waterfront.film({ robot: id, side: [right, front], dist, y, lookY })` looks at one robot.
