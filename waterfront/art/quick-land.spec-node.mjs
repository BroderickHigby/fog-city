// The sky's noise pictures and the far land are worked out before the game's first picture. Their sums skip what cannot
// change the answer; here each one is held against the plain way, and the numbers must be equal to the last bit.
// Run: node --test waterfront/art/quick-land.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { cloudNoiseTexture, noise2, waterSlopeTexture } from './noise.js';
import { LANDMASSES, buildLandGeometry, makeHeightField } from './landforms.js';
import { ALCATRAZ_SHORE, alcatrazShore } from './alcatraz.js';
import { toLocal } from '../../src/geo/project.ts';

/** The same numbers on every run. */
function dice(seed) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}
function hash(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
/** Gradient noise with the direction at each corner asked for by itself. */
function plainNoise(x, y, direction) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const d = (i, j) => { const [gx, gy] = direction(xi + i, yi + j); return gx * (xf - i) + gy * (yf - j); };
  const a = d(0, 0), b = d(1, 0), c = d(0, 1), e = d(1, 1), u = fade(xf), v = fade(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v;
}

test('the noise of the hills is the same, whichever cells were asked for before', () => {
  const roll = dice(9);
  for (let i = 0; i < 20000; i++) {
    // (many cells, so that kept ones are pushed out and come back; both sides of zero)
    const x = (roll() - .5) * 900, z = (roll() - .5) * 900, seed = 7 + Math.floor(roll() * 5) * 31;
    assert.equal(noise2(x, z, seed), plainNoise(x, z, (ix, iz) => { const a = hash(ix, iz, seed) * Math.PI * 2; return [Math.cos(a), Math.sin(a)]; }));
  }
});

test('the cloud and wave pictures are the same as pixel after pixel', () => {
  const size = 64;
  const plain = (base, octaves, seed, { billow = false, gain = .5 } = {}) => Array.from({ length: size * size }, (_, p) => {
    let sum = 0, amp = 1, norm = 0;
    for (let o = 0; o < octaves; o++) {
      const period = base << o;
      let n = plainNoise((p % size) / size * period, Math.floor(p / size) / size * period, (i, j) => {
        const a = hash(i % period, j % period, seed + o * 101) * Math.PI * 2;
        return [Math.fround(Math.cos(a)), Math.fround(Math.sin(a))];
      });
      if (billow) n = Math.abs(n) * 2 - .5;
      sum += n * amp; norm += amp; amp *= gain;
    }
    return sum / norm;
  });
  const clouds = cloudNoiseTexture(4, size).image.data;
  [plain(4, 5, 11), plain(8, 4, 23), plain(16, 3, 37, { billow: true }), plain(32, 3, 53)].forEach((values, channel) => {
    const lo = Math.min(...values), hi = Math.max(...values);
    assert.deepEqual(values.map((v) => Math.round((v - lo) / (hi - lo) * 255)), values.map((_, p) => clouds[p * 4 + channel]));
  });
  const waves = waterSlopeTexture(4, size).image.data;
  [plain(4, 5, 71, { gain: .46 }), plain(6, 4, 89, { gain: .55 })].forEach((values, layer) => {
    const h = (i, j) => Math.fround(values[((j + size) % size) * size + (i + size) % size]);
    const slope = (p, x, y) => Math.fround(h(p % size + x, Math.floor(p / size) + y) - h(p % size - x, Math.floor(p / size) - y));
    const max = Math.max(...values.map((_, p) => Math.max(Math.abs(slope(p, 1, 0)), Math.abs(slope(p, 0, 1)))));
    assert.deepEqual(values.map((_, p) => [Math.round(128 + 127 * slope(p, 1, 0) / max), Math.round(128 + 127 * slope(p, 0, 1) / max)]),
      values.map((_, p) => [waves[p * 4 + layer * 2], waves[p * 4 + layer * 2 + 1]]));
  });
});

/** One landmass with every vertex of its grid made first and the unused ones thrown away afterwards. */
function plainLand(mass) {
  const { minX, maxX, minZ, maxZ, height } = makeHeightField(mass);
  const nx = Math.max(2, Math.round((maxX - minX) / mass.res) + 1), nz = Math.max(2, Math.round((maxZ - minZ) / mass.res) + 1);
  const dx = (maxX - minX) / (nx - 1), dz = (maxZ - minZ) / (nz - 1), span = mass.normalSpan ?? 1;
  const H = Array.from({ length: nx * nz }, (_, k) => Math.fround(height(minX + (k % nx) * dx, minZ + Math.floor(k / nx) * dz)));
  const at = (i, j) => H[Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))];
  const grid = H.map((h, k) => {
    const i = k % nx, j = Math.floor(k / nx);
    const gx = (at(i + span, j) - at(i - span, j)) / (2 * dx * span), gz = (at(i, j + span) - at(i, j - span)) / (2 * dz * span), len = Math.hypot(gx, 1, gz);
    const hollow = ((at(i + 2, j) + at(i - 2, j) + at(i, j + 2) + at(i, j - 2)) / 4 - h) / (dx + dz);
    return { position: [minX + i * dx, h, minZ + j * dz], normal: [-gx / len, 1 / len, -gz / len], shade: Math.min(1.12, Math.max(.6, 1 - hollow * 1.5)) };
  });
  const index = [], order = [];
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, quad = [a, a + nx, a + 1, a + 1, a + nx, a + nx + 1];
    if (quad.every((k) => H[k] < -1.5)) continue;
    index.push(...quad);
  }
  const place = new Map();
  for (const k of index) if (!place.has(k)) { place.set(k, order.length); order.push(grid[k]); }
  return { index: index.map((k) => place.get(k)), order };
}

test('the far land is the same as when every point of its grid is made', () => {
  for (const id of ['marin', 'yerba-buena', 'san-bruno']) {
    const mass = LANDMASSES.find((m) => m.id === id), land = buildLandGeometry([mass]), plain = plainLand(mass);
    assert.ok(plain.order.length > 1000);
    assert.deepEqual(Array.from(land.index.array), plain.index);
    assert.deepEqual(land.attributes.position.array, Float32Array.from(plain.order.flatMap((v) => v.position)));
    assert.deepEqual(land.attributes.normal.array, Float32Array.from(plain.order.flatMap((v) => v.normal)));
    assert.deepEqual(land.attributes.aShade.array, Float32Array.from(plain.order.map((v) => v.shade)));
    assert.equal(land.attributes.aAlbedo.count, plain.order.length);
    assert.ok(land.attributes.aAlbedo.array.every((c) => c > 0 && c < 1));
  }
});

test('several landmasses join into one shape, each with its own corners', () => {
  const some = ['alcatraz', 'san-bruno', 'mission'].map((id) => LANDMASSES.find((m) => m.id === id));
  const all = buildLandGeometry(some), one = some.map((mass) => buildLandGeometry([mass]));
  for (const name of ['position', 'normal', 'aAlbedo', 'aShade'])
    assert.deepEqual(all.attributes[name].array, Float32Array.from(one.flatMap((g) => Array.from(g.attributes[name].array))), name);
  let first = 0;
  const index = one.flatMap((g) => { const own = Array.from(g.index.array, (k) => k + first); first += g.attributes.position.count; return own; });
  assert.deepEqual(Array.from(all.index.array), index);
});

test('a ridge is as high as when the distance to each of its parts is measured', () => {
  const bell = (u) => (u >= 1 ? 0 : (.5 + .5 * Math.cos(Math.PI * u)) ** .85);
  const ridge = [[37.72, -122.46, 200, 700], [37.70, -122.44, 320, 900], [37.69, -122.41, 150, 500]];
  // (no relief of its own: a floor far down, no taper, and the noise's share taken out by asking at both ends of it)
  const mass = { id: 'test', bbox: [37.68, -122.48, 37.73, -122.39], res: 100, sea: 0, rugged: 0, features: [{ ridge }] };
  const { minX, maxX, minZ, maxZ, height } = makeHeightField(mass);
  const parts = ridge.map(([lat, lon, h, w]) => ({ ...toLocal(lat, lon), h, w })), roll = dice(3);
  let on = 0;
  for (let i = 0; i < 6000; i++) {
    const x = minX + roll() * (maxX - minX), z = minZ + roll() * (maxZ - minZ);
    let best = 0;
    parts.slice(1).forEach((b, k) => {
      const a = parts[k], ex = b.x - a.x, ez = b.z - a.z, t = Math.min(1, Math.max(0, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez)));
      const r = Math.hypot(a.x + ex * t - x, a.z + ez * t - z), w = a.w + (b.w - a.w) * t;
      best = Math.max(best, (a.h + (b.h - a.h) * t) * bell(r / w));
    });
    const h = height(x, z);
    // The ground is the ridge with 74 to 106 percent of its height (the relief), and nothing where there is no ridge.
    if (best === 0) assert.equal(h, 0); else { on++; assert.ok(h >= best * .7 - 1e-6 && h <= best * 1.1 + 1e-6, `${h} on a ridge of ${best}`); }
  }
  assert.ok(on > 1000);
});

test('the way to the island\'s shore is the nearest of all its sides', () => {
  const roll = dice(4), n = ALCATRAZ_SHORE.length;
  let land = 0;
  for (let k = 0; k < 6000; k++) {
    const u = (roll() - .5) * 640, v = (roll() - .5) * 300;
    let best = Infinity, inside = false;
    ALCATRAZ_SHORE.forEach((b, i) => {
      const a = ALCATRAZ_SHORE[(i + n - 1) % n], ex = b[0] - a[0], ey = b[1] - a[1];
      if ((a[1] > v) !== (b[1] > v) && u < a[0] + ex * (v - a[1]) / ey) inside = !inside;
      const t = Math.min(1, Math.max(0, ((u - a[0]) * ex + (v - a[1]) * ey) / (ex * ex + ey * ey || 1)));
      best = Math.min(best, Math.hypot(u - a[0] - ex * t, v - a[1] - ey * t));
    });
    if (inside) land++;
    assert.equal(alcatrazShore(u, v), inside ? best : -best);
  }
  assert.ok(land > 1000 && land < 5000);
});
