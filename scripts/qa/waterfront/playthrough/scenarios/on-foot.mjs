// On foot, other cars, water and recovery: a player gets out of the cab, walks, takes another car, drives
// into the bay and presses R in odd places. The bot uses the pad as a player does: Y gets out and back in
// (F on the keyboard), the left stick walks, R3 runs, X asks for a rider, R is the reset key. Page parts:
// on-foot.page.js (the `foot-path` and `steer-to` goals, the `foot` view).
//
// Test hooks are used to look, and `placeCar` puts the cab at the start of a water or reset test (the
// subject of that test starts there, as the brief allows). Nothing else calls the game's own functions.
import { HAND } from '../bot-core.mjs';
import { StepFailed } from '../session.mjs';
import { askOnce, askRider, receiptOf, whatTook } from './fares.mjs';
import { WATER_CRASH_CENTS } from '../../../../../waterfront/taximeter.mjs';

const PAGE = new URL('../on-foot.page.js', import.meta.url);
const dollars = (cents) => '$' + (cents / 100).toFixed(2);
const round = (p) => p && { x: +p.x.toFixed(1), z: +p.z.toFixed(1), ...(p.y !== undefined ? { y: +p.y.toFixed(2) } : {}) };
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const foot = (v) => v.extra?.foot ?? {};

/** Boot at a start and press Drive. */
async function open(s, start, query = {}) {
  return s.step('Open the game and press Drive', async () => {
    const v = await s.boot({ view: start, ...query });
    if (v.mode === 'intro') await s.click('#drive');
    const d = await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
    await s.goal({ kind: 'brake' });
    await s.pass(1.5);
    return { bootSeconds: s.bootSeconds, at: round(d.car), cents: d.earnings.cents, onFoot: Boolean(d.onFoot) };
  });
}

/** Y on the pad: out of the car (or in). Waits for the walker (or for the seat). */
export async function getOut(s, what = 'the walker') {
  await s.goal({ kind: 'brake' });
  await s.until('the cab to stand', (v) => Math.abs(v.car.speed) < .3, { sim: 20 });
  await s.goal({ kind: 'idle' });
  const t0 = s.last.t;
  await s.tap(HAND.door, 8);
  const v = await s.until(what + ' to stand on the street', (v) => v.onFoot && !foot(v).door.active, { sim: 15 });
  return { seconds: +(v.t - t0).toFixed(1), at: round(v.onFoot), prompt: foot(v).prompt };
}
export async function getIn(s, kind = 'taxi', { sim = 15 } = {}) {
  const v0 = s.last;
  if (foot(v0).target?.kind !== kind) throw new StepFailed(`Y would not get into the ${kind}: the prompt says "${foot(v0).prompt}" (target ${foot(v0).target?.kind ?? 'none'})`, { foot: foot(v0) });
  await s.goal({ kind: 'idle' });
  const t0 = v0.t;
  await s.tap(HAND.door, 8);
  const v = await s.until(`the player to sit in the ${kind}`, (v) => !v.onFoot && !foot(v).door.active && !foot(v).door.walkingToDoor && !foot(v).takeover?.active, { sim });
  return { seconds: +(v.t - t0).toFixed(1), vehicle: v.vehicle, riding: foot(v).riding };
}

/** Walk a list of points; fails when the walker made no progress for `stall` s. */
async function walk(s, what, points, { run = false, within = 1.5, sim = 300, stall = 40, done = null } = {}) {
  const t0 = s.last.t, from = s.last.onFoot;
  const end = { x: points.at(-1)[0], z: points.at(-1)[1] };
  // (progress: the walker moves 2 m from where it last stood; a walk round a car takes it farther from the end for a while)
  let anchor = from, since = t0;
  await s.goal({ kind: 'foot-path', points, run, within });
  const v = await s.until(what, (v) => (done ? done(v) : v.onFoot && Math.hypot(v.onFoot.x - end.x, v.onFoot.z - end.z) < within + .3), { sim,
    fail: (v) => {
      if (!v.onFoot) return 'the walker is gone (the player is no longer on foot)';
      if (v.onFoot.y < -5) return `the walker fell through the ground (y ${v.onFoot.y.toFixed(1)})`;
      const d = Math.hypot(v.onFoot.x - end.x, v.onFoot.z - end.z);
      if (Math.hypot(v.onFoot.x - anchor.x, v.onFoot.z - anchor.z) > 2) { anchor = v.onFoot; since = v.t; }
      return v.t - since > stall ? `the walker made no progress for ${stall} s (${Math.round(d)} m to go)` : null;
    } });
  await s.goal({ kind: 'idle' });
  return { seconds: +(v.t - t0).toFixed(1), metres: Math.round(dist(v.onFoot, from)), at: round(v.onFoot) };
}

/** A walk beside the cab's street: points `from`..`to` m along the route, `width / 2 + 2.2` m to the walker's side of
 *  the cab's lane. */
async function sidewalk(s, from, to, step = 10) {
  return s.eval(([from, to, step]) => {
    // (routeAt(s) is the pose in the taxi's lane, not the street's middle. The walker gets out at the driver's door,
    // on the street side, so for a cab in the right-hand lane these points lie near the far curb, not on a sidewalk:
    // on Avila St (11 m wide) they ran along the far curb, and the walk stopped at a house front 8 m on (bot run
    // 50450006794, and the same stop replayed locally). Measured from the middle (routeAt(s, 0)) the points are on a
    // sidewalk, and the walker must pass the cars parked at its curb: in local runs it then stuck in foot-walk-back
    // (2 m short of the taxi on the way back) and in foot-fare-aboard seed 2 (3 m into the walk). foot-walk-back and
    // foot-walk-away-reset pass with these points on Marina Blvd; foot-fare-aboard walks in the street instead
    // (streetAhead). 2026-12-19, CodeRabbit on PR 249)
    const w = window.__waterfront, i = w.info(), s0 = i.routeMetres, p = i.onFoot ?? i.car, here = w.routeAt(s0);
    // (the walker's side of the taxi's lane: + is right of the route's way)
    const side = Math.sign((p.x - here.x) * Math.cos(here.heading) + (p.z - here.z) * Math.sin(here.heading)) || 1;
    const out = [];
    for (let d = from; from <= to ? d <= to : d >= to; d += from <= to ? step : -step) {
      const q = w.routeAt(s0 + d), off = side * (q.width / 2 + 2.2);
      out.push([q.x + Math.cos(q.heading) * off, q.z + Math.sin(q.heading) * off]);
    }
    return out;
  }, [from, to, step]);
}

/** The street ahead of the cab: points `from`..`to` m along the route, `gap` m to the walker's side of the cab's lane.
 *  The cab has just driven that lane, so no parked car, house front, hedge or sidewalk furniture stands there. */
async function streetAhead(s, from, to, step = 5, gap = 2) {
  return s.eval(([from, to, step, gap]) => {
    const w = window.__waterfront, i = w.info(), s0 = i.routeMetres, p = i.onFoot ?? i.car, here = w.routeAt(s0);
    // (+ is right of the route's way; the walker gets out on the left, the street side)
    const side = Math.sign((p.x - here.x) * Math.cos(here.heading) + (p.z - here.z) * Math.sin(here.heading)) || -1;
    const out = [];
    for (let d = from; d <= to; d += step) {
      const q = w.routeAt(s0 + d);
      out.push([q.x + Math.cos(q.heading) * side * gap, q.z + Math.sin(q.heading) * side * gap]);
    }
    return out;
  }, [from, to, step, gap]);
}

/** A point `gap` m out from the side of a parked body (the side nearer `from`). */
function besideBody(b, from, gap = 1.3) {
  const rx = Math.cos(b.heading), rz = Math.sin(b.heading), side = Math.sign((from.x - b.x) * rx + (from.z - b.z) * rz) || 1;
  const r = (b.halfWidth ?? 1) + gap;
  return [b.x + rx * r * side, b.z + rz * r * side];
}

/** The walker goes to the nearest parked car that can be reached (the first three in 80 m), until Y would open it. */
export async function walkToParked(s) {
  const p = s.last.onFoot;
  const near = await s.eval(([x, z]) => window.__waterfront.vehiclesNear(x, z, 80), [p.x, p.z]);
  const list = [...near.kerb.map((k) => ({ ...k, kind: 'kerb' })), ...near.parked.filter((v) => !v.sports).map((v) => ({ ...v, kind: 'family' }))].sort((a, b) => a.d - b.d);
  for (const c of list.slice(0, 3)) {
    try {
      const r = await walk(s, `the ${c.model}`, [besideBody(c, s.last.onFoot, 1.1)], { sim: 120, stall: 30, done: (v) => foot(v).target && foot(v).target.kind !== 'taxi' });
      return { car: { id: c.id, model: c.model, kind: c.kind, at: round(c) }, ...r, prompt: foot(s.last).prompt };
    } catch (error) { if (!(error instanceof StepFailed)) throw error; }
  }
  throw new StepFailed('No parked car in 80 m could be reached on foot', { tried: list.slice(0, 3).map((c) => ({ id: c.id, at: round(c) })) });
}

/** The nearest street (the game's road graph) to a point: { metres, name }; 0 metres on the street itself. */
export async function nearestStreet(s, p) {
  return s.eval(([x, z]) => {
    let best = { metres: Infinity, name: null };
    for (const e of window.__waterfront.roadEdges()) {
      if (e.kind === 'footway' || e.kind === 'path') continue;
      for (let k = 1; k < e.points.length; k++) {
        const [ax, az] = e.points[k - 1], [bx, bz] = e.points[k], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), d = Math.hypot(ax + dx * t - x, az + dz * t - z) - (e.widthM ?? 8) / 2;
        if (d < best.metres) best = { metres: Math.max(0, +d.toFixed(1)), name: e.name };
      }
    }
    return best;
  }, [p.x, p.z]);
}

/** Can the player drive off from here: `metres` straight on (or back) at a walking pace with the stick. */
async function driveOff(s, metres = 30, { sim = 25, route = false } = {}) {
  const v0 = await s.view(), c = v0.car;
  for (const dir of route ? [-1] : [1, -1]) {
    const to = { x: c.x + Math.sin(c.heading) * 200 * dir, z: c.z - Math.cos(c.heading) * 200 * dir };
    await s.goal(dir > 0 ? { kind: 'steer-to', to, top: 6 } : { kind: 'route' });
    try {
      const v = await s.until(`the cab to drive ${metres} m`, (v) => dist(v.car, c) > metres, { sim });
      await s.goal({ kind: 'brake' });
      return { metres: Math.round(dist(v.car, c)), how: dir > 0 ? 'straight on' : 'along the route', seconds: +(v.t - v0.t).toFixed(1) };
    } catch (error) { if (!(error instanceof StepFailed) || dir < 0) throw error; }
  }
  return null;
}

/**
 * Walk to the cab until Y would get into it, as a player does: to the door side first; when a car stands
 * in the way (a street car queued beside the cab) or the walker is stuck, round to the other side, the
 * front or the back. `cab`: { x, z, heading }.
 */
export async function walkToCab(s, cab, { run = true, sim = 120, first = [] } = {}) {
  const c = { x: cab.x, z: cab.z, heading: cab.heading, halfWidth: 1 };
  const fx = Math.sin(c.heading), fz = -Math.cos(c.heading), from = s.last.onFoot;
  const rx = Math.cos(c.heading), rz = Math.sin(c.heading), side = Math.sign((from.x - c.x) * rx + (from.z - c.z) * rz) || 1;
  // (a point by the cab: `along` m ahead, `out` m to the walker's side, -out to the far side; 5.5 m out is clear of a car beside the door)
  const at = (along, out) => [c.x + fx * along + rx * out * side, c.z + fz * along + rz * out * side];
  // Each way: the points round the cab's corners (clear of a car that stands at the door side), then the spot.
  const spots = [[at(0, 2.2)], [at(5, 5.5), at(5, -2.6), at(0, -2.2)], [at(5, 5.5), at(3.6, 0)], [at(-5, 5.5), at(-3.6, 0)]];
  const tried = [];
  for (const [k, spot] of spots.entries()) {
    try {
      const r = await walk(s, 'the cab', [...(k ? [] : first), ...spot], { run, sim, stall: k ? 20 : 25, done: (v) => foot(v).target?.kind === 'taxi' });
      if (foot(s.last).target?.kind === 'taxi') return { ...r, spot: ['door side', 'far side', 'front', 'back'][k], tried };
      tried.push({ spot: k, why: 'at the spot, Y would not get in', prompt: foot(s.last).prompt, target: foot(s.last).target?.kind ?? null });
    } catch (error) {
      if (!(error instanceof StepFailed) || !s.last.onFoot) throw error;
      tried.push({ spot: k, why: error.message, prompt: foot(s.last).prompt, target: foot(s.last).target?.kind ?? null });
    }
  }
  throw new StepFailed('The walker could not reach the cab from any side', { tried });
}

/** Book a fare (X on the pad) and take the rider aboard. */
async function takeRider(s) {
  const before = s.last.fare.tripId;
  let asked = -100;
  const v = await s.until('a booking', (v) => v.fare.phase === 'pickup' && v.fare.target && v.fare.tripId !== before, { sim: 45, every: 300,
    fail: (v) => { if (!v.fare.target && v.t - asked > 8) { asked = v.t; askRider(s).catch(() => {}); } return null; } });
  const trip = v.fare.tripId, target = v.fare.target;
  await s.drive('the rider to get in', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } },
    (v) => v.fare.phase === 'drop' && v.fare.tripId === trip, { sim: 300, stall: 75,
      progress: (v) => (v.fare.phase === 'pickup' && Math.abs(v.car.speed) < .7 && v.bot.input?.arrived ? 1e9 : v.route.s) });
  return { trip, pickup: v.fare.booking.pickup, drop: v.fare.booking.drop, quote: v.fare.quote };
}
/** Drive the booked rider to the drop-off and read the receipt. `lateOk`: the scenario itself took the cab off the fare's
 *  route (to the bay and back), so a fare that lateness alone took to $0 still passes; damage that takes all of it does not. */
async function finishFare(s, trip, { lateOk = false } = {}) {
  if (s.last.fare.tripId === trip && s.last.fare.phase === 'complete' || (s.last.receipt && s.last.fare.tripId !== trip && !s.last.fare.target)) {
    const r = s.last.receipt;
    throw new StepFailed(`The fare ended before the drop-off and paid ${dollars(r?.amount ?? 0)} of ${dollars(r?.quote ?? 0)}${r?.depleted ? ': ' + whatTook(r) : ''}`, { receipt: r });
  }
  const target = s.last.fare.target, from = s.last.route.s;
  await s.drive('the drop-off', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } },
    (v) => v.fare.phase === 'complete' && v.fare.tripId === trip, { sim: 240 + (target.s - from) / 4, stall: 90, progress: (v) => v.route.s,
      fail: (v) => (v.fare.tripId !== trip || !['drop', 'complete'].includes(v.fare.phase) ? `the fare is "${v.fare.phase}" before the drop-off` : null) });
  const receipt = receiptOf(await s.until('the receipt', (v) => receiptOf(v, trip), { sim: 60 }), trip);
  if (receipt.amount <= 0 && !(lateOk && (receipt.damage ?? 0) < receipt.quote)) throw new StepFailed(`The fare paid ${dollars(receipt.amount)} of ${dollars(receipt.quote)}`, { receipt });
  return { amount: receipt.amount, quote: receipt.quote, metres: receipt.metres, damage: receipt.damage ?? null, late: receipt.late ?? null };
}

// ------------------------------------------------------------------ on foot

const walkBack = {
  id: 'foot-walk-back', title: 'Get out on Marina Boulevard, walk 100 m along the sidewalk and back, get in, drive on', minutes: 25, page: PAGE,
  async run(s) {
    if (!(await open(s, 'marina')).ok) return;
    const out = await s.step('Get out (Y)', () => getOut(s));
    if (!out.ok) return;
    let there = null;
    await s.step('Walk 100 m along the sidewalk', async () => { there = await sidewalk(s, 0, 100); return walk(s, 'the end of 100 m of sidewalk', there); });
    await s.step('Run back to the cab', async () => {
      const c = s.last.car, back = [...(there ?? []).slice().reverse(), besideBody({ x: c.x, z: c.z, heading: c.heading, halfWidth: 1 }, s.last.onFoot, 1.2)];
      return walkToCab(s, c, { first: back.slice(0, -1) });
    });
    await s.step('Get back in (Y)', () => getIn(s, 'taxi'));
    await s.step('Drive on 200 m', async () => {
      const from = s.last.route.s;
      await s.drive('200 m', { kind: 'route' }, (v) => v.route.s > from + 200, { sim: 90, progress: (v) => v.route.s, stall: 40, fail: (v) => (v.onFoot ? 'the player is on foot' : null) });
      await s.goal({ kind: 'brake' });
    });
  },
};

const walkAwayReset = {
  id: 'foot-walk-away-reset', title: 'Walk 300 m away from the cab and press R', minutes: 30, page: PAGE,
  async run(s) {
    if (!(await open(s, 'marina')).ok) return;
    if (!(await s.step('Get out (Y)', () => getOut(s))).ok) return;
    const taxi = round(s.last.car);
    const walked = await s.step('Run 300 m along the sidewalk', async () => walk(s, '300 m of sidewalk', await sidewalk(s, 0, 300, 15), { run: true, sim: 400 }));
    if (!walked.ok) return;
    await s.step('Press R', async () => {
      const at = round(s.last.onFoot);
      await s.key('r');
      const v = await s.until('the player in the cab', (v) => !v.onFoot, { sim: 8 }).catch(() => null);
      if (!v) throw new StepFailed('R did nothing on foot (the player is still on foot)', { at });
      await s.pass(2);
      const w = s.last, street = await nearestStreet(s, w.car);
      const result = { from: at, cab: round(w.car), cabMovedFromWhereItWasLeft: Math.round(dist(w.car, taxi)), distanceToPlayer: Math.round(dist(w.car, at)), street, grounded: w.car.grounded, water: foot(w).water.phase };
      if (w.extra.foot.water.phase !== 'driving') throw new StepFailed('R put the cab in the water', result);
      if (!w.car.grounded) throw new StepFailed('R put the cab in the air', result);
      return result;
    });
    await s.step('Drive off after R', () => driveOff(s, 40));
  },
};

// (since pull request 604 a driver who gets out ends the ride: the rider gets out too, unpaid. The owner asked for a way to be done with a fare)
const fareAboard = {
  id: 'foot-fare-aboard', title: 'Get out with the rider aboard: the ride is over, unpaid; then the next one from start to end', minutes: 35, page: PAGE,
  async run(s) {
    if (!(await open(s, 'marina')).ok) return;
    const rider = await s.step('Book a rider and take them aboard', () => takeRider(s));
    if (!rider.ok) return;
    await s.step('Drive 150 m with the rider', async () => {
      const from = s.last.route.s;
      await s.drive('150 m', { kind: 'route' }, (v) => v.route.s > from + 150 || v.fare.phase !== 'drop', { sim: 90, progress: (v) => v.route.s, stall: 45 });
    });
    let cents = null;
    const out = await s.step('Get out with the rider aboard (Y): the rider gets out too', async () => {
      cents = s.last.earnings.cents;
      const r = await getOut(s);
      const v = await s.until('the rider to be out and the ride over', (v) => !['pickup', 'drop'].includes(v.fare.phase) && !['boarded', 'boarding'].includes(v.fare.passenger), { sim: 15 });
      return { ...r, fare: v.fare.phase ?? null, passenger: v.fare.passenger };
    });
    if (!out.ok) return;
    await s.step('Walk 15 m away for 20 s, and back: no pay, and no new rider by itself', async () => {
      // (in the street, 15 m ahead of the cab and 2 m to the walker's side of its lane. A point 15 m straight out
      // from the door was in a hedge, a fence or a wall at some stops, and the walker stood stuck 6 to 9 m out, bot
      // runs 50405864043 and 50430874743; the sidewalk() points stopped at a house front 8 m on, on Avila St, bot run
      // 50450006794. 2026-12-19)
      const c = s.last.car;
      const a = await walk(s, '15 m away', await streetAhead(s, 0, 15, 5), { sim: 60 });
      await s.pass(20);
      const back = await walkToCab(s, c), v = s.last;
      if (['pickup', 'drop'].includes(v.fare.phase)) throw new StepFailed(`A ride is on after the walk: "${v.fare.phase}"`, { fare: v.fare.phase, passenger: v.fare.passenger });
      if (v.earnings.cents !== cents) throw new StepFailed(`The ride paid ${dollars(v.earnings.cents - cents)} although it was not finished`, { before: cents, after: v.earnings.cents });
      return { away: a, back };
    });
    await s.step('Get back in (Y)', () => getIn(s, 'taxi'));
    const next = await s.step('Call the next rider and take them aboard', () => takeRider(s));
    if (next.ok) await s.step('Finish that fare', () => finishFare(s, next.result.trip));
  },
};

const farePickup = {
  id: 'foot-fare-pickup', title: 'Get out near the pickup before the rider boards: that ride is off, at no cost; back in, and the next one from start to end', minutes: 35, page: PAGE,
  async run(s) {
    if (!(await open(s, 'marina')).ok) return;
    let trip = null;
    const booked = await s.step('Book a rider and stop 25 m short of the pickup', async () => {
      let v = null;
      for (let n = 0; ; n++) {
        // (after a paid ride the next rider can be booked already, before the car has driven on)
        const before = s.last.fare.phase === 'pickup' ? null : s.last.fare.tripId;
        let asked = -100;
        v = await s.until('a booking', (v) => ['pickup', 'drop'].includes(v.fare.phase) && v.fare.target && v.fare.tripId !== before, { sim: 45, every: 300,
          fail: (v) => { if (!v.fare.target && v.t - asked > 8) { asked = v.t; askRider(s).catch(() => {}); } return null; } });
        // (a rider who waits right where the car stands gets in at once, before the next look: this test needs one further on)
        if (n === 3 || (v.fare.phase === 'pickup' && v.fare.target.s - v.route.s >= 12)) break;
        if (v.fare.phase === 'pickup') { // (Cancel pickup; the rider can be quicker than the press)
          await s.tap(HAND.fare, 10);
          await s.until('the pickup to be called off (X)', (v) => v.fare.phase !== 'pickup', { sim: 8 });
        }
        if (s.last.fare.phase === 'drop') { await finishFare(s, s.last.fare.tripId); await s.tap(HAND.close, 8); } // (a short ride first; B closes the card that it may bring)
        const over = s.last.fare.tripId;
        await s.until('the ride to be over', (v) => v.fare.tripId !== over || !['pickup', 'drop'].includes(v.fare.phase), { sim: 8 });
        await driveOff(s, 60, { sim: 40 });
      }
      trip = v.fare.tripId;
      const target = v.fare.target, short = Math.max(v.route.s + 2, target.s - 25);
      const stop = await s.eval((at) => window.__waterfront.routeAt(at), short);
      let w;
      // (the rider of a short ride can wait 23 m ahead of a car that stands: there is no room to drive and stop, so the car stays where it is)
      if (target.s - v.route.s < 45) { await s.goal({ kind: 'brake' }); w = await s.until('the car to stand', (v) => Math.abs(v.car.speed) < .3, { sim: 10 }); }
      else w = await s.drive('25 m short of the pickup', { kind: 'route', stop: { x: stop.x, z: stop.z, heading: stop.heading, s: short } },
        (v) => (Math.abs(v.car.speed) < .3 && v.bot.input?.arrived) || v.fare.phase !== 'pickup', { sim: 300, stall: 75, progress: (v) => v.route.s });
      return { pickup: v.fare.booking.pickup, toPickup: Math.round(target.s - w.route.s), passenger: w.fare.passenger, phase: w.fare.phase };
    });
    if (!booked.ok) return;
    let cents = null;
    // (since the short rides of 2026-12-25 whoever leaves the car ends the ride, also one that still waits at the curb: main.js, letRiderOut)
    const out = await s.step('Get out before the rider is aboard (Y): that ride is off', async () => {
      if (s.last.fare.phase !== 'pickup') return { skipped: 'the rider was aboard first', passenger: s.last.fare.passenger };
      cents = s.last.earnings.cents;
      await s.quiet('fare-ended-unpaid', 15);
      const r = await getOut(s);
      const v = await s.until('the ride to be off', (v) => !['pickup', 'drop'].includes(v.fare.phase), { sim: 8 });
      return { ...r, fare: v.fare.phase ?? null, passenger: v.fare.passenger };
    });
    if (!out.ok) return;
    if (out.result.skipped) { await s.step('The rider is aboard already: finish that fare', () => finishFare(s, trip)); return; }
    await s.step('Stand beside the cab for 25 s: no pay, and no new rider by itself', async () => {
      const seen = new Set(), t0 = s.last.t;
      await s.until('25 s', (v) => { seen.add(`${v.fare.phase ?? 'none'}/${v.fare.passenger}`); return v.t > t0 + 25; }, { sim: 40 });
      const v = s.last;
      if (['pickup', 'drop'].includes(v.fare.phase)) throw new StepFailed(`A ride is on while the player stands beside the cab: "${v.fare.phase}"`, { seen: [...seen] });
      if (v.earnings.cents !== cents) throw new StepFailed(`${dollars(v.earnings.cents - cents)} came or went for a ride that never began`, { before: cents, after: v.earnings.cents });
      return { seen: [...seen] };
    });
    await s.step('Get back in (Y)', async () => {
      if (!s.last.onFoot) return { already: true };
      const c = s.last.car;
      if (foot(s.last).target?.kind !== 'taxi') await walkToCab(s, c, { run: false });
      return getIn(s, 'taxi');
    });
    const next = await s.step('Call the next rider and take them aboard', () => takeRider(s));
    if (next.ok) await s.step('Finish that fare', () => finishFare(s, next.result.trip));
  },
};

const sutro = {
  id: 'foot-sutro-baths', title: 'The Sutro Baths start: on foot inside the baths, walk out to the cab, drive', minutes: 30, page: PAGE,
  async run(s) {
    const o = await s.step('Open the game at the Sutro Baths and press Drive', async () => {
      const v = await s.boot({ view: 'sutro-baths' });
      if (v.mode === 'intro') await s.click('#drive');
      const d = await s.until('the walk to start', (v) => v.mode === 'driver' && v.onFoot, { sim: 15, wall: 90 });
      return { bootSeconds: s.bootSeconds, walker: round(d.onFoot), cab: round(d.car), apart: Math.round(dist(d.onFoot, d.car)), eyeLevel: foot(d).onFoot?.eyeLevel, place: foot(d).place };
    });
    if (!o.ok) return;
    await s.step('Walk out by the south door and the stairs to the cab', async () => {
      // (sutro-baths/README.md: through the south door, up the seven flights at the hall's east side, to Point
      // Lobos Avenue; local u 17..23 m east and v 55..132 m south of the hall's centre, X -10586, Z 1706)
      const X = -10586, Z = 1706, c = s.last.car;
      const path = [[X - 2, Z + 47], [X + 20, Z + 47], [X + 20, Z + 58], [X + 20, Z + 95], [X + 20, Z + 128]];
      const r = await walk(s, 'the top of the stairs', path, { sim: 300, stall: 45 });
      const r2 = await walkToCab(s, c);
      return { stairs: r, cab: r2 };
    });
    await s.step('Get in (Y)', () => getIn(s, 'taxi'));
    await s.step('Drive off', () => driveOff(s, 60, { sim: 40 }));
  },
};

// ------------------------------------------------------------------ other cars

const anyCar = {
  id: 'anycar-kerb', title: 'Get out, take a parked car (Y), drive it 300 m, ask for a fare in it, walk back to the cab', minutes: 35, page: PAGE,
  async run(s) {
    // (?parked=1: the game has no parked cars, waterfront/parked-share.mjs; this bot tests taking one from a row)
    if (!(await open(s, 'marina', { parked: '1' })).ok) return;
    const own = s.last.vehicle; // (the player's own car: the Foschia, or the taxi with ?cab=taxi)
    if (!(await s.step('Get out (Y)', () => getOut(s))).ok) return;
    const taxi = { x: s.last.car.x, z: s.last.car.z, heading: s.last.car.heading };
    if (!(await s.step('Walk to the nearest parked car', () => walkToParked(s))).ok) return;
    const inside = await s.step('Get in and drive it (Y)', () => getIn(s, foot(s.last).target.kind, { sim: 25 }));
    if (!inside.ok) return;
    await s.step('Ask for a fare in it (X)', async () => {
      const v0 = s.last;
      await askOnce(s);
      const v = await s.pass(5);
      return { booked: v.fare.phase === 'pickup' && v.fare.tripId !== v0.fare.tripId, fare: v.fare.phase ?? null, vehicle: v.vehicle };
    });
    await s.step('Drive it 300 m', async () => {
      const c0 = s.last.car;
      await s.drive('300 m', { kind: 'route' }, (v) => dist(v.car, c0) > 300, { sim: 150, progress: (v) => dist(v.car, c0), stall: 45, fail: (v) => (v.onFoot ? 'the player is on foot' : null) });
      await s.goal({ kind: 'brake' });
      return { vehicle: s.last.vehicle, at: round(s.last.car), taxiParked: foot(s.last).taxiParked };
    });
    if (!(await s.step('Get out of it (Y)', () => getOut(s))).ok) return;
    await s.step('Walk back to the cab', async () => {
      const t = foot(s.last).taxiParked ?? taxi;
      const moved = Math.round(dist(t, taxi));
      const r = await walkToCab(s, t, { sim: 400 });
      return { ...r, taxiMovedWhileAway: moved };
    });
    await s.step('Get back in the cab (Y)', async () => {
      const r = await getIn(s, 'taxi');
      if (s.last.vehicle !== own) throw new StepFailed(`The player sits in "${s.last.vehicle}", not in the own car, "${own}"`);
      return r;
    });
    await s.step('Drive the cab 100 m', () => driveOff(s, 100, { sim: 60 }));
  },
};

// ------------------------------------------------------------------ water

// Where a player drives into the bay: the cab starts at `from` (on the shore, its nose to the water) and
// drives at `to`. `start` is the menu start whose streets are loaded around it.
// (Marina Green: the line starts on the lawn north of Marina Green Dr. From z -1270 it crossed the road and the cars
// parked along its north curb: the cab pushed one across the lawn and stood behind it 2 m short of the bay at 3 m/s,
// and hit it once or twice at full speed, which were the hits the water crash with a rider was charged.)
const SHORES = {
  // (`driveOff`, with no fare: the cab comes back on the lawn 12 m from the bay, facing those parked cars; 15 m shows it drives)
  marina: { name: 'Marina Green', start: 'marina', from: { x: -3940, z: -1292 }, to: { x: -3940, z: -1500 }, driveOff: 15 },
  crissy: { name: 'Crissy Field beach', start: 'crissy', from: { x: -5530, z: -1060 }, to: { x: -5530, z: -1400 } },
  embarcadero: { name: 'The Embarcadero seawall by Pier 14', start: 'ferry', from: { x: 120, z: 215 }, to: { x: 420, z: 215 } },
};
const SPEEDS = { slow: 3, fast: 30 };

function waterScenario(shore, speed, withRider = false) {
  const w = SHORES[shore];
  return {
    id: `water-${shore}-${speed}${withRider ? '-rider' : ''}`, title: `Drive into the bay at ${w.name}, ${speed === 'slow' ? 'slowly' : 'at full speed'}${withRider ? ', with a rider' : ''}`,
    minutes: withRider ? 35 : 25, page: PAGE,
    async run(s) {
      if (!(await open(s, withRider ? 'marina' : w.start)).ok) return;
      let trip = null;
      if (withRider) {
        const r = await s.step('Book a rider and take them aboard', () => takeRider(s));
        if (!r.ok) return;
        trip = r.result.trip;
      }
      let before = null, hit = null;
      const into = await s.step(`Drive into the water at ${w.name}`, async () => {
        // (the start of this test: the cab on the shore, its nose to the bay)
        const heading = Math.atan2(w.to.x - w.from.x, -(w.to.z - w.from.z));
        await s.goal({ kind: 'idle' });
        if (!await s.eval(([x, z, h]) => window.__waterfront.placeCar(x, z, h, 0), [w.from.x, w.from.z, heading])) throw new StepFailed('placeCar refused the start on the shore');
        await s.quiet('moved', 4);
        await s.pass(2);
        before = { cents: s.last.earnings.cents, fare: s.last.fare.phase, value: s.last.fare.value, passenger: s.last.fare.passenger, at: round(s.last.car), hits: s.last.car.hits ?? 0 };
        let fastest = 0;
        const v = await s.drive('the water', { kind: 'steer-to', to: w.to, top: SPEEDS[speed] }, (v) => foot(v).water.phase !== 'driving', { sim: 60,
          progress: (v) => { fastest = Math.max(fastest, Math.abs(v.car.speed)); return dist(v.car, w.from); }, stall: 12 });
        hit = foot(v).water;
        await s.goal({ kind: 'idle' });
        return { hitAt: round(hit.hit), spawn: round(hit.spawn), speedAtWater: +Math.abs(v.car.speed).toFixed(1), fastest: +fastest.toFixed(1), metresDriven: Math.round(dist(v.car, w.from)) };
      });
      if (!into.ok) return;
      await s.step('Back on land with the game in a sane state', async () => {
        const v = await s.until('the cab back on land', (v) => foot(v).water.phase === 'driving', { sim: 10 });
        await s.pass(2);
        const a = s.last, street = await nearestStreet(s, a.car);
        const result = { at: round(a.car), fromWater: Math.round(dist(a.car, hit.hit)), street, grounded: a.car.grounded, speed: +a.car.speed.toFixed(2), cents: a.earnings.cents, centsBefore: before.cents,
          fare: a.fare.phase ?? null, passenger: a.fare.passenger, value: a.fare.value, valueBefore: before.value, mode: a.mode, onFoot: Boolean(a.onFoot), landedAfter: +(v.t - into.simStart - into.simSeconds).toFixed(1) };
        const wrong = [];
        if (!a.car.grounded) wrong.push('the cab is not on the ground');
        if (Math.abs(a.car.speed) > 1) wrong.push(`the cab moves by itself at ${Math.abs(a.car.speed).toFixed(1)} m/s with the pad at rest`);
        if (a.earnings.cents !== before.cents) wrong.push(`the money changed from ${dollars(before.cents)} to ${dollars(a.earnings.cents)}`);
        if (a.mode !== 'driver' || a.onFoot) wrong.push(`the game is in "${a.mode}" mode${a.onFoot ? ' on foot' : ''}`);
        if (withRider && (a.fare.phase !== 'drop' || a.fare.tripId !== trip)) wrong.push(`the fare is "${a.fare.phase ?? 'none'}" after the water (it was "drop")`);
        // (with the rider aboard the crash costs one fee, taximeter.mjs chargeWaterCrash; a hit on the way in costs its own, and past the deadline the clock does too)
        if (withRider && a.fare.phase === 'drop') {
          result.took = before.value - a.fare.value; result.hits = (a.car.hits ?? 0) - before.hits;
          if (!result.hits && a.fare.left > 0 && result.took !== WATER_CRASH_CENTS) wrong.push(`the crash took ${dollars(result.took)} of the fare (the fee is ${dollars(WATER_CRASH_CENTS)})`);
        }
        if (wrong.length) throw new StepFailed(wrong.join('; '), result);
        return result;
      });
      await s.step('Drive off', async () => {
        // (with a rider aboard the bot drives as it does on a fare: round what stands in its way)
        const r = await driveOff(s, withRider ? 40 : w.driveOff ?? 40, { route: withRider, sim: withRider ? 60 : 25 });
        const after = s.last;
        if (withRider) Object.assign(r, { fare: after.fare.phase, value: after.fare.value });
        if (foot(s.last).water.phase !== 'driving') throw new StepFailed('The cab went back into the water when it drove off', r);
        return r;
      });
      if (withRider) await s.step('Finish the fare', () => finishFare(s, trip, { lateOk: true }));
    },
  };
}

// ------------------------------------------------------------------ R in odd places

// Places a player can leave the cab in, then press R. `start`: the menu start round the place.
const PLACES = {
  marina: [
    { name: 'on the lawn of Marina Green', x: -3880, z: -1280, heading: 0 },
    { name: 'in the Marina Green parking lot', x: -4150, z: -1236, heading: 1.57 },
    { name: 'beside a house on Marina Boulevard', x: -3900, z: -1198, heading: -1.73 },
  ],
  ferry: [
    { name: 'on Pier 14', x: 240, z: 205, heading: 2.2 },
    { name: 'in the Ferry Building plaza', x: 40, z: -10, heading: 0.8 },
  ],
  'south-beach': [
    { name: 'on Bryant Street under the Bay Bridge', x: 400, z: 990, heading: -0.8 },
  ],
  'filbert-crest': [
    { name: 'on the steep block of Filbert Street', x: -1290, z: -665.9, heading: -1.42 },
  ],
};

function recoverScenario(start) {
  return {
    id: 'recover-' + start, title: `Press R in odd places near the ${start} start`, minutes: 30, page: PAGE,
    async run(s) {
      if (!(await open(s, start)).ok) return;
      for (const p of PLACES[start]) {
        await s.step(`R ${p.name}`, async () => {
          await s.goal({ kind: 'idle' });
          if (!await s.eval(([x, z, h]) => window.__waterfront.placeCar(x, z, h, 0), [p.x, p.z, p.heading])) throw new StepFailed('placeCar refused the place');
          await s.quiet('moved', 4);
          await s.pass(2);
          const at = round(s.last.car);
          await s.quiet('moved', 3);
          await s.key('r');
          await s.pass(3);
          const v = s.last, street = await nearestStreet(s, v.car), moved = Math.round(dist(v.car, at));
          const result = { placed: at, after: round(v.car), moved, street, grounded: v.car.grounded, water: foot(v).water.phase, speed: +v.car.speed.toFixed(2) };
          const wrong = [];
          if (moved < .5 && street.metres > 2) wrong.push('R did nothing (the cab stands where it was, off the street)');
          if (foot(v).water.phase !== 'driving') wrong.push('R put the cab in the water');
          if (!v.car.grounded) wrong.push('R put the cab in the air');
          if (moved > 250) wrong.push(`R put the cab ${moved} m away`);
          if (street.metres > 3) wrong.push(`R left the cab ${street.metres} m from the nearest street`);
          if (wrong.length) throw new StepFailed(wrong.join('; '), result);
          const off = await driveOff(s, 25);
          return { ...result, driveOff: off };
        });
      }
    },
  };
}

export { open };
export const scenarios = [
  walkBack, walkAwayReset, fareAboard, farePickup, sutro, anyCar,
  ...Object.keys(SHORES).flatMap((k) => Object.keys(SPEEDS).map((sp) => waterScenario(k, sp))), waterScenario('marina', 'fast', true),
  ...Object.keys(PLACES).map(recoverScenario),
];
