# Riding Fog City on a smart trainer

Pedal a smart trainer and the game moves: the car goes at your bike's speed times a gear, or you ride a road bike through the city yourself. The Xbox controller (or the keys) does the steering, braking and everything else.

## Connect (Chrome or Edge)

Web pages can only use Bluetooth in **Chrome or Edge** (Mac, Windows, ChromeOS, Android). Safari and Firefox have no Web Bluetooth, and neither does the Mac app's web view.

1. Wake the trainer with a pedal stroke. **Close Zwift, the Wahoo app and any other app that may be connected to it.** Most trainers take only one controlling connection.
2. On a Mac, the first time only: System Settings → Privacy & Security → Bluetooth → turn on **Google Chrome**.
3. Open the game in Chrome. On the start screen click **Connect smart trainer** (while driving: **Menu** → **Trainer** → **Connect trainer (Bluetooth)**), pick your trainer in Chrome's list and click **Pair**.
4. Heart rate, once driving: **Menu** → **Trainer** → **Add heart rate strap** pairs any standard Bluetooth strap (Wahoo TICKR, Garmin HRM-Pro in Bluetooth mode, Polar H10). A watch only shows up if it broadcasts heart rate.
5. Start pedalling. The start screen shows your watts, and an easy spin (30 W) for a second and a half starts the free drive. On the controller, **A** starts too: the race from the start menu, the free drive from Options.

Works with trainers that offer the Bluetooth **Fitness Machine** service (FTMS: Wahoo KICKR, KICKR CORE and KICKR SNAP on current firmware, Zwift Hub, Tacx Neo and Flux, Elite, Saris), or **Cycling Power** (older Wahoo firmware, power meters). Older Wahoo firmware has no FTMS control, so the game uses Wahoo's own control (on the Cycling Power service) for the hills. A plain cadence sensor (Cycling Speed and Cadence) adds cadence.

## What it does

| | |
| --- | --- |
| **Pedal to drive** | Your watts become a road bike's speed on the street's real grade (75 kg rider, 7.6 kg bike, CdA 0.30, Crr 0.004), and the car drives at that speed × the gear: **Real** 1×, **Quick** 2× (the default: 250 W on the flat is about 47 mph), **Rocket** 3×. Stop pedalling and the car coasts down with the bike. The controller's brake (left trigger, S, ↓) always wins; its right trigger still adds gas. |
| **Ride the bike** | **K**, or Menu → Trainer → Ride the bike (on the controller: Start, then the d-pad and A; View stays the race button). The cab is put away and you ride an aero road bike at the bike's own speed. With no trainer, the gas is 300 W and boost (Shift / A) is 700 W. Getting out, or taking another car, puts the bike away. A rider thrown off in a crash sits on the bike again within four seconds, without a key: the legs just go on. |
| **Hills** | The grade under the wheels goes to the trainer as resistance (FTMS indoor bike simulation, or Wahoo's sim grade), at most every 1.2 s. **Hills on the trainer** sets how much of it you feel: off, 25, 50 (default), 75 or 100 %. San Francisco has 30 % blocks; the trainer is asked for at most 20 %. |
| **Ride card** | Watts in your power zone's colour (set your **FTP**), cadence, heart rate, bike speed, miles, time, calories, average watts, grade, and the car's speed. **Units** switches to kilometres. The bike's computer on the bars shows the same numbers. While the result of a race is up, the card keeps only the watts and what to do next. |
| **Totals** | This ride's and every ride's distance and time are kept in this browser (Menu → Trainer). **New ride** zeroes the ride counters. |

## Strava

Every ride on a real trainer is recorded second by second (watts, cadence, heart rate, speed, distance) and goes to
Strava as a **Virtual Ride**, with the bike's real distance (not the car's). Menu → Trainer → **Connect Strava**, once on
each computer: a small window opens Strava's sign-in, and the rides go to that account. A ride ends five minutes after
the pedals stop (or **Finish this ride and send it**); rides shorter than a minute are not kept. Rides wait in the browser
until they are on Strava, so a ride without a network, or before connecting, goes later. **Save file** gives the
ride's TCX for uploading by hand (strava.com/upload/select). What the totals counted before rides were recorded one by
one can go as a single manual entry (distance and time). The simulator and the keys are not recorded.

A ride is called "Fog City Ride" there, or "Fog City Race" when it had a race. **Clips** (`../clips/`): with Strava connected
the game records up to eight clips of 30 s a ride and keeps them in the browser; Strava takes no video from other apps, so
the rider saves or shares them. `?trainer=sim&clips=force` records without a trainer, Strava or a fast machine.

The Strava app's secret lives on the Worker `server/strava` (README there: setting up the app). Files: `ride-file.mjs`
(the recording and the TCX), `strava.mjs` (sign-in, the waiting rides, uploads), `../strava/index.html` (where Strava's
sign-in comes back). Tests: `strava.spec-node.mjs`.

## Try it without a trainer

Menu → Trainer → **Try without a trainer** sends steady watts from a simulated trainer, with a slider. `?trainer=sim` starts with it connected and `&bike=1` starts on the bike.

## Files

- `ftms.mjs`: the Bluetooth messages (FTMS indoor bike data, cycling power, speed and cadence, heart rate, FTMS control point, Wahoo control). Pure, tested.
- `bluetooth.mjs`: the connection: picks the services the trainer has, prefers FTMS power over Cycling Power when both come, reconnects after a drop-out, sends the grade.
- `ride.mjs`: the bike's speed for its watts, the car's chase of that speed, the ride log and power zones. Pure, tested.
- `start.mjs`: the start screen: what counts as pedalling, and where the focus (the controller's A) goes after pairing. Pure, tested.
- `sim-trainer.mjs`: the simulated trainer.
- `index.js`: wires it into the game (`drive` each tick, `frame` each picture). `main.js` calls it.
- `hud.js`, `menu.js`: the ride card and Menu → Trainer. `tests/e2e/waterfront-missions-screen.spec.ts` checks in a browser that a race's result, its button and its words stand clear of the card.
- `bike-model.js`, `bike-rider.js`, `bike-view.js`: the bike (an original aero race bike modelled in code: deep carbon wheels, integrated bar, dropped stays, discs, 2×12), its rider (the runners' crowd figure, pedal stroke baked from the boarding rig) and their place in the street. `bike-preview.html` is a studio view for working on them (`?view=side|three|close|rear&paint=…&rider=1`).
- `bike-sound.js`: tyres, air and the freewheel.
- `trainer.spec-node.mjs`: `node --test waterfront/trainer/trainer.spec-node.mjs`.

## Limits

- The bike uses the car's body for collisions, so it bumps into things as wide as a car.
- Not yet tried on a real trainer. It is tested against the Bluetooth specifications, fake trainers (a Zwift Hub-like one and an older KICKR) and the simulated trainer.
