// One playground run: a small state machine per kind, stepped once per drawn frame with a sample of the
// game. Pure: no DOM, no three.js, no clock (the sample carries the time).
//
// sample = { t (s since "Go"), dt, car: { x, z, y, heading, speed, lateral, grounded, airTicks,
//            landingSpeed, roll, pitch, personBumps, hits }, onFoot: { x, z } | null,
//            view: { x, z, fx, fz } (the camera), snap (a photo was asked for this frame) }
// step(sample) returns { status: 'running' | 'done' | 'failed', result?, reason?, hud, events }.
// hud = { clock (s left, or s gone for a trial), lines: [text], target: { x, z, label } | null, progress (0..1) }.
//
// People are never hurt, and a run never pays for a touch: when personBumps goes up the run fails
// ("People first"). The car's contact with a person is a gentle push in the sim; this is the game rule.
import { RULES, forward } from './challenges.mjs';
import { jumpScore, trialScore, driftRate, driftScore, trapScore, photoScore, deliveryScore, clock, MPH } from './score.mjs';
import { createProgress, advanceProgress, crossed, wrongWay } from '../race/course.mjs';

const DEG = 180 / Math.PI;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const slipDeg = (car) => Math.abs(Math.atan2(car.lateral ?? 0, Math.max(0.5, Math.abs(car.speed)))) * DEG;

/** A point relative to a line through `o` facing `heading`: along (forward +) and across (right +). */
export function frame(o, heading, p) {
  const { fx, fz } = forward(heading), dx = p.x - o.x, dz = p.z - o.z;
  return { along: dx * fx + dz * fz, across: -dx * fz + dz * fx };
}

function guard(state, sample) {
  const bumps = sample.car?.personBumps ?? 0;
  if (state.bumps === undefined || bumps < state.bumps) state.bumps = bumps; // (a placed car starts at 0)
  if (bumps > state.bumps) return { status: 'failed', reason: 'People first: you touched someone. No score.', hud: state.hud, events: [] };
  return null;
}

/** The run for a resolved challenge. `extra`: { course } for a trial, { drops } for a delivery. */
export function createRun(ch, extra = {}) {
  const kind = ch.kind;
  const st = { hud: { clock: 0, lines: [], target: null, progress: 0 } };
  if (kind === 'jump') Object.assign(st, { phase: 'approach', lastGround: null, takeoff: null, maxAir: 0 });
  if (kind === 'trial') Object.assign(st, { progress: createProgress(extra.course.start) });
  if (kind === 'delivery') Object.assign(st, { drops: extra.drops, next: 0, hits: null, scrapes: 0 });
  if (kind === 'drift') Object.assign(st, { points: 0, inside: 0 });
  if (kind === 'trap') Object.assign(st, { prevAlong: null });
  if (kind === 'photo') Object.assign(st, { found: [] });

  function step(s) {
    const fail = guard(st, s);
    if (fail) return fail;
    const events = [], car = s.car;
    const hud = (h) => (st.hud = h);

    if (kind === 'jump') {
      const R = RULES.jump, left = R.seconds - s.t;
      const f = frame(ch.crest, ch.heading, car), lo = (ch.takeoff ?? 0) - 25;
      const inWindow = f.along >= lo && f.along <= 45 && Math.abs(f.across) <= R.lane;
      const airborne = !car.grounded || car.airTicks > 0;
      if (st.phase === 'approach') {
        if (airborne && inWindow && st.lastGround) {
          st.phase = 'air'; st.takeoff = { ...st.lastGround }; st.maxAir = car.airTicks || 1;
          events.push({ type: 'takeoff', speed: car.speed });
        } else if (!airborne) st.lastGround = { x: car.x, z: car.z, speed: car.speed };
        if (st.phase === 'approach' && f.along > 45 && Math.abs(f.across) <= 40) return { status: 'failed', reason: 'No air. Hit the crest faster.', hud: st.hud, events };
      } else if (st.phase === 'air') {
        st.maxAir = Math.max(st.maxAir, car.airTicks);
        if (!airborne) {
          const air = (st.maxAir + 1) / 60, dist = Math.hypot(car.x - st.takeoff.x, car.z - st.takeoff.z);
          if (air < 8 / 60) { st.phase = 'approach'; st.lastGround = { x: car.x, z: car.z, speed: car.speed }; } // (a hop on a bump)
          else {
            const travel = Math.atan2(car.x - st.takeoff.x, -(car.z - st.takeoff.z));
            const r = jumpScore({ dist, air, land: { landingSpeed: car.landingSpeed, roll: car.roll, pitch: car.pitch, yawOff: wrap(car.heading - travel) } }, ch.par);
            return { status: 'done', result: { ...r, dist, air, speed: st.takeoff.speed }, hud: st.hud, events };
          }
        }
      }
      if (left <= 0) return { status: 'failed', reason: 'Out of time.', hud: st.hud, events };
      hud({ clock: left, progress: Math.max(0, Math.min(1, (f.along + ch.runUp) / ch.runUp)),
        lines: [st.phase === 'air' ? 'In the air!' : `${Math.round(car.speed * MPH)} mph · crest in ${Math.max(0, Math.round(-f.along))} m`],
        target: st.phase === 'approach' ? { x: ch.crest.x, z: ch.crest.z, label: 'Crest' } : null });
    }

    if (kind === 'trial') {
      const c = extra.course, par = ch.par;
      const near = c.route.nearest(car.x, car.z);
      st.progress = advanceProgress(st.progress, near, c.gates);
      if (crossed(st.progress, c.finish, c.gates)) return { status: 'done', result: { ...trialScore(s.t, par), seconds: s.t }, hud: st.hud, events };
      if (s.t > par * 3) return { status: 'failed', reason: 'Out of time.', hud: st.hud, events };
      const ahead = c.route.at(Math.min(c.finish, st.progress.best + 45));
      const left = c.finish - st.progress.best;
      hud({ clock: s.t, progress: 1 - left / c.length, target: { x: ahead.x, z: ahead.z, label: Math.round(left) + ' m to go' },
        lines: [wrongWay(st.progress) ? 'Wrong way!' : near.dist > 25 ? 'Back to the route' : `${Math.round(left)} m to go · par ${clock(par)}`] });
    }

    if (kind === 'delivery') {
      const R = RULES.delivery, left = R.seconds - s.t, drop = st.drops[st.next];
      if (st.hits === null || car.hits < st.hits) st.hits = car.hits ?? 0;
      if ((car.hits ?? 0) > st.hits) { st.scrapes++; st.hits = car.hits; }
      const p = s.onFoot ?? car;
      if (drop && Math.hypot(p.x - drop.x, p.z - drop.z) <= R.reach && Math.abs(s.onFoot ? 0 : car.speed) <= R.stop) {
        events.push({ type: 'drop', n: st.next + 1, street: drop.street });
        st.next++;
      }
      const total = st.drops.length;
      if (st.next >= total || left <= 0) {
        const r = deliveryScore(st.next, total, left, st.scrapes === 0);
        return st.next ? { status: 'done', result: r, hud: st.hud, events } : { status: 'failed', reason: 'Out of time.', hud: st.hud, events };
      }
      const d = st.drops[st.next];
      hud({ clock: left, progress: st.next / total, target: { x: d.x, z: d.z, label: 'Drop ' + (st.next + 1) },
        lines: [`Drop ${st.next + 1} of ${total} · ${d.street}`, 'Stop at the door'] });
    }

    if (kind === 'drift') {
      const R = RULES.drift, left = R.seconds - s.t;
      const inside = Math.hypot(car.x - ch.center.x, car.z - ch.center.z) <= ch.radius;
      const slip = slipDeg(car);
      const rate = inside && car.grounded ? driftRate(slip, Math.abs(car.speed), R.minSlipDeg, ch.minSpeed ?? R.minSpeed) : 0;
      st.points += rate * s.dt;
      if (rate > 0) st.inside += s.dt;
      if (left <= 0) return { status: 'done', result: driftScore(st.points), hud: st.hud, events };
      hud({ clock: left, progress: s.t / R.seconds, target: inside ? null : { x: ch.center.x, z: ch.center.z, label: 'Back in the ring' },
        lines: [`${Math.round(st.points)} pts${rate > 0 ? ` · ${Math.round(slip)}° slide` : ''}`, inside ? 'Slide it!' : 'Outside the ring: no points'] });
    }

    if (kind === 'trap') {
      const R = RULES.trap, left = R.seconds - s.t, f = frame(ch.gate, ch.heading, car);
      if (st.prevAlong !== null && st.prevAlong < 0 && f.along >= 0 && Math.abs(f.across) <= R.gate)
        return { status: 'done', result: { ...trapScore(Math.abs(car.speed)), speed: car.speed }, hud: st.hud, events };
      st.prevAlong = f.along;
      if (left <= 0) return { status: 'failed', reason: 'Out of time.', hud: st.hud, events };
      hud({ clock: left, progress: Math.max(0, Math.min(1, 1 + f.along / ch.runUp)), target: { x: ch.gate.x, z: ch.gate.z, label: 'Camera' },
        lines: [`${Math.round(Math.abs(car.speed) * MPH)} mph · camera in ${Math.max(0, Math.round(-f.along))} m`] });
    }

    if (kind === 'photo') {
      const R = RULES.photo, left = R.seconds - s.t, total = ch.targets.length;
      if (s.snap) {
        const shot = judgePhoto(ch.targets.filter((t) => !st.found.includes(t.id)), s, R);
        if (shot.target) { st.found.push(shot.target.id); events.push({ type: 'photo', target: shot.target }); }
        else events.push({ type: 'miss', hint: shot.hint });
      }
      if (st.found.length >= total || left <= 0) {
        const r = photoScore(st.found.length, total, left);
        return st.found.length ? { status: 'done', result: r, hud: st.hud, events } : { status: 'failed', reason: 'Out of time.', hud: st.hud, events };
      }
      const todo = ch.targets.filter((t) => !st.found.includes(t.id));
      const near = todo.reduce((a, b) => (Math.hypot(b.x - s.view.x, b.z - s.view.z) < Math.hypot(a.x - s.view.x, a.z - s.view.z) ? b : a));
      hud({ clock: left, progress: st.found.length / total, target: { x: near.x, z: near.z, label: near.name },
        lines: todo.map((t) => '◻ ' + t.name).concat(ch.targets.filter((t) => st.found.includes(t.id)).map((t) => '✓ ' + t.name)) });
    }
    return { status: 'running', hud: st.hud, events };
  }
  return { step, state: st };
}

/**
 * A photo counts when the camera stands within the sight's range, faces it within RULES.photo.cone
 * degrees, and the car is stopped (or the player is on foot). Returns { target } or { hint }.
 */
export function judgePhoto(targets, s, R = RULES.photo) {
  const moving = !s.onFoot && Math.abs(s.car?.speed ?? 0) > R.stop;
  if (moving) return { target: null, hint: 'Stop to frame the photo' };
  let best = null, hint = 'No sight in the frame';
  const look = Math.atan2(s.view.fx, -s.view.fz);
  for (const t of targets) {
    const d = Math.hypot(t.x - s.view.x, t.z - s.view.z);
    const off = Math.abs(wrap(Math.atan2(t.x - s.view.x, -(t.z - s.view.z)) - look)) * DEG;
    if (off <= R.cone && d > t.range) hint = `${t.name}: get closer`;
    if (off <= R.cone && d <= t.range && (!best || off < best.off)) best = { t, off };
  }
  return best ? { target: best.t } : { target: null, hint };
}
