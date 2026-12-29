// The heist's stages, its clock and its pay. Pure: no three.js, no DOM; the module (index.js) moves the player and draws.
//
//   pier    drive to Pier 33 before the boat leaves       (a clock)
//   out     by boat to the gold barge at Alcatraz         (nothing can go wrong: learn the boat)
//   away    the gold is aboard: three patrol boats behind (caught when they stay beside you)
//   bridge  the car on Marine Dr, up to the bridge and over it (caught by the cars that chase)
//   done    past the north tower
// A stage that failed starts again from its own beginning ("Retry"): the crates of that stage are given back.
import { PIER, BARGE, BARGE_REACH, GOLD, GOLD_REACH, LANDING, PAY } from './plan.mjs';

export const STAGES = Object.freeze(['pier', 'out', 'away', 'bridge']);
export const PIER_SECONDS = 75;
/** One goal a stage. */
export const GOALS = Object.freeze({ pier: 'Get to Pier 33!', out: 'Grab the gold!', away: 'Lose them!', bridge: 'Drive over the bridge!' });
/** Seconds one chaser must stay beside the player; two are twice as quick. The meter empties in EASE seconds. */
export const HOLD = 6, EASE = 2.5;

/** A run from the beginning, or from a later stage after a failure there (`last`: the run that failed). */
export const startRun = (stage = 'pier', last = null) => ({ stage, t: 0, left: stage === 'pier' ? PIER_SECONDS : null,
  crates: stage === 'bridge' && last ? last.crates : [], held: 0, total: stage === 'pier' || !last ? 0 : last.total, over: null });
/** Dollars, and stars: one for getting away, one for half the crates, one for all but one of them. */
export const payOf = (run) => PAY.job + PAY.crate * run.crates.length;
export const starsOf = (run) => 1 + Number(run.crates.length >= GOLD.length / 2) + Number(run.crates.length >= GOLD.length - 1);

const near = (p, q, r) => (p.x - q.x) ** 2 + (p.z - q.z) ** 2 < r * r;

/**
 * One tick: me { x, z }, beside (how many chasers are within reach), caught (the chasing cars say so), across (the car
 * is past the end of the bridge). events gets { type: 'stage' | 'crate' | 'late' | 'caught' | 'done' }.
 */
export function stepRun(run, { me, beside = 0, caught = false, across = false }, dt, events = []) {
  if (run.over) return run;
  const r = { ...run, t: run.t + dt, total: run.total + dt };
  const next = (stage) => { events.push({ type: 'stage', stage, from: r.stage }); r.stage = stage; r.t = 0; r.held = 0; r.left = null; };
  const end = (type) => { r.over = type; events.push({ type, stage: r.stage }); };
  if (r.stage === 'pier') {
    r.left = Math.max(0, r.left - dt);
    if (near(me, PIER, PIER.r)) next('out');
    else if (r.left === 0) end('late');
  } else if (r.stage === 'out') {
    if (near(me, BARGE, BARGE_REACH)) next('away');
  } else {
    r.held = Math.min(1, Math.max(0, r.held + (beside ? beside * dt / HOLD : -dt / EASE)));
    if (r.stage === 'away') {
      for (const g of GOLD) if (!r.crates.includes(g.id) && near(me, g, GOLD_REACH)) { r.crates = [...r.crates, g.id]; events.push({ type: 'crate', id: g.id, count: r.crates.length }); }
      if (r.held >= 1) end('caught');
      else if (near(me, LANDING, LANDING.r)) next('bridge');
    } else if (across) end('done');
    else if (caught || r.held >= 1) end('caught');
  }
  return r;
}
