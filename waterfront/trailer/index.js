// Trailer shots in the real game (owner's storyboard, 2026-11-30; review 2026-12-01): ?trailer=<id>[&angle=<name>]
// stages a shot (presets.mjs) and holds a camera on it. main.js makes one call, attachTrailer(ctx), with
//   ctx = { scene, camera, race, params, ground(x, z), parked (parked.mjs: its cars), traffic (its vehicles), streetLife (city street-life: its kerb cars), hydrants (roadside.js), get(): { mode, car, rendered (the drawn car pose), seconds,
//           simTick }, act: { chooseMode(mode), place({ x, z, heading, speed }) } }.
// Without ?trailer it does nothing.
//
// How it drives the game, with no hook beyond that call and hold-world.js's two reads in main.js:
//  - the camera: hold-world.js aim() puts the main camera on the rig's pose right after main.js's own view(), so the
//    city streams, loads and picks its LODs round the trailer camera (scene.onBeforeRender sets it again for the draw);
//  - no pop-in: before the first frame every shot walks the stream point over its whole path (the road the cars
//    drive and the camera's eye), waits until the city has settled at each point, comes back to the start and
//    waits again (phase 'preload', then 'ready');
//  - the taxi (drive shots): a virtual gamepad (navigator.getGamepads) read by main.js's own manualInput each sim
//    tick: the path driver (presets.mjs followPath), or under ?tune=race the drift driver (drift-line.mjs) with the
//    preset's own drift input track; every tick's input is kept (info().track);
//  - the wreck (dax-wreck): the race's own test hooks (?perf): the north course, the race autopilot with a lane of
//    ours, the six others and the street traffic off the course, and daxPin: Dax's car on the wreck (wreck.mjs),
//    which takes him out of the race. Sparks and debris: wreck-fx.js.
//  - the story: a car that wrecked in an earlier scene (presets.mjs outOfRace, or ?wrecked=dax) is off the course.
// The shot's clock is sim time (simTick; the race's tick for the wreck) for drive and race shots and the frame clock
// for aerial ones, so the capture script's film clock (__waterfront.film / tick) films it frame by frame.
// globalThis.__trailer: info(), roll() (start the shot now), pose() (the camera now).
// ?hold=1 waits for roll() (the capture script); otherwise the shot rolls 1 s after it is ready.
import * as T from 'three';
import { trailerFrom, cameraPose, followPath, padFor, driveStart, outOfRace, wreckPlan, preloadPoints, pathAhead } from './presets.mjs';
import { createFogBank } from './fog-bank.js';
import { createFogVolume } from './fog-volume.js';
import { createHoldWorld } from './hold-world.js';
import { driftInput, padForRace } from './drift-line.mjs';
import { simulateWreck, wreckAt, drawnPose, STUNT_WRECK } from './wreck.mjs';
import { createWreckStunt } from './stunt/wreck-stunt.js';
import { STUNT_CLIMB, CLEAR } from './stunt/wreck-dress.mjs';
import { createWreckFx } from './wreck-fx.js';
import { createWreckDriver } from './wreck-driver.js';
import { createWreckLamps } from './wreck-lamps.js';
import { restingSuspension } from '../suspension.mjs';
import { STUNT } from '../race/drift.mjs';
import { GO_TICK } from '../race/state.mjs';
import { createStartLights } from './start-lights.js';
import { createFinish } from './finish.js';

const CSS = `body.trailer > :not(#world){visibility:hidden!important}body.trailer{cursor:none}`;
// (&card=1, taxi-wins: the race's own banner and result card over the shot, larger for a film frame)
const CARD_CSS = `body.trailer #hud{display:block!important}body.trailer #race-count.banner,body.trailer #race-card:not([hidden]){visibility:visible!important}
body.trailer #race-card{zoom:1.15;top:36px;right:36px}body.trailer #race-count.banner{zoom:1.6;top:30%}body.trailer #race-actions,body.trailer #race-card-timer{display:none!important}
body.trailer #race-card-lines>div:nth-child(2){display:none}
@media (min-width:3000px){body.trailer #race-card{zoom:2.3;top:72px;right:72px}body.trailer #race-count.banner{zoom:3.2}}`;
// (the card's second row, "Gap", is the metres to Dax, who is off the course in this scene: left out of the trailer's card)
const HZ = 60;

export function attachTrailer(ctx) {
  const { scene, camera, race, params = new URLSearchParams(location.search), ground = null, parked = null, traffic = null, streetLife = null, hydrants = null, people = null, get, act } = ctx;
  const sel = trailerFrom(params);
  if (!sel) return null;
  const { id, preset, angle, rig } = sel;
  const style = document.createElement('style');
  style.id = 'trailer-css'; style.textContent = CSS + (preset.kind === 'finish' && params.get('card') === '1' ? CARD_CSS : '');
  document.head.append(style);
  document.body.classList.add('trailer');
  const shot = { phase: 'setup', rollTick: null, rollSeconds: null, rollRaceTick: null, t: 0, drawT: 0, readyAt: null,
    errors: [], notes: [], pose: null, input: null, track: [], preload: null, autoRoll: params.get('hold') !== '1' };
  const hold = createHoldWorld();
  const out = outOfRace(preset.scene, params);
  if (preset.tune && params.get('tune') !== preset.tune) shot.notes.push('this shot wants ?tune=' + preset.tune);
  // (an angle's own `fog` lays over the preset's; `volume: true` is the ray-marched bank, fog-volume.js: S05 v2)
  const fogOpts = preset.fog ? { ...preset.fog, ...(rig.fog ?? {}) } : null;
  const fog = !fogOpts ? null : fogOpts.volume ? createFogVolume(scene, fogOpts) : createFogBank(scene, { ...fogOpts, sun: preset.weather === 'morning' ? { azimuth: 82, elevation: 17 } : { azimuth: 232, elevation: 36 } });
  const groundAt = (x, z) => (ground ? ground(x, z) : 0);

  // ------------------------------------------------------------ the virtual gamepad (drive shots)
  const raceTune = preset.tune === 'race' && params.get('tune') === 'race';
  // (taxi-wins, kind 'finish': the race, its rivals on a script, the taxi's NOS and slide, the finish gantry: finish.js)
  const fin = preset.kind === 'finish' ? createFinish({ scene, race, preset, groundAt, shot, get }) : null;
  if (preset.kind === 'drive' || preset.kind === 'finish') {
    const buttons = Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false }));
    const pad = { id: 'trailer driver', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons, vibrationActuator: null };
    let lastTick = -1, lastPad = null;
    const refresh = () => {
      const g = get();
      let input;
      if (fin && (shot.phase === 'rolling' || shot.phase === 'done') && g.mode === 'driver') {
        input = fin.input(g.car, (g.simTick - shot.rollTick) / HZ);
        if (g.simTick !== lastTick) { lastTick = g.simTick; shot.track.push([g.simTick - shot.rollTick, +input.throttle.toFixed(3), +input.steer.toFixed(3), +input.brake.toFixed(3), input.drift ? 1 : 0, input.boost ? 1 : 0]); }
      } else if (shot.phase === 'rolling' && g.mode === 'driver') {
        input = raceTune && preset.drift ? driftInput(g.car, { path: preset.path, want: preset.want, keys: preset.drift.keys, state: shot.driftState }) : { ...followPath(g.car, preset.path, preset.want), drift: false };
        // (the take's input track: one row a sim tick)
        if (g.simTick !== lastTick) { lastTick = g.simTick; shot.track.push([g.simTick - shot.rollTick, +input.throttle.toFixed(3), +input.steer.toFixed(3), +input.brake.toFixed(3), input.drift ? 1 : 0]); }
      } else if (shot.phase === 'done') input = { throttle: 0, steer: 0, brake: .6, drift: false };
      // (waiting: under the race key map a held brake turns into reverse after 0.3 s, so the pad is let go there)
      else input = raceTune ? { throttle: 0, steer: 0, brake: 0, drift: false } : { throttle: 0, steer: 0, brake: 1, drift: false };
      shot.input = input;
      const p = raceTune ? padForRace(input) : padFor(input);
      pad.axes = p.axes;
      for (let i = 0; i < buttons.length; i++) { const v = p.buttons[i] ?? 0; buttons[i] = { value: v, pressed: v > .5, touched: v > 0 }; }
      pad.timestamp++;
      return (lastPad = pad);
    };
    try {
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [refresh(), null, null, null] });
    } catch (error) { shot.errors.push('gamepad: ' + error.message); }
  }

  // ------------------------------------------------------------ the wreck (dax-wreck)
  let sim = null, plan = null, wfx = null, driver = null, lamps = null, wstunt = null, startLights = null;
  // (&stunt=1: the stunt layer, trailer/stunt/: the roll slows hit by hit, parts and glass come off, dust; trailer only)
  const stuntOn = params.get('stunt') === '1' && preset.kind === 'wreck';
  const road = (a, c) => { const p = race.test({ routeAt: [a, c] }); return p && { x: p.x, z: p.z, heading: p.heading, y: groundAt(p.x, p.z) }; };
  const raceTick = () => race.info().tick;
  function wreckTime(tick) { return shot.rollRaceTick === null ? 0 : Math.max(0, (tick - shot.rollRaceTick) / HZ); }
  function daxPin(tick, drawn = false) {
    const t = wreckTime(tick);
    const w = wreckAt(sim, t), r = road(w.a, w.c);
    const d = drawnPose(w, r, r.y);
    if (drawn) shot.drawT = t; // (a drawn frame, between ticks: the time the fx and the camera use)
    return { car: d.car, susp: { ...restingSuspension(), offset: d.offset, roll: d.roll, pitch: d.pitch, atRest: false } };
  }
  function laneFor(car, pos) { return plan ? plan.lane(pos.s) : null; }
  async function stageWreck() {
    race.test({ field: false });
    race.test({ trafficClear: true });
    race.test({ quiet: true });
    sim = simulateWreck({ seed: preset.wreck.seed, a0: preset.wreck.s0, lane: preset.wreck.lane ?? -3.6, ...(stuntOn ? STUNT_WRECK : {}) });
    plan = wreckPlan(preset, sim);
    race.test({ daxPin });
    wfx = createWreckFx(scene, sim, (a, c) => road(a, c), { seed: preset.wreck.seed, parts: stuntOn });
    if (stuntOn) { wstunt = createWreckStunt({ scene, camera, sim, place: (a, c) => road(a, c), race, seed: preset.wreck.seed, mirrorsAt: wfx.mirrorsAt }); shot.notes.push('stunt layer (trailer only)'); }
    // Dax belted in his seat through the roll, then out of his window, unhurt and angry (wreck-driver.js); the lamps (wreck-lamps.js)
    const rest = wreckAt(sim, sim.restAt + 1), rr = road(rest.a, rest.c), ahead = road(rest.a + 10, preset.taxi.lane);
    // (stunt take, wreck test 2: he gets out on the side of the near camera, sooner, and throws up his hands first)
    const nearEye = stuntOn && preset.angles.near ? road(preset.angles.near.eye[0], preset.angles.near.eye[1]) : null;
    driver = createWreckDriver({ scene, race, sim, restCar: drawnPose(rest, rr, rr.y).car, groundAt, look: ahead.heading, ...(stuntOn ? { climb: STUNT_CLIMB, toward: nearEye } : {}) });
    lamps = createWreckLamps({ scene, sim, groundAt, taxi: preset.lamps?.taxi ?? 1, pools: preset.lamps?.pools ?? 1 });
    // (a camera's own soft fill on Dax, rig.fill: the Dax camera of the stunt take only; staged with the wreck, so its
    // programs are made before the first frame)
    if (stuntOn && rig.fill) {
      const F = rig.fill;
      shot.fill = new T.SpotLight(0xffe2c6, F.intensity, F.distance ?? 16, F.angle ?? .5, F.penumbra ?? 1, 2);
      shot.fill.name = 'trailer-dax-fill'; shot.fill.castShadow = false;
      scene.add(shot.fill, shot.fill.target);
    }
    // (the taxi waits at its start with no driver until the roll: the set-up ticks on a little after the staging)
    race.test({ autopilot: null });
    placeTaxi(0);
    shot.parkedCleared = clearParked();
    clearPeople();
  }
  // (stunt take, wreck test 2 item 6: the ground round the roll path, from the kerb clip to the rest point, every 3 m)
  function wreckZones(r) {
    if (!stuntOn || !sim) return [];
    const out = [];
    let last = null;
    for (const f of sim.frames) {
      if (f.t < sim.clipAt - .3 || f.t > sim.restAt + .1) continue;
      if (last && Math.hypot(f.a - last.a, f.c - last.c) < 3) continue;
      last = f;
      const p = road(f.a, f.c);
      out.push({ x: p.x, z: p.z, r });
    }
    return out;
  }
  /** Walkers (the promenade's crowd) near the roll path: off the map for the take (before the first frame; nobody pops). */
  function clearPeople() {
    const list = people?.state?.people;
    if (!list || !(stuntOn || fin)) return 0;
    // (taxi-wins: nobody stands at a fixed lens or just in front of it)
    const zones = fin ? fin.peopleZones(rig) : wreckZones(CLEAR.radius + CLEAR.margin);
    let n = 0;
    for (const w of list) {
      if (w.onFare || w.x > 5e4) continue;
      if (!zones.some((q) => Math.hypot(q.x - w.x, q.z - w.z) < q.r)) continue;
      w.x += 1e5; w.z += 1e5; n++;
    }
    shot.peopleCleared = (shot.peopleCleared ?? 0) + n;
    return n;
  }
  function placeTaxi(speed = preset.taxi.speed) {
    const p = road(plan.taxiS0, preset.taxi.lane);
    act.place({ x: p.x, z: p.z, heading: p.heading, speed });
  }

  // ------------------------------------------------------------ parked cars out of the way
  // A drift swings wide into the parking lane: parked cars within `clear` m of the line the taxi drives (and 9 m of a
  // fixed camera, none in front of the lens) are moved off the map for the take, as the race moves street traffic (race/index.js clearCourse).
  /** The ground the shot's cars drive over: points every 2 to 3 m (the drive path, or the race route's lanes for the wreck). */
  function lineOfShot(step = 2) {
    const out = [];
    if (fin) out.push(...fin.line(step));
    else if (preset.kind === 'drive') {
      const from = preset.start.along - 10, to = from + preset.duration * preset.want * 1.3;
      for (let a = from; a <= to; a += step) out.push(pathAhead(preset.path, preset.path[0][0], preset.path[0][1], a));
    } else if (preset.kind === 'start') {
      for (let a = preset.grid.start - 40; a <= preset.grid.start + (preset.grid.ahead ?? 160); a += step * 1.5) for (const c of [-4, 0, 4]) out.push(road(a, c));
    } else if (preset.kind === 'wreck' && plan) {
      for (let a = plan.taxiS0 - 20; a <= plan.taxiS0 + preset.duration * 33; a += step * 1.5) for (const c of [-4.5, -.5, 2.5]) out.push(road(a, c));
    }
    return out;
  }
  function clearParked() {
    if (!parked?.cars) return 0;
    const line = lineOfShot(), r = preset.clear ?? 6.5;
    if (!line.length) return 0;
    const eye0 = rig.kind === 'fixed' ? rig.eye : rig.kind === 'keys' || rig.kind === 'spline' ? rig.keys[rig.keys.length - 1].eye : null, eye = eye0;
    // (hydrants: a few data points stand in the carriageway; none drawn on the cars' line)
    hydrants?.keepOut?.(line.filter((_, i) => i % 2 === 0).map((p) => ({ x: p.x, z: p.z, r: 4 })));
    // (the city's own kerb cars, street-life: none on the line)
    // (a preset's own `clearZones` [[x, z, r]]: kerb cars in front of a long lens; smoke-2)
    const zones = (preset.clearZones ?? []).map(([x, z, zr]) => ({ x, z, r: zr }));
    streetLife?.keepOut?.([...line.filter((_, i) => i % 2 === 0).map((p) => ({ x: p.x, z: p.z, r })), ...(eye0 ? [{ x: eye0[0], z: eye0[2], r: 9 }] : []), ...zones]);
    // (a preset's own `clearProps` [[x, z, r]]: a litter bin or bench the slide would knock over (street-furniture-layer
    // keepOut, found through the scene: main.js passes no layer); drift-takes-1, trailer verdict 2 fault 3)
    const props = [...(preset.clearProps ?? []).map(([x, z, pr]) => ({ x, z, r: pr })), ...wreckZones(CLEAR.radius)];
    if (props.length) scene.getObjectByName('street-furniture')?.userData.keepOut?.(props);
    let n = 0;
    for (const v of parked.cars) {
      const c = v.state;
      if (v.taken || !c) continue;
      const near = line.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < r) || (eye && Math.hypot(eye[0] - c.x, eye[2] - c.z) < 9) || zones.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < q.r);
      if (!near) continue;
      v.state = { ...c, x: c.x + 1e5, z: c.z + 1e5, speed: 0, lateral: 0, yawRate: 0 };
      v.home = v.state; v.awake = false; n++;
    }
    return n;
  }
  // Street traffic on the shot's line: off the map while the shot is set up and rolls (each frame: the traffic
  // system brings cars in as the camera moves). Only cars more than 45 m from the camera, so none vanishes in front of it.
  let corridor = null;
  function clearTraffic(eye) {
    if (!traffic?.vehicles) return 0;
    corridor ??= lineOfShot(3);
    if (!corridor.length) { corridor = null; return 0; }
    let n = 0;
    for (const v of traffic.vehicles) {
      const c = v.state;
      if (!c || v.taken || !v.active || c.x > 5e4) continue;
      if (eye && Math.hypot(eye[0] - c.x, eye[2] - c.z) < 45) continue;
      if (!corridor.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < 12)) continue;
      v.state = { ...c, x: c.x + 1e5, z: c.z + 1e5, speed: 0, lateral: 0, yawRate: 0 };
      v.active = false; n++;
    }
    shot.trafficCleared = (shot.trafficCleared ?? 0) + n;
    return n;
  }

  // ------------------------------------------------------------ set-up
  const waitFor = (test, ms = 60000) => new Promise((resolve, reject) => {
    const t0 = Date.now();
    const poll = () => { try { if (test()) return resolve(true); } catch {} if (Date.now() - t0 > ms) return reject(Error('timed out')); setTimeout(poll, 100); };
    poll();
  });
  const settled = () => Boolean(globalThis.__waterfront?.info?.().cityLoad?.settled);
  async function setup() {
    const drive = document.getElementById('drive');
    if (preset.kind !== 'aerial') {
      await waitFor(() => drive && !drive.disabled, 240000);
      act.chooseMode('driver');
      await waitFor(() => get().mode === 'driver', 20000);
      if (out.includes('dax')) { race.test({ daxGone: true }); shot.notes.push('dax is out of the race (it wrecked in an earlier scene)'); }
    }
    if (preset.kind === 'drive') {
      // (a drift preset's stunt tune, race/drift.mjs STUNT: only for this take; the game's own drift never has it)
      if (raceTune && preset.stunt) { race.test({ stunt: preset.stunt === true ? STUNT : preset.stunt }); shot.notes.push('stunt tune (trailer only)'); }
      act.place({ ...driveStart(preset), speed: 0 });
      shot.parkedCleared = clearParked();
    } else if (preset.kind === 'start') {
      // (the race start at the Ferry Building, drift-takes-2: the north course's field on a grid whose line is at
      // grid.start, held there (race gridHold) until the shot lets the countdown run; every car's launch smokes
      // (launchBurn); the boost cells and arrows hidden; the street traffic off the course; the start lights over the line)
      race.test({ quiet: true });
      race.test({ trafficClear: true });
      race.test({ gridHold: true });
      race.test({ gridStart: preset.grid.start });
      race.test({ launchBurn: preset.burn ?? { seconds: 1.6 } });
      race.test({ course: preset.course ?? 'north' });
      shot.auto = { race: true, cruise: preset.grid.cruise ?? 40, boost: false, drift: false };
      race.test({ autopilot: shot.auto });
      shot.phase = 'grid';
      await waitFor(() => race.info().phase === 'grid', 120000);
      startLights = createStartLights(scene, { place: road, at: preset.grid.start, ...(preset.lights ?? {}) });
      shot.parkedCleared = clearParked();
    } else if (preset.kind === 'finish') {
      shot.phase = 'grid';
      await fin.stage();
      shot.parkedCleared = clearParked();
      clearPeople();
    } else if (preset.kind === 'wreck') {
      race.test({ course: preset.course });
      shot.auto = { race: true, cruise: preset.taxi.cruise, boost: false, drift: false, lane: laneFor };
      race.test({ autopilot: shot.auto });
      // (the race runs to its own start: the capture ticks the countdown; then the shot is staged)
      shot.phase = 'grid';
      await waitFor(() => race.info().phase === 'racing', 600000);
      await stageWreck();
    }
    // No pop-in: the city loaded round the whole shot, then back at the start.
    shot.phase = 'preload';
    const pts = fin ? fin.preload(rig) : preloadPoints(preset, rig, { road, car: get().car });
    shot.preload = await hold.preload(pts, { settled, look: groundAt });
    if (preset.kind === 'drive') act.place({ ...driveStart(preset), speed: 0 });
    if (fin) fin.placeTaxi(act);
    if (preset.kind === 'wreck') { race.test({ autopilot: null }); placeTaxi(0); }
    hold.setAim(aim);
    shot.preload.back = await hold.settle({ settled, least: 45 });
    shot.phase = 'ready';
    shot.readyAt = Date.now();
    if (shot.autoRoll) setTimeout(() => { if (shot.phase === 'ready') roll(); }, 1000);
  }
  function roll() {
    if (shot.phase !== 'ready') return false;
    const g = get();
    if (preset.kind === 'drive') act.place(driveStart(preset));
    if (preset.kind === 'wreck') { race.test({ autopilot: shot.auto }); placeTaxi(); shot.rollRaceTick = raceTick(); clearPeople(); }
    if (preset.kind === 'start') shot.rollRaceTick = raceTick();
    if (fin) { fin.placeTaxi(act); fin.roll(); shot.rollRaceTick = raceTick(); clearPeople(); }
    shot.phase = 'rolling';
    shot.rollTick = g.simTick;
    shot.rollSeconds = g.seconds;
    shot.track = [];
    shot.driftState = { released: new Set() };
    return true;
  }
  setup().catch((error) => { shot.errors.push(String(error.message ?? error)); console.warn('Trailer set-up', error); });

  // ------------------------------------------------------------ the camera
  function shotTime(g) {
    if (shot.phase !== 'rolling' && shot.phase !== 'done') return 0;
    if (preset.kind === 'aerial') return g.seconds - shot.rollSeconds;
    if (preset.kind === 'wreck') return shot.drawT;
    return (g.simTick - shot.rollTick) / HZ;
  }
  function poseNow() {
    const g = get();
    shot.t = shotTime(g);
    if (shot.phase === 'rolling' && shot.t >= preset.duration) shot.phase = 'done';
    // (the race start: the countdown runs from here, so Go comes at preset.go s of shot time)
    if (preset.kind === 'start' && shot.phase === 'rolling' && !shot.released && shot.t >= preset.go - GO_TICK / HZ) { race.test({ gridHold: false }); shot.released = shot.t; }
    const car = g.rendered ?? g.car;
    let dax = null;
    if (sim) { const w = wreckAt(sim, shot.t), r = road(w.a, w.c); dax = { ...drawnPose(w, r, r.y).car }; }
    const fixedHeading = preset.kind === 'drive' ? driveStart(preset).heading : (dax ?? car).heading;
    // (the way the car is travelling, not where it points: through a drift the camera stays on the car's line and the
    // car swings sideways in the frame; the road's own way when it stands. The path's segment headings step.)
    let pathHeading = null;
    if (preset.kind === 'drive') {
      const v = Math.hypot(car.speed ?? 0, car.lateral ?? 0), h = car.heading;
      const want = v > 2 ? Math.atan2(Math.sin(h) * car.speed + Math.cos(h) * (car.lateral ?? 0), -(-Math.cos(h) * car.speed + Math.sin(h) * (car.lateral ?? 0))) : pathAhead(preset.path, car.x, car.z, 4).heading;
      // (eased over 0.15 s of shot time, as a camera operator follows: the slide's first kick does not jolt the frame)
      const dt = Math.max(0, shot.t - (shot.camT ?? shot.t));
      shot.camH = shot.camH === undefined || dt <= 0 && shot.t === 0 ? want : shot.camH + Math.atan2(Math.sin(want - shot.camH), Math.cos(want - shot.camH)) * (1 - Math.exp(-dt / .15));
      shot.camT = shot.t;
      pathHeading = shot.camH;
    }
    // (taxi-wins: the shot's own line's heading at the subject (the route's jumps at the crossings), and the pack)
    let pack = null;
    if (fin) { pack = fin.pack(); pathHeading = fin.headingAt(rig.subject === 'pack' && pack ? pack : car); }
    // (the Dax camera, stunt take: the lens on Dax himself, eased over 0.25 s of shot time so his hand-over from the seat is smooth)
    let man = null;
    if (rig.aimMan && driver?.manAt) {
      const m = driver.manAt(shot.t), dt = Math.max(0, shot.t - (shot.manT ?? shot.t)), k = shot.man ? 1 - Math.exp(-dt / .25) : 1;
      shot.man = shot.man ? { x: shot.man.x + (m.x - shot.man.x) * k, y: shot.man.y + (m.y - shot.man.y) * k, z: shot.man.z + (m.z - shot.man.z) * k } : { x: m.x, y: m.y, z: m.z };
      shot.manT = shot.t; man = shot.man;
    }
    return cameraPose(rig, { t: Math.min(shot.t, preset.duration), car, dax, man, pack, fixedHeading, pathHeading, ground, road: (a, c) => road(a, c) }, preset.duration);
  }
  function apply(p) {
    camera.position.set(p.eye[0], p.eye[1], p.eye[2]);
    camera.up.set(0, 1, 0);
    camera.lookAt(p.target[0], p.target[1], p.target[2]);
    if (Math.abs(camera.fov - p.fov) > 1e-3) { camera.fov = p.fov; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld();
  }
  const live = () => (preset.kind === 'aerial' ? true : ['ready', 'rolling', 'done'].includes(shot.phase) && get().mode === 'driver');
  function aim(cam) {
    if (cam !== camera || !live()) return;
    const p = poseNow();
    shot.pose = p;
    apply(p);
    hold.setFocus({ x: p.eye[0], z: p.eye[2] });
    clearTraffic(shot.phase === 'ready' ? null : p.eye);
    // (an aerial shot also moves the game's survey viewer, ?perf)
    if (preset.kind === 'aerial') globalThis.__waterfront?.reviewPose?.([...p.eye, ...p.target, p.fov]);
  }
  const before = scene.onBeforeRender;
  scene.onBeforeRender = function (renderer, s, cam, target) {
    // (the wreck's lamps and its driver first: the wet road's mirror pass in `before` then sees this frame's lights)
    if (cam === camera && !target && sim && live() && shot.phase !== 'preload') {
      try {
        const g = get(), tw = shotTime(g), w = wreckAt(sim, tw), r = road(w.a, w.c);
        lamps?.update(tw, drawnPose(w, r, r.y).car, g.rendered ?? g.car);
        driver?.update(tw);
      } catch (error) { if (shot.errors.length < 5) shot.errors.push('wreck: ' + error.message); }
    }
    before?.call(this, renderer, s, cam, target);
    if (cam !== camera || target || !live() || shot.phase === 'preload') return;
    try {
      const p = poseNow();
      shot.pose = p;
      wfx?.update(shot.t);
      wstunt?.update(shot.t);
      if (startLights) { const r = race.info(); startLights.update(r.phase, r.t); }
      fin?.frame(shot.t);
      apply(p);
      fog?.update(get().seconds, camera);
      if (shot.fill) {
        // (beside and over the lens, on the camera's target: Dax himself with aimMan)
        const F = rig.fill, ex = p.target[0] - p.eye[0], ez = p.target[2] - p.eye[2], n = Math.hypot(ex, ez) || 1;
        shot.fill.position.set(p.eye[0] - ez / n * F.side, p.eye[1] + F.up, p.eye[2] + ex / n * F.side);
        shot.fill.target.position.set(p.target[0], p.target[1], p.target[2]);
        shot.fill.target.updateMatrixWorld();
      }
    } catch (error) { if (shot.errors.length < 5) shot.errors.push('camera: ' + error.message); }
  };

  const api = {
    info: () => ({ id, angle, scene: preset.scene ?? null, kind: preset.kind, title: preset.title, duration: preset.duration, weather: preset.weather, fps: preset.fps ?? 60,
      phase: shot.phase, t: +shot.t.toFixed(4), rollTick: shot.rollTick, rollRaceTick: shot.rollRaceTick, input: shot.input, pose: shot.pose,
      outOfRace: out, preload: shot.preload, parkedCleared: shot.parkedCleared ?? 0, peopleCleared: shot.peopleCleared ?? 0, trafficCleared: shot.trafficCleared ?? 0, hold: hold.info(), trackLength: shot.track.length,
      wreck: sim && { turns: +sim.turns.toFixed(2), face: sim.face, clipAt: sim.clipAt, tripAt: sim.tripAt, restAt: sim.restAt, restS: +plan.restS.toFixed(1), seed: preset.wreck.seed, fx: wfx?.info() ?? null, stunt: wstunt?.info() ?? null, driver: driver?.info() ?? null, lamps: lamps?.info() ?? null },
      finish: fin?.info() ?? null,
      start: startLights ? { lights: startLights.info(), released: shot.released ?? null, race: race.info().phase } : null,
      fog: fog?.info() ?? null, errors: shot.errors.slice(), notes: shot.notes.slice(), angles: Object.keys(preset.angles) }),
    track: () => shot.track.slice(),
    /** Parked and traffic cars near (x, z) as the trailer sees them (a check that the drive line is clear). */
    cars: (x, z, r = 20) => [...(parked?.cars ?? []).map((v) => ['parked', v.id, v.taken, v.state]), ...(traffic?.vehicles ?? []).map((v) => ['traffic', v.id, v.active, v.state])]
      .filter(([, , , c]) => c && Math.hypot(c.x - x, c.z - z) < r).map(([k, id, f, c]) => [k, id, f, +c.x.toFixed(1), +c.z.toFixed(1)]),
    roll,
    pose: () => shot.pose,
  };
  globalThis.__trailer = api;
  return api;
}
