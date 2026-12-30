# F-line streetcars at Fisherman's Wharf

Two historic PCC streetcars (the Embarcadero cars' model, `../streetcar/model.js`) run the Wharf end of the
F Market & Wharves line: west on Jefferson St, south on Jones St, east on Beach St. They stop at Jefferson & Taylor,
lay over at the Jones & Beach terminal and stop at Beach & Mason. Asked by the owner on 2026-12-29 ("the railway
car should be there"), issue #725.

| File | Part |
| --- | --- |
| `site.mjs` | The streets, lane offset, corner radius, stops, service numbers and sources |
| `route.mjs` | The closed loop path in the right-hand lane with rounded corners (pure) |
| `service.mjs` | The service: speeds, braking to stops, spacing, obstacles on the rails, race holds (pure, JSON state) |
| `index.js` | `createWharfStreetcars()`: rails, the cars and the API main.js uses |
| `wharf-streetcar.spec-node.mjs` | Lane, stops, spacing, obstacles, holds, collision, clearance, budget |

## Behaviour

A car takes the lowest of: 7.2 m/s on the straights, 3.2 m/s in the curves, a braking curve to its next stop, 22 m
centre to centre behind the other car, 3 m short of anything on its rails (a traffic car, the cab, a person) and
short of a race's course. It dwells 14 s at a stop with its kerb-side doors open, 40 s at the terminal.

The cab meets each car as a 20 t body (ten circles along it); the rails hold the car, so it is not pushed. Traffic
gives way to points along each car, as it does to the cable cars.

## Limits

- The real cars come from and return to The Embarcadero east of Powell St, where the game has no track. The loop
  closes over the one block of Powell St between Beach and Jefferson instead.
- No overhead wire or poles yet, and the cars cannot be boarded (the Embarcadero cars can).
- `?perf&wharfAt=330,600` stands the two cars still at those loop metres for captures.
