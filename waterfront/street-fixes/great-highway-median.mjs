// The median of the Great Highway between its two carriageways (great-highway.mjs): a low curb round beach
// sand with ice plant and dune grass, a yellow line beside it and a white line at the shoulder.
// Pure: plans in world metres. great-highway-view.js draws them; main.js asks `contact` for the tires.
import { HIGHWAY_LINES, HIGHWAY_WIDTH } from './great-highway.mjs';

export const HIGHWAY_MEDIAN = Object.freeze({
  step: 5,          // metres between cross sections
  clear: 27,        // no island this close to a junction: its patch and crosswalks lie there
  paintClear: 25,   // nor lines
  gutter: .3,       // between the edge of the carriageway and the curb
  minHalf: .6,      // narrower than this: no island
  curb: .15,        // curb face above the road
  band: .16,        // width of the curb stone
  roadLift: .157,   // the drawn road ribbons stand this far above the ground mesh (marina-boulevard/median.mjs)
  line: 3.65,       // lane lines at the edges, from the middle of a carriageway
});

function foot([x, z], line) {
  let best = null;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], dx = line[i][0] - ax, dz = line[i][1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))), px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
    if (!best || d < best.d) best = { d, x: px, z: pz };
  }
  return best;
}
/** Points every `step` metres of a line between `clear` metres from its two ends, with the unit vector to the right of travel. */
export function stations(line, clear, step) {
  const at = [0];
  for (let i = 1; i < line.length; i++) at.push(at[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const length = at.at(-1), n = Math.floor((length - 2 * clear) / step), out = [];
  for (let k = 0, i = 1; k <= n; k++) {
    const s = clear + (length - 2 * clear) * k / n;
    while (at[i] < s) i++;
    const [ax, az] = line[i - 1], l = at[i] - at[i - 1], ux = (line[i][0] - ax) / l, uz = (line[i][1] - az) / l;
    out.push({ s, x: ax + ux * (s - at[i - 1]), z: az + uz * (s - at[i - 1]), rx: -uz, rz: ux });
  }
  // The corners of the line are rounded: a section's direction is the mean of its neighbours'.
  return out.map((p, i) => {
    const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)], rx = a.rx + p.rx + b.rx, rz = a.rz + p.rz + b.rz, l = Math.hypot(rx, rz);
    return { ...p, rx: rx / l, rz: rz / l };
  });
}

/** The islands: [{ block, sections: [{ x, z, nx, nz, half }] }], (nx, nz) the unit vector to the east side. */
export function medianIslands(M = HIGHWAY_MEDIAN) {
  const out = [];
  for (const id of Object.keys(HIGHWAY_LINES).filter((k) => k.endsWith('101'))) {
    const south = HIGHWAY_LINES[id.replace(/101$/, '201')];
    let island = null;
    for (const p of stations(HIGHWAY_LINES[id], M.clear, M.step)) {
      const f = foot([p.x, p.z], south), half = (f.d - HIGHWAY_WIDTH) / 2 - M.gutter;
      if (half < M.minHalf) { island = null; continue; }
      if (!island) out.push(island = { block: id, sections: [] });
      island.sections.push({ x: (p.x + f.x) / 2, z: (p.z + f.z) / 2, nx: (p.x - f.x) / f.d, nz: (p.z - f.z) / f.d, half });
    }
  }
  return out.filter((i) => i.sections.length > 3);
}

/** The lines at both edges of each carriageway: [{ id, color, points }]. */
export function edgeLines(M = HIGHWAY_MEDIAN) {
  return Object.entries(HIGHWAY_LINES).flatMap(([id, line]) => {
    const at = stations(line, M.paintClear, 10);
    return [['yellow', -M.line], ['white', M.line]].map(([color, off]) => ({ id, color, points: at.map((p) => [p.x + p.rx * off, p.z + p.rz * off]) }));
  });
}

const noise = (n) => { const v = Math.sin(n * 12.9898 + 4.1) * 43758.5453; return v - Math.floor(v); };
/** Plants on the islands: mats of ice plant, and tufts of dune grass between them. */
export function medianPlants(islands = medianIslands()) {
  const out = [];
  let n = 0;
  for (const { sections } of islands) for (let i = 1; i < sections.length - 1; i++) {
    const a = sections[i], b = sections[i + 1];
    for (let k = 0; k < 2; k++) {
      n++;
      const t = (k + noise(n)) / 2, room = Math.max(0, Math.min(a.half, b.half) - .55), across = (noise(n + .37) * 2 - 1) * room, r = noise(n + .71);
      if (r > .86) continue; // bare sand here and there
      const x = a.x + (b.x - a.x) * t + a.nx * across, z = a.z + (b.z - a.z) * t + a.nz * across;
      out.push(r < .56 ? { kind: 'groundcover-ivy', x, z, turn: noise(n + .13) * 6.283, scale: .5 + noise(n + .29) * .2 }
        : { kind: 'shrub-flax', x, z, turn: noise(n + .13) * 6.283, scale: .4 + noise(n + .29) * .18 });
    }
  }
  return out;
}

/** (x, z) → how far the median's curb stands above the road there, 0 beside it. For the tires. */
export function medianContact(islands = medianIslands(), M = HIGHWAY_MEDIAN) {
  const size = 32, cells = new Map(), xs = [Infinity, -Infinity], zs = [Infinity, -Infinity];
  for (const { sections } of islands) for (let i = 1; i < sections.length; i++) {
    const a = sections[i - 1], b = sections[i], x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
    for (const [lo, v] of [[xs, x], [zs, z]]) { lo[0] = Math.min(lo[0], v - 8); lo[1] = Math.max(lo[1], v + 8); }
    for (let cx = Math.floor((x - 6) / size); cx <= Math.floor((x + 6) / size); cx++) for (let cz = Math.floor((z - 6) / size); cz <= Math.floor((z + 6) / size); cz++) {
      const key = cx + ',' + cz;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push([a, b]);
    }
  }
  return (x, z) => {
    if (x < xs[0] || x > xs[1] || z < zs[0] || z > zs[1]) return 0;
    for (const [a, b] of cells.get(Math.floor(x / size) + ',' + Math.floor(z / size)) ?? []) {
      const dx = b.x - a.x, dz = b.z - a.z, t = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz);
      if (t < 0 || t > 1) continue;
      if (Math.hypot(x - a.x - dx * t, z - a.z - dz * t) <= a.half + (b.half - a.half) * t) return M.curb;
    }
    return 0;
  };
}
