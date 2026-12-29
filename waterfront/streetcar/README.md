# F line streetcars at the Ferry Building

Two double-ended historic streetcars run in the median of The Embarcadero, in front of the
Ferry Building. They follow the SFMTA F Market & Wharves alignment and stop at its real
stops. The cars accelerate, brake to stop at each platform, open their doors and change
ends at the two stub terminals. The service is deterministic and runs on the game's fixed
ticks. The cab can hit a car, and a car brakes for anything on its rails.

The waterfront game loads the service and its models from this folder. It reads the
shipped `public/tiles/sf/` files: no live arrivals, network calls or keys.

| File | Part |
| --- | --- |
| `layout.mjs` | Every measured number, the car's dimensions, the service constants and the sources |
| `alignment.mjs` | Tracks, crossovers, the two legs, rail heights, stops, poles, bumpers (pure) |
| `service.mjs` | The service: dwell, doors, braking, interlocking, contacts (pure, plain JSON state) |
| `bell.mjs` | When a car rings its bell (pure) |
| `physics.mjs` | The car's ImpactBody, its footprint circles, the rail-bound contact response |
| `model.js` | The car: original procedural geometry, five instanced meshes and two signs |
| `track-view.js` | Trackway, rails, crossovers, bumpers, island (one mesh); overhead line (one mesh) |
| `index.js` | `createStreetcars()`: the API below |
| `streetcar.spec-node.mjs` | The scoped checks |

## Where it runs, and where it does not

The tracks run from route metre 86 to route metre 390. That is from just north of the Don
Chee Way junction, past the Ferry Building, to just south of Washington St. The terminals
are the real F stops in this block: the Ferry Building (SFMTA `s7283`, `s4513`) and
Washington St southbound (`s4534`).

The rest of the northern Embarcadero is left out on purpose. Two things in the game's
geometry stop it, and both belong to other owners:

- **Washington St junction, route metres 393 to 440.** The original cab guide line left the
  carriageway at route metre 397 and swerved 14 m into the median to reach the DataSF
  junction node, then swerves back. The northbound median curb strip follows the same jog
  and crosses the median from route metre 393. Tracks through this junction would cross the
  guide lane and run under a curb. The same jog existed at Broadway (route metre 777).
- **North of Washington St, route metres 440 to 1420.** The game draws a 2.35 m raised curb
  strip on both sides of the median. Between them only 3.8 to 6.2 m of paving is left
  (measured every 20 m). Two tracks with their wheels clear of both curb faces need about
  5.5 m. From Battery St (route metre 1420) the gap closes to 2 m.

The [junction correction](../embarcadero/README.md) now keeps the cab in its own lane at Washington and Broadway. Extending the rails requires a continuous trackway and clearance through the intervening intersections. The layout is data-driven, so an extension is
new numbers in `layout.mjs` plus a second reference edge.

Since 2026-12-24 the tracks, stones, wires and poles are drawn on to Pier 35 (`../embarcadero/track-line.mjs` and
`track-bed.js`): the bed lies by the northbound curb over that curb's strip, and the palms stand on the other side. The
cars still turn back at Washington St, because the median is too narrow for two of them in places.

The south end stops 2.5 m short of the Don Chee Way junction patch. The real F tracks turn
there toward Steuart St and Market St. Those turns cross the southbound carriageway and its
traffic, so they are not drawn either.

## Why double-ended cars

No loop exists in this block. A single-ended PCC cannot reverse without one. Muni owns
double-ended PCC cars (the "Big Ten" class, St. Louis Car Co. 1948), and double-ended cars
turn back at stub terminals over a crossover. Each car does exactly that here:

1. It leaves the Ferry Building northbound on the northbound track.
2. At route metre 325 it crosses over to the southbound track and stops at the Washington St
   platform, an island west of the track.
3. It opens its doors, dwells, closes them and leaves southbound. The other end now leads.
4. At route metre 202 it crosses back and stops at the Ferry Building platform, which is the
   northbound median curb strip. It changes ends again.

The two cars run half a cycle apart, so each terminal sees a car about once a minute. No car
ever jumps: a car's position changes only by its speed times the tick, and it changes ends
only while it stands at a platform.

## Use

```js
import {createStreetcars} from './streetcar/index.js';

const streetcars=createStreetcars(scene,{world,roads,muni:await streetJson('muni.json'),quality:low?'low':'high'});
```

| Member | Use |
| --- | --- |
| `nearby(car)` | Circles for the cab's `advanceCab` obstacles: each car within reach as an ImpactBody (10 circles, rail-bound), plus the overhead poles and bumpers |
| `update(contacts,car,traffic.vehicles,driven,people)` | One fixed tick, after the cab's step. Answers this tick's contacts, then drives the cars. `people` on foot ({x, z}) are braked for like a vehicle |
| `events()` | The bells since the last call (`bell.mjs`: doors shutting, arriving, something on the rails), played by the cable car's bell sound |
| `view(car)` | Places the instanced cars, doors and signs. Call once per frame |
| `contact(x,z)` | The Washington St island's height above the road (0 elsewhere), for tyres |
| `reset()` | Back to the opening state |
| `setWeather(id)` | Interior glow at dusk and in fog |
| `info()` | Cars (leg, destination, phase, doors, speed, position, hold reason), timings, budget |
| `state`, `alignment` | The plain-JSON service state and the geometry |
| `dispose()` | Removes the meshes and frees their GPU memory |

The pure modules work without three.js: `buildAlignment(roads,muni,ground)`,
`initialState(alignment)`, `stepStreetcars(alignment,state,{contacts,bodies,vehicles})`,
`nearbyBodies(alignment,state,cab)` and `vehicleBox(key,carState,dimensions)`.

## Runtime integration

The [game entry point](../main.js) updates service every simulation tick and passes nearby streetcar bodies into the cab's collision solver. The Washington boarding island participates in wheel contact. The train models, rails and overhead wire leave the render pass when the player is more than 900 m beyond the section. The fixed-tick service continues in the distance.

## Behaviour

Every tick a running car takes the lowest of these speeds:

- line speed, 11.2 m/s, and 4.5 m/s while any part of it is on a crossover
- a 1.2 m/s² braking curve to its platform stop
- a braking curve to the crossover entry while the other car holds that terminal
- a braking curve that stops it 2 m short of any vehicle actually ahead on the rails it is
  about to use: the cab, active traffic or the other car, where it is now and where it will
  be within 2.4 s

"Ahead on the rails" is tested with the front 2.5 m of the car's body, swept along its own
path. A cab beside the rails, or touching the side of the car, does not stop it. A car
leaving a terminal pulls up behind anything on its rails, then waits.

The controller accelerates at 1.3 m/s² and may brake at up to 3.0 m/s². A car never moves
its front more than 2 cm into a vehicle that is there now. Against the cab it keeps its
speed into that contact, and the cab's next step exchanges the momentum.

The player's own car keeps the same rules: a speed ends its stop, its doors shut first, and at the next
platform the speed lever goes back to 0 (`tramLever`, `any-car/rules.mjs`), so the doors open and the player can get off.

The opening state: car 1 stands at the Ferry Building with its doors open, car 2 at
Washington St. Both leave after 6.6 s. Car 1 runs northbound ahead and to the left of the
cab's start position and reaches line speed within 16 s.

## Contact physics

`nearby(car)` gives the cab each car as an ImpactBody: key, 20,000 kg, centre, world
velocity along the rails, and its box (15.37 m by 2.74 m). Ten circles of the half width
carry the body for detection. They cover the box to within 0.19 m. The cab's own
`stepCar` meets the box (v25 box contact) and takes its share of the impulse.

`update()` gives the car the equal and opposite impulse from `bodyAfter`, but only its
component along the rails. The rails take the component across them, so the car does not
move sideways or yaw. A cab at 12 m/s into the back of a standing car moves it forward at
about 1 m/s. The cab bounces back at 2 m/s. Momentum along the rails balances to 0.1 %.
A side hit at 8 m/s does not move the car along the rails at all.

The overhead poles and bumpers are fixed circles for the cab, like the street lamps.

## Geometry and sources

- **Route and direction.** SFMTA *Muni Simple Routes*, DataSF `9exe-acju`, in
  `muni.json` `F-in` and `F-out`. In this block both directions share one line. Right-hand
  running puts the northbound track beside the northbound carriageway.
- **Stops.** SFMTA *Muni Stops*, DataSF `i28k-bkz6`, in `muni.json`. Both listed stops
  serve `F-in` and `F-out`. The Ferry Building terminal is 13 m south of `s7283` along the
  street, so the 15.4 m car stands clear of the crossover. Washington St is within 1 m of `s4534`.
- **Median.** The reference line is the DataSF centreline of the northbound carriageway,
  edge `c12553201` (`3psu-pn9h`), the route's first street. Its 3.9 degree bend is rounded
  with a 120 m fillet. Its final 40 degree jog into the Washington St node is not used.
- **Lateral positions.** Approximation. The orthophoto (USDA NAIP, USGS ImageServer
  `USGSNAIPImagery`, 0.6 m, public domain, not shipped) shows the trackway west of the
  northbound lanes, but it cannot resolve rails. The tracks are therefore placed against
  the game's drawn median: northbound centre 11.40 m and southbound 14.80 m left of the
  reference line. Every track centre stays within 7 m of the SFMTA F line.
- **Track centres 3.40 m, standard gauge 1.435 m.** The gauge is Muni's. The track spacing
  is an approximation that leaves 0.66 m between passing cars.
- **Crossovers.** Cosine S-curves 36 m long, minimum radius 77 m. The car body rides on its
  two trucks, so it overhangs on curves like a real car.
- **Rail height.** The drawn ground under the tracks, averaged over 7 m by 3 m, plus 0.209 m
  (the asphalt ribbon is 0.20 m above the ground). The same function places the drawn rails,
  the slab, the island and the car's wheels.
- **Car.** Original geometry in the shape of Muni's double-ended PCC: 50 ft 5 in long, 9 ft
  wide, 10 ft 1 in high, 40,140 lb empty, St. Louis B-3 trucks (Market Street Railway,
  [car 1006](https://www.streetcar.org/streetcars/1006-1006-muni-wings/)). Truck centres
  (7.3 m), wheelbase (1.93 m) and wheel size (0.66 m) are approximations. The livery is a
  restrained fictional cream over green with a thin gold belt. The car carries no real
  logo, number or brand. The signs read "F" and the trip's actual terminal.
- **Overhead.** Bracket-arm poles 18 m left of the reference line, outside every carriageway
  and curb strip, at least 4.5 m from the street trees (`street-trees.json`). Contact wire
  5.6 m above the rail. No catenary existed in the waterfront drive before.
- No OpenStreetMap data and no commercial maps or game assets are used.

## Budget

- Draw calls: 9 in all. Trackway and overhead line 1 each. Cars: body, glass, running gear,
  lights, doors (instanced for every car) and one sign mesh per destination. Shadows add 4
  on high quality.
- Triangles: about 5,300 per car, 9,300 for the trackway, 2,400 for the overhead line.
- No textures except two 512 by 96 sign canvases. No downloads: the geometry is built at
  load from the shipped data (the alignment takes about 7 ms).

Measured on 2026-11-26 (Apple M5 Max, Chromium with the real GPU, uncapped frame rate,
1280 by 760, wet dusk, the cab's chase camera at the Ferry Building; median of two rounds):

| Quality | View | Frame p50 with / without | Draw calls with / without |
| --- | --- | --- | --- |
| high | hold the start view | 4.50 / 4.25 ms | 561 / 548 |
| high | pan the view | 2.70 / 2.60 ms | 330 / 319 |
| high | drive north | 4.05 / 3.60 ms | 563 / 550 |
| low | hold the start view | 1.80 / 1.75 ms | 400 / 391 |
| low | pan the view | 1.65 / 1.65 ms | 305 / 299 |
| low | drive north | 1.95 / 1.95 ms | 393 / 384 |

Run-to-run spread is about 0.3 ms on high quality, so only the drive figure is clearly above
noise. Fixed tick in Node, 20,000 ticks: 12 µs mean when the cars run freely; 63 µs mean
(0.34 ms p99) when a car is held by the cab parked on its rails with 12 traffic vehicles
nearby. The cab's own step against the ten body circles stays under 4 µs at p99.

## Check

```sh
node --test waterfront/streetcar/streetcar.spec-node.mjs
```

The checks cover: alignment with the SFMTA line and stops; rails, wheels and body on the
drawn median, clear of curbs, roads, junction patches, buildings, props and trees; smooth
tangents, grade and rail height; a deterministic service with headways, doors and no
jumps; heavy rail-bound contacts with the real `advanceCab`; braking for a vehicle on the
rails and not for one beside them; and no overlap with the guide lane or any traffic path.
