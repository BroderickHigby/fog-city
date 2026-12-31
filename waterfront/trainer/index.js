// Ride Fog City on a smart trainer (a Zwift Hub, KICKR, Neo or any FTMS / Cycling Power trainer) or on the bike with
// the keys or a controller.
//
//   Pedal to drive: the watts from the trainer drive the car. The game reckons the speed a road bike would hold for
//   those watts on the street's grade (ride.mjs) and the car goes that fast times the gear (Menu → Trainer: Real 1×,
//   Quick 2×, Rocket 3×). The controller still steers, brakes and does everything else.
//   On the bike (K, or Menu → Trainer → Ride the bike): the cab is put away and the player rides a road bike
//   (bike-model.js, bike-rider.js) at the bike's own speed. Without a trainer, the gas is 300 W and a boost 700 W.
//   The street's grade goes back to the trainer as resistance (FTMS simulation), as much of it as "Hills" says.
//
// main.js: const trainer = createTrainer({ scene, onBikeChange });
//   step():  input = trainer.drive(input, car, DT, { braking, allowed });
//   frame(): trainer.frame(dt, rendered.car, chassisObject); the cab view hidden while trainer.onBike().
// ?trainer=sim connects the simulated trainer at the start (tests and trying it out).
import { createTrainerLink, bluetoothMissing } from './bluetooth.mjs';
import { createSimTrainer } from './sim-trainer.mjs';
import { RIDER, GRADE, CAR_GEARS, DEFAULT_GEAR, DEFAULT_HILLS, EFFORT, refWatts, stepSpeed, legsDrive, stopTarget, easedStopBrake, legsThrottle, riderBrakes, driftSteer, easeBrake, NOS_OVER, holdBack, effortSpeed, effortTarget, emptyLog, logRide, kcal, miles, averageWatts, zone, ZONE_COLORS } from './ride.mjs';
import { raceTop, RACE_PACE } from './race-pace.mjs';
import { PAINTS, DEFAULT_PAINT } from './bike-model.js';
import { createTrainerHud } from './hud.js';
import { legsStart, legsGoing, startHint, focusAfterConnect } from './start.mjs';
import { createResistance, keptResistance } from './resistance.mjs';
import { createZwiftPad } from './zwift-pad.mjs';
import { createStrava, AUTH_KEY } from './strava.mjs';
import { whenAsked } from '../menu-starts/asked.mjs';

const STORE_KEY = 'fogcity.trainer.v1';
// (2: the game's speed by effort became the default, 2026-12-29: a stored 'quick', the old default, moves to it once)
const SPEED_VERSION = 2;
const LEGS_STOP_S = 0.6;      // s of 0 W before the legs count as stopped (a missed stroke or a dropped reading does not brake)
const AUTO_STEER_AFTER = 1.5;
const AUTO_STEER_AFTER_DRIFT = 0.5; // s: after a held drift lets go, the race steering catches the car sooner (MacBook test: a released drift ran into the wall) // s after the player's own steering lets go, the race steering takes the wheel again
const STALE_MS = 3000;          // no reading for this long: the legs have stopped (or the trainer went to sleep)
const KEY_WATTS = 300, BOOST_WATTS = 700;
export const BIKE_RIG = Object.freeze({ boom: 0.68, rise: 0.95, aim: 1.15, fast: false });
const FALL_S = 0.35; // s until a bike that lost its rider lies on its side

function load() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') ?? {}; } catch { return {}; }
}
function save(state) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); return true; } catch { return false; }
}

export function createTrainer({ scene, onBikeChange = () => {}, params = new URLSearchParams(location.search), menu = null, now = () => performance.now() } = {}) {
  const kept = load();
  const settings = {
    gear: CAR_GEARS[kept.gear] !== undefined && !(kept.gear === 'quick' && (kept.speedVersion ?? 1) < SPEED_VERSION) ? kept.gear : DEFAULT_GEAR,
    speedVersion: SPEED_VERSION,
    hills: Number.isFinite(kept.hills) ? kept.hills : DEFAULT_HILLS,
    massKg: Number.isFinite(kept.massKg) ? kept.massKg : RIDER.massKg,
    ftp: Number.isFinite(kept.ftp) ? kept.ftp : 250,
    // (false until the rider gives an FTP: the start screen's question, front.js, or Menu → Trainer. Until then the speed is
    // reckoned on EFFORT.defaultRef watts; once set it is not asked again)
    ftpSet: kept.ftpSet === true,
    autoSteer: kept.autoSteer !== false,
    clips: kept.clips !== false,
    paint: PAINTS[kept.paint] ? kept.paint : DEFAULT_PAINT,
    pedalToDrive: kept.pedalToDrive !== false,
    units: kept.units === 'km' ? 'km' : 'mi',
    ...keptResistance(kept), // (resistance.mjs: virtual gears or ERG, the D-pad's steps)
  };
  const readLifetime = (k) => ({ meters: Number(k.lifetime?.meters) || 0, seconds: Number(k.lifetime?.seconds) || 0, kj: Number(k.lifetime?.kj) || 0 });
  let lifetime = readLifetime(kept);
  // (only this tab's riding since its last save is added to what is stored: another tab's rides are not overwritten)
  let unsaved = { meters: 0, seconds: 0, kj: 0 };
  const persist = () => {
    const stored = readLifetime(load());
    const total = { meters: stored.meters + unsaved.meters, seconds: stored.seconds + unsaved.seconds, kj: stored.kj + unsaved.kj };
    // (a failed write keeps this tab's riding pending, for the next checkpoint)
    if (save({ ...settings, lifetime: total })) unsaved = { meters: 0, seconds: 0, kj: 0 };
    lifetime = total;
  };

  // ------------------------------------------------------------ Strava: each ride on a real trainer is recorded and sent
  const strava = globalThis.localStorage ? createStrava({ onChange: () => menuView?.refresh(), log: (...a) => console.warn(...a) }) : null;

  // ------------------------------------------------------------ short clips of the ride, for the rider's Strava (clips/)
  const forceClips = params.get('clips') === 'force'; // (tests: the simulated trainer, no Strava, any frame rate)
  let clips = null, clipsAsked = false, clipsAt = -Infinity, clipsOn = false;
  function loadClips() {
    if (clipsAsked || !globalThis.indexedDB) return;
    clipsAsked = true;
    import('../clips/index.js').then((m) => { clips = m.createClips({ force: forceClips, onChange: () => menuView?.refresh(), notice: (t) => hud.notice(t) }); menuView?.refresh(); }).catch((e) => console.warn('Clips unavailable', e));
  }
  /** Once a drawn frame (main.js): { canvas, dt, phase, left, speed }, or null when the player is not driving. Costs nothing without a trainer and Strava. */
  function film(f) {
    if (!f || !settings.clips) { clips?.stop(); clipsAt = -Infinity; return; }
    if (now() - clipsAt > 5000) { // (the look at the stored sign-in, now and then)
      clipsAt = now();
      clipsOn = forceClips ? Boolean(source()) : source() === 'trainer' && Boolean(strava?.view().connected);
      if (clipsOn) loadClips();
    }
    if (!clips) return;
    if (!clipsOn) { clips.stop(); return; }
    clips.frame({ ...f, ride: forceClips ? 'test' : strava.current()?.id ?? null, line: `Fog City   ${Math.round(watts)} W   ${Math.round(f.speed * 2.23694)} mph` });
  }

  // ------------------------------------------------------------ the readings
  const reading = { power: 0, cadence: 0, heartRate: 0, powerAt: -Infinity, cadenceAt: -Infinity, hrAt: -Infinity };
  const onSample = (s) => {
    const t = now();
    if (s.power !== undefined) { reading.power = Math.max(0, s.power); reading.powerAt = t; }
    if (s.cadence !== undefined) { reading.cadence = Math.max(0, s.cadence); reading.cadenceAt = t; }
    if (s.heartRate) { reading.heartRate = s.heartRate; reading.hrAt = t; }
  };
  let status = { state: 'idle', name: '', error: '', features: {} };
  const clearReadings = () => { reading.power = reading.cadence = 0; reading.powerAt = reading.cadenceAt = -Infinity; };
  const link = createTrainerLink({
    bluetooth: globalThis.navigator?.bluetooth, now,
    // (while the simulated trainer runs, it alone drives: a real trainer's readings are not mixed in; a strap's heart
    //  rate still is, since the simulator has none)
    onSample: (s) => { if (!sim || s.source === 'hr') onSample(s); },
    // (a new or returning connection starts from nothing: the last trainer's cadence must not ride along with this one)
    onStatus: (s) => { if (s.state === 'connecting' && !sim) clearReadings(); status = s; hud.status(statusLine()); menuView?.refresh(); showStart(); },
    log: (...a) => console.warn(...a),
  });
  link.setWeight(settings.massKg + RIDER.bikeKg);
  let sim = null;
  // The start screen's trainer row (front.js) works before the game has loaded: a trainer chosen there connects now,
  // and its button uses connectTrainer() from here on. Its FTP question lands in the settings.
  const adopt = (device) => { if (!device) return; stopSim(); globalThis.__fcTrainerChosen = null; link.connect(device).then(() => { menuView?.refresh(); showStart(); }); };
  globalThis.__fcTrainer = { connect: () => connectTrainer(), adopt };
  globalThis.addEventListener?.('fc-trainer-chosen', () => adopt(globalThis.__fcTrainerChosen));
  globalThis.addEventListener?.('fc-trainer-ftp', (e) => {
    const watts = Math.round(Number(e.detail?.watts ?? e.detail)); // ({ watts } from front.js; a bare number works too)
    if (!(watts >= 50 && watts <= 600)) return;
    settings.ftp = watts; settings.ftpSet = true;
    persist(); menuView?.refresh();
  });
  const source = () => (sim ? 'sim' : status.state === 'connected' || status.state === 'reconnecting' ? 'trainer' : null);
  // (a cadence-only sensor gives no watts: the keys and the trigger still pedal then)
  const powerSource = () => { const src = source(); return src === 'trainer' && !link.info().features.power ? null : src; };

  // ------------------------------------------------------------ the ride
  let stopAt = Infinity, zeroFor = 0, slowing = 0, lastSpeed = 0, riderBraking = false, street = 0, bike = false, bikeSpeed = 0, log = emptyLog(), sinceSave = 0, chaseHeld = 0, nosFloor = 0, blocked = 0, ridden = 0, grade = 0, watts = 0, cadence = 0;
  // the game's speed by effort: the smoothed watts, the speed asked for (m/s), the race steering and the player's own
  let smoothWatts = 0, target = 0, driftSide = 0, sinceDrift = Infinity, wantNow = 0, steering = 'you', ownSteerFor = Infinity, racePace = null;
  /** The hard watts the game's speed is reckoned against (ride.mjs refWatts): from the rider's FTP once set. */
  const refNow = () => refWatts(settings.ftpSet ? settings.ftp : 0);
  let view = null, viewLoading = null, crank = 0, roll = 0, lean = 0, steerShown = 0, fallen = 0;
  const rider = () => ({ ...RIDER, massKg: settings.massKg });

  function ensureView() {
    if (view || viewLoading || !scene) return viewLoading;
    viewLoading = import('./bike-view.js').then(({ createBikeView }) => createBikeView(scene, { paint: settings.paint }))
      .then((v) => { view = v; if (envMap) v.setReflection(envMap); v.setVisible(bike); return v; })
      .catch((e) => {
        // (no bike to draw: back in the cab, not an invisible player; K tries again)
        console.warn('Bike unavailable', e); viewLoading = null;
        setBike(false); hud.notice('The bike could not load. Try again from Menu → Trainer → Ride the bike.');
      });
    return viewLoading;
  }
  let envMap = null;

  function setBike(on) {
    on = Boolean(on);
    if (on === bike) return;
    bike = on;
    if (on) ensureView();
    view?.setVisible(on);
    onBikeChange(on);
    hud.setBike(on);
    menuView?.refresh();
  }

  /** The watts driving the ride now: the trainer's, else on the bike the gas (keys, trigger). */
  function pedalWatts(manual) {
    if (powerSource()) return now() - reading.powerAt < STALE_MS ? reading.power : 0;
    if (!bike) return null;
    const gas = Math.max(0, manual.throttle ?? 0);
    return gas * (manual.boost ? BOOST_WATTS : KEY_WATTS);
  }

  /**
   * One tick: takes the player's input and gives back the car's. `car` is the driven car (speed m/s, pitch rad).
   * `allowed`: false while something else holds the car (a menu, a card): the ride is not logged then.
   * `race` (main.js, while a race runs past Go): { pace (the course's), steer(cruise, { boost }) (the race driver's input
   * toward that top speed, race/autopilot.mjs, or null) }. In a race the legs set the car's top speed against the field
   * (race-pace.mjs), and with nobody steering, the race driver steers. `nos`: the player's NOS burst is firing now
   * (race.nos().firing): the legs then never brake the car back during the burst. `ride`: an outing's own ride
   * (hawk-hill/index.js): { real (the bike's own speed, not the game's), steer(car) (its line, for a rider hands off) }.
   */
  function drive(manual, car, dt, { allowed = true, race = null, nos = false, drift = false, ride = null } = {}) {
    // (after the finish the race's easy run-out is for a rider who lets the race steer; anyone else is in free drive, own gear)
    if (race?.after && !(settings.autoSteer && !bike)) race = null;
    // (drift: the drift button is held; the race's drift for a trainer rider is the street drift, race/index.js streetNos)
    const w = pedalWatts(manual);
    const src = powerSource(), sensor = source();
    watts = w ?? 0;
    cadence = sensor && now() - reading.cadenceAt < STALE_MS ? reading.cadence : !src && bike && watts > 0 ? 88 : 0;
    // the grade under the wheels, as much of it as the hills setting lets the legs feel
    street = Math.tan(car.pitch ?? 0);
    grade = Math.max(GRADE.min, Math.min(GRADE.max, street * settings.hills));
    racePace = null; steering = 'you';
    if (w === null || (!bike && (!settings.pedalToDrive || !src))) { smoothWatts = 0; target = 0; return manual; }
    // (an outing that asks for it, the Hawk Hill ride: the bike's own speed, as a road bike holds it for the watts and the grade)
    const effort = !ride?.real && (settings.gear === 'effort' || Boolean(race));
    // (an outing's own ride keeps gear 1 even off the bike: the Hawk Hill ride's "Back to the city" takes the rider off the
    //  bike a frame before the ride lets go, and the effort setting's gear 0 then divided the distance by zero: "NaN MILES")
    const gear = effort || bike || ride?.real ? 1 : CAR_GEARS[settings.gear];
    // the bike's own speed (the ride card, the log); a car held back (braking, a wall, the kerb) holds the bike back too
    bikeSpeed = stepSpeed(bikeSpeed, w, grade, dt, rider());
    const carSpeed = Math.max(0, car.speed ?? 0);
    const braking = riderBrakes(manual); // (in a race the brake is its own channel: LT, S, B; the legs' gas must not drown it)
    smoothWatts += (w - smoothWatts) * Math.min(1, dt / EFFORT.smooth);
    let want;
    if (effort) {
      // the game's speed by effort; the bike's own speed stays the bike's (only a car pinned in place rides no miles)
      const ref = refNow();
      want = race ? raceTop(smoothWatts, ref, { grade, pace: race.pace ?? 1, rider: rider() }) : effortSpeed(smoothWatts, ref, grade, rider());
      if (race) racePace = want;
      wantNow = want;
      target = braking ? Math.min(target, carSpeed) : effortTarget(target, want, dt, carSpeed);
      // (easing off: the smoothed watts lag the legs by a moment, so while the legs push less than that average they never ask
      //  the car up past its own speed; MacBook test 2026-12-30, 70 -> 95 mph at 120 W after a harder effort)
      if (w < smoothWatts && !braking) {
        const now = race ? raceTop(w, ref, { grade, pace: race.pace ?? 1, rider: rider() }) : effortSpeed(w, ref, grade, rider());
        target = Math.min(target, Math.max(now, carSpeed));
      }
      blocked = carSpeed < 0.5 && target > 1.5 ? blocked + dt : 0;
      ridden = blocked > 1 ? 0 : braking ? Math.min(bikeSpeed, carSpeed) : bikeSpeed;
      if (blocked > 1) target = Math.min(target, 1.2); // (the legs still ask for a creep, so steering away frees it)
    } else {
      ({ bikeSpeed, blocked, ridden } = holdBack(bikeSpeed, carSpeed, { gear, braking, dt, blocked }));
      target = Math.max(bikeSpeed * gear, nosFloor);
    }
    if (allowed) {
      log = logRide(log, { watts: w, speed: ridden, grade, dt });
      // (only a real trainer's riding is a ride for Strava: not the simulator, not the keys)
      if (src === 'trainer') strava?.tick({ watts: w, cadence, heartRate: now() - reading.hrAt < STALE_MS ? reading.heartRate : 0, speed: ridden, grade, dt, race: Boolean(race && !race.after), trainer: status.name || 'a smart trainer' });
      const add = { meters: ridden * dt, seconds: dt, kj: (w * dt) / 1000 };
      lifetime = { meters: lifetime.meters + add.meters, seconds: lifetime.seconds + add.seconds, kj: lifetime.kj + add.kj };
      unsaved = { meters: unsaved.meters + add.meters, seconds: unsaved.seconds + add.seconds, kj: unsaved.kj + add.kj };
      if ((sinceSave += dt) > 10) { sinceSave = 0; persist(); }
    }
    ownSteerFor = Math.abs(manual.steer ?? 0) > 0.12 ? 0 : ownSteerFor + dt;
    sinceDrift = drift ? 0 : sinceDrift + dt;
    const handsOff = ownSteerFor > (sinceDrift < 3 ? AUTO_STEER_AFTER_DRIFT : AUTO_STEER_AFTER) && !drift;
    zeroFor = w > 0 ? 0 : zeroFor + dt; // (counted under the rider's brake too, so letting go of it after a stop brings no gas)
    riderBraking = braking;
    // the controller's brake and reverse still win; the gas adds to the legs. In a race the brake is the rider's alone:
    // no pedal gas under it, and the race driver keeps steering a hands-off rider who only holds the brake (slow in, turn).
    if (braking && !(race?.steer && settings.autoSteer && !bike && handsOff && Math.abs(manual.steer ?? 0) <= 0.12)) return manual;
    // NOS on top of the legs: while a burst fires the car runs flat out and nothing brakes it back to the legs' speed;
    // afterwards the speed it gained fades at the legs' coast (effortTarget), so a burst is a clear, lasting push.
    // (stopped pedalling wins over a burst too: owner 2026-12-30, "at 0 watts ... not have any gas at all"; the MacBook test
    //  saw the race driver's boost carry a 0 W car from 70 to 125 mph)
    const legsOff = zeroFor >= LEGS_STOP_S;
    // (0 W this very tick: no gas and no boost at once, and a burst still burning ends now; only the stop brake waits
    //  LEGS_STOP_S, so a one-sample sensor blip costs a moment's coast, never a brake. MacBook test: 72 -> 104 mph after 0 W)
    const zeroNow = w <= 0 && !bike;
    if (nos && !bike && !legsOff && !zeroNow) { target = Math.max(target, carSpeed); nosFloor = carSpeed; }
    else nosFloor = Math.max(0, nosFloor - EFFORT.coast * dt); // (the legacy gears' target is set anew each tick: this floor fades the burst there too)
    // In a race with nobody steering (no controller, or hands off it for a moment), the race driver steers and plans the
    // bends; the legs' top speed is its cruise. The player's own steering takes the wheel back at once.
    // Stopped pedalling (owner, 2026-12-30: no gas at 0 W, "when I stop pedaling, it should brake"): no gas at all, and the
    // speed asked for falls from the car's own by EFFORT.stop, so the car brakes smoothly to a stop; pedalling again picks
    // up from the speed it still has (NOS is the player's own button). Watts decide, not cadence (176 W at 0 rpm was seen).
    // (a missed pedal stroke or a dropped reading is not stopping: only 0 W held for LEGS_STOP_S is)
    const stopped = legsOff;
    slowing += ((lastSpeed - carSpeed) / Math.max(dt, 1e-3) - slowing) * Math.min(1, dt / 0.15); lastSpeed = carSpeed;
    if (stopped) { stopAt = stopTarget(stopAt, carSpeed, dt); target = Math.min(target, stopAt); chaseHeld = 0; } else stopAt = Infinity;
    if (race?.steer && settings.autoSteer && !bike && handsOff) {
      // (a NOS burst under the race driver: it cruises flat out, so the burst is felt at any watts; MacBook test, 150 W)
      const cruise = nos && !zeroNow && !stopped ? Math.max(target, Math.min(carSpeed + 30, wantNow + NOS_OVER)) : target;
      // (past the burst's cap a feather of brake holds the boost's push off: race-driving.ts pushes only with no brake)
      const nosCap = nos && carSpeed > wantNow + NOS_OVER ? 0.04 : 0;
      const auto = race.steer(cruise, { boost: !stopped && !zeroNow && smoothWatts >= refNow() * RACE_PACE.push });
      if (auto) {
        steering = 'auto';
        // (stopped pedalling: no gas, and the legs' stop brake, under the race driver's steering too; at 0 W a burst still
        //  burning ends at once: the race's boost stops on a brake past 0.5)
        const stopBrake = Math.max(stopped && !drift ? easedStopBrake(legsDrive(carSpeed, target, 0, dt).brake, slowing, carSpeed) : 0, zeroNow && nos ? 0.55 : 0);
        const ease = !stopped && !nos && nosFloor <= wantNow ? easeBrake(carSpeed - wantNow) : 0;
        const brake = Math.max(ease, nosCap, braking ? Math.max(auto.brake ?? 0, manual.brake ?? 0, -(manual.throttle ?? 0)) : auto.brake ?? 0, stopBrake);
        return { ...manual, throttle: brake > 0 || zeroNow ? 0 : auto.throttle, brake, steer: auto.steer, drift: Boolean(auto.drift), boost: !zeroNow && !braking && Boolean(auto.boost || manual.boost) };
      }
    }
    if (braking) return manual;
    if (nos && !bike && !zeroNow && !((manual.brake ?? 0) > 0)) {
      if (effort && carSpeed > wantNow + NOS_OVER) return { ...manual, throttle: 0, brake: 0.04, boost: manual.boost }; // (the burst's cap: see NOS_OVER)
      return { ...manual, throttle: 1, brake: 0, boost: manual.boost };
    } // (the rider's brake still wins and ends the burst)
    const legs = legsDrive(carSpeed, target, stopped ? 0 : Math.max(w, 1), dt, chaseHeld);
    const c = stopped ? { ...legs, brake: easedStopBrake(legs.brake, slowing, carSpeed) } : legs;
    chaseHeld = c.held;
    // (in a race or a held drift the pedals never brake; stopping them still brakes in a race, as the owner asked)
    const pedal = legsThrottle(c, { carSpeed, race: Boolean(race) && !stopped, drifting: Boolean(drift), gas: src && !bike ? manual.throttle ?? 0 : 0 });
    // (well over the watts' speed, easing off: the legs' gentle brake, not in a held drift nor while a burst's speed fades)
    const ease = effort && !stopped && !drift && !bike && carSpeed > 1 && (manual.throttle ?? 0) <= 0.05 && nosFloor <= wantNow ? easeBrake(carSpeed - wantNow) : 0;
    const throttle = zeroNow ? Math.min(0, pedal) : ease > 0 ? Math.min(pedal, -ease) : pedal; // (0 W: no gas at all)
    // (at a crawl the legs' stop brake goes on the brake itself, never as a reverse: it holds the car on a descent)
    let brake = c.brake > 0 && carSpeed <= 1 ? Math.max(manual.brake ?? 0, c.brake) : manual.brake;
    if (zeroNow && nos) brake = Math.max(brake ?? 0, 0.55); // (ends a burst still burning: no gas at 0 W)
    // (a held drift in a race: the extra lock past its start is mostly taken out, so the drift keeps its speed: ride.mjs driftSteer)
    let steer = manual.steer;
    // (an outing with its own line, the Hawk Hill ride: hands off, the line steers, as the race driver does in a race)
    if (ride?.steer && settings.autoSteer && handsOff) { steer = ride.steer(car); steering = 'auto'; }
    else if (race && drift && !bike && (driftSide || carSpeed > 14) && carSpeed > 10) ({ steer, side: driftSide } = driftSteer(manual.steer ?? 0, driftSide));
    else driftSide = 0;
    return { ...manual, steer, throttle, brake, boost: bike || zeroNow ? false : manual.boost };
  }

  // ------------------------------------------------------------ resistance (resistance.mjs): the hill, gears or ERG
  const resistance = createResistance({ settings, link, bikeKg: RIDER.bikeKg, now,
    changed: (label) => { say(label); persist(); menuView?.refresh(); },
    onErg: (w) => sim?.set({ watts: w }) });
  let felt = 0;
  // (the ride HUD is hidden on the start screen: what a connect button has to say shows beside it too)
  let startNote = '';
  function say(text) { hud.status(text); startNote = text; showStart(); }
  // a Zwift controller (Ride, Click v2, Play): its buttons are a pad for the game, its shift buttons the gears
  const zwift = createZwiftPad({ bluetooth: globalThis.navigator?.bluetooth, onShift: (n) => resistance.shift(n), onStatus: (t) => say(t) });
  async function connectZwift() {
    const missing = bluetoothMissing();
    if (missing) { say(missing); return; }
    say('Choose your Zwift controller in the Bluetooth list (press a button on it to wake it)…');
    if (!(await zwift.connect()) && startNote.startsWith('Choose')) say('No Zwift controller chosen. Press a button on it to wake it, then try again.');
    showStart();
  }

  // ------------------------------------------------------------ drawing
  let pedalFor = 0, startFor = 0;
  /** `down`: the rider was thrown off the bike and is not back on it yet (main.js throwOut). */
  function frame(dt, car, chassis, { visible = true, hud: hudOn = true, down = false } = {}) {
    sim?.tick(dt);
    felt = resistance.frame(car, source() === 'trainer');
    // (the legs are going: a trainer's watts for a second and a half, e.g. for the next race; an easy spin is enough on the start screen)
    const legs = powerSource() && now() - reading.powerAt < STALE_MS ? reading.power : 0;
    pedalFor = legs > 60 ? pedalFor + dt : 0;
    startFor = legsGoing(startFor, legs, dt);
    showStartWatts(legs);
    hud.update({ watts, cadence, heartRate: now() - reading.hrAt < STALE_MS ? reading.heartRate : 0, speed: ridden, grade: felt, log, ftp: settings.ftp,
      units: settings.units, active: hudOn && (Boolean(source()) || bike), source: source(), carSpeed: Math.max(0, car?.speed ?? 0), gear: settings.gear === 'effort' ? 0 : bike ? 1 : CAR_GEARS[settings.gear], steering,
      resist: source() ? resistance.label() : '' });
    if (!bike || !view || !car) return;
    const speed = Math.hypot(car.speed ?? 0, car.lateral ?? 0) * Math.sign(car.speed ?? 0);
    roll += (speed * dt) / 0.3365;
    if (cadence > 0 && !down) crank += (cadence / 60) * Math.PI * 2 * dt; // (coasting, the cranks stand still: a freewheel)
    const wantLean = Math.max(-0.55, Math.min(0.55, Math.atan(((car.yawRate ?? 0) * speed) / 9.81)));
    lean += (wantLean - lean) * Math.min(1, dt * 6);
    steerShown += (Math.max(-0.5, Math.min(0.5, (car.steer ?? 0) * 0.55)) - steerShown) * Math.min(1, dt * 10);
    fallen = down ? Math.min(1, fallen + dt / FALL_S) : 0; // (it falls on its side, and stands again under its rider)
    view.update({ chassis, car, roll, crank, lean, steer: steerShown, visible, down: fallen,
      screen: { watts, speed: ridden, meters: log.meters, units: settings.units, cadence, color: ZONE_COLORS[zone(watts, settings.ftp) - 1] } });
  }

  // ------------------------------------------------------------ the HUD and the menu
  const hud = createTrainerHud({ parent: document.body });
  const statusLine = () => {
    if (sim) return 'Simulated trainer: set its watts below';
    if (status.state === 'connected') return `Connected: ${status.name}${status.features?.resistance ? ' · hills on the trainer' : ''}${status.heartRateName ? ' · ' + status.heartRateName : ''}`;
    if (status.state === 'connecting') return 'Connecting…';
    if (status.state === 'reconnecting') return 'Trainer dropped out: reconnecting…';
    if (status.state === 'error') return status.error;
    return bluetoothMissing() ?? 'Not connected';
  };
  let menuView = null;
  if (menu) {
    import('./menu.js').then(({ createTrainerMenu }) => {
      menuView = createTrainerMenu(menu, {
        settings, paints: PAINTS, gears: CAR_GEARS,
        status: statusLine, connected: () => source() === 'trainer', simulated: () => Boolean(sim), strap: () => Boolean(status.heartRateName), onBike: () => bike,
        simWatts: () => sim?.get().watts ?? 0,
        connect: () => connectTrainer(),
        heartRate: () => connectHeartRate(),
        disconnect: () => { link.disconnect(); stopSim(); menuView?.refresh(); },
        simulate: () => { startSim(); menuView?.refresh(); },
        setSimWatts: (w) => sim?.set({ watts: w }),
        toggleBike: () => setBike(!bike),
        change: (key, value) => {
          settings[key] = value;
          if (key === 'ftp') settings.ftpSet = true; // (the game's speed is reckoned on it from now on, ride.mjs refWatts)
          if (key === 'paint') view?.setPaint(value);
          // (the new share of the hills goes to the trainer at once, e.g. Off sends flat now)
          if (key === 'hills') { grade = Math.max(GRADE.min, Math.min(GRADE.max, street * value)); resistance.resend(); }
          if (key === 'massKg') link.setWeight(value + RIDER.bikeKg);
          persist();
          menuView?.refresh();
        },
        resetRide: () => { log = emptyLog(); strava?.finish(); },
        zwift: () => connectZwift(),
        setResist: (m) => resistance.setResist(m), setStyle: (st) => { resistance.setStyle(st); showStart(); }, shift: (n) => resistance.shift(n), resistLabel: () => resistance.label(),
        strava: strava && {
          view: () => ({ ...strava.view(settings.units), current: strava.current() }),
          connect: () => connectStrava(),
          disconnect: () => strava.disconnect(),
          finish: () => { if (!strava.finish()) hud.notice('Nothing to send yet: a ride needs a minute of pedalling.'); },
          sendEarlier: () => strava.sendEarlier(),
          skipEarlier: () => strava.skipEarlier(),
          retry: (id) => strava.retry(id),
          download: (id) => downloadRide(id),
          setCredentials: (id, secret) => strava.setCredentials(id, secret),
        },
        clips: () => { loadClips(); return clips; },
        totals: () => ({ ride: log, lifetime }),
      });
    }).catch((e) => console.warn('Trainer menu unavailable', e));
  }
  async function connectStrava() {
    // (no Strava app known: no window at all, the setup takes over)
    // (rare: the Worker asked at start has not answered yet. Once it has, the press is too old for a window, and the
    // game's own tab must never leave a drive, race or ride: the caller offers a second press instead)
    if (strava.knownApp() === null) {
      await strava.askApp();
      if (strava.knownApp()) { hud.notice('Strava is ready: press “Sign in to Strava now”.'); return 'ready'; }
    }
    if (strava.knownApp() === false) {
      hud.notice('Strava needs a one-time setup: Menu → Trainer → Strava shows the two-minute steps.');
      return false;
    }
    // (the window opens on the click itself, so no pop-up blocker stops it; the address follows)
    const win = globalThis.open?.('', 'fogcity-strava', 'width=560,height=780');
    const url = await strava.authorizeUrl(location.href);
    if (!url) {
      win?.close();
      // (Menu → Trainer → Strava opens the one-time setup itself, strava-setup.mjs)
      hud.notice('Strava needs a one-time setup: Menu → Trainer → Strava shows the two-minute steps.');
      return false;
    }
    if (!win) {
      // (a blocked window: the game stays where it is, nothing is lost)
      hud.notice('The browser blocked Strava’s window. Allow pop-ups for this site, then press again.');
      return 'blocked';
    }
    win.location.href = url;
    return true;
  }
  function downloadRide(id) {
    const tcx = strava.tcx(id);
    if (!tcx) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([tcx], { type: 'application/vnd.garmin.tcx+xml' }));
    a.download = `fog-city-ride-${id}.tcx`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }
  if (strava) {
    // (strava/index.html leaves Strava's answer in local storage, from its own window or, without a pop-up, before
    //  it comes back here)
    globalThis.addEventListener?.('storage', (e) => { if (e.key === AUTH_KEY && e.newValue) strava.completeAuth(); });
    globalThis.addEventListener?.('message', (e) => { if (e.origin === location.origin && e.data?.fogcityStrava) strava.completeAuth(); });
    // (nothing goes to Strava while somebody only looks at the first page, which may have begun the game. The lines inside are not set in: that keeps the change small)
    whenAsked(() => {
    // (what the totals held before rides were recorded one by one can go to Strava as one entry, Menu → Trainer; noted
    //  once the trainer is built, since noting it refreshes the menu)
    queueMicrotask(() => { strava.noteEarlier(lifetime); strava.checkIdle(); strava.askApp(); strava.completeAuth().then((done) => { if (!done) strava.sendWaiting(); }); });
    // (a ride ends five minutes after the legs stop, driving or not)
    setInterval(() => strava.checkIdle(), 15_000);
    });
  }

  async function connectTrainer() {
    const missing = bluetoothMissing();
    if (missing) { say(missing); return; }
    stopSim(); say('Choose your trainer in the Bluetooth list…');
    await link.connect();
    if (status.state === 'connected') startNote = '';
    else if (startNote.startsWith('Choose')) say(status.error || 'No trainer chosen. Pedal to wake it, close Zwift or the Wahoo app, then try again.');
    menuView?.refresh(); showStart();
    // (in the start screen's Options the controller's A then starts the drive; front.js does the same for its own row)
    if (startRow && status.state === 'connected') focusAfterConnect({ active: document.activeElement, button: startRow.querySelector('button'), body: document.body, next: document.getElementById('drive') })?.focus({ preventScroll: true });
  }

  // The start screen gets its own "Connect trainer": the Trainer menu opens only once driving, and pedalling on this
  // screen starts the drive (main.js).
  const startPanel = globalThis.document?.getElementById?.('start-panel');
  let startRow = null;
  if (startPanel) {
    startRow = document.createElement('div');
    startRow.className = 'trainer-start';
    startRow.style.cssText = 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:10px 0 4px;font-size:13px;color:#cfd8d4';
    startRow.innerHTML = '<button type="button" class="quiet" id="trainer-start-connect">Connect smart trainer</button>'
      + '<button type="button" class="quiet" id="trainer-start-hr">Connect heart rate</button>'
      + '<button type="button" class="quiet" id="trainer-start-zwift">Connect Zwift controller</button>'
      + '<label style="display:flex;gap:6px;align-items:center">Pedal feel <select id="trainer-start-style" aria-label="Pedal feel" style="height:40px;color:#f8f1df;background:#233337;border:1px solid #85928c77;border-radius:4px;font:inherit;font-size:14px;padding:0 8px">'
      + '<option value="spin">Spin: easy, fast cadence</option><option value="mixed">Mixed</option><option value="climb">Hill training</option></select></label><span id="trainer-start-status" aria-live="polite"></span>';
    // (the look of the start card's Garage and album buttons)
    for (const b of startRow.querySelectorAll('button')) b.style.cssText = 'height:40px;padding:0 16px;color:#f8f1df;background:#233337;border:1px solid #85928c77;border-radius:4px;font:inherit;font-size:14px;font-weight:600;cursor:pointer';
    // (above the keys row; menu-clean leaves a .trainer-start where it stands)
    const keysRow = startPanel.querySelector('.quick-keys');
    if (keysRow) keysRow.before(startRow); else startPanel.append(startRow);
    startRow.querySelector('#trainer-start-connect').addEventListener('click', () => connectTrainer());
    startRow.querySelector('#trainer-start-hr').addEventListener('click', () => connectHeartRate());
    startRow.querySelector('#trainer-start-zwift').addEventListener('click', () => connectZwift());
    startRow.querySelector('#trainer-start-style').addEventListener('change', (e) => { resistance.setStyle(e.target.value); menuView?.refresh(); });
    showStart();
  }
  // a heart rate strap (Chrome lists the straps it hears); kept apart from the trainer, which need not be connected
  async function connectHeartRate() {
    say('Choose your heart rate strap in the Bluetooth list…');
    const missing = bluetoothMissing();
    if (missing) { say(missing); return; }
    await link.connectHeartRate();
    say(status.heartRateName ? 'Heart rate: ' + status.heartRateName : 'No heart rate strap yet. Wear it (damp the pads so it wakes) and try again.');
    if (status.heartRateName && status.state === 'connected') startNote = ''; // (the trainer's line names the strap too)
    menuView?.refresh(); showStart();
  }
  function showStart() {
    if (!startRow) return;
    const on = source() === 'trainer';
    startRow.querySelector('#trainer-start-connect').textContent = on ? 'Connect another trainer' : 'Connect smart trainer';
    startRow.querySelector('#trainer-start-hr').textContent = status.heartRateName ? 'Heart rate: ' + status.heartRateName : 'Connect heart rate';
    const z = zwift.info();
    startRow.querySelector('#trainer-start-style').value = settings.style;
    startRow.querySelector('#trainer-start-zwift').textContent = z.connected ? 'Zwift: ' + z.names.join(' + ') : 'Connect Zwift controller';
    startRow.querySelector('span').textContent = startNote || (on ? statusLine() + ' · pedal to start' : status.state === 'idle' ? '' : statusLine()); // (a connect's own note first, e.g. a cancelled strap while the trainer rides)
    // (the start screen's own trainer row, front.js, says the same)
    globalThis.dispatchEvent?.(new CustomEvent('fc-trainer-status', { detail: { connected: on, name: status.name, text: startRow.querySelector('span').textContent } }));
  }

  // The live watts on the start screen, here and in front.js's row. (They stand outside the live regions: a screen reader
  // does not read each new number.)
  let startWatts = null, shownWatts = '';
  function showStartWatts(legs) {
    if (!startRow) return;
    if (!startWatts) { startWatts = document.createElement('b'); startWatts.className = 'trainer-live-watts'; startRow.append(startWatts); }
    const text = source() === 'trainer' ? startHint(legs) : '';
    if (text === shownWatts) return;
    shownWatts = text;
    for (const n of document.querySelectorAll('.trainer-live-watts')) n.textContent = text;
  }

  function startSim() {
    if (sim) return;
    // (the simulated trainer stands in for a real one: a connected trainer is let go, and its last readings with it)
    // (always: a dropped trainer's pending reconnect must not come back under the simulator)
    link.disconnectTrainer();
    clearReadings();
    sim = createSimTrainer({ onSample, now });
    hud.status(statusLine());
  }
  function stopSim() { if (sim) clearReadings(); sim = null; hud.status(statusLine()); }
  // (the totals since the last ten-second save are kept when the tab is hidden or closed. A tab in which nobody rode writes nothing: the
  // settings may have been changed in another one meanwhile, and here they are written with each change)
  const leaving = () => { if (unsaved.seconds > 0) persist(); strava?.saveCurrent(); };
  globalThis.addEventListener?.('pagehide', leaving);
  globalThis.document?.addEventListener?.('visibilitychange', () => { if (document.visibilityState === 'hidden') leaving(); });
  if (params.get('trainer') === 'sim') startSim();
  if (globalThis.__fcTrainerChosen) adopt(globalThis.__fcTrainerChosen); // (chosen on the start screen while the game loaded)
  if (params.get('bike') === '1') queueMicrotask(() => setBike(true));

  return {
    drive,
    frame,
    film,
    /** Tests: the clips. */
    clips: () => clips,
    onBike: () => bike,
    /** The rider has been pedalling for a second and a half. */
    pedalling: () => pedalFor > 1.5,
    /** The same with an easy spin: starts the drive from the start screen. (front.js's FTP question, when it is on the screen, asks for more) */
    startPedalling: () => legsStart({ spun: startFor, pushed: pedalFor, asking: startFor > 0 && Boolean(document.getElementById('trainer-front-ftp')?.getClientRects().length) }),
    watts: () => watts,
    /** A trainer or the simulator is connected (not only the keys on the bike). */
    connected: () => Boolean(powerSource()),
    /** m/s the legs ask of the car outside a race (effort speed, a little over so the car reaches it), or 0: race/car-step.mjs lifts the car's top to it. */
    legsTop: () => (!bike && racePace === null && smoothWatts > 0 && target > 0 ? target + 1 : 0),
    /** The ride card's what-to-do line (hud.js hint). */
    hint: (text) => hud.hint(text),
    setBike,
    toggleBike: () => setBike(!bike),
    /** The controller's D-pad up and down: harder and easier (virtual gears or ERG). main.js, each tick. */
    padShift: (pad, blocked = false) => resistance.pad(pad, Boolean(source()) && !blocked),
    /** A trainer rides: the D-pad's up and down are harder and easier (main.js leaves them to it). */
    dpad: () => Boolean(source()),
    setReflection(env) { envMap = env; view?.setReflection(env); },
    setWeather(weather) { view?.setWeather?.(weather); },
    /**
     * Quitting or leaving the game: ends the ride being recorded now (instead of five minutes after the pedals stop)
     * and sends every waiting ride to Strava. Resolves to what the player should be told: whether Strava is connected
     * on this computer, the ride just finished (null when there was none, or under a minute), and how many rides are
     * on Strava and still waiting. Rides stay in this browser until they are on Strava, also when the tab closes.
     */
    async saveRide() {
      if (!strava) return { connected: false, ride: null, sent: 0, waiting: 0 };
      persist();
      const ride = strava.finish();
      if (strava.view().connected) await strava.sendWaiting();
      const v = strava.view();
      return { connected: v.connected, athlete: v.athlete, ride: ride && { meters: ride.meters, seconds: Math.round((ride.last - ride.start) / 1000) },
        sent: v.rides.filter((r) => r.status === 'sent').length, waiting: v.rides.filter((r) => r.status !== 'sent').length };
    },
    /** Quit: ends the ride now and starts its upload (it waits in this browser when Strava is not connected). */
    endRide() {
      if (!strava) return { kept: false, connected: false };
      persist();
      const ride = strava.finish();
      const connected = strava.view().connected;
      if (connected) strava.sendWaiting();
      return { kept: Boolean(ride), connected };
    },
    /** Saves a ride as a TCX file for strava.com/upload ('current' = the ride being recorded). False when there is none. */
    downloadRide: (id) => (strava?.tcx(id) ? (downloadRide(id), true) : false),
    /** Opens Strava's sign-in (call it from a click or a button press, or the pop-up is blocked). False when no Strava app is known yet. */
    connectStrava: () => (strava ? connectStrava() : undefined),
    /** Strava's state and the ride being recorded (tests). */
    strava: () => (strava ? { ...strava.view(settings.units), current: strava.current() } : null),
    info: () => ({ source: source(), status: status.state, name: status.name, bike, watts, steering, legsStopped: zeroFor >= LEGS_STOP_S, holding: source() !== null && (zeroFor >= LEGS_STOP_S || riderBraking), racePace, smoothWatts, target, ref: refNow(), cadence, bikeSpeed, ridden, blocked, grade, settings: { ...settings },
      ride: { meters: log.meters, seconds: log.seconds, kcal: kcal(log), averageWatts: averageWatts(log), best: log.best }, lifetime: { ...lifetime }, viewReady: Boolean(view) }),
    /** Tests: the simulated trainer's watts and cadence. */
    simulate(next = {}) { startSim(); sim.set(next); },
    dispose() { persist(); link.disconnect(); },
  };
}
