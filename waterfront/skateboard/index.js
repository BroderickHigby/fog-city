// Hill runs on a skateboard: the player's own body on a board, down a real San Francisco hill with no brakes. Loaded at the
// first run, and nothing of it is there between runs.
//
//   const skate = createSkate(ctx)
//   skate.start({ hill, held, onDone, onPay }) -> true when the player stands on the board at the top of the hill
//       held: true waits for skate.go() (the start card shows); onPay({ text, points }) as something pays
//   skate.stop()   ends it: the player stands where the board is, on foot
//   onDone({ hill, points, stars, cash, falls, clean, topMph, air, near, lines })   once, at the bottom
//
// ctx: { scene, shadows, ground(x, z), walking (on-foot.js), chase (the camera on foot), mount(foot, rider) (main.js: out of the
//   car and onto the board), vehicles() (moving traffic), audio(), menuOpen() }
import { DT } from '../../src/sim/contract.ts';
import { CAR } from '../../src/sim/car.ts';
import { makeFoot } from '../../src/sim/foot.ts';
import { createBoard } from './board.js';
import { createRiderBody } from './body.js';
import { hillOf } from './hills.mjs';
import { createProps } from './props.js';
import { createRun } from './run.mjs';
import { wrap } from './ride.mjs';
import { cashOf, starsOf } from './score.mjs';
import { createBoardSound } from './sound.js';

/** The game's obstacle circles near a point as things the board can meet (ride.mjs `things`). */
export function thingsFrom(circles, y, car = null) {
  const out = [], seen = new Set();
  if (car) out.push({ key: 'taxi', x: car.x, z: car.z, y: car.y, top: car.y + CAR.bodyHeight, vx: 0, vz: 0, box: { heading: car.heading, hl: CAR.halfLength, hw: CAR.halfWidth } });
  for (const c of circles) {
    const b = c.body;
    if (b?.box) {
      if (seen.has(b.key)) continue;
      seen.add(b.key);
      const floor = b.y ?? y;
      out.push({ key: b.key, x: b.x, z: b.z, y: floor, top: floor + (b.height ?? 1.5), vx: b.vx || 0, vz: b.vz || 0, box: b.box });
    } else out.push({ key: 'c' + c.x.toFixed(1) + ',' + c.z.toFixed(1), x: c.x, z: c.z, r: c.r, y: undefined, top: y + 1.8, vx: 0, vz: 0, person: Boolean(c.person), quiet: true });
  }
  return out;
}

/** The drawn street lies this far over the ground's own mesh (m). */
const STREET = 0.148;
/** The camera looks this far over the street, 10 m ahead of the rider (m). */
const AIM = 0.55;

export function createSkate(ctx) {
  const { scene, walking, chase } = ctx, body = createRiderBody();
  let live = null;

  function start({ hill: id, held = false, onDone = null, onPay = null, seed = 1 } = {}) {
    const hill = hillOf(id);
    if (!hill || live) return false;
    let taxi = null;
    const space = {
      // (where the drawn street has not loaded yet the ground under it is all there is: the board rolls where the street will be)
      height: (x, z, y) => Math.max(walking.space.height(x, z, y), ctx.ground(x, z) + STREET), wall: walking.space.wall,
      things: (p) => thingsFrom(walking.space.circles(p), p.y, taxi && Math.hypot(taxi.x - p.x, taxi.z - p.z) < 12 ? taxi : null),
      vehicles: (p) => (ctx.vehicles?.() ?? []).filter((v) => v.active !== false && Math.abs(v.state.x - p.x) < 9 && Math.abs(v.state.z - p.z) < 9)
        .map((v) => ({ x: v.state.x, z: v.state.z, box: { heading: v.state.heading, hl: v.model.dimensions.halfLength, hw: v.model.dimensions.halfWidth } })),
    };
    const run = createRun(hill, space, { seed });
    const run0 = run.walker(), foot = makeFoot(run0.x, run0.y, run0.z, run0.heading);
    const now = { held, eye: { ...run0 }, told: false, dip: 0, streak: 0, streakAt: -9, stepMs: 0, steps: 0, worst: 0 };
    const rider = {
      step(input, jump, car) {
        if (now.held || ctx.menuOpen?.()) return;
        const t0 = performance.now();
        taxi = car;
        const events = run.step({ steer: input.steer || 0, tuck: Math.max(0, input.throttle || 0), jump }, DT);
        for (const e of events) {
          if (e.type === 'hop') sound.hit('hop');
          else if (e.type === 'land') sound.hit('land', Math.min(1, e.impact / 5));
          else if (e.type === 'thud') sound.hit('thud', Math.min(1, e.speed / 9));
          else if (e.type === 'scrape') { if (run.clock - (now.scraped ?? -1) > 0.2) { now.scraped = run.clock; sound.hit('scrape'); } }
          if (e.points > 0) { now.streak = run.clock - now.streakAt < 4 ? now.streak + 1 : 0; now.streakAt = run.clock; sound.chime(now.streak); }
          if (e.text) onPay?.(e);
        }
        if (run.phase === 'done' && !now.told) { now.told = true; onDone?.(result(run)); }
        const ms = performance.now() - t0;
        now.stepMs += ms; now.steps++; now.worst = Math.max(now.worst, ms);
      },
      walker: (was) => ({ ...was, ...run.walker(), vy: 0, grounded: true, dodge: null }),
      eye: () => now.eye,
      before: () => body.restore(),
      draw(root, dt, alpha, contact) {
        const d = run.drawn(ctx.menuOpen?.() || now.held || run.phase === 'done' ? 1 : alpha);
        now.eye = { ...d.at };
        if (root) body.pose(root, d.joints, d.look, d.feet);
        // (the camera looks down the slope with the rider, so the board stays in the picture)
        const { x, z, y, heading } = d.at, fx = Math.sin(heading) * 9, fz = -Math.cos(heading) * 9;
        const fallsAway = Math.max(-2.6, Math.min(0, space.height(x + fx, z + fz, y + 1) - y));
        now.dip += (fallsAway - now.dip) * Math.min(1, dt * 3);
        chase.rig.aim = AIM + now.dip;
        const b = d.board;
        board.group.position.set(b.x, b.y + Math.abs(Math.sin(b.roll)) * 0.11, b.z);
        board.group.rotation.set(b.pitch, -b.heading, -b.roll, 'YXZ');
        contact.add(b.x, space.height(b.x, b.z, b.y + 0.2), b.z, b.heading, 0.34, 0.95);
        props.frame();
        sound.frame(now.held ? 0 : d.at.speed, run.phase === 'ride' || run.phase === 'out' ? run.ride.grounded : false, !ctx.menuOpen?.());
        Object.assign(chase.race, { shake: run.phase === 'ride' && run.ride.grounded ? Math.max(0, d.at.speed - 11) * 0.028 : 0, fov: 17 * Math.min(1, d.at.speed / 20) ** 1.4, seconds: run.clock });
      },
      off: () => end(),
    };
    const props = createProps(run.course, (x, z) => space.height(x, z, Infinity), ctx.shadows), board = createBoard(ctx.shadows);
    const sound = createBoardSound(ctx.audio), rig = { ...chase.rig }, race = chase.race;
    // Low and close behind the rider: the street rushes past.
    Object.assign(chase.rig, { boom: 0.66, rise: 0.86, aim: AIM });
    chase.race = { on: 1, kick: 0, fov: 0, shake: 0, seconds: 0, drift: 0, swing: 0, slide: 0 };
    live = { run, now, dispose() { Object.assign(chase.rig, rig); chase.race = race; body.restore(); props.dispose(); board.dispose(); sound.dispose(); } };
    if (!ctx.mount(foot, rider)) { end(); return false; }
    scene.add(props.group, board.group);
    return true;
  }
  function end() { const was = live; live = null; was?.dispose(); }

  return {
    start,
    go() { if (live) live.now.held = false; },
    stop() { if (live) walking.dismount(); },
    get on() { return Boolean(live); },
    info: () => (live ? { phase: live.run.phase, s: live.run.s, d: live.run.course.along(live.run.walker().x, live.run.walker().z).d, off: wrap(live.run.walker().heading - live.run.course.along(live.run.walker().x, live.run.walker().z).heading), high: live.run.ride.grounded ? 0 : live.run.ride.high, length: live.run.course.length, clock: live.run.clock, speed: live.now.held ? 0 : live.run.walker().speed, falls: live.run.falls, score: { ...live.run.score }, stepMs: live.now.stepMs / Math.max(1, live.now.steps), worstMs: live.now.worst } : null),
  };
}

/** What a finished run gives: points, stars, cash and up to three short lines. */
export function result(run) {
  const s = run.score;
  return { hill: run.course.hill.id, points: s.points, stars: Math.max(1, starsOf(s.points)), cash: cashOf(s.points), falls: s.falls, clean: !s.falls, topMph: Math.round(s.top), air: s.air, near: s.near + s.over,
    lines: [`Top speed ${Math.round(s.top)} mph`, `Air ${s.air.toFixed(1)} s`, s.falls ? `${s.falls} fall${s.falls > 1 ? 's' : ''}` : 'No falls!'] };
}
