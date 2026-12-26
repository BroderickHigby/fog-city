// The wreck physics (waterfront/physics/engine.mjs, Rapier): fall, slide, bounce, a car driving into a
// wreck, and the push of a blast on light and heavy cars.
import { DT, FT, G, HZ, MPH, mph } from './rig.mjs';

/** The engine and the arsenal, or null where the game does not have them. */
export async function loadWrecks() {
  try {
    const engine = await import('../physics/engine.mjs'), arsenal = await import('../race/rockets/arsenal.mjs');
    return { ...engine, ...arsenal, R: await engine.loadEngine() };
  } catch (e) { if (e.code === 'ERR_MODULE_NOT_FOUND') return null; throw e; }
}
const world = (E) => E.createWreckWorld({ R: E.R, ground: () => 0 });

/** Dropped level from 3 m: the pull (g) and the height of the bounce as a share of the fall. */
export function drop(E) {
  const w = world(E); w.add('a', { x: 0, y: 3, z: 0, mass: 1500 });
  for (let i = 0; i < 20; i++) w.step();
  const pull = -w.pose('a').vy / (20 * DT) / G;
  let landed = false, up = 0;
  for (let i = 0; i < 3 * HZ; i++) { w.step(); const p = w.pose('a'); landed ||= p.vy >= 0; if (landed) up = Math.max(up, p.y); }
  w.dispose(); return { g: pull, bounce: up / 3 };
}
/** Thrown flat on the road at `at` mph, or rolling over sideways: the deceleration of the slide (g). */
export function slideOut(E, { at = 45, roll = false } = {}) {
  const w = world(E), v = mph(at);
  w.add('a', { x: 0, y: roll ? .6 : .02, z: 0, mass: 1500, heading: roll ? Math.PI / 2 : 0, vz: -v, spin: roll ? { x: -4, y: 0, z: 0 } : null });
  let i = 0, turned = false; for (; i < 12 * HZ && w.pose('a').speed > .5; i++) { w.step(); turned ||= w.pose('a').up < -.5; }
  const p = w.pose('a'), d = Math.hypot(p.x, p.z); w.dispose();
  return { g: v * v / (2 * G * d), feet: d * FT, turned };
}
/** The most speed (mph) a wreck sliding flat on a level, smooth road loses in one tick, over three speeds and three headings. */
export function worstSnag(E) {
  let most = 0;
  for (const heading of [0, .8, Math.PI / 2]) for (const at of [22, 45, 67]) {
    const w = world(E); w.add('a', { x: .3, y: .02, z: 0, mass: 1500, heading, vz: -mph(at) });
    for (let i = 0; i < 4 * HZ; i++) { const v = w.pose('a').speed; w.step(); most = Math.max(most, v - w.pose('a').speed); }
    w.dispose();
  }
  return most * MPH;
}
/** Two loose cars, 1,500 and 2,000 kg, one into the other at `at` mph: momentum kept in the first tenth of a second. */
export function wreckPair(E, at = 30) {
  const w = world(E), v = mph(at);
  w.add('a', { x: 0, y: 2, z: 5, mass: 1500, vz: -v }); w.add('b', { x: 0, y: 2, z: 0, mass: 2000 });
  for (let i = 0; i < 12; i++) w.step();
  const p = 1500 * w.pose('a').vz + 2000 * w.pose('b').vz; w.dispose();
  return { share: p / (1500 * -v) };
}
/**
 * A car of 1,400 kg still driving at `at` mph runs into a 1,500 kg wreck at rest, as rockets/index.js moves
 * it: the wreck's speed over the car's, and the momentum of the two just after they meet over the car's before
 * (the road slows the wreck in that tick too). A game without `taken` gives the car nothing back.
 */
export function driveIntoWreck(E, at = 45) {
  const w = world(E), v0 = mph(at); let v = v0, z = 6, top = 0, share = null;
  w.add('a', { x: 0, y: .02, z: 0, mass: 1500 }); for (let i = 0; i < 20; i++) w.step();
  for (let i = 0; i < 40; i++) {
    z -= v * DT; w.drive('car', { x: 0, y: 0, z, heading: 0, vx: 0, vz: -v, mass: 1400 }); w.step();
    v -= w.taken?.('car')?.z ?? 0;
    const its = -w.pose('a').vz; top = Math.max(top, its);
    if (share === null && its > 1) share = (1400 * v + 1500 * its) / (1400 * v0);
  }
  w.dispose(); return { wreckShare: top / v0, real: 1.15 * 1400 / 2900, momentum: share };
}
/** The same blast on a small and a large car: the ratio of the speeds it gives (large / small), against the masses. */
export function blastByMass(E, light = 1130, heavy = 2270) {
  const kick = (mass) => { const b = E.blastAt({ x: 0, z: 0 }, [{ key: 'c', x: 2, z: 0, heading: 0, half: { x: .95 }, mass }], 'c')[0].kick; return Math.hypot(b.x, b.y, b.z); };
  return { ratio: kick(heavy) / kick(light), real: light / heavy };
}
