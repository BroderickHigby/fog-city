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
- **Corners.** A bend just after a crest or a landing counts with 62 % of the grip (`AUTOPILOT.lipGrip`), and a driver over
  45 m/s reads the road further ahead. A driver who runs wide lifts (`WIDE`). Out of the player's sight, a car that has
  stood for a second and the others pass through each other, so a jam drains (`JAM_PASS`). `clear` in `courses.mjs` keeps
  standing cars off a stretch of a course: the row at the top of Lombard Street is away for the race. At that turn 61 cars
  were put back in six races at first, 2 now.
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

Mean place of the test driver among 24 cars, 8 to 12 seeds a course, 2026-12-24 with the quick cars. One wreck costs him
ten places, so a single race says little:

| Level | Course | Mean | Median |
|---|---|---|---|
| 1 | `alamo` | 3.1 | 1 |
| 2 | `ocean` | 3.0 | 1 |
| 3 | `coit` | 4.4 | 2 |
| 4 | `wharf` | 2.4 | 2 |
| 5 | `hills` | 2.3 | 1 |
| 6 | `castro` | 8.4 | 5.5 |
| 7 | `south-beach` | 3.8 | 1.5 |
| 8 | `lombard` | 8.3 | 7 |
| 9 | `ggp` | 4.6 | 4.5 |
| 10 | `golden-gate` | 10.5 | 9 |

## The opening race's field

A person's first race keeps the big field, but the field is spread (`rivalDrive`, `FIRST_FIELD` in `field.mjs`). The fastest rivals
drive level with the player, the slowest stay up to 12 s behind, and a rival ahead of a slow player waits for him without boost
(`DAX_DRIVE.eased`). A waiting rival never blocks the road: near the player he takes the edge lane away from the player's line (`WAY` in
`rival-driver.mjs`), and nobody settles just in front of the player, but 1.8 s ahead of him or 1 s behind (`FIRST_FIELD.clear`).
The spread closes when the player's mean speed goes from 34 to 41 m/s, so a fast driver has the usual fight.
Measured without boost or drift (`sticky/novice-race.mjs`), 20 cars (24 in the last three rows), four or five races each, 2026-12-24, with the
quick cars of the same day (`QUICK_RACE` in `tune.mjs`: 0 to 60 mph in 1.9 s, every car in this race drives like the taxi):

| Driver | Time | Place | Behind third place | Behind a rival in his lane |
|---|---|---|---|---|
| Very slow (18.6 m/s top) | 4:26 | 6 to 7 | 21 to 23 s | 8 to 16 s |
| Slow (22 m/s top) | 3:48 | 4 to 5 | under 2 s | 16 to 21 s (was about 130) |
| Average (28 m/s top) | 3:04 | 3 to 4 | 1 s or less | 17 to 20 s |
| Careful (36 m/s top) | 2:34 | 2 to 4 | 1 s or less | 14 to 22 s |
| Quick (44 m/s top) | 2:15 | 3 to 4 | under 1 s | 46 to 66 s |
| Race test driver, with NOS and drift | 1:51 | 2 on average | | |

## The spread in the other races

An average driver (robot, 69 mph at most) ended 15th to 17th of 24 in most races, behind nearly every car still racing, and had driven 49 to 68 % of the
course when the winner was in. The first five rivals keep their pace. The others part around the player while he is far behind the
leader (`SPREAD`, `spreadOn`, `tierPace` in `race/field.mjs`). A driver close to the leader still has the whole field against him.
The average driver of `sticky/novice-race.mjs` ends 14th to 17th of 24 without rockets (21st to 24th before) on Castro and Coit Tower.
A race stays open 105 s after the winner (`FIELD_RULES.dnf`).

## Corners, narrow streets and the finish

- `narrowsAhead` (`race/rival-driver.mjs`): a rival at the side of a wide street moves in before the walls do, and brakes when it is late.
- `filesIn`: a big field takes a sharp corner two by two. A third car abreast lets two go first, and never drives under 8 m/s for it.
- `parkingPlace` (`race/field.mjs`): a rival that is in rolls on and parks past the line, two by two. It stops behind the player's car.
- Rockets (`playerBlast` in `race/rockets/arsenal.mjs`): the player's own rocket, a rocket within `ROCKET.spare` seconds of the last
  one that threw him, and a rocket that lands after the finish only push his car.
- Dax's lines fit the scene: `lineFits` (`race/voice.mjs`) and `lineAtTheEnd` (`race/state.mjs`, no "thousand" in a ladder race).
- Cars that stand, in car-seconds a race, average driver without rockets, before and after: Coit Tower 40 and 12, Lombard Street 56 and 13,
  South Beach 23 and 11, Castro 26 and 11, Wharf 27 and 11, Alamo Square 18 and 7. Russian Hill did not get better (19 and 22).
- Paces: Wharf 1.005, South Beach 1.045, Russian Hill 1.09, Ferry Building to the Marina 1.016 (since the rivals brake for each other in time). An average driver ends the same with them.
- `freePlace` (`race/rival-driver.mjs`): a car put back takes the nearest place free of other cars. `untangle` (`race/field.mjs`): two
  rivals one inside the other slide apart at 1.5 m/s each. Seconds of that a race on Coit Tower's course, before and after: 3.6 and 0.4.

## The sharper, faster taxi (2026-12-24)

The owner's play: "fun goes before realism". He asked for quicker turns, stronger brakes, a drift where only the rear steps
out, a higher top speed and eight usable boost bottles.

- `race/driving-wishes.spec-node.mjs` holds his asks as pass or fail tests. Change a number in `race/tune.mjs` only with it green.
- The player's own tunes (`race/tune.mjs`): `QUICK_ROAD` on the street, the sharp race tune in a race. Rivals keep `RACE_TUNES`,
  so the player turns faster than they do. Turning is the same on the street and in a race, and damage does not change it.
- Top speed on the street 150 mph on gas, 175 mph or more with boost. A drift needs more than 25 mph.
- `DAX_DRIVE.top` is 58.6 m/s, and `form` (rival-driver.mjs) gives him a day 2.5 % faster or slower, from the race's seed.
  Without it a small change swings the count from 12 to 38 wins of 40. Now he wins 30 or 31 of 40, on two sets of seeds.
- `OPENING_PACE` 1.03. In the other races a perfect driver who never uses boost gets no place on the podium.
- A rival of a big field starts no burst with a slower car less than 35 m ahead in his lane, and none before his nose is within .35 rad of the street (`BURST_ROOM`): with bursts of 1.4 s they shot across the street out of a corner.
- Leaving a race is free at any time: no stake is lost, also not after a reload of the page.
