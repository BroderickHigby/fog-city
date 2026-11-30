# Powell–Hyde cable car line

Six single-ended cable cars run the Powell–Hyde line on its real streets. Two hand-turned
turntables turn them at the ends. The player can board any car with F, ride the running
board, take the grip and ring the bell.

## Route

Source: Wikipedia, "San Francisco cable car system", Powell–Hyde line (checked 2026-11-28).

- Outbound: the Powell & Market turntable, north on Powell St, west on Jackson St, north on
  Hyde St past the top of the crooked block of Lombard St, down to the Hyde & Beach turntable.
- Inbound: south on Hyde St, east on Washington St, south on Powell St to Market.
- Jackson and Washington are one-way for the line, so each has one track. Powell and Hyde
  have two tracks, 3.5 m apart. Corners have a 10 m radius.
- Built length: 3.39 km outbound and 3.39 km inbound. The real line is 3.4 km.
- Shortened: the road graph ends Powell St at the Eddy St node, 29 m short of Market St's
  centre line. The Powell turntable stands 10 m south of that node, at the foot of Powell.
  The real table may sit a few metres further south, nearer Market St. The Hyde end uses the traced Victorian Park
  terminal tracks of `../hyde-pier/turnaround-site.mjs`.

## Files

| File | Part |
| --- | --- |
| `route.mjs` | The line from `roads.json`: street chains, track offsets, corner fillets, stops, signals, crossings, tables (pure) |
| `service.mjs` | The service: cable speed, corner stops, signals, spacing, terminal interlock, turntable phases, the player's grip (pure, plain JSON) |
| `model.js` | The car (near about 3,000 triangles, far 368), the route boards, the rider figures |
| `index.js` | `createCablecars()`: track, tables, instanced cars and people, the API below |
| `audio.js`, `audio-rules.mjs` | The bell, the cable hum and the wheel clatter; earshot rules |
| `cable-car.spec-node.mjs` | Route, spacing, signals, turntable, obstacles, prompts, earshot |

## Behaviour

A car runs at the cable speed, 4.25 m/s (9.5 mph). It takes the lowest of these speeds:
the cable; a braking curve to its next corner stop (3.5 s, or 9 s at a named stop); to the
turntable; to the car ahead (14.5 m centre to centre); to the terminal zone while another car
holds it (46 m either side of a table); to a red or yellow signal (the game's signal phases,
`src/sim/traffic-signals.ts`); and to anything on the rails ahead, a vehicle or a person,
2.5 m short. At a table the car settles (3 s), the crew push it through a half turn (22 s),
and riders board (18 s). Then it rolls off on the other track and rings twice.

The player at the grip (W) skips the corner stops. The car ahead, the terminal zone, the
signals and anything on the rails still stop the car.

## Use in main.js

| Member | Use |
| --- | --- |
| `nearby(point)` | Fixed circles for the cab's collision step |
| `yieldPoints()` | Points along each car that traffic yields to |
| `update({dt, vehicles, people, aspect, driven})` | One fixed tick |
| `view(camera, dt, rider)` | Places cars, riders, crews, waiting lines and table decks |
| `boardable(at, reach, maxSpeed)`, `pose(id)`, `worldSpot(id, local)` | Boarding and the rider's eye |
| `ring(id)`, `events()`, `trackDistance(x, z)` | The bell and the sounds |
| `info()`, `reset()`, `setWeather(id)` | Tests, restart, lit windows at dusk |

`?perf&cableAt=hyde:0.45,3700,...` places the cars for still captures (a cycle distance, or a
table and its turn progress).
