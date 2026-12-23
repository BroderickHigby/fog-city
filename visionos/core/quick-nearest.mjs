// The nearest point of a way's line, answered from cells: the game's own answer, found sooner.
//
// route.mjs makeRoute gives a way `nearest: (x, z) => projectOnPath(path, x, z)`, which reads
// every piece of the line (src/sim/roads.ts). The guided cab asks it for each corner of a car
// across its way, now and four seconds on (traffic-assist bodyAcrossTheWay: up to 137 asks a car a
// tick), and on the park ride's 141 pieces that was a fifth of a tick without a JIT. Here each
// piece is kept in the cells it passes through, and an ask reads the cells round the point ring by
// ring until no piece left unread could be as near as the nearest read.
//
// The answer is projectOnPath's to the bit: each piece read is measured by its own arithmetic, and
// where two pieces are exactly as near it keeps the first along the line, as its loop does (a
// later piece replaces the best only when strictly nearer). A piece is put in every cell whose
// centre lies within the cell's half diagonal of it, and a millimetre more, so every cell it
// passes through holds it; a piece in no cell of the square read lies outside it, and so no nearer
// than the square's edge. Far from the line (past `maxRing` rings), at a point that is not a
// number, and on a line of a few points the game's own loop answers.

import { projectOnPath } from '../../src/sim/roads.ts';

export const NEAREST = Object.freeze({ cellM: 8, maxRing: 40, fewPoints: 8 });

/** projectOnPath(path, x, z), from cells: { s, d, dist }, the same numbers. */
export function quickNearest(path, { cellM = NEAREST.cellM, maxRing = NEAREST.maxRing } = {}) {
  const { xs, zs, cum } = path, n = xs.length, floor = Math.floor;
  if (n < NEAREST.fewPoints) return (x, z) => projectOnPath(path, x, z);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, xs[i]); maxX = Math.max(maxX, xs[i]); minZ = Math.min(minZ, zs[i]); maxZ = Math.max(maxZ, zs[i]);
  }
  const gx0 = floor(minX / cellM) - 1, gz0 = floor(minZ / cellM) - 1, gx1 = floor(maxX / cellM) + 1, gz1 = floor(maxZ / cellM) + 1;
  const W = gx1 - gx0 + 1, H = gz1 - gz0 + 1, reach = cellM * Math.SQRT1_2 + 1e-3;
  // (the distance from a cell's centre to piece i, by the same arithmetic as projectOnPath's)
  const pieceDistance = (i, x, z) => {
    const ax = xs[i], az = zs[i], ex = xs[i + 1] - ax, ez = zs[i + 1] - az, l2 = ex * ex + ez * ez;
    let t = l2 > 0 ? ((x - ax) * ex + (z - az) * ez) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = ax + ex * t, pz = az + ez * t;
    return Math.sqrt((x - px) * (x - px) + (z - pz) * (z - pz));
  };
  const cellsOf = (i, visit) => {
    const ax = floor((Math.min(xs[i], xs[i + 1]) - reach) / cellM), bx = floor((Math.max(xs[i], xs[i + 1]) + reach) / cellM);
    const az = floor((Math.min(zs[i], zs[i + 1]) - reach) / cellM), bz = floor((Math.max(zs[i], zs[i + 1]) + reach) / cellM);
    for (let gx = Math.max(ax, gx0); gx <= Math.min(bx, gx1); gx++) for (let gz = Math.max(az, gz0); gz <= Math.min(bz, gz1); gz++) {
      if (pieceDistance(i, (gx + 0.5) * cellM, (gz + 0.5) * cellM) <= reach) visit((gz - gz0) * W + gx - gx0);
    }
  };
  // (each cell's pieces in order along the line; a cell no piece passes holds nothing, so making
  // the index costs only the cells the line passes, as a fare's new way is made at its booking)
  const cells = new Array(W * H);
  let held = 0;
  for (let i = 0; i + 1 < n; i++) cellsOf(i, (k) => { (cells[k] ??= []).push(i); held++; });
  // (past `maxRing` rings beyond the cells, or not a number, the loop answers at once)
  const farX0 = (gx0 - maxRing) * cellM, farX1 = (gx1 + maxRing) * cellM, farZ0 = (gz0 - maxRing) * cellM, farZ1 = (gz1 + maxRing) * cellM;
  const seen = new Uint32Array(n);
  let ask = 0;

  function nearest(x, z) {
    if (!(x > farX0 && x < farX1 && z > farZ0 && z < farZ1)) return projectOnPath(path, x, z);
    ask = (ask + 1) >>> 0;
    if (ask === 0) { seen.fill(0); ask = 1; }
    const cx = floor(x / cellM), cz = floor(z / cellM);
    let bestI = -1, bestDist = Infinity;
    for (let r = 0; ; r++) {
      if (r > maxRing) return projectOnPath(path, x, z);
      for (let gz = cz - r; gz <= cz + r; gz++) {
        if (gz < gz0 || gz > gz1) continue;
        const step = gz === cz - r || gz === cz + r || r === 0 ? 1 : 2 * r;
        for (let gx = cx - r; gx <= cx + r; gx += step) {
          if (gx < gx0 || gx > gx1) continue;
          const list = cells[(gz - gz0) * W + gx - gx0];
          if (list === undefined) continue;
          for (let m = 0; m < list.length; m++) {
            const i = list[m];
            if (seen[i] === ask) continue;
            seen[i] = ask;
            const dist = pieceDistance(i, x, z);
            if (dist < bestDist || (dist === bestDist && i < bestI)) { bestDist = dist; bestI = i; }
          }
        }
      }
      // (no piece unread is nearer than the edge of the square of cells read)
      const edge = Math.min(x - (cx - r) * cellM, (cx + r + 1) * cellM - x, z - (cz - r) * cellM, (cz + r + 1) * cellM - z);
      if (bestI >= 0 && edge > bestDist + 1e-9 * (1 + bestDist)) break;
    }
    // (the best piece's numbers, as projectOnPath's loop makes them)
    const i = bestI, ax = xs[i], az = zs[i], ex = xs[i + 1] - ax, ez = zs[i + 1] - az, l2 = ex * ex + ez * ez;
    let t = l2 > 0 ? ((x - ax) * ex + (z - az) * ez) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = ax + ex * t, pz = az + ez * t;
    const dist = Math.sqrt((x - px) * (x - px) + (z - pz) * (z - pz));
    const l = Math.sqrt(l2);
    const side = l > 0 ? ((x - px) * -ez + (z - pz) * ex) / l : 0;
    return { s: cum[i] + t * l, d: side, dist };
  }
  nearest.cells = W * H;
  nearest.held = held;
  return nearest;
}
