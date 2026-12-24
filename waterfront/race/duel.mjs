// Race Dax: a whole race with no browser (drive notes 2026-11-29, second pass: "dax should try to
// win as well"; "over 10 seeded full races against the race test driver ... Dax wins between 3 and
// 6"). The player's race taxi is driven by the race test driver (autopilot.mjs, with drift and boost,
// as raceTest({ autopilot: { race: true } }) drives it in the game) and Dax by his driver
// (rival-driver.mjs). Each tick runs in the game's order (index.js tick, then main.js's car step):
// Dax steps, the cells, the slipstream and near misses count, then the player's car steps and meets
// his body; its contacts on him are his (receiveHit). The road is flat pavement under every wheel
// (as the specs step it). Pure: plain data in and out, no clock, no Math.random.
import { COURSE, finishMetre, gridPoses, createProgress, advanceProgress, crossed, standings, respawnPose, rejoinProgress, respawnSpeed, RESPAWN, createHelp, stepHelp, upright } from './course.mjs';
import { createDax, stepDax, receiveHit, daxCircles, daxBody, daxGain, readyCells } from './rival-driver.mjs';
import { raceAutopilot } from './autopilot.mjs';
import { PLAYER_DRIVE, PLAYER_TUNES } from './tune.mjs';
import { createRaceCar, stepRaceCar, settleRaceCar } from './race-car.mjs';
import { carLimits, stepCarBody } from './car-step.mjs';
import { BOOST, gainBoost, pipsReady, firing, inSlipstream, nearMisses } from './boost.mjs';
import { bandPace } from './rival-rail.mjs';
import { createMoves, stepMoves, settleMoves } from './moves.mjs';
import { createPickups, stepPickups } from './pickups.mjs';
import { makeCar } from '../../src/sim/car.ts';
import { restingSuspension, wheelSupports } from '../suspension.mjs';

const ROAD = Object.freeze({ grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels: Object.freeze(['pavement', 'pavement', 'pavement', 'pavement']) });
const HZ = 60;

/**
 * One race from the Ferry Building grid to the line. ctx: { world, route, cells (layoutPickups),
 * ground(x, z), seed (Dax's race seed), paceBase (his tier, 1 as the game starts him), seconds (at
 * most), after (s to run on once the first car is in, for the margin) }. Returns { winner, margin
 * (s between the two crossings; the gap at the time limit if the second is not in), player, dax,
 * hits, spins, playerRespawns, slip }.
 */
export function runDuel({ world, route, cells, ground = () => 0, seed = 1, paceBase = 1, seconds = 330, after = 40, onTick = null }) {
  const dt = 1 / HZ, finish = finishMetre(route), grid = gridPoses(route);
  const targetOffset = (s) => route.lane(s) - (route.street(s).oneway ? COURSE.slot : 2.4);
  const tireHeight = () => 0;
  let dax = createDax(route, { s: COURSE.start, offset: grid.lane - COURSE.slot, seed, ground });
  let car = makeCar(grid.player.x, grid.player.z, grid.player.heading, ground(grid.player.x, grid.player.z));
  let susp = restingSuspension(wheelSupports(car, tireHeight));
  let rc = createRaceCar(0), you = createProgress(COURSE.start), help = createHelp(), pickups = createPickups(cells);
  const tune = { ...PLAYER_TUNES.taxi, boostCeiling: PLAYER_TUNES.taxi.boostCeiling ?? BOOST.ceiling.taxi };
  const speeds = new Float64Array(HZ);
  let tick = 0, hits = 0, hitQuiet = 0, spins = 0, respawns = 0, graceUntil = -1, slip = 0, daxSlip = 0, nearMemory = new Map(), nearCount = 0;
  let youAt = null, daxAt = null, leadChanges = 0, leader = null, playerBursts = 0, playerCells = 0;
  // (the race moves, as index.js moveTick steps them)
  let moves = createMoves(), kick = 0, spunNow = [], touched = false, fired = null;
  for (; tick < seconds * HZ; tick++) {
    const t = tick * dt;
    speeds[tick % HZ] = Math.hypot(car.speed, car.lateral ?? 0);
    const near = route.nearest(car.x, car.z);
    you = advanceProgress(you, near);
    help = stepHelp(help, { speed: Math.hypot(car.speed, car.lateral ?? 0), dist: near.dist, upright: upright(car) }, dt);
    const daxV = Math.hypot(dax.car.speed, dax.car.lateral ?? 0);
    const before = standings(you.best, dax.progress.best, car.speed, daxV);
    const leadS = (before.leader === 'dax' ? 1 : -1) * before.gapS;
    if (leader && before.leader !== leader && before.gapM > 1) leadChanges++;
    leader = before.leader;
    // Dax (index.js daxStep): the player's car on the route, the cells he can see.
    const racing = !daxAt;
    const r = stepDax(dax, { route, world, dt, racing, pace: bandPace(paceBase, leadS, finish - dax.progress.best), finish, leadS,
      player: racing && !youAt ? { s: near.s, d: near.d, speed: car.speed, lateral: car.lateral ?? 0, heading: car.heading, x: car.x, z: car.z } : null,
      people: [], targetOffset, cells: readyCells(cells, pickups, tick, dax.progress.s), obstacles: [], ground, tireHeight });
    dax = r.dax;
    // The cells: the player first, then Dax.
    const pk = stepPickups(pickups, [{ who: 'player', x: car.x, z: car.z }, { who: 'dax', x: dax.car.x, z: dax.car.z }], tick);
    pickups = pk.pickups;
    for (const c of pk.taken) {
      if (c.who === 'player') { rc = { ...rc, boost: gainBoost(rc.boost, c.units, c.type === 'gold' ? 'gold' : 'cell') }; playerCells++; }
      else dax = daxGain(dax, c.units, c.type);
    }
    // The slipstream: the player's (index.js), and Dax's in the player's draft.
    const dn = route.nearest(dax.car.x, dax.car.z);
    if (inSlipstream({ s: near.s, d: near.d }, { s: dn.s, d: dn.d })) { slip += dt; rc = { ...rc, boost: gainBoost(rc.boost, BOOST.gains.slipPerS * dt, 'slip') }; }
    if (r.slip) daxSlip += dt;
    const nm = nearMisses(car, [{ key: 'dax', ...(() => { const b = daxBody(dax); return { x: b.x, z: b.z, heading: b.box.heading, hl: b.box.hl, hw: b.box.hw, vx: b.vx, vz: b.vz }; })() }], nearMemory, tick);
    nearMemory = nm.memory;
    for (const _ of nm.keys) { nearCount++; rc = { ...rc, boost: gainBoost(rc.boost, BOOST.gains.nearMiss, 'nearMiss') }; }
    if (!youAt) {
      const wake = inSlipstream({ s: near.s, d: near.d }, { s: dn.s, d: dn.d }) ? 'race:dax' : null;
      const m = stepMoves(moves, { tick, sinceGo: t, wake, speed: car.speed, grounded: car.grounded !== false, upright: upright(car),
        crash: !touched && car.sinceContact === 0 ? car.impactSpeed ?? 0 : 0, order: before.leader === 'dax' ? ['race:dax', 'player'] : ['player', 'race:dax'], spun: spunNow, boost: { fired, firing: firing(rc.boost) } }, dt);
      moves = m.moves; kick = m.kick; spunNow = []; touched = false; fired = null;
      if (m.units) rc = { ...rc, boost: gainBoost(rc.boost, m.units, 'moves') };
    } else kick = 0;
    // The race test driver: stuck for 3 s (or off the course) it presses R, as a player would.
    if (help.offer && !youAt) {
      const p = respawnPose(route, you), speed = respawnSpeed(speeds[(tick + 1) % HZ]);
      you = rejoinProgress(you, p);
      car = { ...makeCar(p.x, p.z, p.heading, ground(p.x, p.z)), speed };
      susp = restingSuspension(wheelSupports(car, tireHeight));
      rc = settleRaceCar(rc); moves = settleMoves(moves); kick = 0; help = createHelp(); graceUntil = tick + RESPAWN.graceTicks; respawns++;
    }
    const pos = route.nearest(car.x, car.z);
    const auto = youAt ? { throttle: 0, steer: 0, brake: .6, drift: false, boost: false } : raceAutopilot(route, car, pos, { ...PLAYER_DRIVE, cruise: 60, drift: false, boost: true,
      pips: pipsReady(rc.boost), firing: firing(rc.boost), drifting: rc.drift.phase === 'drift' });
    const stepped = stepRaceCar(rc, tune, { drift: Boolean(auto.drift), boost: Boolean(auto.boost), steer: auto.steer, throttle: auto.throttle, brake: auto.brake }, car, dt);
    rc = stepped.raceCar;
    for (const e of stepped.events) if (e.from === 'boost' && e.type === 'fire') { playerBursts++; fired = e.fresh ? 'fresh' : 'queued'; }
    if (kick > 0) stepped.tune.kick = (stepped.tune.kick ?? 0) + kick;
    const contacts = [];
    const obstacles = tick < graceUntil || dax.grace > 0 ? [] : daxCircles(dax, 'race:dax');
    const next = stepCarBody({ world, car, input: { throttle: auto.throttle, steer: auto.steer, brake: auto.brake, actions: 0 }, obstacles, contacts, suspension: susp,
      limits: carLimits(car, susp, ROAD.wheels, 0, { manual: true, tune: stepped.tune }), roadFeel: ROAD, tireHeight, dt });
    car = next.car; susp = next.suspension;
    for (const k of contacts) {
      if (k.key !== 'race:dax') continue;
      const got = receiveHit(dax, k);
      touched = true;
      if (got.spun || (got.dax.flips ?? 0) > (dax.flips ?? 0)) spunNow.push(k.key);
      dax = got.dax;
      if (k.speed >= 2 && tick >= hitQuiet) { hits++; hitQuiet = tick + HZ / 2; }
      if (got.spun) spins++;
    }
    if (!youAt && crossed(you, finish)) youAt = t;
    if (!daxAt && crossed(dax.progress, finish)) daxAt = t;
    onTick?.({ tick, t, car, dax, you, leadS });
    if ((youAt !== null || daxAt !== null) && t - Math.min(youAt ?? Infinity, daxAt ?? Infinity) > after) break;
    if (youAt !== null && daxAt !== null) break;
  }
  const end = tick * dt;
  const winner = youAt === null && daxAt === null ? null : (daxAt ?? Infinity) < (youAt ?? Infinity) ? 'dax' : 'player';
  const margin = youAt !== null && daxAt !== null ? Math.abs(youAt - daxAt) : end - Math.min(youAt ?? Infinity, daxAt ?? Infinity);
  return {
    seed, winner, margin: +margin.toFixed(2), playerTime: youAt && +youAt.toFixed(2), daxTime: daxAt && +daxAt.toFixed(2),
    hits, spins, playerRespawns: respawns, leadChanges, playerBursts, playerCells, slip: +slip.toFixed(1), daxSlip: +daxSlip.toFixed(1), nearMisses: nearCount,
    dax: { bursts: dax.bursts, cells: dax.cells, resets: dax.resets, watchResets: dax.watchResets ?? 0, mistakes: dax.mistakes.length, spins: dax.spins, hits: dax.hits,
      tactics: dax.tactics ?? null, best: Math.round(dax.progress.best) },
    youBest: Math.round(you.best),
  };
}
