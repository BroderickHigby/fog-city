// The Golden Gate Bridge as a road: its deck's height, its rails, and the ramp up from Merchant Rd. In the street
// world the bridge is only a picture (the ground under it is Fort Point and the sea), so for the last stage of the
// heist the car drives in a world of its own: the same ground, no shore walls, and the two rails.
// Pure: no three.js, no DOM.
//
// Along the bridge: t metres from the south tower (north is +), c metres to the right of the middle, looking north.
// The deck's height follows the model's own rule (assets/blender/models/golden_gate_span.py gg_deck_z); the spec
// holds the two together. Marine Dr passes under the deck, so a car is on it only when it is near its height.
import { buildWalls } from '../../src/sim/boundary.ts';
import { toLocal } from '../../src/geo/project.ts';

// (content/landmarks.json golden-gate-bridge)
const O = toLocal(37.8139613, -122.4778914), HEADING = 354.4 * Math.PI / 180;
const FX = Math.sin(HEADING), FZ = -Math.cos(HEADING), RX = -FZ, RZ = FX;

export const DECK = Object.freeze({ heading: HEADING, south: -840, north: 1690, half: 12.2, tower: 1280 });
/** The end of the run: past the north tower. */
export const FINISH = 1330;
/** What is drawn over the simulated road everywhere in the city (the road ribbon's lift, the car's own): the deck's
 *  drawn top is this much over the height the wheels are given. */
const DRAWN = 0.14;

const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The road's height in the model, metres over the sea. */
export function modelHeight(t) {
  if (t >= 0 && t <= 1280) { const u = t / 1280; return 72 + 16 * u * (1 - u); }
  if (t > 1280) return mix(72, 70, Math.min((t - 1280) / 400, 1));
  if (t >= -443) return mix(72, 70.5, -t / 443);
  return mix(70.5, 63.5, 1 - smooth(-840, -443, t));
}
export const toBridge = (x, z) => { const dx = x - O.x, dz = z - O.z; return { t: dx * FX + dz * FZ, c: dx * RX + dz * RZ }; };
export const fromBridge = (t, c = 0) => ({ x: O.x + FX * t + RX * c, z: O.z + FZ * t + RZ * c });

// ---- the ramp: from Merchant Rd to the south end of the deck, one bend each way ----
const FOOT = Object.freeze({ x: -7274.6, z: -1040 }), FOOT_HEADING = 357 * Math.PI / 180;
export const RAMP_HALF = 6.5;
const STEP = 4;
function rampLine() {
  const end = fromBridge(DECK.south), pull = 78, out = [];
  const ax = Math.sin(FOOT_HEADING) * pull * 3, az = -Math.cos(FOOT_HEADING) * pull * 3, bx = FX * pull * 3, bz = FZ * pull * 3;
  for (let i = 0; i <= 200; i++) {
    const u = i / 200, u2 = u * u, u3 = u2 * u;
    const h0 = 2 * u3 - 3 * u2 + 1, h1 = u3 - 2 * u2 + u, h2 = -2 * u3 + 3 * u2, h3 = u3 - u2;
    out.push([h0 * FOOT.x + h1 * ax * .78 + h2 * end.x + h3 * bx * .78, h0 * FOOT.z + h1 * az * .78 + h2 * end.z + h3 * bz * .78]);
  }
  return out;
}

/**
 * The bridge over this ground (ground(x, z): metres). Returns
 *   ramp       [{ x, z, y, heading, s }] every 4 m, from Merchant Rd to the deck (the drawn road uses it too)
 *   height(x, z)        the road's height there, or null beside it
 *   on(x, z, y)         is a car at height y on it?
 *   rideSurface(car)    for stepCarBody: the deck in place of the ground, or undefined while the car is not on it
 *   world(base)         the base world with the rails in place of the city's walls and buildings
 *   path                [{ x, z, y }] up the ramp and over the bridge to the end, for the cars that follow
 *   back(car)           where a car that is put back stands: { x, y, z, heading, speed }
 */
export function createDeck(ground) {
  // the ramp's points at even steps
  const line = rampLine(), cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const length = cum.at(-1), n = Math.round(length / STEP), ramp = [];
  for (let k = 0, i = 1; k <= n; k++) {
    const s = length * k / n;
    while (i < line.length - 1 && cum[i] < s) i++;
    const u = (s - cum[i - 1]) / (cum[i] - cum[i - 1]), dx = line[i][0] - line[i - 1][0], dz = line[i][1] - line[i - 1][1];
    ramp.push({ s, x: line[i - 1][0] + dx * u, z: line[i - 1][1] + dz * u, heading: Math.atan2(dx, -dz) });
  }
  // its height: the highest ground across it, held up to the deck at the end, then smoothed; never under the ground
  const top = ramp.map((p) => { const rx = Math.cos(p.heading), rz = Math.sin(p.heading); let h = -Infinity; for (let c = -RAMP_HALF; c <= RAMP_HALF; c += 1.3) h = Math.max(h, ground(p.x + rx * c, p.z + rz * c)); return h; });
  const first = ground(ramp[0].x, ramp[0].z), last = modelHeight(DECK.south) - DRAWN;
  let y = top.map((h, i) => Math.max(h + .05, mix(first, last, smooth(0, 1, i / n))));
  for (let pass = 0; pass < 60; pass++) {
    const next = y.slice();
    for (let i = 1; i < n; i++) next[i] = Math.max(top[i] + .05, (y[i - 1] + 2 * y[i] + y[i + 1]) / 4);
    next[0] = first; next[n] = last; y = next;
  }
  ramp.forEach((p, i) => { p.y = y[i]; });

  let near = 0;
  function onRamp(x, z) {
    // (the car moves little between two asks: look round the last place first)
    let best = null, d2 = Infinity;
    const scan = (from, to) => { for (let i = Math.max(0, from); i < Math.min(n, to); i++) {
      const a = ramp[i], b = ramp[i + 1], dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
      const u = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / len2)), ex = x - a.x - dx * u, ez = z - a.z - dz * u, e2 = ex * ex + ez * ez;
      if (e2 < d2) { d2 = e2; best = { i, u, over: ((x - a.x) * dx + (z - a.z) * dz) / len2 }; }
    } };
    scan(near - 3, near + 4);
    if (!best || d2 > 80 || best.i <= near - 3 || best.i >= near + 3) { best = null; d2 = Infinity; scan(0, n); }
    near = best.i;
    if (d2 > RAMP_HALF * RAMP_HALF || (best.i === 0 && best.over < 0)) return null;
    return mix(ramp[best.i].y, ramp[best.i + 1].y, best.u);
  }
  function height(x, z) {
    if (x < -7620 || x > -7240 || z > -1030 || z < -3760) return null;
    const { t, c } = toBridge(x, z);
    if (t >= DECK.south && t <= DECK.north + 6) return Math.abs(c) <= 13.4 ? modelHeight(t) - DRAWN : null;
    return t < DECK.south ? onRamp(x, z) : null;
  }
  const on = (x, z, y) => { const h = height(x, z); return h !== null && y > h - .9; };

  const probe = 1.35;
  function rideSurface(car) {
    if (!on(car.x, car.z, car.y)) return undefined;
    return (base, x, z, heading, feet) => {
      const h = height(x, z);
      if (h === null || feet < h - .9) return base;
      const sx = Math.sin(heading), sz = -Math.cos(heading);
      const at = (dx, dz) => height(x + dx * probe, z + dz * probe) ?? h;
      return { h, slopeF: (at(sx, sz) - at(-sx, -sz)) / (2 * probe), slopeR: (at(-sz, sx) - at(sz, -sx)) / (2 * probe) };
    };
  }

  const side = (c, from = DECK.south) => { const out = []; for (let t = from; t < DECK.north; t += 170) { const p = fromBridge(t, c); out.push([p.x, p.z]); } const e = fromBridge(DECK.north, c); out.push([e.x, e.z]); return out; };
  // (the ramp's rails open into the deck's; the first 30 m have none, so a car can come on from the road or the lot)
  const edge = (c) => ramp.filter((p) => p.s > 30 && p.s < length - 2).map((p, i, list) => { const w = mix(RAMP_HALF, DECK.half, smooth(.55, 1, i / (list.length - 1))) * c; return [p.x + Math.cos(p.heading) * w, p.z + Math.sin(p.heading) * w]; });
  let walls = null;
  function world(base) {
    walls ??= buildWalls({ version: 1, shore: [], edges: [{ kind: 'kerb', closed: false, points: [...edge(-1), ...side(-DECK.half), ...side(DECK.half).reverse(), ...edge(1).reverse()] }] }, null);
    return { ...base, walls, cells: new Map(), cellBoxes: new Map() };
  }

  const path = ramp.map((p) => ({ x: p.x, y: p.y, z: p.z }));
  for (let t = DECK.south + 20; t <= DECK.north - 10; t += 20) { const p = fromBridge(t, 4.7); path.push({ x: p.x, y: modelHeight(t) - DRAWN, z: p.z }); }

  function back(car) {
    const { t } = toBridge(car.x, car.z);
    if (t >= DECK.south) { const at = Math.min(t, FINISH - 20), p = fromBridge(at, 4.7); return { x: p.x, y: modelHeight(at) - DRAWN, z: p.z, heading: HEADING, speed: 12 }; }
    onRamp(car.x, car.z);
    const p = ramp[Math.min(n - 1, near)];
    return { x: p.x, y: p.y, z: p.z, heading: p.heading, speed: 8 };
  }
  return { ramp, length, height, on, rideSurface, world, path, back };
}
