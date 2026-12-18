# Arcade and sim-arcade car handling: reference numbers

Reference numbers for tuning Fog City's race and driving physics, taken from open-source racing games,
two open physics engines and published tests of real cars. Read on 2026-12-01. This document changes no code.

How to read it:

- Every number was read from a file or a published page in this session. Nothing is from memory and nothing was
  measured from gameplay video. A cell that says "not in source" means the source does not state it.
- † marks a number derived here from numbers read in the source; the arithmetic is in the appendix.
- SI units throughout; g = 9.80665 m/s². "Kart", "car" and "tyre" figures are for dry tarmac unless a cell says otherwise.
- The file and line of each number, the licence and the commit are in [the appendix](#appendix-a-sources-and-where-each-number-is). The codes in
  the first column (A1, P2 and so on) point there.
- Fog City's own numbers are from this repository at commit `ad65272` (`main`). The owner's local copy is newer;
  where a number was measured there, the cell says "measured on the newer local copy".

## 1. The table

| Source | Peak lateral grip | Peak braking | 0 to 100 km/h; top speed | Steering rate; response | Grip against speed; against load | Drift or skid: factor, angle, speed loss | Boost: gain, duration, how earned | Mass; centre of mass height; roll or weight transfer | Flip or rescue: threshold, delay, where put back |
|---|---|---|---|---|---|---|---|---|---|
| **SuperTuxKart**, medium kart (A1) | No tyre limit. Full-lock path: 11.6 m/s² (1.18 g) at 10 m/s, 36.2 m/s² (3.69 g) at 25 m/s † | 22.7 m/s² (2.32 g) at 10 m/s; 19.9 m/s² (2.03 g) at 25 m/s † | 0 to 100: not in source. Top 25 m/s (90 km/h). Launch 15.2 m/s² (1.55 g) † | Centre to full lock 0.23 s †; back to centre 0.1 s | Speed: the cornering allowed rises from 1.18 g to 3.69 g between 10 and 25 m/s †. Load: not in source | Skid from 10 m/s. Steering held at 0.2 to 0.8 of lock. Body 14° to 57° off the path †. Speed loss: none. Reward: +4.5 m/s for 3 s after 1 s of skid, +6.5 m/s for 4 s after 3 s | Nitro: top speed +5 m/s, force ×1.2 + 300. Lasts while held (1 unit per s, tank 20) plus 1 s, fades over 2.4 s. Earned from cans (1 or 3 units) | 262.5 kg. Height: not in source. Side force acts at 30 % of its real height; roll impulses ×0.25 | Automatic: roll over 60° and speed under 3 m/s, no delay. Lifted 2 m over 1.2 s. Put on the centre of the last track quad, facing along the track |
| **Speed Dreams**, Cavallo 360 supercar (A2) | 15.5 m/s² (1.58 g) † at static load, no downforce | Same tyre limit, 1.58 g †. The brakes could give 1.91 g † | Not in source (313 kW †, 1360 kg) | 45° lock at 120°/s: centre to lock 0.375 s † | Speed: downforce only, +12 % of weight at 108 km/h, +32 % at 180 km/h †; ×4 at "arcade" skill. Load: grip factor 1.6 at no load, 1.0 at the operating load, 0.8 at high load | No drift state. Fully sideways keeps 0.80 of peak force at pro skill, 1.12 at arcade skill †. Stability control acts from 7.5° | Not in source | 1360 kg. "GC height" 0.25 m (about 0.35 m above the road †). 44 % front. 13.4 % of weight moves per g of braking † | Cannot flip: roll and pitch stop at ±1.0 rad (57°). No rescue |
| **TORCS**: p406 sedan body in a race class / Corvette ("Historic") / car1-trb1 GT (A3) | 1.62 / 1.50 / 1.85 g † (15.9 / 14.8 / 18.2 m/s²) | Tyre limit as lateral. Brake system: 1.82 / 1.36 / 3.28 g †, so the Corvette stops at 1.36 g | Not in source | Lock 38° / 21° / 21° at 360°/s: 0.06 to 0.11 s †. Keyboard default: 0.5 s to lock † | Speed: downforce only, +1 % / 0 % / +65 % of weight at 180 km/h †. Load: doubling a tyre's load costs 16 % of its grip † | No drift state. Sliding keeps 0.90 to 0.93 of peak (pro). A novice gets up to 1.44 × peak while sliding † | Not in source | 1500 / 1430 / 1150 kg. "GC height" 0.33 / 0.20 / 0.25 m. Roll moment taken at the roll-centre height (0.30 / 0.20 / 0.07 to 0.09 m) | Cannot flip: roll and pitch stop at ±1.04 rad (60°). No rescue |
| **VDrift**, XS roadster on touring tyres (A4) | 1.16 g at 3.5 kN per tyre † (sports tyre 1.38, racing 1.53) | 1.34 g † (sports 1.57, racing 1.80) | Not in source | 30° lock. Keys: centre to lock 0.2 s †. A default-on assist limits steering to the tyres' best slip angle, fully from 10 m/s | Speed: downforce 1.8 % of weight at 100 km/h, 5.7 % at 180 km/h †. Load: −0.055 grip per kN lateral, −0.075 longitudinal † | Counted as a drift from 0.2 rad (11.5°) above 10 m/s; ends under 0.1 rad; over 90° is a spin. No grip or speed rule | Not in source | 1336 kg or more † (wheels extra). Height: not a number in source. Wheelbase 2.40 m | Manual key. Works from 45° of tilt. Rights the car where it is, at rest. No timer |
| **Stunt Rally 3**: ES rally car / XZ road car, "normal" mode (A5) | No skidpad figure. Tyre ceiling: grip 2.26 on the default gravel, 2.78 on asphalt † | The game's own test, 100 to 0 km/h: 2.73 s = 10.2 m/s² (1.04 g) † / 2.34 s = 11.9 m/s² (1.21 g) † | 3.84 s; 236.9 km/h / 2.99 s; 237.8 km/h | 27° / 26° lock. Falls to 0.43 of lock by 165 km/h (gravel default) †. Rate: not found | Speed: downforce 16 % / 40 % / 62 % of weight at 100 / 160 / 200 km/h (ES) †. Load: none laterally | Not in source | 12.5 m/s² (1.27 g) † while held. Shipped default: unlimited. Fuel modes: 1 s per km of track (2 to 11 s), refilled each lap or at 0.1 s per s | 1368 kg (ES). Centre of mass 0.50 m above the hub line †. Tyre force applied 0.85 radii above the hub (less roll) | No automatic rescue. The player holds a 20 kN·m roll torque, rewinds at 5× speed, or resets to the last checkpoint at rest |
| **Trigger Rally**, evo_wrc (A6) | Grip 1.5 on racing tarmac, 1.2 on a country road, 0.9 on fine gravel (14.7 / 11.8 / 8.8 m/s²) | Same: one cap for both directions | Not in source | 0.85 rad (48.7°) lock. Keys: 0.5 s to lock †. Vehicle lag 0.1 s † | Speed: none in the tyre. Load: none | Not in source | Not in source | 1400 kg. Height: not in source | Automatic: tilted 84° or more for 4 s. Lifted 2 m where it is, heading kept, eased there over 3 s. No new reset for 2 s |
| **Rigs of Rods**, asphalt ground model (A7) | Static grip 1.2, sliding 0.75, per node and before each vehicle's wheel factor | Same: one coefficient per node | Not in this repository | Not in this repository | Speed: grip falls with slip speed, 1.2 to 0.98 at 6 m/s of slip †. Load: linear | Not in source | Not in source | Per vehicle mod: not in this repository | Manual only: rebuilt where it is, position and heading kept, or at the spawn point |
| **Godot `VehicleBody3D`** (A8) | `wheel_friction_slip` × wheel load. Default 10.5; the docs call 1.0 "normal grip" (1.0 g) | 2 × the lateral limit †. The docs' hard-braking value gives 6.0 to 7.2 m/s² (0.61 to 0.73 g) at 60 steps/s † | Not in source | The wheel angle is set directly: no rate in source | None: the coefficient is constant | Advice only: less grip at the rear for a drift car | Not in source | Default mass 40 kg. Side force acts at 10 % of its height (roll influence 0.1) | Not in source |
| **Bullet `btRaycastVehicle`**, ForkLift demo (A9) | Default 10.5 × wheel load; the demo sets 1000 | 2 × the lateral limit †. Demo: 15 m/s² if stepped at 60 Hz † | Not in source (demo drive 2.5 m/s² †) | Demo: 0.3 rad (17°) lock, 0.04 rad per key event | None | Not in source | Not in source | Demo 800 kg. Roll influence 0.1 | Not in source |
| **Road sports car**, published tests: MX-5 RF Club / Corvette Stingray (P1) | 0.90 g / 1.02 g (8.83 / 10.0 m/s²) | 0.93 g / 1.10 g mean from 70 mph † (9.13 / 10.78 m/s²) | 0 to 60 mph 5.5 s / 2.7 s (0 to 100 km/h not printed). 223.7 / 294.5 km/h | Not in source | Speed: braking is flat, 0.93 g from 70 mph and 0.92 g from 100 mph (MX-5) †. Load: not in source | Not in source | Not in source | 1113 / 1679 kg. Height: not printed. Static stability factor 1.59 / 1.75 (older model years): tips near 1.6 to 1.75 g if rigid | Not in source |
| **Taxi-class sedan**, published tests: Camry hybrid / Crown Victoria police / Caprice police (P2) | 0.87 g / not in source / not in source | 0.96 g † / 0.83 g (8.13 m/s²) / 0.94 g (9.20 m/s²) | 0 to 60 mph 7.0 / 8.88 / 6.03 s. 185.1 (governed) / 207.6 / 247.8 km/h | Not in source | Not in source | Not in source | Not in source | 1626 kg / 1880 kg as tested / not read. Static stability factor 1.40 (Camry) / 1.51 (Crown Victoria) | Not in source |
| **Tyre, rollover and rule data** (P3) | Peak side force equals peak braking force (one car tyre, 4.45 kN, 10 to 30 mph) | Legal minimum: 70 m from 100 km/h = 5.51 m/s² (0.56 g) mean † | Not in source | Legal minimum: 1.83 m sideways 1.07 s after steering starts at 80 km/h; two production vehicles gave 3.1 to 3.4 m. 0.3 g took 23.5° to 28.1° of steering wheel. A startled driver turns the wheel at 720°/s | Speed: dry side grip unchanged from 10 to 30 mph; in 0.5 in of water it halves by 30 mph. Load: peak grip 1.10 to 0.97 as load doubles (tertiary source). Slip: peak at 10 to 20 % slip; sliding grip is at least about two-thirds of peak | At peak braking 75 % of the side force remains (dry), 50 % (wet) | Not in source | Static stability factor = track ÷ (2 × height): passenger cars average 1.41, SUVs 1.17. Load moved = acceleration × height ÷ wheelbase × mass | 4.2 % of single-vehicle rollovers are untripped; the rest need a kerb, a ditch or soft ground |
| **Fog City** at `ad65272`, taxi race tune (A0) | 17.0 m/s² (1.73 g) from 24 m/s up. Measured on the newer local copy: 1.71 g | 10.4 m/s² (1.06 g). Measured on the newer local copy: 1.10 g | 5.8 s (a code comment). Clamp 54 m/s (194 km/h); power runs out near 44 m/s †; boost ceiling 48 m/s | Keys: full lock in 0.10 s. Path yaw capped at 1.2 rad/s | Speed: limit 8.9 m/s² at rest, 13.0 at 12 m/s, 17.0 from 24 m/s, flat above †. Load: linear in tyre capacity | Held drift at 28° (18° to 40°), path at 0.7 to 1.3 × the lateral limit, speed held on full throttle. Reward: +1.5 / +3.0 / +4.5 m/s after 0.6 / 1.1 / 1.7 s, power ×1.25 for 0.4 to 1.2 s | +6 m/s² for 1 s per pip (+12 for the first 0.3 s), 4 pips. Earned from cells, drift (10 per s), slipstream (5 per s), a near miss, a good launch | Not in `race-driving.ts` (it works in m/s² of the whole car) | Tipped past 0.7 rad (40°) or under 1 m/s, for 3 s: offers a key. Put back 15 m before the last counted metre, rolling at the larger of 12 m/s and 60 % of the earlier speed |

## 2. The friction circle check

The ratio is peak braking ÷ peak cornering grip. A tyre that grips equally in every direction gives 1.0.

| Source | Braking | Cornering | Ratio | What sets it |
|---|---|---|---|---|
| Speed Dreams, Cavallo 360 | 1.58 g | 1.58 g | 1.00 | One tyre curve for both directions; the per-axis factors default to 1.0 |
| TORCS, p406 and car1-trb1 | 1.62 / 1.85 g | 1.62 / 1.85 g | 1.00 | The same one-curve tyre |
| TORCS, Corvette | 1.36 g | 1.50 g | 0.90 or less | Its brake system, not its tyres |
| VDrift, touring / sports / racing tyre | 1.34 / 1.57 / 1.80 | 1.16 / 1.38 / 1.53 | 1.16 / 1.14 / 1.18 | Separate Pacejka curves, at 3.5 kN |
| Stunt Rally 3, asphalt tyre | 3.44 | 2.78 | 1.24 | Separate Pacejka curves |
| Stunt Rally 3, gravel tyre (tyre alone) | 2.17 | 2.83 | 0.77 | A loose-surface tyre |
| Trigger Rally | 1.5 | 1.5 | 1.00 | One cap on the force vector |
| Rigs of Rods | 1.2 | 1.2 | 1.00 | One coefficient per node |
| Godot and Bullet raycast vehicle | 2 × limit | 1 × limit | 2.00 | A fixed 0.5 weight on the forward impulse in the friction test |
| SuperTuxKart, medium kart | 2.32 g at 10 m/s; 2.03 g at 25 m/s | 1.18 g; 3.69 g | 1.96; 0.55 | No tyre limit: a radius table and a reverse thrust |
| Mazda MX-5 RF Club (tested) | 0.93 g | 0.90 g | 1.03 | Real tyres |
| Corvette Stingray (tested) | 1.10 g | 1.02 g | 1.08 | Real tyres |
| Toyota Camry, FWD / AWD (tested) | 0.96 / 0.90 g | 0.87 / 0.84 g | 1.10 / 1.07 | Real tyres |
| One car tyre on a test rig (NASA TN D-4602) | – | – | about 1.0 | "maximum … drag-force friction coefficients were equal" to the side-force ones |
| **Fog City at `ad65272`**: taxi / longshore / riptide / hot | 10.4 / 11.4 / 12.3 / 12.8 m/s² | 17.0 / 18.0 / 19.0 / 20.0 m/s² | **0.61 / 0.63 / 0.65 / 0.64** | `brake` and `lateral` in `waterfront/race/tune.mjs` |
| **Fog City, measured on the newer local copy** | 1.10 g | 1.71 g | **0.64** | The owner's measurement |

**The range the sources agree on.** Every source whose limit is a tyre on tarmac sits between **1.00 and 1.24**. The
measured road cars sit between **1.03 and 1.10**. Four entries fall outside and each has a reason that is not a
tyre: the Stunt Rally gravel tyre (0.77), the TORCS Corvette's weak brake system (0.90), the fixed factor in the
Godot and Bullet friction test (2.00), and SuperTuxKart, which has no tyre limit at all (0.55 to 1.96).

**Fog City against that range.** `src/sim/race-driving.ts` at `ad65272` uses a friction ellipse with two separate
limits (lines 181 to 185), and the tune file sets the brake axis to 0.61 to 0.65 of the lateral axis. The newer local
copy measures 0.64. That is below every tyre-limited source. For the taxi's 17.0 m/s² lateral limit, a ratio of
1.00 to 1.10 means a brake limit of **17.0 to 18.7 m/s²**; for the measured 1.71 g it is 16.8 to 18.4 m/s². The
first comparison's figure of 16 to 17 m/s² is the bottom of that range. The other way to close the gap is to lower
the lateral limit to the brake limit: 10.4 m/s² is 1.06 g, a real sports car's cornering.

Two things to check before raising the brake limit. In `race-driving.ts` the same number also caps drive and boost
thrust (lines 172 and 231), so the launch gets stronger with it. And a stop from 54 m/s shortens from 140 m to 86 m †,
which moves every braking point on a course.

## 3. What a tuner should change, ranked

1. **Raise race braking to the lateral limit**: 17.0 to 18.7 m/s² for the taxi, against 10.4 (ratio 0.61). Rows: P1 and P2 (1.03 to 1.10), A4 (1.14 to 1.18), A2, A3, A6, A7 (1.00), P3.
2. **Give drive its own limit first**, so item 1 does not also raise launch and boost thrust (`race-driving.ts:172`, `:231`). A2, A3, A4 and A5 set drive from an engine and braking from brakes and tyres.
3. **Flip only from a hit or a trip, never from steering.** Real cars slide (0.87 to 1.02 g) long before they tip (1.40 to 1.75 g), and 4.2 % of single-vehicle rollovers are untripped (P1, P2, P3); the taxi corners at 1.73 g, above a sedan's tip point. Keep roll out of grip driving as A1, A5, A8 and A9 do.
4. **Reset a flipped car without a key press.** A1: over 60° and under 3 m/s, at once, 1.2 s lift, back on the route. A6: 84° for 4 s, righted in place over 3 s. The owner's 2 s sits between them; Fog City at `ad65272` waits 3 s at 40° and then only offers a key.
5. **In the open city, right the car where it is with its heading kept** (A6, A4, A7); in a race, keep the route respawn (A1 does the same).
6. **Pay more for a drift.** A1 gives +18 % of top speed for 3 s after 1 s and +26 % for 4 s after 3 s, with no speed loss; Fog City gives +3 % to +8 % of 54 m/s and ×1.25 power for 0.4 to 1.2 s.
7. **Let grip rise a little above 24 m/s**, where it is flat today. A road-car reference adds 2 % of weight at 100 km/h and 6 % at 180 km/h (A4), and real braking is flat with speed (P1); arcade references add far more (A2: +12 % at 108 km/h, ×4 at arcade skill; A5: +16 % at 100 km/h).
8. **Let boost lift top speed.** A1's nitro adds 20 % to top speed. The taxi's boost ceiling (48 m/s) is 8 % above where its power runs out (44 m/s †) and below the 54 m/s clamp.
9. **Leave more side grip under hard braking.** A real tyre keeps 75 % of its side force at peak braking (P3); the ellipse leaves none at full brake and the trail assist holds 55 %.
10. **Keep the 0.10 s key steering unless it feels twitchy.** It is the fastest in the set: 0.2 s (A4), 0.23 s (A1), 0.375 s (A2), 0.5 s (A3, A6).

## Appendix A. Sources and where each number is

"Read" means the literal is on the cited line. "Derived" means computed here from cited lines. Line numbers are for
the commit or revision named; they were checked by script against the checkouts before being written down here. All code was read, none was copied; the two one-line quotations carry their source.
Licences are noted for the record; the numbers are facts.

### A0. Fog City at `ad65272` (this repository, `main`)

- Commit `ad652727f48eac208c65e9a37d2f02c646ee114b`. The owner's local copy is newer.
- Short names: RD = `src/sim/race-driving.ts`, REF = `src/sim/reference-driving.ts`, T = `waterfront/race/tune.mjs`,
  B = `waterfront/race/boost.mjs`, D = `waterfront/race/drift.mjs`, CO = `waterfront/race/course.mjs`.

| Number | As written | SI / g | File:line | Kind |
|---|---|---|---|---|
| Race brake and drive limit, taxi | `brake: 10.4` | 10.4 m/s² (1.06 g) | T:13 | read |
| Race lateral limit, taxi, from 24 m/s | `lateral: 17.0` | 17.0 m/s² (1.73 g) | T:13 | read |
| Other tunes, brake / lateral | longshore 11.4 / 18.0; riptide 12.3 / 19.0; hot 12.8 / 20.0 | 1.16 / 1.84 g; 1.25 / 1.94 g; 1.31 / 2.04 g | T:22, T:23, T:26 | read |
| Lateral limit against speed | lateral × (1 + 0.9 × min(1, v ÷ 24)) ÷ 1.9 | taxi: 8.9 m/s² at rest, 13.0 at 12 m/s, 17.0 from 24 m/s | RD:182-183 | derived |
| Combined limit | lateral left = limit × √(1 − (tyre use ÷ brake limit)²) | an ellipse with separate axes | RD:184-185 | read |
| Trail-brake assist | `trail: .55`; brake capped at √(1 − 0.55²) of the limit while steering over 0.3 | 0.835 of the brake limit | T:14, RD:126, RD:164 | read (0.835 derived) |
| Turn caps | 1.06 × lateral, never over 22 m/s²; path yaw 1.2 rad/s | 22 m/s² = 2.24 g | RD:111, RD:113, T:14 | read |
| Speed clamp; boost ceiling | `maxSpeed: 54`; `boostCeiling: 48` | 54 m/s (194 km/h); 48 m/s (173 km/h) | T:14, T:16 | read |
| Where power runs out, taxi | 1.72 × 4.5 × 14.5 ÷ v = 0.18 + 0.0012 × v² | about 44 m/s (longshore 46, riptide 48); not a measured top speed | RD:172, RD:180, REF:23-24, T:13 | derived |
| Launch | drive = min(brake limit, 112.2 ÷ v) | 10.4 m/s² up to 10.8 m/s: the brake limit caps the launch | RD:172 | derived |
| 0 to 100 km/h | "measured 5.8 s on today's power" (a comment) | 5.8 s | T:20 | read |
| Key steering | "the keys wind the wheel to full lock in 0.10 s at any speed" (a comment) | 0.10 s | T:30 | read |
| The cab outside a race | `brake: 9`, `grip: 9.5`, `cornering: 10.5`, `speed: 36`, `steerLock: .6` | 0.92 g brake, 0.97 g grip, 36 m/s, 34.4° | REF:23-25 | read |
| Drift | hold 28°, 18° to 40° by steering; path 0.7 to 1.3 × the lateral limit; −0.25 m/s² on full throttle; 35 m/s² per rad of slip past 28° | – | D:20-21, RD:92, RD:100-101 | read |
| Drift reward | after 0.6 / 1.1 / 1.7 s: +1.5 / +3.0 / +4.5 m/s; power ×1.25 for 0.4 / 0.8 / 1.2 s | +4.5 m/s is 8 % of 54 m/s | D:28-30, D:32 | read (% derived) |
| Boost | 4 pips of 25; a pip is 1 s of +6 m/s², +12 for the first 0.3 s; lateral ×0.92 meanwhile; gains: cell 25, gold 100, drift 10 per s, slipstream 5 per s, near miss 5, launch 25 | 0.61 g; 1.22 g | B:15-17 | read |
| Stuck or tipped | under 1 m/s, or roll or pitch past 0.7 rad, for 3 s: offers the R key | 0.7 rad = 40° | CO:95 | read |
| Respawn | 15 m before the last counted metre; rolling at max(12 m/s, 60 % of the speed one second before); no car contact for 1.5 s | – | CO:75, CO:86 | read |
| Stop from 54 m/s | v² ÷ (2a) at 10.4 and at 17.0 m/s² | 140 m and 86 m | T:13-14 | derived |

### A1. SuperTuxKart

- Licence: code GPL-3.0-or-later (`COPYING:1`); data under mixed free licences (same file).
- Repository: <https://github.com/supertuxkart/stk-code>, commit `b2a9f223326422aa2dd4eea28319b0c5115fde03` (2026-11-03).
- Short names: KC = `data/kart_characteristics.xml`, SC = `data/stk_config.xml`, K = `src/karts/kart.cpp`,
  BK = `src/physics/btKart.cpp`, SK = `src/karts/skidding.cpp`, RA = `src/karts/rescue_animation.cpp`.

How it works: a raycast vehicle derived from Bullet's. Tyre slip is switched off by a friction slip of 10 000 000
(SC:437, used at BK:795), so a kart follows its steering. The cornering limit is a table of turn radius against
speed (KC:82), not a tyre. Drive and brake are one "engine force" argument that K:3118-3119 hands to the wheels as
0.4 + 0.4 + 0.6 + 0.6, so the force on the kart is twice the argument; BK:845 applies it at the centre of mass, so
braking and drive move no weight. Physics runs at 120 Hz (SC:147). The values are those of the hardest difficulty.

| Number | As written | SI / g | File:line | Kind |
|---|---|---|---|---|
| Mass | 350; light ×0.6, medium ×0.75, heavy ×1 | 210 / 262.5 / 350 kg | KC:115, 372, 385, 397 | read |
| Engine "power" (a force argument) | 950; light ×0.8, medium ×0.875 | 760 / 831.25 / 950 | KC:100, 368, 381 | read |
| Gear force multiples, medium | `2.4 2 1.7 1.4 1.2 1` at speed shares `0.1 0.25 0.45 0.7 1 4` | – | KC:383-384 | read |
| Launch acceleration | 2 × 831.25 × 2.4 ÷ 262.5 | medium 15.2 m/s² (1.55 g); light 20.3; heavy 10.9 | KC:381-385, K:1255, K:3118-3119 | derived |
| Top speed | `max-speed="25"`; light ×0.95, heavy ×1.05 | 25 m/s (90 km/h); 23.75; 26.25 | KC:100, 368, 393 | read |
| Turn radius at speed, medium | `0:2.3 10:8.625 25:17.25 45:34.5` (m/s : m) | v² ÷ R: 11.6 m/s² (1.18 g) at 10 m/s; 36.2 m/s² (3.69 g) at 25 m/s. Light: 13.3 and 39.2 m/s² | KC:380 (light KC:367) | derived |
| Tyre limit | `slip="10000000"` | none in practice | SC:437, BK:795 | read |
| Brake while moving forward | argument = drive − 3 × wheel force = −2 × P·gear + 39.33·v·(m ÷ 350) − 5·v^1.5; force = 2 × argument; plus chassis damping 0.2 (v × 0.8^t) | medium: 22.7 m/s² (2.32 g) at 10 m/s; 19.9 m/s² (2.03 g) at 25 m/s; 20.5 and 14.3 m/s² without the damping | K:2873, K:2778, K:2786, K:3118-3119, KC:54, `lib/bullet/src/BulletDynamics/Dynamics/btRigidBody.cpp:173` | derived |
| `brake-factor="15"` | passed to `setAllBrakes` (K:2878) | no effect while the engine force is non-zero: BK:760 takes the engine branch | KC:100, BK:760 | read |
| Steering time | `time-full-steer="0:0.17 0.5:0.17 0.5:0.28 1.0:0.28"`; `time-reset-steer="0.1"` | 0.5 × 0.17 + 0.5 × 0.28 = 0.23 s to full lock; 0.1 s back | KC:83-84 | read (sum derived) |
| Skid entry | `min-speed="10"` | 10 m/s | KC:171 | read |
| Skid steering | steer mapped to 0.2 to 0.8 of full lock, always into the skid | – | KC:176, SK:187 | read |
| Skid angle shown | `visual="1.25"` × steer fraction, reached over 0.7 s | 0.25 to 1.0 rad (14° to 57°); the body is turned, the path is the steered one | KC:170, SK:194 | derived |
| Speed loss in a skid | none: the ×0.5 power at K:2846 applies only when `visual-time` is 0 | 0 | K:2846, KC:170 | read |
| Skid reward | after 1.0 / 3.0 s: `bonus-speed="4.5 6.5"` for `bonus-time="3.0 4.0"`, `bonus-force="250 350"`; half the bonus speed at once; fade-out 1.0 s | +18 % and +26 % of 25 m/s | KC:171-173, SK:556, SK:559 | read (% derived) |
| Nitro | `engine-force="300" engine-mult="1.2"`, `max-speed-increase="5" duration="1" fade-out-time="2.4" max="20"`, consumption 1 per s, cans 1 and 3 | +5 m/s is +20 % of top speed; a full tank lasts 20 s | KC:318-320, K:137, K:2819 | read |
| Other boosts | zipper: cap +15 m/s, +4.5 m/s at once, 3.5 s; start boost 8 or 4 m/s within 0.3 or 0.5 s of "go" | – | KC:249, KC:281-282 | read |
| Wheel positions | ±0.38, ±0.6 from the centre of gravity | track 0.76 m, wheelbase 1.2 m | KC:126 | read |
| Roll control | `roll-influence="0.3"`; `angular-factor="0.25 1.0 0.5"` | side force at 30 % of its height; roll and pitch impulses ×0.25 and ×0.5 | KC:53, KC:58 | read |
| Automatic rescue | roll over 60° from the track normal and speed under 3 m/s | 1.05 rad; 3 m/s | K:1642-1643 | read |
| Rescue animation | `duration="1.2" height="2"`; moved to the rescue point at 0.4 of the duration | 2 m in 1.2 s; teleport at 0.48 s | KC:292, RA:73, RA:140 | read |
| Rescue point | centre of the track quad the kart was last on, facing along the track | – | RA:58, `src/modes/linear_world.cpp:856` | read |

Not in source: 0 to 100 km/h (top speed is 90 km/h without a boost), grip against load, centre of mass height.

### A2. Speed Dreams

- Licence: code GPL-2.0-or-later (code repository `LICENSE:3-4`, `README.md:162`). Data: Free Art License by
  default (data repository `README.md:53`); the car's setup file carries a GPL v2-or-later header (CAV:23).
- Repositories: <https://forge.a-lec.org/speed-dreams/speed-dreams-code.git>, commit
  `15454c90c9bb773f2afbc74b32957600a039ea84` (2026-11-22); <https://forge.a-lec.org/speed-dreams/speed-dreams-data.git>,
  commit `ca89759acffc34ed457a587e94bd85ec17e25772` (2026-11-22).
- Short names: W5 = `src/modules/simu/simuv5/wheel.cpp`, C5 = `…/simuv5/car.cpp`, AE5 = `…/simuv5/aero.cpp`
  (code repository); CAV = `data/cars/models/sc-cavallo-360/sc-cavallo-360.xml` (data repository).
- The base data holds one car. The wider car set ships separately and was not found: see Appendix B.

How it works: a four-wheel rigid body stepped at 0.002 s (`src/interfaces/raceman.h:54`). Each wheel has one
combined slip number and one Magic Formula curve; the force points against the slip vector, so braking and
cornering share one limit (W5:733, W5:757). Two per-axis factors, default 1.0, can make it an ellipse
(W5:194-195, W5:781-782). Grip per wheel is `mu` × a load factor × the surface friction (W5:736, W5:757).

| Number | As written | SI / g | File:line | Kind |
|---|---|---|---|---|
| Tyre `mu`; stiffness; dynamic friction; elasticity | 1.3; 22; 35 %; 0.86 | – | CAV:511, 507, 508, 509 | read |
| Operating load, front / rear | 3200 / 3800 N | – | CAV:510, 566 | read |
| Load factor | `lfMin + (lfMax − lfMin)·exp(lfK·Fz ÷ opLoad)`, defaults 0.8 and 1.6 | 1.6 at no load, 1.0 at the operating load, toward 0.8 | W5:736, W5:191-192 | read |
| Asphalt friction | `friction` 1.2 | – | data repository `data/data/tracks/surfaces.xml:147` | read |
| Peak grip, static load, no downforce | (2 × 2934 N × 1.3 × 1.024 + 2 × 3734 N × 1.3 × 1.005) × 1.2 ÷ 13 337 N | 1.58 g = 15.5 m/s² | lines above, CAV:297, CAV:300 | derived |
| Slip at peak; force fully sideways | solved from the curve | slip 0.16 (9.2°); 0.80 of peak at slip 1.0 | CAV:507-509, W5:733 | derived |
| Skid bonus by skill | `{0.4, 0.3, 0.2, 0.1, 0.0, 0.0}` × slip, arcade to pro | 0.80 × 1.4 = 1.12 of peak at arcade | `…/simuv5/categories.cpp:31` | read (1.12 derived) |
| Slip cap | 150 | – | W5:729 | read |
| Brake system | 18 000 kPa, 54 % front; discs 380 and 355 mm | 25.5 kN = 1.91 g at full pedal, above the tyre limit | CAV:466-467, 669-671, 683-685 | derived |
| ABS (this car has it) | brake torque × (1 − slip) once slip passes 0.1 | – | C5:89-90, W5:850-851 | read |
| Stability control | acts above a drift angle of 7.5° | – | `…/simuv5/brake.cpp:140` | read |
| Steering | lock 45°, 120°/s; the sim limits the wheel-angle rate | 0.375 s centre to lock | CAV:460, 462, `…/simuv5/steer.cpp:78-79` | read (time derived) |
| Mass; "GC height"; front share | 1360 kg; 0.25 m; 0.44 | – | CAV:297, 298, 300 | read |
| Ride height; wheelbase | 100 mm; 1.22 + 1.40 | height above road about 0.35 m; 2.62 m; 0.35 ÷ 2.62 = 13.4 % of weight per g | CAV:503, 472, 477, C5:661-664 | derived |
| Downforce | Clift 0.56 + 0.70; lift = Clift × v² × hm, hm = 2·exp(−3·(1.5 × Σ ride heights)⁴) | hm 1.356; 1537 N at 30 m/s (12 % of weight); 4271 N at 50 m/s (32 %) | CAV:327-328, AE5:217-222 | derived |
| Downforce multiple by skill | 4.0 arcade and semi-rookie, 3.0 rookie, 2.0 amateur, 1.0 semi-pro and pro | – | `…/simuv5/simulationOptions.cpp:42, 53, 65, 77, 89`, AE5:93 | read |
| Engine peak | 351.6 N·m at 8500 rpm | 313 kW | CAV:396-397 | derived |
| Roll and pitch stop | `aMax = 1.0f`, angular velocity zeroed there | ±57° | C5:24, C5:871-872 | read |

Not in source: 0 to 100 km/h, top speed, boost, a drift rule, any rescue. Wrecked cars are craned off the road
(`…/simuv5/simu.cpp:389-390`).

### A3. TORCS

- Licence: GPL-2.0-or-later (`torcs/torcs/COPYING:3-4`; car files, for example `…/p406/p406.xml:12`).
- Repository: <https://git.code.sf.net/p/torcs/code>, commit `ff5c1aaa4e7938356630a42c737cfcac10f1e05e` (2026-09-30).
  Paths below start at `torcs/torcs/`.
- Short names: W2 = `src/modules/simu/simuv2/wheel.cpp`, C2 = `…/simuv2/car.cpp`, AE2 = `…/simuv2/aero.cpp`;
  P4 = `data/cars/models/p406/p406.xml`, KV = `…/kc-corvette-ttop/kc-corvette-ttop.xml`,
  TR = `…/car1-trb1/car1-trb1.xml`. `simuv3` was not read.
- TORCS has no road sedan: p406 is a sedan body in the race class "Track-FWD-GrB" (P4:96). Treat its tyres as race tyres.

How it works: the same one-curve tyre as Speed Dreams (W2:305, W2:308, W2:336), force split by the slip
components (W2:344-345), slip capped at 1.5 (W2:301). One line, for the load term:

> `mu = wheel->mu * (wheel->lfMin + (wheel->lfMax - wheel->lfMin) * exp(wheel->lfK * zforce / wheel->opLoad));`
> (TORCS, `src/modules/simu/simuv2/wheel.cpp:308`, GPL-2.0-or-later)

| Number | As written | SI / g | File:line | Kind |
|---|---|---|---|---|
| Tyre `mu`: p406 / Corvette / trb1 | 1.4 / 1.3 / 1.6 | – | P4:306, KV:349, TR:389 | read |
| Load factor defaults | max 1.6, min 0.8, operating load 1.2 × static | 1.052 at static load; 0.879 at twice static: −16 % | W2:49-51, W2:91, W2:308 | read (values derived) |
| Asphalt friction | `friction` 1.1 | – | `data/data/tracks/surfaces.xml:172` | read |
| Peak grip, static load, no downforce | `mu` × 1.052 × 1.1 | 1.62 / 1.50 / 1.85 g = 15.9 / 14.8 / 18.2 m/s² | lines above | derived |
| Stiffness; dynamic friction | p406 10; 70 %. Others 20; 80 % | slip at peak 0.43 (25°) and 0.26 (15°); 0.90 to 0.95 of peak when sliding | P4:311-312, KV:347-348, TR:386, TR:388 | derived |
| Skid bonus by skill | `{0.40, 0.35, 0.3, 0.0, 0.0}` × slip, rookie first; the human driver defaults to rookie | 0.928 × 1.4 = 1.30 at slip 1.0; 0.898 × 1.6 = 1.44 at slip 1.5 | `…/simuv2/categories.cpp:32`, W2:305, `src/drivers/human/human.xml:18` | read (values derived) |
| Brake system | p406 55 000 kPa, 60 % front; Corvette 25 000 kPa, 73 %; trb1 22 000 kPa, 52 % | 26.8 kN = 1.82 g; 19.1 kN = 1.36 g; 36.9 kN = 3.28 g | P4:271-272, 416-418, 430-432; KV:315-316, 457-459, 471-473; TR:340-341, 471-473, 485-487; `…/simuv2/brake.cpp:28`, `:37` | derived |
| Steering | lock 38° / 21° / 21°; 360°/s | 0.106 / 0.058 / 0.058 s centre to lock | P4:258-259, KV:310-311, TR:335-336, `…/simuv2/steer.cpp:52-53` | read (time derived) |
| Keyboard steering | ramps at `sens` per s, default 2.0; snaps to 0 on release | 0.5 s to lock | `src/drivers/human/human.cpp:614`, `src/drivers/human/pref.cpp:60` | read (time derived) |
| Mass; "GC height" | 1500 kg, 0.33 m / 1430 kg, 0.20 m / 1150 kg, 0.25 m | – | P4:103-104, KV:144-145, TR:152-153 | read |
| Roll-centre height, front | 0.30 / 0.20 / 0.07 m; the roll moment uses this, not the centre of gravity | – | P4:278, KV:322, TR:347, C2:180-181 | read |
| Downforce | lift = Clift × v² × hm (as Speed Dreams) + wings | trb1: 7295 N at 50 m/s = 65 % of weight; p406 1 %; Corvette 0 | TR:185-186, 190-191, 197-198; P4:118-119; KV:157-158; AE2:100-105 | derived |
| Roll and pitch stop | `aMax = 1.04f` | ±60° | C2:26, C2:323-326 | read |

Not in source: 0 to 100 km/h, top speed, boost, a drift rule, any rescue. Wrecked cars are craned off the road
(`…/simuv2/simu.cpp:258`).

### A4. VDrift

- Licence: code GPL-3.0 (`LICENSE:1-2`, `README.md:5`). **No licence file was found for the data** in SVN; treat it as not stated.
- Code: <https://github.com/VDrift/vdrift>, commit `f4767dd0eb98f55a61d64c8c1462e254e0a23fa6` (2026-10-30).
  Data: SVN <https://svn.code.sf.net/p/vdrift/code/vdrift-data/>, **revision 1464**, fetched file by file.
- Short names: CT = `src/physics/cartire1.cpp`, CD = `src/physics/cardynamics.cpp` (code);
  TT = `carparts/tire/touring.tire`, XS = `cars/XS/XS.car` (data).

How it works: a rigid body on Bullet with Pacejka tyres. Peak longitudinal force is (b1·Fz + b2)·Fz and peak
lateral (a1·Fz + a2)·Fz with Fz in kN (CT:124, CT:141), so peak grip = (coefficient 1 × Fz + coefficient 2) ÷ 1000.
Combined slip is a weighting function on each force, not a circle clamp (CT:353-356).

| Number | As written | SI / g | File:line | Kind |
|---|---|---|---|---|
| Touring tyre, lateral | `a1=-55`, `a2=1350` | peak 1.16 at 3.5 kN; −0.055 per kN | TT:11-12, CT:141 | derived |
| Touring tyre, longitudinal | `b1=-75`, `b2=1600` | peak 1.34 at 3.5 kN; −0.075 per kN | TT:27-28, CT:124 | derived |
| Sports tyre | `a1=-35`, `a2=1500`, `b1=-50`, `b2=1740` | 1.38 lateral, 1.57 longitudinal | `carparts/tire/sports.tire:11-12`, `:27-28` | derived |
| Racing tyre | `a1=-50`, `a2=1700`, `b1=-85`, `b2=2100` | 1.53 lateral, 1.80 longitudinal | `carparts/tire/racing.tire:11-12`, `:27-28` | derived |
| Slip at peak, touring | solved from the coefficients | about 9.8° slip angle, 9 % slip ratio | TT:10-17, TT:26-34 | derived |
| Surface factor, one track | 0.9 treaded, 1.0 untreaded; touring `tread = 0.25` | 0.975 | `tracks/monaco/surfaces.txt:5-6`, TT:2 | derived |
| Steering lock | `steering = 30` | 30° | XS:208 | read |
| Key steering rate | `steerstep = 5*dt` | 0.2 s centre to lock | `src/carcontrolmap.cpp:831` | read (time derived) |
| Steering assist (on by default) | the input is limited to the tyre's ideal slip angle, blended in by min(v² × 0.01, 1) | fully active from 10 m/s | CD:1739-1740, `src/settings.cpp:69` | read |
| Mass, XS | the listed parts sum to 1335.9 kg; wheels are added at load time | 1336 kg or more | XS:300-320, XS:5, XS:249, XS:253 | derived |
| Downforce, XS | wings 0.3 m² × −0.5 and 0.5 m² × −0.7, air 1.2 | 0.30 N per (m/s)²: 231 N at 100 km/h (1.8 % of weight), 750 N at 180 km/h (5.7 %) | XS:74-76, XS:82-83, `src/physics/aerodevice.h:109-111` | derived |
| Drift thresholds | over `0.2` rad at more than 10 m/s; ends under `0.1`; over π/2 is a spin | 11.5°, 5.7°, 90° | `src/game.cpp:2621`, `:2631-2635`, `docs/Drift_scoring.md:13-15` | read |
| Rollover recovery | a key; nothing under `M_PI / 4` of tilt; then upright in place, velocities zero | 45°; no delay | CD:1811-1819 | read |

Not in source: 0 to 100 km/h, a stated top speed (the game's own estimate formula gives about 78 m/s for the XS,
CD:1655-1677), centre of mass height as a number, boost, an automatic reset, any drift grip or speed rule.

### A5. Stunt Rally 3

- Licence: code GPL-3.0 (`License.txt:1-2`); car art per car (ES: CC-BY-SA, `data/cars/ES/about.txt:3`).
- Repository: <https://github.com/stuntrally/stuntrally3>, commit `e9802554b1a7210caa804ae4d41757b1229a8787` (2026-11-29).
- Short names: ES = `data/carsim/normal/cars/ES.car`, EST = `data/carsim/normal/cars/ES_stats.xml`,
  XZT = `data/carsim/normal/cars/XZ_stats.xml`, CU = `src/vdrift/cardynamics_update.cpp`, CFG = `config/game-default.cfg`.
- The `_stats.xml` files are the game's own performance test of each car, shipped in the repository. The test
  track's surface is in a separate repository and was not read.

| Number | As written | SI / g | File:line | Kind |
|---|---|---|---|---|
| 0 to 100 km/h, ES / XZ | `t100="3.84146"` / `t100="2.9878"` | 3.84 s (0.74 g mean) / 2.99 s (0.95 g mean) | EST:9, XZT:9 | read |
| Top speed, ES / XZ | `speed="236.892"` / `237.819` | 65.8 / 66.1 m/s | EST:7, XZT:7 | read |
| Stop time, ES | `s160="4.07317" s100="2.7317" s60="1.78049"` (seconds) | 100 to 0: 10.17 m/s² (1.04 g) mean; 160 to 0: 1.11 g; 60 to 0: 0.95 g | EST:11, `src/game/Update_PerfTest.cpp:264` | derived |
| Stop time, XZ | `s100="2.34146"` | 11.86 m/s² (1.21 g) mean | XZT:11 | derived |
| Downforce, ES | `d100="2098" d160="5360.3" d200="8373.81"` (N) | 15.6 % / 40.0 % / 62.4 % of 13 416 N | EST:10 | derived |
| Mass; centre of mass, ES | `mass="1368"`; `pos="0.075 0.001 0.096"`; hubs at z = −0.4 | 1368 kg; 0.50 m above the hub line | EST:2-3, ES:205 | read (0.50 derived) |
| Asphalt tyre | `a2=2775`, `b1=-0.49`, `b2=3439`, `a1=-0` | 2.78 lateral, 3.44 longitudinal; no lateral load sensitivity | `data/carsim/normal/tires/asphalt.tire:6-8`, `:22-24` | derived |
| Gravel tyre × default surface | `a2=2828`, `b2=2166.2`; `FrictionTread = 0.80` | 2.26 lateral, 1.73 longitudinal | `data/carsim/normal/tires/gravel.tire:3-5`, `:19-21`; `data/carsim/normal/surfaces.cfg:2-9` | derived |
| Steering | `max-angle = 27`; at speed the lock falls to 1 − 0.574 = 0.426 (gravel default) | 27°; 0.43 of lock by 165 km/h | ES:5, `src/vdrift/carcontrolmap_local.cpp:15-19`, `src/game/settings.h:111-112` | derived |
| Tyre force height | `roll-height = 0.85` | force applied 0.85 radii above the hub | ES:206, `src/vdrift/cardynamics_simulate.cpp:211-213` | read |
| Boost thrust | mass × input × (130 − damage) ÷ 100 × `12.f` × `boost_power`; shipped `boost_power = 0.800000` | 12 × 0.8 × 1.3 = 12.5 m/s² (1.27 g) at no damage | CU:504, CU:514, CFG:53 | derived |
| Boost fuel | `boost_type = 3` (always on); with fuel: 1 s per km, 2 to 11 s; `boost_add_sec = 0.100000` | – | CFG:49-54, CU:506-528 | read |
| Flip | a held input applies `20000.f` N·m of roll while the roll rate is under 2 rad/s | 20 kN·m; no automatic trigger | CU:479-487, CFG:67 | read |
| Rewind; reset | rewind runs the recording back at 5× speed; reset puts the car on the last checkpoint at rest | – | `src/vdrift/par.cpp:14-15`, `src/vdrift/car.cpp:412-425` | read |

Not in source: a skidpad figure, a drift rule, steering rate (not in the files read), any automatic rescue.

### A6. Trigger Rally

- Licence: GPL-2.0 (`doc/COPYING.txt:1-2`).
- Repository: SVN <https://svn.code.sf.net/p/trigger-rally/code/>, **revision 1049**, fetched file by file.
- Short names: PV = `src/PSim/vehicle.cpp`, TM = `src/include/terrainmap.h`, EV = `data/vehicles/evo_wrc/evo_wrc.vehicle`,
  MN = `src/Trigger/main.cpp`.

How it works: each wheel's friction force follows its slip velocity until it passes the wheel's normal force,
then it is cut back to normal force × the terrain's coefficient. The cap is on the two-dimensional force, so braking
and cornering share it.

> `float maxfriction = perpforce * mf_coef;` (Trigger Rally, `src/PSim/vehicle.cpp:1263`, GPL-2.0)

| Number | As written | SI / g | File:line | Kind |
|---|---|---|---|---|
| Grip by terrain | `RacingTarmac` 1.50, `CountryRoad` 1.20, `FineGravel` 0.90, `SlipperyRoad` 0.50, `Ice` 0.20 | 14.7 / 11.8 / 8.8 / 4.9 / 2.0 m/s² | TM:52-55, TM:63 | read |
| Mass | `mass="1400.0"` | 1400 kg | EV:9 | read |
| Steering lock | `steer="0.85"` | 0.85 rad = 48.7° | EV:65 | read |
| Key steering | the command grows as ½ × 8 × t² | 0.5 s to full lock | MN:873-874 | derived |
| Vehicle steering lag | `turnspeedrate` 10 | time constant 0.1 s | EV:38, PV:819 | derived |
| Flip threshold | the car's up axis has a vertical part of `0.1f` or less | tilted 84° or more | PV:832 | derived |
| Flip delay | `VEHICLE_UPSIDEDOWN_RESET_TIME 4` | 4 s | PV:42, PV:835 | read |
| Where it is put | position `+ vec3f(0.0f, 0.0f, 2.0f)`, heading kept | 2 m straight up | PV:732 | read |
| How it gets there | `VEHICLE_RESET_TIME 3`; then `reset_time = -2.0f` | eased over 3 s, at rest; 2 s before another reset | PV:40, PV:846-860 | read |

Not in source: 0 to 100 km/h, top speed, centre of mass height, drift, boost, grip against load or speed.

### A7. Rigs of Rods

- Licence: GPL-3.0-or-later (`COPYING:1-2`, `README.md:81`). Vehicles and terrains are mods outside the repository.
- Repository: <https://github.com/RigsOfRods/rigs-of-rods>, commit `c504904a72feeee01c0612449d50322e18e42ba8` (2026-11-21).
- A soft-body simulation: roll, flip and deformation come out of the mesh, so only two rows apply.

| Number | As written | SI / g | File:line | Kind |
|---|---|---|---|---|
| Asphalt ground model | `static friction coefficient = 1.2`, `sliding friction coefficient = 0.75`, `stribeck velocity = 6`, `hydrodynamic friction = 0.01` | static 1.2 (11.8 m/s²); 0.75 + 0.45 × e⁻¹ + 0.06 = 0.98 at 6 m/s of slip | `resources/skeleton/config/ground_models.cfg:49-54`, `source/main/physics/collision/Collisions.cpp:1330-1331` | read (0.98 derived) |
| Gravel; ice | 0.85 / 0.6; 0.3 / 0.2 | – | `…/ground_models.cfg:60-61`, `:87-88` | read |
| Wheel node factor | wheel width × `WHEEL_FRICTION_COEF = 2.0f` | a 0.25 m wheel halves the figure above | `source/main/physics/SimConstants.h:64`, `source/main/physics/ActorSpawner.cpp:5144` | read |
| Reset | player request only: rebuilt at the current position and heading, or at the spawn pose | no delay | `source/main/physics/Actor.cpp:1629-1646` | read |

Not in this repository: every per-vehicle number (mass, centre of mass, steering, engine).

### A8. Godot `VehicleBody3D`

- Licence: MIT (`LICENSE.txt:4`).
- Repository: <https://github.com/godotengine/godot>, commit `479151c185f1a4788df8ff3d89150cfab2619f8e` (2026-11-30).
- Short names: H = `scene/3d/physics/vehicle_body_3d.h`, C = `scene/3d/physics/vehicle_body_3d.cpp`,
  DB = `doc/classes/VehicleBody3D.xml`, DW = `doc/classes/VehicleWheel3D.xml`.

How it works: a port of Bullet's raycast vehicle. Each wheel may pass an impulse of up to suspension force × step ×
`friction_slip` (C:807). The test at C:814-819 is (0.5 × forward)² + (1.0 × side)² against that limit, so a wheel
carries twice as much along the car as across it. When a wheel is over, forward and side impulses are scaled back
together (C:822). Engine force is a force per traction wheel; brake is an impulse per wheel per step (C:789-795).

| Number | As written | SI / g | File:line | Kind |
|---|---|---|---|---|
| Wheel grip | default 10.5; "0.0 means no grip, 1.0 is normal grip" | lateral limit = `friction_slip` × wheel load: 1.0 g at the documented "normal" | H:97, DW:86-87 | read |
| Forward against side | `fwdFactor = 0.5`, `sideFactor` 1 | peak braking or drive = 2 × peak lateral | C:776-777 | derived |
| Brake | "For a vehicle with a mass set to 1000, try a value in the 25 - 30 range for hard braking" | 4 wheels × 25 to 30 × 60 steps/s ÷ 1000 kg = 6.0 to 7.2 m/s² (0.61 to 0.73 g) | DB:19, C:793, `doc/classes/ProjectSettings.xml:2736` | derived |
| Mass | default 40 | 40 kg (a placeholder) | DB:26 | read |
| Roll influence | default 0.1; the code multiplies the height of the side force by it, so 0 removes the roll moment. The doc sentence at DW:97 says the opposite | side force at 10 % of its height | H:109, C:866, DW:96-97 | read |
| Suspension | stiffness 5.88, maximum force 6000 | – | H:94, H:98 | read |

Not in source: acceleration, top speed, a steering rate, grip against speed or load, boost, any reset.

### A9. Bullet `btRaycastVehicle`

- Licence: zlib (`LICENSE.txt:2`).
- Repository: <https://github.com/bulletphysics/bullet3>, commit `d3afe76132fc76b0f9b2359cbaef47a3766e7fbb` (2026-10-09).
- Short names: RH = `src/BulletDynamics/Vehicle/btRaycastVehicle.h`, RC = `src/BulletDynamics/Vehicle/btRaycastVehicle.cpp`,
  FL = `examples/ForkLift/ForkLiftDemo.cpp`.

| Number | As written | SI / g | File:line | Kind |
|---|---|---|---|---|
| Wheel grip default | `m_frictionSlip(btScalar(10.5))` | 10.5 × wheel load | RH:45 | read |
| Forward against side | `fwdFactor = 0.5` | peak braking or drive = 2 × peak lateral | RC:548, RC:584 | derived |
| Demo wheel grip | `wheelFriction = 1000` | no tyre limit in practice | FL:204 | read |
| Demo mass and drive | 800; `maxEngineForce = 1000.f` on the two rear wheels | 2 × 1000 ÷ 800 = 2.5 m/s² (0.25 g) | FL:382, FL:196 | derived |
| Demo brake | `maxBreakingForce = 100.f` on the two rear wheels, an impulse per wheel per step | at 60 steps/s: 2 × 100 × 60 ÷ 800 = 15 m/s² (1.53 g). The step rate is the caller's; 60 is an assumption | FL:197, RC:568 | derived |
| Demo steering | `steeringClamp = 0.3f`; `steeringIncrement = 0.04f` per key event | 0.3 rad (17.2°) | FL:200-201 | read |
| Roll influence | demo 0.1 | side force at 10 % of its height | FL:208, RC:649 | read |

Not in source: top speed, grip against speed or load, drift, boost, any automatic reset.

### P1 and P2. Published tests of real cars

Rights: the magazine pages are copyrighted (facts only are used); the police reports are State of Michigan
publications hosted by the US Department of Justice; the NHTSA reports are US government works.

| Document | Where | Used for |
|---|---|---|
| Car and Driver, "Mazda MX-5 Miata" model page, panel "C/D Test Results and Specs" (2024 MX-5 RF Club) | <https://www.caranddriver.com/mazda/mx-5-miata> | P1 |
| Car and Driver, "Chevrolet Corvette" model page, same panel (2027 Corvette Stingray) | <https://www.caranddriver.com/chevrolet/corvette> | P1 |
| Car and Driver, "Toyota Camry" model page, same panel (2026 Camry Nightshade FWD; 2025 Camry XSE AWD) | <https://www.caranddriver.com/toyota/camry> | P2 |
| Michigan State Police, *2010 Model Year Police Vehicle Evaluation Program*, November 2009 (NCJ 233255) | <https://www.ojp.gov/pdffiles1/nij/nlectc/233255.pdf> | P2 |
| Michigan State Police, *2013 Model Year Police Vehicle Evaluation Program*, December 2012 (NCJ 240694) | <https://www.ojp.gov/pdffiles1/nij/240694.pdf> | P2 |
| Walz, *Trends in the Static Stability Factor of Passenger Cars, Light Trucks, and Vans*, NHTSA DOT HS 809 868, June 2005 | <https://crashstats.nhtsa.dot.gov/Api/Public/ViewPublication/809868> | P1, P2, P3 |

| Number | As printed | SI / g | Where | Kind |
|---|---|---|---|---|
| MX-5: roadholding; braking 70 to 0 mph and 100 to 0 mph | 0.90 g; 176 ft; 362 ft | 8.83 m/s²; 9.13 m/s² (0.93 g) and 9.06 m/s² (0.92 g) mean, from v² ÷ (2d) | panel rows "Roadholding", "Braking" | read; means derived |
| MX-5: 60 mph; top speed; curb weight | 5.5 sec; 139 mph; 2454 lb | 4.88 m/s² mean; 62.1 m/s (223.7 km/h); 1113 kg | panel | read |
| Corvette: roadholding; braking 70 to 0 and 100 to 0 mph | 1.02 g; 149 ft; 297 ft | 10.0 m/s²; 10.78 m/s² (1.10 g) and 11.04 m/s² (1.13 g) mean | panel | read; means derived |
| Corvette: 60 mph; top speed; curb weight | 2.7 sec; 183 mph (estimate); 3702 lb | 9.93 m/s² mean; 81.8 m/s (294.5 km/h); 1679 kg | panel | read |
| Camry FWD: roadholding; braking 70 to 0 mph | 0.87 g; 171 ft | 8.53 m/s²; 9.39 m/s² (0.96 g) mean | panel | read; mean derived |
| Camry FWD: 60 mph; top speed; curb weight | 7.0 sec; 115 mph (governed); 3585 lb | 3.83 m/s² mean; 51.4 m/s (185.1 km/h); 1626 kg | panel | read |
| Camry AWD: roadholding; braking 70 to 0 mph | 0.84 g; 182 ft | 8.83 m/s² (0.90 g) mean | panel | read; mean derived |
| Crown Victoria police, 4.6 L: braking | "OVERALL AVERAGE DECEL. RATE: 26.66 ft/s2" over twelve 60 to 0 mph stops with ABS; 145.2 ft from 60 mph | 8.13 m/s² (0.83 g) | 2010 report, PDF p. 38 | read |
| Crown Victoria police: 0 to 60 and 0 to 100 mph; top speed; test weight | 8.88 s; 23.73 s; 129 mph; 4144 lb | 3.02 m/s² mean; 57.7 m/s (207.6 km/h); 1880 kg | 2010 report, PDF p. 29 and p. 10 | read |
| Caprice police, 6.0 L: braking; 0 to 60 mph; top speed | 30.17 ft/s²; 6.03 s; 154 mph | 9.20 m/s² (0.94 g); 4.45 m/s² mean; 68.8 m/s (247.8 km/h) | 2013 report, PDF p. 61 and p. 47 | read |
| Static stability factor | Miata/MX-5 (1990 to 2003) 1.59; Corvette (1997 to 2003) 1.75; Crown Victoria (2001 to 2003) 1.51; Camry (2002 to 2003) 1.40 | the lateral g at which a rigid car starts to tip | DOT HS 809 868, PDF p. 25 to 30 | read |

The magazine times omit a one-foot rollout (0.2 to 0.3 s). Stopping-distance means include brake build-up, so the
peak is a little higher. The static stability factors are for older model years than the tests.

### P3. Tyre, rollover and rule data

| Document | Where |
|---|---|
| Byrdsong, *Investigation of the Effect of Wheel Braking on Side-Force Capability of a Pneumatic Tire*, NASA TN D-4602, 1968 (public domain) | <https://ntrs.nasa.gov/api/citations/19680015841/downloads/19680015841.pdf> |
| National Academies, *Guide for Pavement Friction*, NCHRP Web-Only Document 108, 2009, chapter 4 (© National Academies, free to read) | <https://nap.nationalacademies.org/read/23038/chapter/5> |
| 49 CFR 571.135, FMVSS 135, *Light vehicle brake systems*, 2023 edition (public domain) | <https://www.govinfo.gov/content/pkg/CFR-2023-title49-vol6/pdf/CFR-2023-title49-vol6-sec571-135.pdf> |
| 49 CFR 571.126, FMVSS 126, *Electronic stability control systems for light vehicles*, 2023 edition (public domain) | <https://www.govinfo.gov/content/pkg/CFR-2023-title49-vol6/pdf/CFR-2023-title49-vol6-sec571-126.pdf> |
| NHTSA compliance test reports for FMVSS 126: 126-DRI-20-002 (2020 Jaguar I-Pace) and 126-TRC-21-004 (2022 Toyota Highlander) | <https://static.nhtsa.gov/odi/ctr/9999/TRTR-646581-2020-001.pdf>, <https://static.nhtsa.gov/odi/ctr/9999/TRTR-647601-2021-001.pdf> |
| NHTSA, "Consumer Information Regulations … Rollover Prevention", 65 FR 34998, 1 June 2000 (public domain) | <https://www.govinfo.gov/content/pkg/FR-2000-06-01/html/00-13443.htm> |
| Forkenbrock and Garrott, *Testing the Dynamic Rollover Resistance of Two 15-Passenger Vans*, NHTSA DOT HS 809 704, 2004 | <https://rosap.ntl.bts.gov/view/dot/16484/dot_16484_DS1.pdf> |
| Wikipedia, "Tire load sensitivity" and "Weight transfer" (CC BY-SA 4.0; **tertiary**) | <https://en.wikipedia.org/wiki/Tire_load_sensitivity>, <https://en.wikipedia.org/wiki/Weight_transfer> |

| Number | As printed | SI / note | Where | Kind |
|---|---|---|---|---|
| Peak braking against peak cornering | the "maximum free-rolling side-force and maximum drag-force friction coefficients were equal" | ratio about 1.0; one 7.75 × 14 bias-ply car tyre, 1000 lbf (4.45 kN), 10 to 30 mph | NASA TN D-4602, p. 8 | read |
| Side force left at peak braking | "about 75 percent of the free-rolling value" dry; "about 50 percent" wet | – | NASA TN D-4602, p. 8 | read |
| Grip against speed | dry side-force coefficient "remained essentially the same" from 10 to 30 mph; wet "about one-half" of dry at 30 mph | 4.5 to 13.4 m/s only | NASA TN D-4602, p. 8 | read |
| Slip at peak; sliding grip | peak "between 10 and 20 percent slip"; the peak may exceed the sliding value by "up to 50 percent of the sliding value" | sliding is at least about 0.67 of peak | NCHRP W108, printed p. 22 (read from the page image) | read |
| Load sensitivity | 900 / 1350 / 1800 lbf give a peak coefficient of 1.10 / 1.08 / 0.97 | 4.0 / 6.0 / 8.0 kN; −12 % when the load doubles | Wikipedia table, attributed there to Milliken and Milliken, fig. 2.9 | read (tertiary) |
| Braking rule | from 100 km/h, stop in 70 m or less on a surface of peak friction 1.02 | 27.78² ÷ (2 × 70) = 5.51 m/s² (0.56 g) mean | FMVSS 135, S7.5.2(f) and S7.5.3(a) | derived |
| Steering rule | at 80 km/h, a 0.7 Hz steering input: at least 1.83 m of lateral displacement 1.07 s after it begins | – | FMVSS 126, S5.2.3 | read |
| Measured against that rule | I-Pace 3.13 to 3.33 m; Highlander 3.12 to 3.42 m; steering-wheel angle for 0.3 g at 80 km/h: 23.5° and 28.1° | 0.0128 and 0.0107 g per degree of steering wheel | the two compliance reports | read (per degree derived) |
| How fast a driver turns the wheel | a recovery manoeuvre uses "handwheel rates of 720 degrees per second", said to be within a real driver's ability | 12.6 rad/s at the steering wheel | DOT HS 809 704, p. 24 to 25 | read |
| Static stability factor | SSF = T ÷ (2H); fleet averages for model year 2003: 1.41 passenger cars, 1.17 SUVs; "equal to the lateral acceleration in g's at which rollover begins" for a rigid body | – | DOT HS 809 868, p. 3 and p. 8; 65 FR 34998 | read |
| Untripped rollover | "only 4.2 percent are untripped" | – | 65 FR 34998 | read |
| Load transfer | weight moved = acceleration × centre of mass height ÷ wheelbase × mass | lateral: track in place of wheelbase | Wikipedia, "Weight transfer" | read (tertiary) |

## Appendix B. Not read, not reached, still missing

**Repositories.** All nine named in the task were reached. Read in part only:

- Speed Dreams: the base data holds one car. The wider car set and the human-driver module were not read; four
  guessed repository names on the forge did not resolve.
- TORCS: `simuv3` not read. VDrift: only one track's surface file read. Stunt Rally 3: the tracks repository
  (the surface of its test track) not read. Rigs of Rods: vehicle and terrain mods are outside the repository.
- Stunt Rally 2.x (the older repository) was not read; version 3 was.

**Published sources not reached** (HTTP status from this environment):

- NHTSA, *The Pneumatic Tire* (DOT HS 810 561): www.nhtsa.gov 403; two mirrors 502 and 403. This is the right
  primary source for grip against load, slip and speed, and it is **not read**.
- michigan.gov (403; the two police reports were read from ojp.gov), fhwa.dot.gov (403), unece.org (403),
  trb.org (no connection), Forkenbrock and Elsasser's driver steering-capability report (no connection).
- Books named for further reading, **not read, no numbers taken**: Milliken and Milliken, *Race Car Vehicle
  Dynamics*; Gillespie, *Fundamentals of Vehicle Dynamics*; Pacejka, *Tire and Vehicle Dynamics*.

**Still missing.**

- A centre of mass height, as a direct number, for a real sports car and a real sedan (only the static stability
  factor was read).
- A measured table of tyre grip against load from a primary source; the one used is tertiary.
- Dry tyre grip against speed above 30 mph for a tyre alone.
- A step-steer yaw response time in seconds for a production car, a steering ratio and lock-to-lock turns.
- 0 to 100 km/h for the real cars (the sources print 0 to 60 mph), and acceleration and top speed for Speed
  Dreams, TORCS, VDrift and Trigger Rally (not stated in their files; nothing was simulated).
- An impact threshold for a flip: no source read flips a car by rule. Where cars flip (VDrift, Stunt Rally 3,
  Trigger Rally, Rigs of Rods) it comes out of the body physics.
- Fog City's numbers on the newer local copy, other than the two the owner measured.

**Weak spots in what was read.**

- SuperTuxKart's braking and launch figures and every "brake system" figure are arithmetic on numbers read from
  the files, not runs of the games.
- The pavement-friction guide was read from page images; the two figures used were checked against the image of
  printed page 22.
- Two tertiary rows (load sensitivity, the load-transfer formula) rest on Wikipedia.
- Car and Driver model pages change as new tests replace old ones; the figures are those shown on 2026-12-01.
