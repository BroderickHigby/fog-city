# Silly things on every street

Garden gnomes, balloons, hot air balloons, and the Sasquatch in eleven more woods. The player can hit all of them (not the
balloons high in the sky, which come down to look). They are toys, never people: nobody is hurt, and no hit slows the car.

| Kind | What it does | When the car comes | When it is hit |
|---|---|---|---|
| `march` | six gnomes march along the curb | some leap aside, some too late | they fly, bounce, get up, complain and go home |
| `tower` | three, two and one gnome on each other's heads | it shakes | it falls whole ($25) |
| `ring` | seven dance around a toadstool | they dance faster, then run | as above ($15 for three) |
| `crossing` | six cross the street in a row | they stop dead in the middle | as above |
| `bunch` | one gnome with too many balloons | it hops | three balloons pop, the others carry it off ($10) |
| `arch` | balloons over the whole street | it shivers | paper, and the rest flies away ($10) |
| `rope` | a small hot air balloon with a gnome on its rope | the burner roars | the car pulls it along for 2.6 s ($20) |

- `spots.mjs` deals about one place to every 200 m of street, from the page's seed. A place that the player has left is dealt again.
- `index.js` makes a place 280 m ahead and takes it down 340 m away. A place needs room: no wall, water, parked car, or person within 12 m.
- Everything is one `BatchedMesh` with one material (`stage.js`); the shapes are code (`shapes.js`), so there is no download.
- Each gnome the player knocks over counts once: "35 of 33,335 gnomes hit" shows at the top middle for 2.6 s (`tally.js`, issue 723). The total is the city's census for the drive's seed: every gnome of every place on the first deal (`spots.census()`, 500 stretches a frame, `GNOMES_IN` in `troupe.mjs`).
- Knocked over, a gnome or the toadstool lies on its outline (`HULL` and `rest()` in `troupe.mjs`), never through the road; the toadstool rests on the rim of its cap and its foot.
- `?silly=off` turns it off; `?sillySeed=7` gives the same places each time. `__fogLoops.module('silly').show('tower')` puts one near the car.
- Pictures without the city: `node scripts/qa/waterfront/silly-lab/look.mjs OUT 'kind=tower&t=2'`.

To add a kind: a row in `KIND` (`spots.mjs`), its cast and its part in `troupe.mjs`, its room in `needs()`; the unit tests then cover it.
