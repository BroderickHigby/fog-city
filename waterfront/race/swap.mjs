// Race Dax: the car swap (drive notes 2026-11-29, second pass: "If the player takes his car, he
// does not stand still: he runs to the player's taxi, takes it and keeps racing in it"). Pure: no
// three.js, no DOM. The game (index.js) and the spec step it the same way.
//  - The player takes Dax's car (the takeover pulls him out, unhurt). He gets up and shakes an arm
//    (the takeover's own script: about 4.3 s), runs to the taxi's driver door at the takeover's run
//    speed, gets in (0.9 s), and races on in the taxi from where it stands, with its race tune.
//  - The money settles at the line as the stake card says (race plan 2.7: "Leg 1 settles at the
//    finish line, as the card says: win +$1,000, loss -$1,000"): whoever crosses first wins, in
//    whichever car. With no taxi to take (none parked), he is out of the race: the player wins at
//    the line (the rule of the first pass).
import { CAR } from '../../src/sim/car.ts';

export const SWAP = Object.freeze({
  /** s from the takeover's start to his run: the pull-out, getting up and the arm (driver-takeover README: about 4.28 s). */
  getUp: 4.3,
  /** His run (m/s): the takeover's PATH.runSpeed. */
  run: 4.3,
  /** The door point: this far out from the taxi's side (m), and this far forward of its centre (m). */
  out: .75, forward: .3,
  /** Getting in (s), and in the taxi by this many seconds from the start whatever the run did. */
  board: .9, most: 16,
  /** A runner (the drawn figure) this near the door is there (m). */
  near: 1.2,
});

/** The taxi's driver door, on its left (a car built for the right-hand road): { x, z }. */
export function taxiDoor(taxi) {
  const fx = Math.sin(taxi.heading), fz = -Math.cos(taxi.heading), rx = -fz, rz = fx;
  const out = CAR.halfWidth + SWAP.out;
  return { x: taxi.x - rx * out + fx * SWAP.forward, z: taxi.z - rz * out + fz * SWAP.forward };
}

/**
 * The swap begins: Dax is pulled out at `from` ({ x, z }) and the player's taxi stands at `taxi`
 * ({ x, z, heading }), or there is no taxi (null): he is out. Returns the swap state.
 */
export function createSwap(from, taxi) {
  if (!taxi) return { phase: 'out', t: 0, door: null, runner: null, eta: Infinity };
  const door = taxiDoor(taxi), dist = Math.hypot(door.x - from.x, door.z - from.z);
  return { phase: 'pulled', t: 0, door, runner: { x: from.x, z: from.z }, eta: SWAP.getUp + Math.max(0, dist - SWAP.near) / SWAP.run + SWAP.board, from: { x: from.x, z: from.z } };
}

/**
 * One tick. `runner`: the drawn figure's position ({ x, z }) when the game has one, else the swap's
 * own runner runs straight to the door. Returns { swap, boarded (true on the tick he is in the taxi) }.
 */
export function stepSwap(sw, { dt, runner = null } = {}) {
  if (sw.phase === 'out' || sw.phase === 'in') return { swap: sw, boarded: false };
  const t = sw.t + dt;
  let next = { ...sw, t };
  if (sw.phase === 'pulled' && t >= SWAP.getUp) next.phase = 'run';
  if (next.phase === 'run') {
    let at = runner ?? next.runner;
    if (!runner) {
      const dx = sw.door.x - at.x, dz = sw.door.z - at.z, d = Math.hypot(dx, dz), step = Math.min(d, SWAP.run * dt);
      at = d > 1e-9 ? { x: at.x + dx / d * step, z: at.z + dz / d * step } : at;
    }
    next.runner = { x: at.x, z: at.z };
    if (Math.hypot(sw.door.x - at.x, sw.door.z - at.z) <= SWAP.near || t >= SWAP.most - SWAP.board) next = { ...next, phase: 'board', boardAt: t };
  } else if (next.phase === 'board' && t - sw.boardAt >= SWAP.board) {
    return { swap: { ...next, phase: 'in' }, boarded: true };
  }
  return { swap: next, boarded: false };
}

/** The line on the result banner: who won, in which car, and the money (as the stake card says). */
export function resultLine({ won, how = 'line', playerInDaxCar = false, daxInTaxi = false }) {
  if (won) return playerInDaxCar ? 'You won in Dax\'s car. Dax pays $1,000.' : 'You won. Dax pays $1,000.';
  if (how === 'forfeit') return 'You left the race. You lose $1,000.';
  return daxInTaxi ? 'Dax won in your taxi. You lose $1,000.' : 'Dax won. You lose $1,000.';
}
