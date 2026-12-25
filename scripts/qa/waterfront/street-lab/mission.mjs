// A mission (waterfront/missions/) played in the street lab, without the rest of the game: its own file, from the start card to its end.
//
//   const play = await playMission(lab, row, { spot: 0, driver: (car, m) => null | { x, z, mph, through }, seconds: 200 });
//   play: { out (what finish() or fail() said, or null), seconds, log: [{ t, type, text }], run (run.mjs), m: { cars } }
//
// The screen is a list of what it would have shown; the people of the mission's scene are put nowhere. `driver` is asked each frame.
import { createRun } from '../../../../waterfront/missions/run.mjs';
import { createChase } from '../../../../waterfront/missions/chase/index.js';
import { streetHands } from '../../../../waterfront/street-events/env.js';
import { makeRoute } from '../../../../waterfront/route.mjs';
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

/**
 * A mission begun in the lab, a frame at a time: { m, step() (false once it is over), end() (what playMission returns) }.
 * `hud`: the real screen (missions/hud.js) on the lab's page, else a list of what it would show. `look(shot)`: puts the camera, each frame.
 */
export async function beginMission(lab, row, { spot = 0, pose = null, driver = () => null, retry = false, stage = 0, rolling = false, mph = 45, seed = 1, straight = false, hud = null, look = null, cast = null, actions = null } = {}) {
  const at = pose ?? row.spots[spot], log = [];
  lab.start({ pose: at, mph, seed, straight, metres: 12000, speed: rolling ? mph * MPH : 0 });
  const cam = lab.camera, hands = streetHands(lab.ctx), state = { driving: true, free: false, roam: false, calm: false, quiet: false, hold: true, mission: true };
  // (the camera of the game: behind the car and above it; a mission's scene may have it)
  let shot = null, clock = 0;
  const film = () => {
    if (look) return look(shot);
    const c = lab.car;
    if (shot?.to) { cam.position.set(shot.x, shot.y, shot.z); cam.lookAt(shot.to.x, shot.to.y, shot.to.z); }
    else { cam.position.set(c.x - Math.sin(c.heading) * 8, c.y + 3, c.z + Math.cos(c.heading) * 8); cam.lookAt(c.x, c.y + 1, c.z); }
    cam.updateMatrixWorld();
  };
  film();
  const list = noScreen(log, () => run.on()?.t ?? clock), chases = [], later = new Set();
  // (the real screen shows it, and the list keeps it too)
  const screen = hud ? Object.fromEntries(Object.keys(hud).map((k) => [k, typeof hud[k] === 'function' && list[k] ? (...a) => { list[k](...a); return hud[k](...a); } : hud[k]])) : list;
  const run = createRun({
    hud: screen, done: (r, out) => { log.push({ t: +(run.on()?.t ?? 0).toFixed(2), type: 'done', text: out.title }); return {}; },
    street: {
      env: (me) => ({ ...hands.of(me), place: () => true, shot(p) { shot = p; }, later: (fn) => { later.add(fn); }, cast: cast ?? { people() {}, rider() {}, door: () => null, ready: () => true },
        push(dv, most) { if (!lab.car.grounded || lab.car.speed >= most) return false; lab.car = { ...lab.car, speed: Math.min(most, lab.car.speed + dv) }; lab.pushed = true; return true; } }),
      along: hands.along, drop: (me) => { shot = null; hands.drop(me); },
      chase: (options, env) => { const c = createChase(env, { ...options, tell(e) { log.push({ t: +(run.on()?.t ?? 0).toFixed(2), type: '.' + e.type, text: (e.hunter ? e.hunter.n + ' ' : '') + (e.how ?? '') + (e.power ? ' ' + e.power.toFixed(1) : '') }); options.tell?.(e); } }); chases.push(c); return c; },
    },
    ...actions,
  });
  run.begin(row, spot, { pose: { x: lab.car.x, z: lab.car.z, heading: lab.car.heading }, from: 'map', retry, stage, rolling });
  await new Promise((r) => setTimeout(r, 0)); // (its file)
  for (let n = 0; n < 2000 && !run.state().ready; n++) await new Promise((r) => setTimeout(r, 4));
  const was = { aim: lab.aim, input: lab.input };
  let out = null, most = 0, top = 0, stuck = 0, back = 0;
  /** Whoever drives backs away from a wall, as people do: a second and a half in reverse, the wheel the other way round. */
  const backing = () => ({ throttle: -1, steer: lab.wheelBack, brake: 0, actions: 0 });
  const m = { run, chases, hud: list.now, log, lab, places: hands.places };
  return {
    m,
    step() {
      const holds = run.holds(), wish = holds ? null : driver(lab.car, m);
      stuck = !holds && typeof wish !== 'function' && Math.abs(lab.car.speed) < 0.8 ? stuck + 2 * DT : 0;
      if (stuck > 0.8) {
        const way = lab.where(lab.car.x, lab.car.z), on = lab.drive.at(Math.min(lab.drive.length, way.s + 14), 0), turn = Math.atan2(on.x - lab.car.x, -(on.z - lab.car.z)) - lab.car.heading;
        stuck = 0; back = 1.5; lab.wheelBack = -Math.sign(Math.sin(turn)) || 1;
      }
      back = Math.max(0, back - 2 * DT);
      lab.input = holds ? () => ({ throttle: 0, steer: 0, brake: 1, actions: 0 }) : typeof wish === 'function' ? wish : back > 0 ? backing : null;
      lab.aim = () => (typeof wish === 'function' ? null : wish);
      const from = { ...lab.car };
      lab.frame(); film();
      clock += 2 * DT; top = Math.max(top, lab.car.speed);
      const f = { ticks: 2, dt: 2 * DT, state, g: { car: lab.car, mode: 'driver', walking: null } };
      const t0 = performance.now();
      hands.frame(f);
      run.step(2, from, lab.car, null, f.g);
      run.draw(2 * DT, lab.car);
      for (const fn of [...later]) if (fn(2 * DT) === true) later.delete(fn);
      hands.flush(f);
      most += performance.now() - t0;
      out ??= run.on()?.out ?? null;
      return run.live() !== null && run.phase() !== 'result';
    },
    end() {
      const last = run.state();
      run.close('close');
      lab.aim = was.aim; lab.input = was.input;
      return { out, seconds: out?.seconds ?? null, log, state: last, chases, ms: most / Math.max(1, clock * 30), topMph: top / MPH, play: m };
    },
  };
}

/** The whole of it, from its start card to its end. `each(m)`: after every frame. */
export async function playMission(lab, row, { seconds = 200, each = null, ...options } = {}) {
  const play = await beginMission(lab, row, options);
  for (let left = seconds, on = play.m.run.live(); left > 0 && on; left -= 2 * DT) { on = play.step(); each?.(play.m); }
  return play.end();
}

/**
 * Somebody in a hurry, for playMission's `driver`: straight on, whatever the street is called there, at `mph` and as fast as its bends allow,
 * past the cars ahead on the side that has room, and through the mission's target (the arrow of its screen) when that stands in his street.
 * (`gates: false`: he does not care for the target.) Where the street ends he takes the turn that slows him least. He holds the wheel
 * himself: the lab's own driver keeps to its lane.
 */
export function bold({ mph = 75, grip = 6.5, brake = 8, gates = true } = {}) {
  let side = null, turned = null, stuck = 0, back = 0, wheel = 1;
  const cuts = new Map(); // (how far before and after a crossing he leaves the street's line)
  const partOf = ({ edge, points }) => ({ id: edge.id, name: edge.name, width: edge.widthM, lanes: edge.lanes, oneway: edge.oneway, points });
  return (car, m) => {
    const on = m.places.ahead(), v = Math.max(0, car.speed);
    if (!on) return null;
    let { route, s0, joints } = on;
    // (the street ends: on along the street with the least turn)
    if (route.length - s0 < 40 + v * 4) {
      const last = on.ways.at(-1), key = on.ways.map((w) => w.edge.id).join();
      if (turned?.key !== key) {
        const exits = (m.lab.ctx.traffic.streets.exits.get(last.to) ?? []).filter((e) => !on.used.has(e.edge.id) && e.edge.widthM >= 7), was = to2(last.points.at(-2), last.points.at(-1));
        const next = exits.sort((a, b) => Math.abs(angle(to2(a.points[0], a.points[1]) - was)) - Math.abs(angle(to2(b.points[0], b.points[1]) - was)))[0];
        turned = { key, route: next ? makeRoute({ edges: [...on.ways, next].map(partOf), districts: [] }) : null, joints: [...on.joints] };
      }
      if (turned.route) { route = turned.route; joints = turned.joints; s0 = route.nearest(car.x, car.z).s; }
    }
    const end = route.length - 1, own = route.lane(s0), wide = route.street(s0).width / 2 - 1.6;
    // (the line of a wide street jumps sideways at each crossing, and back again after it. Nobody drives that: he goes from the last
    // of the street before it to the first of the street after it, and only as wide as makes his way straighter)
    const over = (j) => {
      const key = joints.length + ':' + j.node + ':' + route.length.toFixed(0);
      if (cuts.has(key)) return cuts.get(key);
      let by = 8, least = Infinity;
      for (const w of [8, 14, 20, 27, 34, 42, 50]) {
        const from = Math.max(0, j.s - w), to = Math.min(end, j.s + w), a = route.at(from), b = route.at(to), way = to2([a.x, a.z], [b.x, b.z]);
        const turn = Math.abs(angle(way - a.heading)) + Math.abs(angle(b.heading - way));
        if (turn < least - 0.12) { least = turn; by = w; }
      }
      cuts.set(key, by);
      return by;
    };
    const line = (s, d) => {
      for (const j of joints) {
        if (Math.abs(s - j.s) >= 50) continue;
        const by = over(j);
        if (Math.abs(s - j.s) >= by) continue;
        const a = route.at(Math.max(0, j.s - by), d), b = route.at(Math.min(end, j.s + by), d), k = (s - j.s + by) / (2 * by);
        return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k };
      }
      return route.at(s, d);
    };
    const point = (a, d) => { const p = { x: 0, z: 0 }; for (const k of [-6, 0, 6]) { const q = line(Math.min(end, Math.max(0, s0 + a + k)), d); p.x += q.x / 3; p.z += q.z / 3; } return p; };
    const t = m.hud.target, gate = t && route.nearest(t.x, t.z), far = gate ? gate.s - s0 : null, through = gates && gate && gate.dist < 9 && far > 0 && far < 120 ? gate.d : null;
    // Whoever is in the way when he gets there: the cars ahead of him on his street, and those that come across it at a corner.
    const there = [];
    for (const o of m.lab.traffic.vehicles) {
      if (o.gone || o.taken || Math.hypot(o.state.x - car.x, o.state.z - car.z) > 130) continue;
      const vx = Math.sin(o.state.heading) * o.state.speed, vz = -Math.cos(o.state.heading) * o.state.speed;
      for (let t = 0, first = null; t < 3.4; t += 0.2) {
        const p = route.nearest(o.state.x + vx * t, o.state.z + vz * t), ahead = p.s - s0 - Math.max(8, v) * t;
        if (p.dist > 14 || p.s < s0 - 3) continue;
        if (Math.abs(ahead) < 6 || (first !== null && ahead * first < 0)) { there.push({ m: Math.max(0, p.s - s0 - 5), d: p.d }); break; }
        first = ahead;
      }
    }
    /** How long the line `d` m right of the street's own is free (m). */
    const free = (d) => there.reduce((least, o) => (Math.abs(o.d - d) < 2.6 ? Math.min(least, o.m) : least), 100);
    let best = own, most = -Infinity;
    for (const d of [through, side, own, own - 1.8, own - 3.6, own + 1.8, own - 5.4]) {
      if (d === null || Math.abs(d) > wide) continue;
      const worth = free(d) - Math.abs(d - own) * 0.8 + (d === through ? 25 : d === side ? 6 : 0);
      if (worth > most + 1e-6) { most = worth; best = d; }
    }
    side = best;
    const aim = point(Math.max(9, 6 + v * 0.6), best), turn = angle(to2([car.x, car.z], [aim.x, aim.z]) - car.heading);
    // (the wheel for the arc to that point: the car turns at most 0.64 rad/s, and 8 m/s² sideways, measured)
    const arc = (2 * v * Math.sin(Math.max(-1.5, Math.min(1.5, turn)))) / Math.hypot(aim.x - car.x, aim.z - car.z), steer = v < 6 ? turn * 2 : arc / Math.min(0.64, 8 / v);
    let fast = mph * MPH;
    for (let a = 0; a < v * v / (2 * brake) + 12; a += 7) {
      const p = point(a, 0), q = point(a + 14, 0), r = point(a + 28, 0), bend = Math.abs(angle(to2([q.x, q.z], [r.x, r.z]) - to2([p.x, p.z], [q.x, q.z]))) / 14;
      if (bend > 0.004) fast = Math.min(fast, Math.sqrt(grip / bend + 2 * brake * Math.max(0, a - 4)));
    }
    // (somebody is in the way whatever he does: he brakes for them)
    if (most < 18 + v * 0.5) fast = Math.min(fast, Math.max(6, v - 4));
    stuck = Math.abs(car.speed) < 0.8 ? stuck + 2 * DT : 0;
    if (stuck > 0.6) { stuck = 0; back = 1.4; wheel = -Math.sign(turn) || 1; }
    if ((back -= 2 * DT) > 0) return () => ({ throttle: -1, steer: wheel, brake: 0, actions: 0 });
    return () => ({ throttle: v < fast - 0.3 ? 1 : v < fast + 1 ? 0.3 : 0, steer: Math.max(-1, Math.min(1, steer)), brake: v > fast + 1.5 ? 1 : 0, actions: 0 });
  };
}
/** Somebody who fights back: as bold does, and the wheel over into whoever of the hunters is beside him. */
export function fighting({ mph = 50 } = {}) {
  const on = bold({ mph, gates: false });
  return (car, m) => {
    const drive = on(car, m), h = m.chases[0]?.pack.turn()?.h, s = Math.sin(car.heading), c = Math.cos(car.heading);
    if (!h || h.mode !== 'drive' || typeof drive !== 'function') return drive;
    const along = (h.x - car.x) * s - (h.z - car.z) * c, side = (h.x - car.x) * c + (h.z - car.z) * s;
    if (Math.abs(along) > 4.2 || Math.abs(side) > 5.5) return drive;
    return () => ({ ...drive(), steer: Math.sign(side) });
  };
}
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a)), to2 = ([ax, az], [bx, bz]) => Math.atan2(bx - ax, -(bz - az));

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
