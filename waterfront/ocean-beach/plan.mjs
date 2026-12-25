// Ocean Beach, from the Cliff House to the city limit, and Baker Beach under the Presidio's bluffs: where the sand, the dunes and the planted bank between the two
// highways are. Pure: the ground shader (ground.mjs), the standing dune grass (index.js) and the specs ask the same rules.
// The city's data has the true ground here (dunes 30 to 40 ft high, a beach that runs out to the water) but no word on
// what covers it, so the ground cover had greened all of it as lawn.
import { groundNoise } from '../landscape/park-noise.mjs';
import { CLUMP_CELL, hash, smooth } from '../wild-hill/rules.mjs';

/** Where the beach begins, going west, by world z: behind the seawall walk, the highway's west curb, then the cliffs' foot. */
export const EDGE = Object.freeze([
  [2080, -10426], [2158, -10389], [2267, -10371], [2502, -10372], [2681, -10354], [2866, -10335], [3134, -10292], [3300, -10287],
  [3430, -10296], [3520, -10287], [4114, -10224], [6580, -9971], [6680, -9971], [6932, -10004], [7109, -9987], [7480, -9948],
  [7600, -9928], [7900, -9896], [8500, -9824], [8700, -9784], [9000, -9712], [9500, -9584], [9900, -9512],
].map(Object.freeze));
/** The bank between the Great Highway and the Lower Great Highway: its east side by world z (back of the walk). */
export const BANK_EAST = Object.freeze([[3520, -10235], [4529, -10136], [5561, -10027], [5974, -9977], [6640, -9913]].map(Object.freeze));
/** Metres from the beach's edge east to the bank: the highway's two carriageways lie between. */
export const ROAD_M = 26;
export const BOUNDS = Object.freeze([-10720, 2080, -9500, 9900]);
/** Dunes start here; south of it the highway leaves and the beach lies under cliffs. */
export const DUNES = Object.freeze([3440, 7560]);

/** Baker Beach and the coves north of it: the foot of the bluffs by world z. The sand runs from there down to the water. */
export const BAKER_FOOT = Object.freeze([
  [-1650, -7386], [-1500, -7396], [-1400, -7422], [-1200, -7454], [-1100, -7456], [-1000, -7490], [-900, -7520], [-800, -7556], [-600, -7600],
  [-500, -7666], [-400, -7708], [-200, -7742], [-100, -7774], [100, -7852], [300, -7926], [400, -7984], [500, -8044], [660, -8160],
].map(Object.freeze));
export const BAKER_BOUNDS = Object.freeze([-8330, -1650, -7230, 660]);

export function lineAt(nodes, z) {
  if (z <= nodes[0][0]) return nodes[0][1];
  for (let i = 1; i < nodes.length; i++) if (z <= nodes[i][0]) {
    const [a, b] = [nodes[i - 1], nodes[i]];
    return a[1] + (b[1] - a[1]) * (z - a[0]) / (b[0] - a[0]);
  }
  return nodes.at(-1)[1];
}

/** How much of the ground at (x, z), `y` m over the sea, is beach or dune, 0 to 1; `bank` is the planted bank's share. */
export function cover(x, z, y) {
  const wob = 3 * (groundNoise(x * 0.23, z * 0.23) - 0.5);
  if (z < BAKER_BOUNDS[3]) {
    if (x < BAKER_BOUNDS[0] || x > BAKER_BOUNDS[2] || z < BAKER_BOUNDS[1]) return { beach: 0, bank: 0 };
    return { beach: smooth(-12, -9, lineAt(BAKER_FOOT, z) - x + wob) * (1 - smooth(3.9, 5.6, y + wob * 0.5)) * smooth(-1645, -1610, z) * (1 - smooth(620, 655, z)), bank: 0 };
  }
  const d = lineAt(EDGE, z) - x;
  const ends = smooth(2090, 2130, z) * (1 - smooth(9840, 9890, z)), cliffs = smooth(7520, 7640, z);
  // Under the cliffs the sand stops where the ground climbs.
  const beach = smooth(-0.5, 1.5, d + wob * cliffs + 8 * cliffs) * (1 - cliffs * smooth(4.2, 6.4, y + wob * 0.5)) * ends;
  const bank = smooth(ROAD_M - 1, ROAD_M, -d) * (1 - smooth(-1, 0, x - lineAt(BANK_EAST, z))) * smooth(3520, 3532, z) * (1 - smooth(6625, 6637, z));
  return { beach: Math.max(beach, bank), bank };
}

/** How thick the dune plants stand, 0 bare sand to 1. They hold the high ground; wind and feet open bare hollows in them. */
export function plants(x, z, y, bank) {
  const broad = groundNoise(x * 0.043 + 3.1, z * 0.043 + 3.1), patch = groundNoise(x * 0.17 + 7.3, z * 0.17 + 7.3);
  const high = smooth(4.4, 7.4, y + 3.2 * (broad - 0.5)), hollow = smooth(0.38, 0.56, 0.62 * broad + 0.38 * patch);
  return Math.max(high * hollow, bank * (0.35 + 0.65 * hollow)) * smooth(DUNES[0], DUNES[0] + 60, z) * (1 - smooth(DUNES[1] - 80, DUNES[1], z));
}

/** Linear color of a dune grass clump: gray green, straw where it is dry. */
export function duneGrass(x, z, out = [0, 0, 0]) {
  const dry = smooth(0.3, 0.75, groundNoise(x * 0.11 + 21, z * 0.11 + 21));
  [[0.115, 0.215], [0.14, 0.185], [0.062, 0.09]].forEach(([g, s], i) => { out[i] = g + (s - g) * dry; });
  return out;
}

/** The standing clumps of one square, as wild-hill/rules.mjs clumpsOf: [x, z, height, turn, r, g, b, lift]. */
export function duneClumps(cx, cz, height, spacing) {
  const out = [], n = Math.round(CLUMP_CELL / spacing), step = CLUMP_CELL / n;
  if ((cx + 1) * CLUMP_CELL < BOUNDS[0] || cx * CLUMP_CELL > BOUNDS[2] || (cz + 1) * CLUMP_CELL < DUNES[0] || cz * CLUMP_CELL > DUNES[1]) return out;
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
    const gx = cx * n + i, gz = cz * n + k, x = (gx + hash(gx, gz, 1)) * step, z = (gz + hash(gx, gz, 2)) * step;
    const d = lineAt(EDGE, z) - x;
    if (d < -80 || d > 110) continue;
    const y = height(x, z), c = cover(x, z, y);
    if (c.beach < 0.95 || hash(gx, gz, 3) > 0.92 * plants(x, z, y, c.bank)) continue;
    const g = duneGrass(x, z), tone = 0.75 + 0.45 * hash(gx, gz, 5);
    out.push([x, z, 0.38 + 0.5 * hash(gx, gz, 4), hash(gx, gz, 6) * Math.PI * 2, g[0] * tone, g[1] * tone, g[2] * tone, 0]);
  }
  return out;
}
