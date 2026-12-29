// A mission (waterfront/missions/) played in the street lab, without the rest of the game: its own file, from the start card to its end.
//
//   const play = await playMission(lab, row, { spot: 0, driver: (car, m) => null | { x, z, mph, through }, seconds: 200 });
//   play: { out (what finish() or fail() said, or null), seconds, log: [{ t, type, text }], run (run.mjs), m: { cars } }
//
// The screen is a list of what it would have shown, and so is what is said out loud (type 'said'); the people of the mission's scene are
// put nowhere. `driver` is asked each frame.
import { createRun } from '../../../../waterfront/missions/run.mjs';
import { createSpeaker } from '../../../../waterfront/missions/lines.mjs';
import { createChase } from '../../../../waterfront/missions/chase/index.js';
import { streetHands } from '../../../../waterfront/street-events/env.js';
import { createResetHint, stepResetHint } from '../../../../waterfront/reset-hint/reset-hint.mjs';
import { DT, MPH } from './core.mjs';
export * from './drivers.mjs';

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

/** The lines of a play that nobody would hear, because the next one begins in the same moment (one speaks at a time): one thing happened, and
 *  two said it. */
export function doubled(log) {
  const said = log.filter((l) => l.type === 'said');
  return said.slice(1).flatMap((l, i) => (l.t - said[i].t < 0.1 ? [`"${said[i].text}" and "${l.text}" at ${l.t} s`] : []));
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
  // (who speaks, by the rules of the game: missions/index.js. Every line counts as heard)
  const speaker = createSpeaker((voice, text) => { log.push({ t: +(run.on()?.t ?? 0).toFixed(2), type: 'said', text }); return true; });
  const run = createRun({
    hud: screen, done: (r, out) => { log.push({ t: +(run.on()?.t ?? 0).toFixed(2), type: 'done', text: out.title }); return {}; },
    street: {
      env: (me) => ({ ...hands.of(me), place: () => true, shot(p) { shot = p; }, later: (fn) => { later.add(fn); }, cast: cast ?? { people() {}, rider() {}, door: () => null, ready: () => true },
        push(dv, most) { if (!lab.car.grounded || lab.car.speed >= most) return false; lab.car = { ...lab.car, speed: Math.min(most, lab.car.speed + dv) }; lab.pushed = true; return true; },
        drag(most, dv, wobble = 0) { lab.car = { ...lab.car, speed: lab.car.speed > most ? Math.max(most, lab.car.speed - dv) : lab.car.speed, yawRate: (lab.car.yawRate ?? 0) + wobble }; lab.dragged = (lab.dragged ?? 0) + 1; return true; } }),
      along: hands.along, drop: (me) => { shot = null; hands.drop(me); }, say: (id, moment) => speaker.say(id, moment),
      chase: (options, env) => { const c = createChase(env, { ...options, tell(e) { log.push({ t: +(run.on()?.t ?? 0).toFixed(2), type: '.' + e.type, text: (e.hunter ? e.hunter.n + ' ' : '') + (e.how ?? '') + (e.power ? ' ' + e.power.toFixed(1) : '') }); options.tell?.(e); } }); chases.push(c); return c; },
    },
    ...actions,
  });
  run.begin(row, spot, { pose: { x: lab.car.x, z: lab.car.z, heading: lab.car.heading }, from: 'map', retry, stage, rolling });
  await new Promise((r) => setTimeout(r, 0)); // (its file)
  for (let n = 0; n < 2000 && !run.state().ready; n++) await new Promise((r) => setTimeout(r, 4));
  const was = { aim: lab.aim, input: lab.input };
  let out = null, most = 0, top = 0, stuck = 0, back = 0, hint = createResetHint(), told = 0, resets = 0;
  const been = [];
  /** Whoever drives backs away from a wall, as people do: a second and a half in reverse, the wheel the other way round. */
  const backing = () => ({ throttle: -1, steer: lab.wheelBack, brake: 0, actions: 0 });
  const m = { run, chases, hud: list.now, log, lab, places: hands.places, blocked: hands.env.blocked };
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
      // (wedged between a parked car and a wall: the game says "Press R to reset", and a second later they do. To and fro for six seconds
      // without getting anywhere, they do it too)
      const { throttle = 1 } = lab.input?.(lab.car) ?? {}, help = stepResetHint(hint, { car: lab.car, throttle, driving: !holds, dt: 2 * DT });
      hint = help.hint; told = help.reason === 'stuck' ? told + 2 * DT : 0;
      if (holds || Math.abs(throttle) < 0.3) been.length = 0; else been.push([lab.car.x, lab.car.z]);
      const nowhere = been.length > 180 && Math.hypot(lab.car.x - been.at(-181)[0], lab.car.z - been.at(-181)[1]) < 8;
      if ((told > 1 || nowhere) && lab.recover()) { told = been.length = 0; resets++; log.push({ t: +(run.on()?.t ?? 0).toFixed(2), type: 'reset', text: '' }); }
      const from = { ...lab.car };
      speaker.step(2 * DT);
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
      return { out, seconds: out?.seconds ?? null, log, state: last, chases, resets, ms: most / Math.max(1, clock * 30), topMph: top / MPH, play: m };
    },
  };
}

/** The whole of it, from its start card to its end. `each(m)`: after every frame. */
export async function playMission(lab, row, { seconds = 200, each = null, ...options } = {}) {
  const play = await beginMission(lab, row, options);
  for (let left = seconds, on = play.m.run.live(); left > 0 && on; left -= 2 * DT) { on = play.step(); each?.(play.m); }
  return play.end();
}
