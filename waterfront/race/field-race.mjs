// Race Dax: a whole race of the field with no browser (drive notes 2026-11-29, "7 or 8 cars that race";
// "over 10 seeded races the race test driver finishes between 2nd and 6th on average"). The player's
// race taxi is driven by the race test driver (autopilot.mjs, drift and boost, as raceTest drives it)
// from its grid slot; the seven rivals by their drivers (field.mjs). Each tick in the game's order:
// the rivals step (each meets the others), the cells, the slipstream, then the player's car steps and
// meets their bodies; its contacts on a rival are that rival's. Flat pavement under every wheel. Pure.
import { createProgress, advanceProgress, crossed, respawnPose, rejoinProgress, respawnSpeed, RESPAWN, createHelp, stepHelp, upright } from './course.mjs';
import { receiveHit, daxCircles, daxGain, readyCells } from './rival-driver.mjs';
import { createField, gridSlots, orderFor, stepRivals, standings, carView, rivalDrive, spreadOn, leaderGone, fieldOf } from './field.mjs';
import { raceAutopilot } from './autopilot.mjs';
import { PLAYER_DRIVE, PLAYER_TUNES } from './tune.mjs';
import { createRaceCar, stepRaceCar, settleRaceCar } from './race-car.mjs';
import { carLimits, stepCarBody } from './car-step.mjs';
import { BOOST, gainBoost, pipsReady, firing, inSlipstream } from './boost.mjs';
import { DAX_BOOST } from './rival-rail.mjs';
import { createMoves, stepMoves, settleMoves } from './moves.mjs';
import { createPickups, stepPickups } from './pickups.mjs';
import { makeCar } from '../../src/sim/car.ts';
import { restingSuspension, wheelSupports } from '../suspension.mjs';

const ROAD = Object.freeze({ grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels: Object.freeze(['pavement', 'pavement', 'pavement', 'pavement']) });
const HZ = 60;

/**
 * One race of the field on `course` (courses.mjs). ctx: { world, course, cells (layoutPickups of the
 * course), ground, seed, paceBase, seconds, after (s after the first car is in), entries,
 * boost (whether the test driver spends earned NOS), cruise (the test driver's top speed, m/s, or ({ t, car, pos }) => m/s:
 * a trainer rider's pedalled pace, trainer/race-pace.mjs) }. Returns
 * { order ([{ key, name, at (s) | null, best }]), player (its position 1..8), winner, hits, ... }.
 */
export function runFieldRace({ world, course, cells, ground = () => 0, seed = 1, paceBase = 1, seconds = 420, after = 40, entries = fieldOf(), boost = true, onTick = null, street = null, cruise = 60, honest = false }) {
  const dt = 1 / HZ, route = course.route, finish = course.finish, gates = course.gates;
  const targetOffset = (s) => route.lane(s) - (route.street(s).oneway ? 1.8 : 2.4);
  const tireHeight = () => 0;
  const order = orderFor(course, seed, entries.length), slots = gridSlots(course, entries.length + 1);
  let rivals = createField(course, { seed, order, ground, entries });
  const ps = slots[order.player];
  let car = makeCar(ps.x, ps.z, ps.heading, ground(ps.x, ps.z));
  let susp = restingSuspension(wheelSupports(car, tireHeight));
  let rc = createRaceCar(0), you = { ...createProgress(ps.s) }, help = createHelp(), pickups = createPickups(cells);
  const tune = { ...PLAYER_TUNES.taxi, boostCeiling: PLAYER_TUNES.taxi.boostCeiling ?? BOOST.ceiling.taxi };
  const speeds = new Float64Array(HZ), lap = course.closed ? course.lapLength : Infinity;
  const at = new Map();
  // (the race moves, as index.js moveTick steps them)
  let moves = createMoves(), kick = 0, spunNow = [], touched = false, fired = null;
  const resetLog = [];
  let tick = 0, hits = 0, rivalHits = 0, hitQuiet = new Map(), respawns = 0, graceUntil = -1, first = null;
  const boostSpots = course.north ? DAX_BOOST.at : course.boostSpots ?? [];
  for (; tick < seconds * HZ; tick++) {
    const t = tick * dt;
    speeds[tick % HZ] = Math.hypot(car.speed, car.lateral ?? 0);
    const near = route.nearest(car.x, car.z, you.s);
    you = advanceProgress(you, near, gates);
    help = stepHelp(help, { speed: Math.hypot(car.speed, car.lateral ?? 0), dist: near.dist, upright: upright(car) }, dt);
    const youIn = at.has('player');
    const player = youIn ? null : carView('player', car, near);
    // the rivals (index.js tick): the band from each one's lead over the player
    const spread = spreadOn(you.best - course.start, leaderGone(course, rivals));
    const drive = (it) => rivalDrive(course, it, { leadM: it.d.progress.best - you.best, speed: Math.hypot(it.d.car.speed, it.d.car.lateral ?? 0), left: finish - it.d.progress.best, mean: (you.best - course.start) / Math.max(1, t), base: paceBase, spread, honest });
    const r = stepRivals(rivals, { route, world, dt, racing: true, finish, gates, people: [], targetOffset, ground, tireHeight, boostSpots, obstacles: street,
      done: (it) => at.has(it.key), viewer: { x: car.x, z: car.z },
      player, pace: (it) => drive(it).pace,
      chase: (it) => (youIn ? 0 : drive(it).chase),
      leadS: (it) => (it.d.progress.best - you.best) / 20, cells: (it) => readyCells(cells, pickups, tick, it.d.progress.s % lap) .map((c) => ({ ...c, s: c.s + Math.floor(it.d.progress.s / lap) * (Number.isFinite(lap) ? lap : 0) })) });
    rivals = r.list.map((it) => (at.has(it.key) ? { ...it, d: { ...it.d } } : it));
    for (const e of r.events) if (e.type === 'reset') {
      // (where the player was: a reset in the player's view is one he sees)
      const it = rivals.find((x) => x.key === e.key);
      resetLog.push({ key: e.key, t: +t.toFixed(1), why: e.why ?? 'stuck', ...e.at, you: Math.round(you.best), seen: Math.abs((e.at?.best ?? 0) - you.best) < 150, to: it && Math.round(it.d.progress.s) });
    }
    rivalHits += r.hits.length;
    // the cells: the player first, then the rivals
    const takers = [{ who: 'player', x: car.x, z: car.z }, ...rivals.map((it) => ({ who: it.key, x: it.d.car.x, z: it.d.car.z }))];
    const pk = stepPickups(pickups, takers, tick);
    pickups = pk.pickups;
    for (const c of pk.taken) {
      if (c.who === 'player') rc = { ...rc, boost: gainBoost(rc.boost, c.units, c.type === 'gold' ? 'gold' : 'cell') };
      else { const i = rivals.findIndex((it) => it.key === c.who); rivals[i] = { ...rivals[i], d: daxGain(rivals[i].d, c.units, c.type) }; }
    }
    // the player's slipstream behind any rival
    let wake = null;
    for (const it of rivals) {
      const n = route.nearest(it.d.car.x, it.d.car.z, it.d.progress.s);
      if (inSlipstream({ s: near.s, d: near.d }, { s: n.s, d: n.d })) { rc = { ...rc, boost: gainBoost(rc.boost, BOOST.gains.slipPerS * dt, 'slip') }; wake = it.key; break; }
    }
    if (!youIn) {
      const order = standings([{ key: 'player', best: you.best, at: null }, ...rivals.map((it) => ({ key: it.key, best: it.d.progress.best, at: at.get(it.key) ?? null }))]);
      const m = stepMoves(moves, { tick, sinceGo: t, wake, speed: car.speed, grounded: car.grounded !== false, upright: upright(car),
        crash: !touched && car.sinceContact === 0 ? car.impactSpeed ?? 0 : 0, order, spun: spunNow, boost: { fired, firing: firing(rc.boost) } }, dt);
      moves = m.moves; kick = m.kick; spunNow = []; touched = false; fired = null;
      if (m.units) rc = { ...rc, boost: gainBoost(rc.boost, m.units, 'moves') };
    } else kick = 0;
    if (help.offer && !youIn) {
      const p = respawnPose(route, you), speed = respawnSpeed(speeds[(tick + 1) % HZ]);
      you = rejoinProgress(you, p);
      car = { ...makeCar(p.x, p.z, p.heading, ground(p.x, p.z)), speed };
      susp = restingSuspension(wheelSupports(car, tireHeight));
      rc = settleRaceCar(rc); moves = settleMoves(moves); kick = 0; help = createHelp(); graceUntil = tick + RESPAWN.graceTicks; respawns++;
    }
    const pos = route.nearest(car.x, car.z, you.s);
    const auto = youIn ? { throttle: 0, steer: 0, brake: .6, drift: false, boost: false } : raceAutopilot(route, car, pos, { ...PLAYER_DRIVE, cruise: typeof cruise === 'function' ? cruise({ t, car, pos }) : cruise, drift: true, boost,
      pips: pipsReady(rc.boost), firing: firing(rc.boost), drifting: rc.drift.phase === 'drift' });
    const stepped = stepRaceCar(rc, tune, { drift: Boolean(auto.drift), boost: Boolean(auto.boost), steer: auto.steer, throttle: auto.throttle, brake: auto.brake }, car, dt);
    rc = stepped.raceCar;
    for (const e of stepped.events) if (e.from === 'boost' && e.type === 'fire') fired = e.fresh ? 'fresh' : 'queued';
    if (kick > 0) stepped.tune.kick = (stepped.tune.kick ?? 0) + kick;
    const contacts = [], obstacles = [...(street?.({ x: car.x, z: car.z }) ?? [])];
    if (tick >= graceUntil) for (const it of rivals) if (Math.abs(it.d.car.x - car.x) < 14 && Math.abs(it.d.car.z - car.z) < 14 && it.d.grace <= 0) obstacles.push(...daxCircles(it.d, it.key));
    const next = stepCarBody({ world, car, input: { throttle: auto.throttle, steer: auto.steer, brake: auto.brake, actions: 0 }, obstacles, contacts, suspension: susp,
      limits: carLimits(car, susp, ROAD.wheels, 0, { manual: true, tune: stepped.tune }), roadFeel: ROAD, tireHeight, dt });
    car = next.car; susp = next.suspension;
    for (const k of contacts) {
      const i = rivals.findIndex((it) => it.key === k.key);
      if (i < 0) continue;
      const got = receiveHit(rivals[i].d, k);
      touched = true;
      if (got.spun || (got.dax.flips ?? 0) > (rivals[i].d.flips ?? 0)) spunNow.push(k.key);
      rivals[i] = { ...rivals[i], d: got.dax };
      if (k.speed >= 2 && tick >= (hitQuiet.get(k.key) ?? 0)) { hits++; hitQuiet.set(k.key, tick + HZ / 2); }
    }
    onTick?.({ t, tick, rivals, car, you });
    if (!youIn && crossed(you, finish, gates)) at.set('player', t);
    for (const it of rivals) if (!at.has(it.key) && crossed(it.d.progress, finish, gates)) at.set(it.key, t);
    if (first === null && at.size) first = t;
    if (at.size === rivals.length + 1 || (first !== null && t - first > after)) break;
  }
  const cars = [{ key: 'player', best: you.best, at: at.get('player') ?? null }, ...rivals.map((it) => ({ key: it.key, best: it.d.progress.best, at: at.get(it.key) ?? null }))];
  const keys = standings(cars);
  const byKey = new Map(cars.map((c) => [c.key, c]));
  const name = (k) => (k === 'player' ? 'test driver' : rivals.find((it) => it.key === k).entry.name);
  const winnerAt = byKey.get(keys[0]).at;
  return {
    seed, course: course.id, playerSlot: order.player + 1,
    order: keys.map((k) => ({ key: k, name: name(k), at: byKey.get(k).at === null ? null : +byKey.get(k).at.toFixed(2), behind: byKey.get(k).at === null || winnerAt === null ? null : +(byKey.get(k).at - winnerAt).toFixed(2) })),
    player: keys.indexOf('player') + 1, winner: name(keys[0]), hits, rivalHits, playerRespawns: respawns, resetLog, moves: moves.stats,
    rivals: rivals.map((it) => ({ key: it.key, resets: it.d.resets, watch: it.d.watchResets ?? 0, spins: it.d.spins, bursts: it.d.bursts, cells: it.d.cells, mistakes: it.d.mistakes.length })),
  };
}
