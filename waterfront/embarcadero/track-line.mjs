// The F line's two tracks in the median of The Embarcadero, from Washington St to Pier 35: where they lie and where the
// palms and the wire poles stand. Pure, so the view, the contact heights and the specs share one line.
//
// On the real street the tracks run side by side in a bed of small stones, with the palms outside them (photos of
// Broadway and Washington St platforms, CC BY-SA, Wikimedia Commons). The game's median is 6 to 11 m wide where the real
// one has 13 m, so the bed lies by the northbound curb and one row of palms stands on the southbound side.
//
// s: meters along the northbound carriageway from Mission St, as in streetcar/layout.mjs, whose tracks end at s = 390.
// d: meters to the left of the northbound median curb, so 0 is that curb and `width` the southbound one.

export const NORTHBOUND = Object.freeze(['c12553201', 'c12554201', 'c12555202', 'c12556202', 'c12557201', 'c12559201', 'c12560201']);
export const SOUTHBOUND = Object.freeze(['c12553103', 'c12554101', 'c12555102', 'c12556102', 'c12557101', 'c12559101', 'c12560101']);
/** Start behind the streetcars' own bumpers. The tracks of that block lie at d = 4.05 and 7.45. */
export const START = 392, STEP = 2.5;
const FERRY = [4.05, 7.45], JOIN = [400, 470];
/** The stone bed ends where the median gets narrower than this. */
export const MIN_WIDTH = 5.7;
/** A palm keeps this far from the southbound curb, and its trunk this far from the stones. */
const PALM_CURB = 1, PALM_BED = 0.35;
export const EDGE = 0.35;

const clamp = (v) => Math.max(0, Math.min(1, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (v) => { const t = clamp(v); return t * t * (3 - 2 * t); };

/** The two track centers and the edge of the stones for a median `width` meters wide. */
export function across(width, s = Infinity) {
  const t = clamp((width - 7) / 2.5), join = smooth((s - JOIN[0]) / (JOIN[1] - JOIN[0]));
  const near = mix(1.4, 1.9, t), far = near + mix(3, 3.4, t);
  const tracks = [mix(FERRY[0], near, join), mix(FERRY[1], far, join)];
  return { tracks, bed: Math.min(tracks[1] + mix(1.05, 1.15, t), width - EDGE) };
}
/** Where a palm or a pole stands across the median, or null when there is no room beside the tracks. */
export function rowOffset(width, s) {
  const { bed } = across(width, s), d = Math.max(bed + PALM_BED, Math.min((bed + width) / 2, width - PALM_CURB));
  return width - d >= PALM_CURB - 1e-6 ? d : null;
}

const ground2 = (p) => [p[0], p.length > 2 ? p[2] : p[1]];

/** The line itself, or null outside the SF map. */
export function createTrackLine(roads) {
  const byId = new Map(roads.edges.map((e) => [e.id, e]));
  if (![...NORTHBOUND, ...SOUTHBOUND].every((id) => byId.has(id))) return null;
  const points = [], half = [];
  for (const id of NORTHBOUND) {
    const e = byId.get(id);
    for (const p of e.points.map(ground2)) {
      const last = points.at(-1);
      if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.05) continue;
      points.push(p); half.push(e.widthM / 2);
    }
  }
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const length = at.at(-1);
  const point = (s) => {
    let i = 1;
    while (i < at.length - 1 && at[i] < s) i++;
    const k = (s - at[i - 1]) / (at[i] - at[i - 1]);
    return { x: mix(points[i - 1][0], points[i][0], k), z: mix(points[i - 1][1], points[i][1], k), half: half[i] };
  };
  const other = SOUTHBOUND.map((id) => byId.get(id));
  const widthFrom = (x, z, own) => {
    let best = Infinity;
    for (const e of other) for (let j = 1; j < e.points.length; j++) {
      const [ax, az] = ground2(e.points[j - 1]), [bx, bz] = ground2(e.points[j]), dx = bx - ax, dz = bz - az;
      const u = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1));
      best = Math.min(best, Math.hypot(x - ax - u * dx, z - az - u * dz) - e.widthM / 2 - own);
    }
    return best;
  };
  const raw = [];
  for (let s = START; s <= length; s += STEP) {
    // The same 8 m chord as the curbs (curbSample), so the bed bends with them.
    const p = point(s), a = point(Math.max(0, s - 4)), b = point(Math.min(length, s + 4));
    const m = Math.hypot(b.x - a.x, b.z - a.z), nx = (b.z - a.z) / m, nz = -(b.x - a.x) / m;
    raw.push({ s, x: p.x + nx * p.half, z: p.z + nz * p.half, nx, nz, width: widthFrom(p.x, p.z, p.half) });
  }
  // Where a carriageway changes its width the curbs step: the tracks take 30 m for it.
  const calm = raw.map((_, i) => {
    let sum = 0, n = 0;
    for (let k = -6; k <= 6; k++) { const r = raw[i + k]; if (r) { sum += Math.min(r.width, 12); n++; } }
    return Math.min(raw[i].width, sum / n);
  });
  const stations = raw.map((r, i) => ({ ...r, ...across(calm[i], r.s), row: rowOffset(raw[i].width, r.s) }));
  const place = (station, d) => [station.x + station.nx * d, station.z + station.nz * d];

  // `local` answers for every wheel in every step of the game: a box first, then a grid with number keys.
  const CELL = 16, KEYS = 4096, cells = new Map(), middle = stations.map((r) => place(r, r.width / 2));
  const cellOf = (x, z) => (Math.floor(x / CELL) + KEYS / 2) * KEYS + Math.floor(z / CELL) + KEYS / 2;
  const box = [Infinity, Infinity, -Infinity, -Infinity], REACH = 10;
  middle.forEach(([x, z], i) => {
    const k = cellOf(x, z);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(i);
    box[0] = Math.min(box[0], x - REACH); box[1] = Math.min(box[1], z - REACH);
    box[2] = Math.max(box[2], x + REACH); box[3] = Math.max(box[3], z + REACH);
  });
  /** The station index (with its fraction) and d of a world position near the median, or null. */
  function local(x, z) {
    if (x < box[0] || x > box[2] || z < box[1] || z > box[3]) return null;
    let best = null, far = REACH * REACH;
    const key = cellOf(x, z);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const cell = cells.get(key + i * KEYS + j);
      if (cell) for (const k of cell) {
        const m = middle[k], d = (x - m[0]) ** 2 + (z - m[1]) ** 2;
        if (d < far) { far = d; best = k; }
      }
    }
    if (best === null) return null;
    const r = stations[best], along = (x - r.x) * -r.nz + (z - r.z) * r.nx;
    return { i: Math.max(0, Math.min(stations.length - 1, best + along / STEP)), d: (x - r.x) * r.nx + (z - r.z) * r.nz, station: r };
  }
  return { stations, place, local, length };
}
