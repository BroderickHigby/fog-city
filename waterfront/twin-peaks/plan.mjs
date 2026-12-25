// Twin Peaks as wild land: where the dry grass, the coastal scrub, the red-brown chert and the trails are.
// Pure, so the bake (make-twin-peaks.mjs), the game (index.js) and the specs ask the same rules.
//
// From the city's natural areas plan for the park: 31 acres, wild oat grassland with coyote brush in drifts,
// outcrops of chert and road cuts 5 to 15 feet high on the uphill side, and a trail over both peaks. The eastern
// half of the road that rounds the peaks has been closed to cars and is a path now.
import { groundNoise } from '../landscape/park-noise.mjs';
import hill from './hill.json' with { type: 'json' };

/** The open space, [x, z] in game meters. */
export const OUTLINE = Object.freeze([
  [-4950, 4330], [-4600, 4300], [-4430, 4500], [-4420, 4900], [-4560, 5150], [-4800, 5170], [-4980, 4900], [-5020, 4600],
]);
export const BOUNDS = Object.freeze([-5020, 4300, -4420, 5170]);
export const PEAKS = Object.freeze([[-4735, 4675], [-4757, 4875]]);

/** Foot trails over the peaks (earth, timber steps where they are steep) and the closed road (old asphalt). */
export const TRAILS = Object.freeze([
  { kind: 'earth', width: 1.5, line: [[-4712, 4606], [-4722, 4625], [-4735, 4650], [-4740, 4675], [-4738, 4720], [-4738, 4752]] },
  { kind: 'earth', width: 1.5, line: [[-4745, 4785], [-4752, 4810], [-4757, 4840], [-4755, 4875], [-4770, 4905], [-4790, 4930], [-4825, 4950]] },
  { kind: 'asphalt', width: 5, line: [[-4693, 4606], [-4685, 4622], [-4680, 4650], [-4681, 4685], [-4698, 4712], [-4718, 4737], [-4736, 4757]] },
  { kind: 'asphalt', width: 5, line: [[-4734, 4792], [-4727, 4812], [-4714, 4845], [-4704, 4875], [-4714, 4900], [-4736, 4928], [-4760, 4948], [-4795, 4954], [-4826, 4953]] },
]);

export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

export function inside(ring, x, z) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** A smooth line through a trail's points, about `step` m between points: [x, z, dx, dz, meters along]. */
export function smoothLine(points, step = 1.25) {
  const at = (i) => points[Math.max(0, Math.min(points.length - 1, i))], out = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)], n = Math.max(1, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / step));
    for (let k = i ? 1 : 0; k <= n; k++) {
      const t = k / n, f = (e) => 0.5 * (2 * b[e] + (c[e] - a[e]) * t + (2 * a[e] - 5 * b[e] + 4 * c[e] - d[e]) * t * t + (3 * b[e] - a[e] - 3 * c[e] + d[e]) * t * t * t);
      out.push([f(0), f(1)]);
    }
  }
  let along = 0;
  return out.map((p, i) => {
    const q = out[Math.max(0, i - 1)], r = out[Math.min(out.length - 1, i + 1)], l = Math.hypot(r[0] - q[0], r[1] - q[1]) || 1;
    if (i) along += Math.hypot(p[0] - q[0], p[1] - q[1]);
    return [p[0], p[1], (r[0] - q[0]) / l, (r[1] - q[1]) / l, along];
  });
}

const SEGMENTS = TRAILS.flatMap((t) => { const line = smoothLine(t.line, 5); return line.slice(1).map((b, i) => [line[i][0], line[i][1], b[0], b[1], t.width / 2]); });
/** Meters from (x, z) to the edge of the nearest trail: negative on it, at most `far`. */
export function trailEdge(x, z, far = 8) {
  let d = far;
  for (const [ax, az, bx, bz, half] of SEGMENTS) {
    if (Math.min(ax, bx) - half - far > x || Math.max(ax, bx) + half + far < x || Math.min(az, bz) - half - far > z || Math.max(az, bz) + half + far < z) continue;
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t) - half);
  }
  return d;
}


/** The scrub's drifts, -2 to 2: the mounds stand above DRIFT_AT, and the ground shader darkens the same places. */
export const DRIFT_AT = -0.25;
export const drift = (x, z) => Math.sin(x * 0.021 + Math.sin(z * 0.017) * 2) + Math.sin(z * 0.013 - x * 0.009);

/** How dry the grass is, 0 olive to 1 straw, as golden-gate-set/ground.js draws it (its slope and aspect terms left out). */
export const dryness = (x, z) => clamp01(0.86 + 0.8 * (groundNoise(x * 0.019 + 3.7, z * 0.019 + 3.7) - 0.5) + 0.5 * (groundNoise(x * 0.071 + 9.1, z * 0.071 + 9.1) - 0.5));

/** Linear colors of the standing grass: olive where it is damp, straw where it is dry, pale seed heads in places. */
export function grassColor(x, z, out = [0, 0, 0]) {
  const dry = dryness(x, z), pale = groundNoise(x * 0.31 + 1.3, z * 0.31 + 1.3);
  const olive = [0.135, 0.13, 0.05], straw = [0.29 - 0.1 * pale, 0.212 - 0.077 * pale, 0.088 - 0.036 * pale];
  for (let i = 0; i < 3; i++) out[i] = olive[i] + (straw[i] - olive[i]) * dry;
  return out;
}

/** The hill's foot beside the road reaches this far behind the curb: bare earth first, then grass. */
export const BANK_M = 6, BANK_EARTH_M = 1.3;
/** The bank lies over the raised curb strip (curbs.mjs: 2.35 m wide, 38 cm over the ground), then comes down to the hill. */
export const bankLift = (d) => (d < 0 ? 0 : 0.42 - 0.37 * smooth(2.3, 4.6, d));
const bankSegments = hill.banks.flatMap((line) => line.slice(1).map((b, i) => [line[i], b]));
/** Meters behind an uphill curb, or -1 where (x, z) is not on such a bank. */
export function bankDepth(x, z) {
  for (const [a, b] of bankSegments) {
    if (Math.abs(a[0] - x) > BANK_M + 3 || Math.abs(a[1] - z) > BANK_M + 3) continue;
    const dx = b[0] - a[0], dz = b[1] - a[1], t = ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz);
    if (t < 0 || t > 1) continue;
    const d = (x - a[0] - dx * t) * a[2] + (z - a[1] - dz * t) * a[3];
    if (d > 0 && d < BANK_M) return d;
  }
  return -1;
}

/**
 * Open ground: is (x, z) grassland, off the pavement and the trails? maskAt gives the ground picture's [r, g, b]
 * there (golden-gate-set/make-sutro-forest.mjs: r pavement 0 to planted 255, g forest floor, b grassland).
 */
export function openGround(maskAt, x, z, trail = 0.15) {
  const m = maskAt(x, z);
  return Boolean(m) && m[1] < 70 && m[2] > 150 && (m[0] > 235 || (m[0] > 30 && bankDepth(x, z) > BANK_EARTH_M)) && inside(OUTLINE, x, z) && trailEdge(x, z) > trail;
}

/** The rule for the shared field of blades (landscape/park-turf.mjs): wild grass to the knee in clumps, thin beside a trail. */
export function wildCover(maskAt) {
  return ([x0, z0, x1, z1]) => {
    if (x1 < BOUNDS[0] || x0 > BOUNDS[2] || z1 < BOUNDS[1] || z0 > BOUNDS[3]) return null;
    return (x, z) => {
      if (!openGround(maskAt, x, z)) return null;
      const clump = smooth(0.25, 0.75, groundNoise(x * 0.55 + 5, z * 0.55 + 5)), edge = smooth(0.1, 2.2, trailEdge(x, z, 3));
      const tone = 0.74 + 0.3 * groundNoise(x * 1.7, z * 1.7);
      return { share: (0.3 + 0.62 * clump) * (0.35 + 0.65 * edge), low: 0.08, high: (0.17 + 0.33 * clump) * (0.4 + 0.6 * edge), lift: bankLift(bankDepth(x, z)), color: grassColor(x, z).map((c) => c * tone) };
    };
  };
}

/** One stable number in 0..1 for a lattice point. */
export function hash(i, k, salt) {
  let h = Math.imul(i | 0, 0x27d4eb2d) ^ Math.imul(k | 0, 0x165667b1) ^ Math.imul(salt, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const CLUMP_CELL = 60, CLUMP_STEP = 1.6;
/** The tall clumps of one CLUMP_CELL square: [x, z, height, turn, r, g, b, lift]. They stand past the blades, to the skyline. */
export function clumpsOf(cx, cz, maskAt, spacing = CLUMP_STEP) {
  const out = [], n = Math.round(CLUMP_CELL / spacing), step = CLUMP_CELL / n;
  if ((cx + 1) * CLUMP_CELL < BOUNDS[0] || cx * CLUMP_CELL > BOUNDS[2] || (cz + 1) * CLUMP_CELL < BOUNDS[1] || cz * CLUMP_CELL > BOUNDS[3]) return out;
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
    const gx = cx * n + i, gz = cz * n + k, x = (gx + hash(gx, gz, 1)) * step, z = (gz + hash(gx, gz, 2)) * step;
    if (hash(gx, gz, 3) > 0.3 + 0.62 * smooth(0.3, 0.7, groundNoise(x * 0.085 + 2, z * 0.085 + 2)) || !openGround(maskAt, x, z, 0.6)) continue;
    const c = grassColor(x, z), tone = 0.72 + 0.5 * hash(gx, gz, 5);
    out.push([x, z, 0.4 + 0.5 * hash(gx, gz, 4) ** 1.5, hash(gx, gz, 6) * Math.PI * 2, c[0] * tone, c[1] * tone, c[2] * tone, bankLift(bankDepth(x, z))]);
  }
  return out;
}
