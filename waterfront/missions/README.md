# Missions

Short things to do in the city, one to three minutes each, that a player understands without reading: one glowing ring, one goal line,
one result card. This folder holds everything that is the same for all of them. A mission itself is **one row and one file**.

| Here | What it is |
|---|---|
| `table.mjs` | the missions, one row each |
| `icons.mjs` | their signs (24 × 24 paths) |
| `starts.mjs`, `rings.js` | the glowing ring in the street, the radio call, when each may start |
| `offers.mjs` | which one is offered, which one is "Next", what the player has done so far |
| `run.mjs` | one mission from its start card to its result |
| `hud.js` | the start card, the goal box, the arrow, the big words, the result |
| `chase/` | cars that hunt the player, for any mission |
| `hop-in.mjs` | somebody runs up and gets into the car while the start card is up |
| `index.js` | puts it together; `globalThis.__fogMissions` for the rest of the game |

`?missions=off` leaves the module out, `?missions=<id>` has only that one.

The missions are the chapters of one story (`../story/`: their order, why each is played, the last race and the ending; the voices that tell
it are `../story-voices/`). The next chapter starts from anywhere: key Y, the controller's D-pad down, a tap on its line at the map, or
"Story" in the Menu. `?story=off` leaves the story and its voices out, `?voices=off` only the voices, and `?events=off` the surprises in the street
(`../street-events/`).

## How a player starts one

One press or none, always:

1. **The ring.** Drive into it slowly (under 20 mph), or walk into it. Whoever drives through it faster sees its offer: one press starts it.
   While the car is less than 60 m (200 feet) from its booked rider, it starts nothing.
2. **The city map.** Each mission is a sign on it. A click shows its card with "Start now".
3. **The radio.** Bay FM calls one out after a while of free driving, and a small card offers it: "Play" with key Y, with the
   controller's X or with a tap. It is one line at the edge while the car rolls.
4. **"Next"** on the result of the last one.
5. **The ten-minute loop** starts one right after its race (below).

Nothing has to be finished first, and nothing asks a question: what holds the player ends without a penalty (`letGo` in `main.js`).

**How a player ends one:** key X, or the × with a tap or a click. It ends at once, costs nothing and shows no card. On the controller X
is held down for a moment, and a line says so ("Hold X to stop", `loops/hold.mjs`): there one press of X is a habit, it takes a rider
and reloads a gun. In a mission that is played with the ray gun (`guns: true`) key X fires, so there key E ends it, and the × says so; on
the controller X belongs to the gun while it is out. A race, the fly view
and a jump on the map end it too. Being far from the ring never does.

After a mission, as after a race, a fare or a challenge, nothing of the city offers itself for 60 seconds (`state.rest`, `loops/quiet.mjs`). The
result card's "Next" and the rings in the street are there at once: the player goes to those on their own.

## Add a mission

**A row in `table.mjs`:** id, name, goal (what to do, in two to four words), color, icon, the most it pays, where it starts, and `load`.
The comment at the top of that file explains each field (`guns: true` for one that is played with the ray gun; in all others it stays away); `missions.spec-node.mjs` holds the limits. A `spots` place stands at the curb of
a street, with room to come to a stop, and its heading is the way the car should leave.

**A file with `start(m, at)`:**

```js
export function start(m, at) {      // the start card has just come up: build the scene now
  return {
    step(dt, f) {},                 // the rules, 60 times a second. f = { t, over, car, walking, g }; f.t is below 0 until "GO!"
    draw(dt, f) {},                 // once a frame
    end(why) {},                    // once, always: give back what was borrowed
    info: () => ({}),               // for tests
  };
}
```

`at` = `{ x, z, heading, spot, retry, stage, rolling }`: where the player is as it starts, the stage that was lost (for "Retry"), and
`rolling` when the car is under way and nobody may stop it.

What `m` can do:

| Call | What it does |
|---|---|
| `m.goal(text)` | the one goal line (28 characters). Change it with the stage |
| `m.live(text)` | the small live text under it: "$320", "72 mph" |
| `m.bar(0..1, { hot })` | the bar under the goal; `hot` turns it red |
| `m.signs(['on', 'next', 'out'])` | small cars, one for each hunter |
| `m.target({ x, z, label? })` | the arrow at the top, with the distance |
| `m.flash(text, seconds, color)` | one or two big words |
| `m.say(moment)` | somebody says a line of `lines.mjs`, once it has been recorded (`scripts/audio/story-voices.py` records every line that has no file yet; new words are a new line). Never the only way to learn something. What comes again and again needs many lines and a rest between them (`REST`), and small talk (`SMALL`) never cuts anybody off: the same words twice within a minute are a nuisance. One line for one thing: the last car that is out is the end's (`won`), and a second line in the same moment would cut off the first |
| `m.stage(n)` | "Retry" begins with stage `n` from now on (`at.stage`) |
| `m.finish({ title, stars, cash, line })`, `m.fail({ title, line, cash })` | the end, and what it pays |
| `m.chase({ tell, rules, street })` | the hunters (`chase/index.js`). `street`: other `ground`, `blocked`, `hides`, `people` for a road of the mission's own (`heist/`) |
| `m.env` | the street: `ground`, `traffic`, `places`, `actors`, `sound`, `people`, `rand` (`street-events/env.js`) and the hands below |

| Hand (`m.env`) | What it does |
|---|---|
| `place(pose)` | puts the car somewhere |
| `push(dv, most)` | makes the car faster, with the race's own boost fire |
| `shot({ x, y, z, to })`, `shot(null)` | the camera of a short scene, and back |
| `shot({ near: 1 })` | the camera comes up close behind the car, to show what is on it |
| `shot({ high: 1 })` | the camera goes up and back, to show the cars all round the player's (a chase) |
| `cast.rider({ id, in })`, `cast.people([...])` | somebody in the passenger seat, people in the street |
| `later(fn)` | goes on after the end until it says true: what the mission leaves behind |

A mission that throws ends without pay, and the game goes on.

**Rules that keep it easy to understand**

- One goal line of at most 8 words. No timer unless the time is the point. A warning always comes before it costs something.
- The player never waits for a text, and every loss is followed by "Retry" from the stage that was lost.
- Nobody is hurt: people leap aside, cars break, bombs are full of frosting.
- No made-up time limits for leaving, no penalty, no question on the way out.

## The ten-minute loop (`sticky/`)

`__fogMissions.offer({ x, z })` gives the best next mission, `play(id, { from: 'loop' })` starts it where the car is, at any speed. It then
shows no result card: `on(fn)` tells `{ type: 'finish' | 'fail' | 'cancel', id, from, stars, cash, cents, seconds }`, and the loop's own
card shows it. `play(id, { from: 'loop', retry: true })` begins again where the last try began. `play` is false when it cannot start now.

## Try and test one

- **In seconds, without the game:** the street lab has the real streets, the traffic and the car.
  `node scripts/qa/waterfront/street-lab/look.mjs --mission bomb --driver bold --mph 75 --at 3,20,40` takes pictures of it on a phone's
  screen. `playMission` (`street-lab/mission.mjs`) plays it in Node; computer drivers for it are in `street-lab/drivers.mjs`.
- **In the whole game:** `node scripts/qa/waterfront/missions/play.mjs` starts each one from the map, the ring, the radio and the race,
  plays it to the end and takes pictures. `--touch` does it as a phone, `--trace` writes a line for every half second.
- **The screen:** `tests/e2e/waterfront-missions-screen.spec.ts` holds the cards on seven phone sizes and a computer.
- **The rules:** `missions.spec-node.mjs` here, and one spec beside each mission.
