// Rockets in races: the glue between the race (its loose-car calls: race/loose-cars.mjs), the rockets
// (arsenal.mjs), the wreck physics (waterfront/physics/engine.mjs), the drawing (view.js), the HUD and
// the sounds. main.js makes it once with the race, calls trigger() on the fire key or button,
// applyToPlayer() after the player's car step, and frame() each drawn frame.
//
// A blast on a rival: race.release(key) takes the car from its driver, the wreck world throws it, each
// tick race.placeLoose() tells the field where it is, and once it is at rest race.settle(key) puts it
// back on the course (it only flipped) or out of the race (it exploded). At most `loose` cars are thrown
// at once (fewer on phones); past that a blast only shoves. A blast on the player: his own car's tumble
// (suspension.mjs) and a lift, so the race's own reset puts him back.
import * as T from 'three';
import { createArsenal, stepArsenal, launcherHud, verdict, playerBlast, lockOn, ROCKET } from './arsenal.mjs';
import { flashAt } from './blast-fx.mjs';
import { FEEDBACK, createHealth, dodgeWords, hitLine, incoming, limp, tipWanted, tipWords } from './feedback.mjs';
import { hintDevice } from '../nos-hint-view.js';
import { loadEngine, loadedEngine, createWreckWorld, rotate } from '../../physics/engine.mjs';
import { createRocketView } from './view.js';
import { createRocketHud } from './hud.js';
import { createRocketSound } from './sound.mjs';
import { startTumble } from '../../suspension.mjs';
import { CAR } from '../../../src/sim/car.ts';
import { nearbyBuildings } from '../../../src/sim/world.ts';

export const ROCKETS = Object.freeze({
  /** Most cars thrown loose at once (desktop, phones). */
  loose: Object.freeze({ big: 10, small: 6 }),
  /** Seconds a thrown car may stay loose before it is settled anyway: one that blew up, and one that only flipped. (Four in ten flipped cars
   *  slide on their roofs at a walking pace for longer than 6 s, and by then their drivers are to be back: issue 474.) */
  most: 7, flipped: 5.8,
  /** A burnt-out wreck stays where it came to rest for this long before the race takes it away. */
  wreck: 5,
  /** Driving cars this close to a wreck are boxes in the wreck world (so wrecks hit them). */
  drivenReach: 22,
  /** m: a thrown car never comes closer than this to a person while it moves (it stops short and slides away). */
  people: 6,
  /** Burnt-out wrecks that stay solid where they came to rest (desktop, phones); past that the oldest is only drawn. */
  resting: Object.freeze({ big: 12, small: 4 }),
  /** s after a race (no wreck or rocket left) before its drawing is given back. */
  release: 12,
  /** s until the race asks for the physics engine again after its download was lost. */
  retry: 5,
  /** The player's car, thrown by a blast: share of the kick taken as lift, the most roll rate (rad/s). */
  player: Object.freeze({ lift: .7, roll: 5.5 }),
  /** Courses run without rockets: the opening race teaches driving first (the ten-minute first loop). ?rockets=all arms them there too. */
  offCourses: Object.freeze(['opening']),
});

/**
 * Options: race (the race object with raceCars, release, placeLoose, settle, onTick, racing), scene,
 * ground(x, z), world (the sim's), player() ({ car } the player's car), people(point) (people near a
 * point: [{ x, z }]), small (a phone), sound() ({ ctx, bus, audible } or null), hudParent, camera,
 * renderer, seed, enabled (default true; ?rockets=0 turns it off), everywhere (also on ROCKETS.offCourses: ?rockets=all).
 */
export function createRockets({ race, scene, ground = () => 0, world = null, player = () => null, people = () => [], small = false, sound = () => null,
  hudParent = globalThis.document?.body, camera = null, renderer = null, seed = 1, enabled = true, everywhere = false, jolt = () => {}, storage = globalThis.localStorage ?? null }) {
  if (!enabled || !race?.onTick || !race?.raceCars) return null;
  let arsenal = createArsenal({ seed });
  let over = false; // (the player is in: a rocket still in the air only shoves his car)
  let idle = 0, wrecks = null, wanting = false, triggered = false, pendingPlayer = null, pendingBump = null, view = null, hud = null, audio = null;
  const loose = new Map(); // key -> { t, outcome, rest, prev, now, root }
  const stats = { launches: 0, bursts: 0, pops: 0, exploded: 0, flipped: 0, shoved: 0, playerHits: 0, released: 0, settled: 0 };
  const wreckage = new Map(); // key -> the same, for a car that is out: still in the wreck world, so what runs into it moves it
  const taken = new Map(), outs = new Set(); // (this race: direct hits by car, the cars out)
  let fieldSize = 0, spare = 0; // (spare: s left in which no rival aims at the player, and any blast only shoves him)
  const maxLoose = small ? ROCKETS.loose.small : ROCKETS.loose.big;
  // (what the player is told, feedback.mjs: the car's health, the last hit or miss line, the how-to-fire callout's clock)
  const health = createHealth();
  let line = null, lineT = 0, racingT = 0, device = 'keys', deviceT = 0;
  const FIRED = 'fogcity.rockets.fired';
  let firedInAll = (() => { try { return Number(storage?.getItem(FIRED)) || 0; } catch { return 0; } })();
  const say = (l) => { line = l; lineT = FEEDBACK.line; };
  const nameOf = (key) => { const e = race.raceCars().find((c) => c.key === key); return e?.name ?? e?.entry?.name ?? 'a rival'; };
  /** A blast near the player shakes the view: the nearer, the more (none past 60 m). */
  function shake(at, big = 1) {
    const me = player()?.car;
    if (!me || !at) return;
    const d = Math.hypot(at.x - me.x, at.z - me.z);
    if (d < 60) jolt(Math.min(1.2, big * 1.2 * (1 - d / 60)));
    // (and a warm flash on the screen, the nearer the stronger: issue 713)
    if (flashAt(d, 0, big >= 1) > 0) flashes.push({ d, t: 0, big: big >= 1 });
  }
  let flashes = [];
  const ensureView = () => (view ??= createRocketView({ scene, small, ground, onPop: (q) => { audio?.crack(distGain(null, null, q)); shake(q, .35); } }));
  const ensureHud = () => (hud ??= createRocketHud({ parent: hudParent, onFire: () => trigger() }));

  // (the engine loads when a race with rockets is on its grid, not when the game starts)
  function want() {
    if (wanting) return;
    wanting = true;
    loadEngine().catch((e) => {
      console.warn('Rockets: physics engine', e?.message ?? e);
      setTimeout(() => { wanting = false; }, ROCKETS.retry * 1000); // (then the race asks for it again)
    });
  }
  function wreckWorld() {
    if (wrecks) return wrecks;
    const R = loadedEngine();
    if (!R) return null;
    wrecks = createWreckWorld({ R, ground, buildings: (x, z, r) => (world ? nearbyBuildings(world, x, z, r) : []) });
    return wrecks;
  }
  function closeWorld() {
    if (!wrecks) return;
    for (const key of loose.keys()) race.settle?.(key, 'out');
    loose.clear();
    wreckage.clear();
    wrecks.dispose();
    wrecks = null;
  }

  /** A new field stands on the grid under the old names: the last race's wrecks go, and touch none of its cars. */
  let raceId = null;
  function newRace(id) {
    if (id === raceId) return;
    raceId = id;
    pendingPlayer = null; pendingBump = null;
    taken.clear(); outs.clear(); fieldSize = 0; spare = 0;
    health.reset(); line = null; racingT = 0;
    if (!loose.size && !wreckage.size && !arsenal.rockets.length) return;
    loose.clear();
    wreckage.clear();
    wrecks?.dispose();
    wrecks = null;
    arsenal = createArsenal({ seed: seed + arsenal.tick });
  }

  /** The cars as the rockets see them: the race's rivals and the player. */
  function cars() {
    const out = [];
    for (const e of race.raceCars()) {
      if (e.state === 'out') continue;
      const l = loose.get(e.key), p = l && wrecks?.pose(e.key);
      const c = p ? { x: p.x, y: p.y, z: p.z, heading: p.heading } : e.car;
      out.push({ key: e.key, x: c.x, y: c.y ?? 0, z: c.z, heading: c.heading, speed: e.car?.speed ?? 0, vx: e.vx ?? 0, vz: e.vz ?? 0,
        half: e.half, mass: e.mass, loose: Boolean(l), ghost: Boolean(e.ghost), state: e.state, entry: e });
    }
    const me = player();
    if (me?.car) out.push({ key: 'player', x: me.car.x, y: me.car.y ?? 0, z: me.car.z, heading: me.car.heading, speed: me.car.speed ?? 0, ...motion(me.car), half: { x: .95, y: .75, z: 2.35 }, mass: CAR.mass });
    return out;
  }

  function throwCar(c, b) {
    const w = wreckWorld();
    if (!w) return false;
    if (loose.has(c.key)) { w.push(c.key, { kick: b.kick, spin: b.spin }); if (b.outcome === 'explode') markExplode(c.key); return true; }
    if (loose.size >= maxLoose || b.outcome === 'shove') return false;
    const e = race.release(c.key, { how: 'rocket' });
    if (!e) return false;
    const car = e.car, f = { x: Math.sin(car.heading), z: -Math.cos(car.heading) }, r = { x: -f.z, z: f.x };
    // (its own motion: forward speed and slide, then the blast's)
    const vx = f.x * (car.speed ?? 0) + r.x * (car.lateral ?? 0), vz = f.z * (car.speed ?? 0) + r.z * (car.lateral ?? 0);
    // (the box is as tall as the drawn car, from its tyres to its roof: a box shorter than the car put its roof under the road when
    // it lay upside down; owner, 2026-12-28: "the flip shouldn't make them go under the asphalt", issue 713)
    const root = e.root ?? e.view ?? null, fit = fitBox(root, e.half ?? c.half ?? { x: .95, y: .75, z: 2.2 });
    w.add(c.key, { x: car.x, y: car.y ?? ground(car.x, car.z), z: car.z, heading: car.heading, vx, vy: car.vy ?? 0, vz, half: fit.half, mass: e.mass ?? c.mass ?? 1500, kick: b.kick, spin: b.spin });
    loose.set(c.key, { t: 0, outcome: b.outcome, rest: 0, root, halfY: fit.half.y, prev: null, now: w.pose(c.key) });
    stats.released++;
    if (b.outcome === 'explode') markExplode(c.key);
    else stats.flipped++;
    return true;
  }
  function markExplode(key) {
    const l = loose.get(key);
    if (!l || l.exploded) return;
    l.exploded = true; l.outcome = 'explode';
    outs.add(key);
    stats.exploded++;
    ensureView().events([{ type: 'explode', key, pose: () => wrecks?.pose(key) ?? null }]);
    audio?.boom(1);
  }

  function applyBlast(b0, byKey) {
    const b = b0.key === 'player' ? playerBlast(b0, spare > 0 || over) : b0;
    if (b.key === 'player') {
      // (the player's own car: a lift and a roll; the race's reset puts him back if he lands on his roof)
      const cur = pendingPlayer;
      pendingPlayer = { kick: { x: b.kick.x + (cur?.kick.x ?? 0), y: Math.max(b.kick.y, cur?.kick.y ?? 0), z: b.kick.z + (cur?.kick.z ?? 0) }, spin: b.spin, outcome: b.outcome, by: b.by };
      stats.playerHits++;
      if (b.outcome !== 'shove') spare = ROCKET.spare;
      if (health.hit(b.outcome)) say({ text: 'WRECKED! Limping for a moment', kind: 'out' });
      return;
    }
    const c = byKey.get(b.key);
    if (!c) return;
    const v = verdict(b, { taken: taken.get(b.key) ?? 0, out: outs.size, field: fieldSize });
    if (b.struck) taken.set(b.key, (taken.get(b.key) ?? 0) + 1);
    // (the player's own rocket on the car it struck: the line at the top says what that did)
    if (b.struck && b.by === 'player') say(hitLine({ outcome: v.outcome === 'explode' ? 'explode' : v.outcome, name: nameOf(b.key) }));
    if (!throwCar(c, v)) stats.shoved++;
  }

  /** True when this race's course has rockets (not the opening race, unless everywhere). */
  function armed() {
    if (everywhere) return true;
    const id = race.clock?.().courseId;
    return !ROCKETS.offCourses.some((course) => id === course || id?.startsWith(course + '-')); // ('opening-hills': race/opening-race.mjs)
  }

  // The race's fixed step: after the rivals have stepped.
  race.onTick(({ dt, phase: racePhase }) => {
    newRace(race.clock?.().raceId ?? null);
    // (he got out or boarded a streetcar with a blast still to land: it is not kept for the next car)
    if (!player()) { pendingPlayer = null; pendingBump = null; }
    // (a course without rockets runs as if no race were on, once nothing of an earlier race is left)
    const phase = armed() || loose.size || arsenal.rockets.length ? racePhase : 'idle';
    // (the race was left or ended with cars still loose: its cars are gone, so the wrecks go too)
    if ((loose.size || wreckage.size) && race.active && !race.active()) { closeWorld(); return; }
    const racing = phase === 'racing';
    over = racePhase === 'banner' || racePhase === 'result';
    if (phase === 'grid' || phase === 'countdown' || racing) { want(); ensureHud().show(true); if (renderer) ensureView().prime(renderer); }
    else { ensureHud?.()?.show(false); if (!loose.size) closeWorld(); }
    if (!racing && !loose.size && !arsenal.rockets.length) {
      triggered = false;
      if (phase !== 'grid' && phase !== 'countdown') {
        arsenal = createArsenal({ seed: seed + arsenal.tick });
        // (phones: what the race made goes away after it: the pools, the picture and the pod, once the last smoke has gone)
        idle += dt;
        if (view && idle >= ROCKETS.release) { view.dispose(); view = null; }
      }
      return;
    }
    idle = 0;
    spare = Math.max(0, spare - dt);
    health.step(dt);
    if (racing) racingT += dt;
    if (lineT > 0 && (lineT -= dt) <= 0) line = null;
    fieldSize = Math.max(fieldSize, race.raceCars().length);
    const list = cars(), byKey = new Map(list.map((c) => [c.key, c]));
    const rivals = list.filter((c) => c.key !== 'player' && !c.loose && c.state === 'driving').map((c) => c.key);
    // (no rockets until the engine is ready to throw what they hit)
    const ready = Boolean(loadedEngine());
    const r = stepArsenal(arsenal, { dt, cars: list, ground, world, people, racing: racing && ready, spare: spare > 0, fire: { ...(triggered ? { player: true } : {}), ...(forced ? { [forced]: true } : {}) }, rivals });
    triggered = false; forced = null;
    arsenal = r.arsenal;
    for (const e of r.events) {
      if (e.type === 'fire') {
        stats.launches++; audio?.launch(e.by === 'player' ? 1 : distGain(e.by, byKey));
        if (e.by === 'player') { firedInAll++; try { storage?.setItem(FIRED, String(firedInAll)); } catch { /* (private mode) */ } }
      }
      if (e.type === 'burst') {
        stats.bursts++;
        // (a hit has the big boom; a miss a smaller thud, issue 712)
        audio?.boom(e.air ? .4 : e.on ? distGain(e.on, byKey, e) : .45 * distGain(null, byKey, e));
        if (e.by === 'player' && !e.on) say(hitLine({}));
        shake(e, e.on ? 1 : .5);
      }
      if (e.type === 'pop') { stats.pops++; audio?.pop(); if (e.by === 'player') say(hitLine({ pop: true })); }
    }
    if (r.events.length) ensureView().events(r.events);
    for (const b of r.blasts) applyBlast(b, byKey);
    stepWrecks(dt, list);
  });

  function distGain(key, byKey, at = null) {
    const me = player()?.car, c = at ?? (key && byKey.get(key));
    if (!me || !c) return .6;
    return Math.max(.12, Math.min(1, 30 / Math.max(30, Math.hypot(c.x - me.x, c.z - me.z))));
  }

  /** People are never hit: a thrown car heading at someone within PEOPLE m stops short and slides away from them. */
  function keepClear(w, key, p) {
    if (Math.hypot(p.vx, p.vz) < .3) return;
    const near = people(p).filter((m) => Math.hypot(m.x - p.x, m.z - p.z) < ROCKETS.people);
    if (!near.length) return;
    const { steer, x, z } = clearOf(p, near);
    if (steer) w.steer(key, x * 2, z * 2);
  }

  function stepWrecks(dt, list) {
    const w = wrecks;
    if (!w) return;
    if (loose.size || wreckage.size) {
      // (cars still driving near the wrecks are boxes there, so a wreck rolls into them and is pushed)
      const near = new Set();
      for (const c of list) {
        if (c.loose || c.ghost) continue;
        for (const k of [...loose.keys(), ...wreckage.keys()]) {
          const p = w.pose(k);
          if (p && Math.abs(p.x - c.x) < ROCKETS.drivenReach && Math.abs(p.z - c.z) < ROCKETS.drivenReach) { near.add(c.key); w.drive(c.key, { x: c.x, y: c.y, z: c.z, heading: c.heading, vx: c.vx, vz: c.vz, half: c.half, mass: c.mass }); break; }
        }
      }
      for (const c of list) if (!near.has(c.key) && !c.loose && w.has(c.key)) w.remove(c.key);
    }
    w.step();
    // (what the wrecks did to the cars that ran into them)
    for (const c of list) {
      const dv = !c.loose && w.taken(c.key);
      if (!dv) continue;
      if (c.key === 'player') pendingBump = { x: dv.x + (pendingBump?.x ?? 0), z: dv.z + (pendingBump?.z ?? 0) };
      else race.bump?.(c.key, dv.x, dv.z);
    }
    for (const [key, l] of wreckage) {
      l.prev = l.now; l.now = w.pose(key);
      const p = l.now;
      keepClear(w, key, p);
      race.placeLoose(key, { x: p.x, y: p.y, z: p.z, vx: p.vx, vz: p.vz, heading: p.heading, q: p.q, up: p.up });
    }
    for (const [key, l] of loose) {
      l.t += dt;
      l.prev = l.now;
      l.now = w.pose(key);
      const p = l.now;
      keepClear(w, key, p);
      race.placeLoose(key, { x: p.x, y: p.y, z: p.z, vx: p.vx, vz: p.vz, heading: p.heading, q: p.q, up: p.up });
      if (w.atRest(key)) l.rest += dt;
      const done = l.exploded ? (l.rest >= ROCKETS.wreck || l.t >= ROCKETS.most + ROCKETS.wreck) : (w.atRest(key) || l.t >= ROCKETS.flipped);
      if (!done) continue;
      loose.delete(key);
      if (l.exploded) {
        wreckage.set(key, l);
        if (wreckage.size > (small ? ROCKETS.resting.small : ROCKETS.resting.big)) { const old = wreckage.keys().next().value; w.remove(old); wreckage.delete(old); }
      } else w.remove(key);
      stats.settled++;
      race.settle(key, l.exploded ? 'out' : 'back');
    }
  }

  /** The fire key or button. */
  function trigger() { triggered = true; }
  // (test hook, ?perf only through main.js: the nearest rival behind the player fires at him, so the warning can be seen)
  let forced = null;
  function rivalFire() {
    const me = cars().find((c) => c.key === 'player');
    if (!me) return null;
    const s = Math.sin(me.heading), c = Math.cos(me.heading);
    const behind = cars().filter((o) => o.key !== 'player' && !o.loose && o.state === 'driving' && (o.x - me.x) * s - (o.z - me.z) * c < -8)
      .sort((p, q) => Math.hypot(p.x - me.x, p.z - me.z) - Math.hypot(q.x - me.x, q.z - me.z));
    forced = behind[0]?.key ?? null;
    return forced;
  }

  /**
   * After the player's car step: what a wreck he ran into took from his car, and a blast's lift and roll on
   * it. `contacts`, when given, gains the wreck's hit as the car step lists its own (the springs, the crash
   * sound). Returns { car, suspension }.
   */
  function applyToPlayer(car, suspension, contacts = null) {
    const b = pendingPlayer, bump = pendingBump;
    pendingPlayer = null; pendingBump = null;
    if (bump && car) {
      const s = Math.sin(car.heading), c = Math.cos(car.heading), dv = Math.hypot(bump.x, bump.z), nx = bump.x / dv, nz = bump.z / dv;
      const along = nx * s - nz * c, across = nx * c + nz * s; // (where on his car: the side the push came from)
      contacts?.push({ key: 'wreck', j: dv * CAR.mass, nx, nz, jt: 0, tx: -nz, tz: nx, speed: dv * 2,
        x: car.x - s * along * CAR.halfLength - c * across * CAR.halfWidth,
        z: car.z + c * along * CAR.halfLength - s * across * CAR.halfWidth });
      car = { ...car, speed: (car.speed ?? 0) + dv * along, lateral: (car.lateral ?? 0) + dv * across };
    }
    // (a wrecked car limps for a moment: feedback.mjs)
    if (car && health.wrecked > 0 && car.speed > FEEDBACK.wrecked.limp) car = { ...car, speed: limp(car.speed, health.wrecked) };
    if (!b || !car || !suspension) return { car, suspension };
    const f = { x: Math.sin(car.heading), z: -Math.cos(car.heading) }, r = { x: -f.z, z: f.x };
    const along = b.kick.x * f.x + b.kick.z * f.z, across = b.kick.x * r.x + b.kick.z * r.z;
    const roll = Math.max(-ROCKETS.player.roll, Math.min(ROCKETS.player.roll, (b.spin.x * f.x + b.spin.z * f.z) || -Math.sign(across) * 3));
    const next = { ...car, vy: Math.max(car.vy ?? 0, b.kick.y * ROCKETS.player.lift), y: (car.y ?? 0) + .05, grounded: false,
      speed: (car.speed ?? 0) * .55 + along * .5, lateral: (car.lateral ?? 0) + across * .6 };
    const s = suspension.tumble ? suspension : startTumble(suspension, { axis: 'roll', angle: suspension.roll ?? 0, rate: roll });
    audio?.boom(1);
    return { car: next, suspension: s };
  }

  const tmpQ = { x: 0, y: 0, z: 0, w: 1 };
  /** Each drawn frame: alpha between the last two ticks; body: the player's drawn car body (for the launcher pod). */
  function frame(dt, alpha = 1, body = null) {
    // (a race without rockets makes nothing here)
    const live = (race.racing?.() && armed()) || arsenal.rockets.length || loose.size;
    if (!live) { view?.launcher(body, false); if (!view) return; }
    const v = ensureView();
    if (!audio) { const s = sound(); if (s?.ctx) audio = createRocketSound(s); }
    v.launcher(body, Boolean((race.racing?.() || race.active?.()) && armed()));
    if (camera && renderer) {
      const h = renderer.domElement?.height ?? 900;
      v.setScale(h / (2 * Math.tan((camera.fov ?? 60) * Math.PI / 360)));
    }
    // (the thrown cars where the wreck world has them, between its last two ticks)
    for (const [, l] of [...loose, ...wreckage]) {
      const root = l.root, a = l.prev, b = l.now;
      if (!root || !b) continue;
      const k = a ? alpha : 1, p = a ?? b;
      slerp(p.q, b.q, k, tmpQ);
      // (the drawn car's origin is under its middle: the box's centre less half its height along the box's own up)
      const down = rotate(tmpQ, { x: 0, y: -l.halfY, z: 0 });
      root.position.set(p.x + (b.x - p.x) * k + down.x, p.cy + (b.cy - p.cy) * k + down.y, p.z + (b.z - p.z) * k + down.z);
      root.quaternion.set(tmpQ.x, tmpQ.y, tmpQ.z, tmpQ.w);
      root.visible = true;
    }
    v.frame(arsenal.rockets, dt, camera);
    const racingNow = Boolean(race.racing?.() && armed()), h = launcherHud(arsenal);
    hud?.update(h, racingNow);
    if (hud) feedbackFrame(dt, racingNow, h);
  }

  const tmpV = new T.Vector3();
  /** A world point on the screen, css px, or null behind the camera or off the screen. */
  function onScreen(x, y, z) {
    const el = renderer?.domElement;
    if (!camera || !el?.getBoundingClientRect) return null;
    tmpV.set(x, y, z).project(camera);
    if (tmpV.z > 1 || Math.abs(tmpV.x) > 1.05 || Math.abs(tmpV.y) > 1.05) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + (tmpV.x + 1) / 2 * r.width, y: r.top + (1 - tmpV.y) / 2 * r.height };
  }
  /** The car's health, the hit line, the callout at Go, the lock mark and the missile warning (feedback.mjs). */
  function feedbackFrame(dt, racingNow, h) {
    if ((deviceT -= dt) <= 0) { deviceT = 2; device = hintDevice(); }
    hud.health(health.value, health.wrecked > 0);
    if (flashes.length) { for (const f of flashes) f.t += dt; flashes = flashes.filter((f) => flashAt(f.d, f.t, f.big) > 0); }
    hud.flash(flashes.reduce((m, f) => Math.max(m, flashAt(f.d, f.t, f.big)), 0));
    hud.line(line);
    hud.tip(racingNow && racingT < FEEDBACK.tip.s && tipWanted(firedInAll) ? tipWords(device) : null);
    const me = player()?.car;
    let mark = null;
    if (racingNow && me && h.rounds > 0) {
      const list = cars().filter((c) => c.key !== 'player' && !c.loose && !c.ghost);
      const t = lockOn({ key: 'player', x: me.x, z: me.z, heading: me.heading }, list);
      if (t) mark = onScreen(t.x, (t.y ?? 0) + 1.1, t.z);
    }
    hud.lock(mark);
    const threat = racingNow ? incoming(arsenal.rockets, me) : null;
    hud.incoming(dodgeWords(threat, device), threat?.side ?? 0, threat?.behind ?? false);
  }

  function dispose() { closeWorld(); view?.dispose(); hud?.dispose(); view = null; hud = null; }
  const info = () => ({ ...stats, armed: armed(), rockets: arsenal.rockets.length, launcher: launcherHud(arsenal), loose: [...loose.keys()], engine: Boolean(loadedEngine()), world: wrecks?.info() ?? null, view: view?.info() ?? null });
  // (_blast: a test hook, one blast on one car as the arsenal would give it)
  const _blast = (b) => { if (b.key === 'player') { applyBlast(b, new Map()); return true; } const c = cars().find((x) => x.key === b.key); return c ? throwCar(c, b) : false; };
  return { trigger, rivalFire, applyToPlayer, frame, /** After the race's own screen: its lines keep clear of it. */ below: () => hud?.below(), info, dispose, want, armed, ROCKET, _blast };
}

const fitted = new WeakMap();
/**
 * The physics box for a drawn car: the race's box, made as tall as the car drawn under `root` (its meshes' bounds in the root's own
 * frame, from the root's origin under its tyres up to its roof), within 0.5 to 1.2 m of half height. A root with nothing drawn yet
 * keeps the race's box. Returns { half }.
 */
export function fitBox(root, half) {
  if (!root?.traverse) return { half };
  let top = fitted.get(root);
  if (top === undefined) {
    top = 0;
    root.updateMatrixWorld?.(true);
    const inv = new T.Matrix4().copy(root.matrixWorld).invert(), m = new T.Matrix4(), box = new T.Box3();
    root.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox?.();
      if (!o.geometry.boundingBox) return;
      box.copy(o.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld));
      if (box.max.y > top && box.max.y < 4) top = box.max.y;
    });
    if (top > 0) fitted.set(root, top);
  }
  if (!(top > 0)) return { half };
  return { half: { ...half, y: Math.max(.5, Math.min(1.2, top / 2, Math.max(half.y, top / 2))) } };
}

/** A car's velocity over the ground from its speed along and across its heading. */
function motion({ heading, speed = 0, lateral = 0 }) {
  const s = Math.sin(heading), c = Math.cos(heading);
  return { vx: s * speed + c * lateral, vz: -c * speed + s * lateral };
}

/**
 * Whether a thrown car (at p, moving p.vx, p.vz) must be steered off the people near it, and which way: away from
 * them all, or a dead stop (0, 0) when they stand on several sides and every way out leads at one of them.
 */
export function clearOf(p, near) {
  const away = near.map((m) => { const d = Math.max(.3, Math.hypot(p.x - m.x, p.z - m.z)); return { x: (p.x - m.x) / d, z: (p.z - m.z) / d }; });
  if (away.every((u) => p.vx * u.x + p.vz * u.z >= 1)) return { steer: false, x: 0, z: 0 };
  const x = away.reduce((s, u) => s + u.x, 0), z = away.reduce((s, u) => s + u.z, 0), n = Math.hypot(x, z);
  if (n < 1e-6 || away.some((u) => u.x * x + u.z * z < 0)) return { steer: true, x: 0, z: 0 };
  return { steer: true, x: x / n, z: z / n };
}

function slerp(a, b, t, out) {
  let cos = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w, bx = b.x, by = b.y, bz = b.z, bw = b.w;
  if (cos < 0) { cos = -cos; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  let ka = 1 - t, kb = t;
  if (cos < .9995) { const th = Math.acos(cos), s = Math.sin(th); ka = Math.sin((1 - t) * th) / s; kb = Math.sin(t * th) / s; }
  out.x = a.x * ka + bx * kb; out.y = a.y * ka + by * kb; out.z = a.z * ka + bz * kb; out.w = a.w * ka + bw * kb;
  const n = Math.hypot(out.x, out.y, out.z, out.w);
  out.x /= n; out.y /= n; out.z /= n; out.w /= n;
  return out;
}
