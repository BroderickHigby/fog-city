// A mission (waterfront/missions/) played in the street lab, without the rest of the game: its own file, from the start card to its end.
//
//   const play = await playMission(lab, row, { spot: 0, driver: (car, m) => null | { x, z, mph, through }, seconds: 200 });
//   play: { out (what finish() or fail() said, or null), seconds, log: [{ t, type, text }], run (run.mjs), m: { cars } }
//
// The screen is a list of what it would have shown; the people of the mission's scene are put nowhere. `driver` is asked each frame.
import { createRun } from '../../../../waterfront/missions/run.mjs';
import { createChase } from '../../../../waterfront/missions/chase/index.js';
import { streetHands } from '../../../../waterfront/street-events/env.js';
import { DT, MPH } from './core.mjs';

/** What a mission would show: `log` gets the words, `now` holds what stands on the screen. */
export function noScreen(log, clock) {
  const now = { goal: '', live: '', bar: null, signs: [], target: null }, put = (type, text) => log.push({ t: +clock().toFixed(2), type, text });
  return {
    now,
    card: (row) => put('card', row.goal), go: (word) => put('go', word ?? 'GO!'), goal: (text) => { if (text !== now.goal) put('goal', now.goal = text); }, live: (text) => { now.live = text; },
    bar: (v, hot) => { now.bar = v; now.hot = hot; }, signs: (list) => { const s = list.join(' '); if (s !== now.signs.join(' ')) { now.signs = [...list]; put('signs', s); } }, target: (p) => { now.target = p; },
    flash: (text) => put('flash', text), over: (out) => put('over', out.title), result: (row, out) => put('result', out.title), clear() {},
  };
}

export async function playMission(lab, row, { spot = 0, pose = null, driver = () => null, seconds = 200, retry = false, stage = 0, rolling = false, mph = 45, seed = 1, each = null } = {}) {
  const at = pose ?? row.spots[spot], log = [];
  lab.start({ pose: at, mph, seed, metres: 12000, speed: rolling ? mph * MPH : 0 });
  const cam = lab.camera, hands = streetHands(lab.ctx), state = { driving: true, free: false, roam: false, calm: false, quiet: false, hold: true, mission: true };
  // (the camera of the game: behind the car and above it; a mission's scene may have it)
  let shot = null, clock = 0;
  const look = () => {
    const c = lab.car;
    if (shot) { cam.position.set(shot.x, shot.y, shot.z); cam.lookAt(shot.to.x, shot.to.y, shot.to.z); }
    else { cam.position.set(c.x - Math.sin(c.heading) * 8, c.y + 3, c.z + Math.cos(c.heading) * 8); cam.lookAt(c.x, c.y + 1, c.z); }
    cam.updateMatrixWorld();
  };
  look();
  const hud = noScreen(log, () => run.on()?.t ?? clock), chases = [];
  const run = createRun({
    hud, done: (r, out) => { log.push({ t: +(run.on()?.t ?? 0).toFixed(2), type: 'done', text: out.title }); return {}; },
    street: {
      env: (me) => ({ ...hands.of(me), place: () => true, shot(p) { shot = p; }, cast: { people() {}, rider() {}, door: () => null, ready: () => true } }),
      along: hands.along, drop: (me) => { shot = null; hands.drop(me); },
      chase: (options, env) => { const c = createChase(env, { ...options, tell(e) { log.push({ t: +(run.on()?.t ?? 0).toFixed(2), type: '.' + e.type, text: (e.hunter ? e.hunter.n + ' ' : '') + (e.how ?? '') + (e.power ? ' ' + e.power.toFixed(1) : '') }); options.tell?.(e); } }); chases.push(c); return c; },
    },
  });
  run.begin(row, spot, { pose: { x: lab.car.x, z: lab.car.z, heading: lab.car.heading }, from: 'map', retry, stage, rolling });
  await new Promise((r) => setTimeout(r, 0)); // (its file)
  for (let n = 0; n < 50 && !run.state().ready; n++) await new Promise((r) => setTimeout(r, 4));
  const was = { aim: lab.aim, input: lab.input };
  let out = null, most = 0, top = 0, stuck = 0, back = 0;
  /** Whoever drives backs away from a wall, as people do: a second and a half in reverse, the wheel the other way round. */
  const backing = () => ({ throttle: -1, steer: lab.wheelBack, brake: 0, actions: 0 });
  const m = { run, chases, hud: hud.now, log, lab };
  for (let left = seconds; left > 0 && run.live(); left -= 2 * DT) {
    const holds = run.holds(), wish = holds ? null : driver(lab.car, m);
    stuck = !holds && typeof wish !== 'function' && Math.abs(lab.car.speed) < 0.8 ? stuck + 2 * DT : 0;
    if (stuck > 0.8) {
      const way = lab.drive.nearest(lab.car.x, lab.car.z), on = lab.drive.at(Math.min(lab.drive.length, way.s + 14), 0), turn = Math.atan2(on.x - lab.car.x, -(on.z - lab.car.z)) - lab.car.heading;
      stuck = 0; back = 1.5; lab.wheelBack = -Math.sign(Math.sin(turn)) || 1;
    }
    back = Math.max(0, back - 2 * DT);
    lab.input = holds ? () => ({ throttle: 0, steer: 0, brake: 1, actions: 0 }) : typeof wish === 'function' ? wish : back > 0 ? backing : null;
    lab.aim = () => (typeof wish === 'function' ? null : wish);
    const from = { ...lab.car };
    lab.frame(); look();
    clock += 2 * DT; top = Math.max(top, lab.car.speed);
    const f = { ticks: 2, dt: 2 * DT, state, g: { car: lab.car, mode: 'driver', walking: null } };
    const t0 = performance.now();
    hands.frame(f);
    run.step(2, from, lab.car, null, f.g);
    run.draw(2 * DT, lab.car);
    hands.flush(f);
    most += performance.now() - t0;
    out ??= run.on()?.out ?? null;
    each?.(m);
    if (run.phase() === 'result') break;
  }
  const state1 = run.state();
  run.close('close');
  lab.aim = was.aim; lab.input = was.input;
  return { out, seconds: out?.seconds ?? null, log, state: state1, chases, ms: most / Math.max(1, clock * 30), topMph: top / MPH, play: m };
}

/**
 * A driver that goes after the mission's target (the arrow of its screen): along the way that it went, as fast as the bends allow and at
 * most `mph`, and into it once it is near (`ram`). It holds the wheel itself: the lab's own driver knows only his street.
 */
export function tailing({ mph = 60, ram = true, grip = 9 } = {}) {
  const trail = [], angle = (a) => Math.atan2(Math.sin(a), Math.cos(a)), to = (a, b) => Math.atan2(b.x - a.x, -(b.z - a.z)), clamp = (v) => Math.max(-1, Math.min(1, v));
  let i = 0, stuck = 0, back = 0, wheel = 1;
  const off = (p, car) => Math.hypot(p.x - car.x, p.z - car.z);
  return (car, m) => {
    const t = m.hud.target, v = Math.max(0, car.speed), pedal = (steer, wish) => () => ({ throttle: v < wish - 0.3 ? 1 : v < wish ? 0.4 : 0, steer: clamp(steer), brake: v > wish + 1.5 ? 1 : 0, actions: 0 });
    if (!t) return null;
    if (!trail.length || off(t, trail.at(-1)) > 2) trail.push({ x: t.x, z: t.z });
    // (the point of the trail beside the car, and from there on the one that it steers for)
    for (let k = i, least = Infinity; k < trail.length && k < i + 30; k++) { const d = off(trail[k], car); if (d < least) { least = d; i = k; } }
    let on = i;
    for (let left = Math.max(7, 4 + v * 0.55); on < trail.length - 1 && left > 0; on++) left -= off(trail[on], trail[on + 1]);
    const near = ram && off(t, car) < 6 + v * 0.7 && Math.abs(angle(to(car, t) - car.heading)) < 0.8, aim = near ? t : trail[on], turn = angle(to(car, aim) - car.heading);
    // (against a wall: back, the wheel the other way round, until the way is in front of it again)
    stuck = Math.abs(car.speed) < 0.8 ? stuck + 2 * DT : 0;
    if (stuck > 0.6) { stuck = 0; back = back > -1 ? 0 : 2.6; wheel = -Math.sign(turn) || 1; }
    if ((back -= 2 * DT) > 0 && !(back < 1.8 && Math.abs(turn) < 0.3)) return () => ({ throttle: -1, steer: wheel, brake: 0, actions: 0 });
    // (as fast as the arc to that point allows, and no faster than the bends of the trail that it can see)
    let most = Math.min(mph * MPH, Math.max(5, Math.sqrt(grip * off(aim, car) / Math.max(0.02, 2 * Math.sin(Math.min(Math.PI / 2, Math.abs(turn)))))));
    for (let k = i; !near && k < trail.length - 4 && (k - i) * 2 < v * 2 + 8; k++) {
      const bend = Math.abs(angle(to(trail[k + 2], trail[k + 4]) - to(trail[k], trail[k + 2]))) / 4;
      if (bend > 0.01) most = Math.min(most, Math.sqrt(grip / bend + 2 * 7 * Math.max(0, k - i) * 2));
    }
    if (Math.abs(turn) > 1) most = Math.min(most, 6);
    return pedal(turn * (1.9 + v * 0.1), most);
  };
}
