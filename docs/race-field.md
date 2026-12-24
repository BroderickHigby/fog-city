# The big field: 24 cars in a race

Asked for by the owner on 2026-12-23: "make the races have like 20 or 30 cars that are very competitive". Every race
has 24 cars, the player's with them; a phone has 20. A rival's rematch stays one against one, and online races keep
their own grid.

## Where things are

| Part | File |
|---|---|
| The seven rivals, the pack of sixteen, field sizes, grid, chase | `waterfront/race/field.mjs` |
| How a driver acts in a big field: queue at a blocked corner, rejoin | `waterfront/race/rival-driver.mjs` (`PACK_DRIVE`) |
| The drawn cars of the pack | `waterfront/race/pack-view.js` |
| Cars let loose for the physics (rockets, crashes) | `waterfront/race/loose-cars.mjs` |
| The short list of a long order | `waterfront/race/result-rows.mjs` (`orderWindow`) |
| Prizes over a bigger field | `waterfront/race/ladder.mjs` (`prizeFor`) |

## Rules

- **Grid.** Two to four columns, as the street allows. The front row may stand past the start line where the street
  behind it is short. Races are counted in route metres, so the finish, gates and cells do not move. A phone uses the
  same grid with the back places empty.
- **A close race.** A rival behind the player chases: more top speed on the straights and extra NOS, all of it 4 s
  back. It ends 250 m before the line. No rival gets anything while it is ahead.
- **A crash does not end a rival's race.** Out of the player's sight, a car put back on the course gets back part of
  what it lost. It never comes back within 140 m behind the player.
- **Queues.** A driver behind a racer who blocks a full corner waits up to 2.5 s before he goes round. Without this
  every car of the queue backs into the one behind it.
- **Prizes.** First to third pay as before. From fourth the player pays, spread over the bigger field: fourth to
  eighth of 24 cost $250, the last places $1,000.

## Cost

- The pack is drawn as instances: about 73 draws for 16 cars on a grid, where cars drawn one by one take about 250.
  It uses the street fleet's own shapes and pictures. A phone does not load the full models for it. Its draw lists go
  when the race ends.
- The rivals' search for a clear path skips cars that are far away, so a tick of 24 cars costs about twice a tick of
  eight did before.
- `?raceCars=8` (2 to 24) sets the size of the field for a measurement.

## Measure

`runFieldRace` in `field-race.mjs` runs a race without a browser. `entries: fieldOf(n)` sets its field.
