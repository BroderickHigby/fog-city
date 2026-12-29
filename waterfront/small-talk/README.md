# Small talk

On foot, press E near a person (X on a controller, Talk on a phone). They stop, turn round and say one short, funny line.
The key again sends them on. `?talk=0` turns it off.

| File | What it does |
|---|---|
| `lines.mjs` | The answers, by the kind of person. At most 12 words each. No answer comes back within ten talks. |
| `talk.mjs` | Who is meant, when they stop, how long they speak. Pure. |
| `hold.mjs` | The one `hold` record. Each crowd asks it whether its person must stand and turn. |
| `index.js` | Collects the people near the player, draws the bubble, gives the words of the prompt and the button. |

- Talking is possible only on foot with free hands: not in a race, a mission or a run, on the skateboard, with a gun up, or in a look through a coin viewer (`mayTalk` in `main.js`).
- With a controller X belongs first to an offer on the screen, then to a gun, which it also pulls by Robot night. Then no prompt says "X · Talk".
- People who are robots now, who fall, jump aside, jog, cross a street or go to the cab do not talk. Musicians and jugglers do not either (`plays` in the casts of `park-life/`): the tune and the balls would go on without their hands.
- The camera goes a little to the side for the answer, or the player's own back hides the speaker (`look` in `index.js`).
- The ray gun he carries on foot goes away while somebody stands with him (`friendly`), or it would point at them. A click still raises it and ends the talk.
- With nobody in reach every key does what it did before.
- A new crowd: give its people to `sources` in `main.js` and let them stand while `isHeld(hold, id)`.
- The answers are written, not spoken: there are no recordings of them yet.
- In the running game: `__waterfront.talk.info()` and `__waterfront.talk.press()`.

A line laughs at tech, at parking, at the fog or at the speaker. Never at poor people, at real people or at real companies.
