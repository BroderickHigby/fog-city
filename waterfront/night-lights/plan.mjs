// Night-light plan, pure data (no three.js), so node specs can read it.
//
// - FLOODLIT: the landmarks lit at night in the real city, by the mesh names their models carry
//   (public/models/*.glb). A floodlight is a second, additive draw of the landmark's own mesh: a
//   warm wash strongest at the foot (lights stand on the ground and aim up), no real-time light.
// - lampList(roads): the city's street lamps (roads.json), with the street's height from its end nodes.
//   They stand where the sim puts lamp props (src/sim/props.ts lampProps: the same spots, in the same order), and
//   the posts a player sees and hits (waterfront/city-lamps/) stand under these lights.
// - cellKey / LAMP_CELL: lamps are grouped in square cells so far cells cost no draw.
// - nightLevel(fcNight): the shared night uniform (src/render/materials.ts) to a light level.

import { nodeClearance, pointAt, polylineLength, roadHalfWidth } from '../../src/render/roads.ts';
import { rand01 } from '../../src/render/hash.ts';
import { numberGrid, squareOf } from '../../src/sim/number-grid.ts';
import { fixed } from '../fixed.mjs';

/** Floodlit landmarks: model root node, meshes to light, colour (display hex), strength, falloff. */
export const FLOODLIT = Object.freeze([
  // Coit Tower (the game draws coit-telegraph-hill.glb in place of the registry's coit-tower.glb: waterfront/city/landmarks.js)
  // amber-white floods round the base light the whole fluted column (Commons night photographs).
  { id: 'coit-tower', root: 'coit_tower', meshes: ['twenty_four_flutes', 'belvedere_and_open_lantern', 'park_gallery'], color: '#ffb36b', strength: 0.95, foot: 1.0, crown: 0.55 },
  // Ferry Building: the clock tower glows warm white top to bottom; the arcade front a softer wash.
  // (ferry-bridge-look, 2026-12-01: the tower read as one clipped white shape. The night photographs show each stage
  // lit from the ledge below it, brightest at its foot and falling off upward, the cornices and openings dark: `bands`
  // are those ledges in metres above the tower mesh's foot (shaft base 18 m, quoin band 21.2, clock band 32.6,
  // window band 42.3, belfry floor 46.95, the blocks 52.9, square stage 57.7, round colonnades 63.4: south-waterfront/ferry-crown.js); a stage's top keeps `bandLow` of its foot.)
  // (retakes-v1, trailer editor on S28 at dusk: "the tower is still floodlit pure white with a bloom halo". The flood is an
  // added wash: at dusk it came on at 90 % over stone the sky still lights, so the tower clipped and its joints and clock
  // faces went (its west and north faces still have the low sun on them). `dusk`: the share of the flood's night strength while the sky is light (duskShare); full night is unchanged.)
  // (dusk-tower, 2026-12-02: at 0.09 the tower seen from the Ferry plaza at dusk, 60 to 130 m off, read dark charcoal. S28
  // sees it 650 m off, through 30 % of the lit dusk haze, which already makes the stone bright: there the flood clipped.
  // `dusk` is now the share near the tower and `duskFar` the share through haze (duskFloodShare, DUSK_HAZE).)
  { id: 'ferry-tower', root: 'ferry_building', meshes: ['tower'], color: '#ffe2b0', strength: 0.52, foot: 0.9, crown: 0.8,
    bands: [0, 3.2, 14.6, 24.3, 28.95, 34.9, 39.7, 45.4], bandLow: 0.42, bandLength: 4.5, dusk: 0.5, duskFar: 0.09, duskColor: '#ffd09a' },
  { id: 'ferry-front', root: 'ferry_building', meshes: ['building'], color: '#ffd59a', strength: 0.28, foot: 1.0, crown: 0.35, dusk: 0.5 },
  // City Hall: not here. city-hall.glb and city-hall_far.glb carry their own light_tower_flood materials
  // (NightLights in src/render/lights.ts lights them); a second wash would double them.
  // Palace of Fine Arts: deep amber floods in the colonnades and under the rotunda.
  { id: 'palace-rotunda', root: 'palace_of_fine_arts', meshes: ['rotunda'], color: '#ffa756', strength: 0.95, foot: 1.0, crown: 0.45 },
  { id: 'palace-colonnades', root: 'palace_of_fine_arts', meshes: ['colonnades'], color: '#ffa756', strength: 0.7, foot: 1.0, crown: 0.4 },
  // Golden Gate Bridge: sodium-orange floods on the towers.
  // (bridge-look, 2026-12-03, owner: "fix the look of the golden gate bridge to look more realistic". The wash is added
  // on top of the tower steel's own uplight map (light_tower_flood). At 0.8 in a pale peach, nearly as strong at the
  // saddles as at the roadway, the towers read cream-yellow from Fort Point, and at dusk and blue hour they came on at
  // nine tenths under a sky that still lit them. The lamps stand at the roadway and the piers and aim up: now a deep
  // sodium orange that keeps the paint's colour, strongest low and fading to the saddles, and a fifth of its night
  // strength while the sky is light (`dusk`, as the Ferry tower).)
  { id: 'golden-gate-towers', root: 'golden_gate_bridge', meshes: ['towers'], color: '#ff8840', strength: 0.45, foot: 0.85, crown: 0.4, dusk: 0.2 },
  // its far proxy (one mesh for the whole bridge): a softer wash so the bridge still reads from the air
  { id: 'golden-gate-far', root: 'golden_gate_bridge', meshes: ['far_bridge'], color: '#ff8840', strength: 0.3, foot: 0.85, crown: 0.4, dusk: 0.2 },
  // Bay Bridge west span: The Bay Lights, white LEDs on the suspender cables, and pale tower floods.
  // (ferry-bridge-look: the night photographs show the cables as strings of light and the towers as dark steel with a
  // faint wash; at 3.2 and 0.12 the cables read as solid white bars and the towers as white posts. Now 1.6 (suspenders only: bay-bridge/bridge.js splitMainCables) and 0.035.)
  { id: 'bay-lights', root: 'bay_bridge_west', meshes: ['cables'], color: '#f2f6ff', strength: 1.6, foot: 1.0, crown: 1.0, sparkle: 1, points: 6000 },
  { id: 'bay-bridge-towers', root: 'bay_bridge_west', meshes: ['towers'], color: '#e8eeff', strength: 0.035, foot: 0.6, crown: 1.0 },
]);

/** Street kinds with no street lamps (freeways and ramps have their own masts or none). */
export const UNLIT_KINDS = Object.freeze(['freeway', 'ramp', 'alley']);
export const SPACING = 34;
export const LAMP_CELL = 400;
/** The squares in which a lamp near a point is looked for. */
const SQUARE_M = 64;
/** The lens over the road at the post, and how far it reaches over the road from the post (the cobra-head model), metres. */
export const LAMP_HEIGHT = 7.25;
export const LAMP_REACH = 1.76;

export const cellKey = (x, z) => `${Math.floor(x / LAMP_CELL)},${Math.floor(z / LAMP_CELL)}`;

const plans = new WeakMap();
/** The city's street lamps (LampList below): one list per road graph, shared by every reader. */
export function lampList(roads) {
  let list = plans.get(roads);
  if (!list) plans.set(roads, (list = new LampList(roads)));
  return list;
}
/** All of them as objects: for tests and tools. (The city's 51,600 take 8 MB, and the game needs the few that are near.) */
export const lampPlan = (roads) => lampList(roads).all();

// (lengths rounded to hundredths and slopes rounded to four digits: whole numbers hold them without loss, and -0 has one of its own)
const MINUS_ZERO = -(2 ** 31);
const whole = (v, unit) => (Object.is(v, -0) ? MINUS_ZERO : Math.round(v * unit));
const given = (n, unit) => (n === MINUS_ZERO ? -0 : n / unit);

/** How many lamps stand on each street. */
function lampCounts(edges, nodes, clearance) {
  const counts = new Uint16Array(edges.length);
  for (let ei = 0; ei < edges.length; ei++) {
    const e = edges[ei];
    if (UNLIT_KINDS.includes(e.kind) || !e.points || e.points.length < 2) continue;
    if (!Number.isFinite(nodes.get(e.a)?.y) || !Number.isFinite(nodes.get(e.b)?.y)) continue;
    const s0 = (clearance.get(e.a) ?? 0) + 3, s1 = polylineLength(e.points) - (clearance.get(e.b) ?? 0) - 3;
    if (s1 > s0) counts[ei] = Math.max(1, Math.floor((s1 - s0) / SPACING) + 1);
  }
  return counts;
}

/** The lamps as columns, street by street, and which of them stand in each square cell. */
function lampRows({ nodes: list, edges }) {
  const nodes = new Map();
  for (const n of Array.isArray(list) ? list : Object.values(list)) nodes.set(n.id, n);
  const clearance = nodeClearance({ nodes: list, edges }), counts = lampCounts(edges, nodes, clearance), count = counts.reduce((a, n) => a + n, 0);
  const rows = { count, xs: new Int32Array(count), ys: new Int32Array(count), zs: new Int32Array(count), gxs: new Int32Array(count), gzs: new Int32Array(count),
    nxs: new Float64Array(count), nzs: new Float64Array(count), edges: edges.length > 65536 ? new Uint32Array(count) : new Uint16Array(count), places: new Uint16Array(count),
    cellOf: new Uint16Array(count), keys: [], starts: null, items: new Uint32Array(count) };
  const cells = new Map(); // (a cell's two numbers in one -> its place in `keys`: one string a cell, not one a lamp)
  for (let ei = 0, at = 0; ei < edges.length; ei++) {
    const n = counts[ei];
    if (!n) continue;
    const e = edges[ei], a = nodes.get(e.a), b = nodes.get(e.b), total = polylineLength(e.points);
    const s0 = (clearance.get(e.a) ?? 0) + 3, s1 = total - (clearance.get(e.b) ?? 0) - 3;
    const off = roadHalfWidth(e) + 0.7, step = n > 1 ? (s1 - s0) / (n - 1) : 0;
    const first = rand01(e.id) < 0.5 ? 0 : 1;
    // grade along the street (dy per metre), so a pool lies on a hill street, not through it
    const grade = (b.y - a.y) / total;
    for (let i = 0; i < n; i++, at++) {
      const s = n > 1 ? s0 + i * step : (s0 + s1) / 2, p = pointAt(e.points, s);
      const side = (i + first) % 2 === 0 ? 1 : -1, nx = -p.dz * side, nz = p.dx * side;
      const x = p.x + nx * off, z = p.z + nz * off, square = Math.floor(x / LAMP_CELL) * 65536 + Math.floor(z / LAMP_CELL);
      let cell = cells.get(square);
      if (cell === undefined) { cells.set(square, (cell = rows.keys.length)); rows.keys.push(cellKey(x, z)); }
      rows.xs[at] = whole(fixed(x, 2), 100); rows.ys[at] = whole(fixed(a.y + grade * s, 2), 100); rows.zs[at] = whole(fixed(z, 2), 100);
      rows.gxs[at] = whole(fixed(p.dx * grade, 4), 1e4); rows.gzs[at] = whole(fixed(p.dz * grade, 4), 1e4);
      rows.nxs[at] = nx; rows.nzs[at] = nz; rows.edges[at] = ei; rows.places[at] = i; rows.cellOf[at] = cell;
    }
  }
  rows.starts = new Uint32Array(rows.keys.length + 1);
  for (let n = 0; n < count; n++) rows.starts[rows.cellOf[n] + 1]++;
  for (let c = 0; c < rows.keys.length; c++) rows.starts[c + 1] += rows.starts[c];
  for (let n = 0, next = rows.starts.slice(); n < count; n++) rows.items[next[rows.cellOf[n]]++] = n;
  return rows;
}

/**
 * The street lamps of a road graph. Lamp n (0 to count - 1) is { x, y, z, cell, edge, i, ... } with (x, z) the post at the curb, y the
 * street height there (linear between the edge's end nodes along its length), (nx, nz) from the road to the post and (gx, gz) the grade.
 * `edge` (its place in roads.edges) and `i` name the lamp, `n` is its place in the list.
 * They are columns of numbers here, and `at(n)` makes a lamp an object the first time somebody asks for it. It stays that object: a lamp
 * with no post (`post` false) or knocked over (`out`) is marked on it by city-lamps/. Who only looks where it stands takes x(n), y(n) and z(n).
 */
export class LampList {
  #rows; #made = new Map(); #cells; #squares = null; #all = null;
  constructor(roads) {
    this.#rows = lampRows(roads);
    this.#cells = new Map(this.#rows.keys.map((key, c) => [key, c]));
    this.count = this.#rows.count;
    /** The names of the cells (cellKey), in the order in which the list comes to them. */
    this.cells = this.#rows.keys;
  }
  x(n) { return given(this.#rows.xs[n], 100); }
  y(n) { return given(this.#rows.ys[n], 100); }
  z(n) { return given(this.#rows.zs[n], 100); }
  edge(n) { return this.#rows.edges[n]; }
  at(n) {
    let l = this.#made.get(n);
    if (!l) this.#made.set(n, (l = this.read(n, {})));
    return l;
  }
  /** Lamp n if somebody has asked for it before: nothing has happened to any other. */
  known(n) { return this.#made.get(n); }
  /** Lamp n written into an object of the caller's, which is no lamp of the list. */
  read(n, l) {
    const r = this.#rows;
    l.x = given(r.xs[n], 100); l.y = given(r.ys[n], 100); l.z = given(r.zs[n], 100); l.cell = r.keys[r.cellOf[n]];
    l.gx = given(r.gxs[n], 1e4); l.gz = given(r.gzs[n], 1e4); l.nx = r.nxs[n]; l.nz = r.nzs[n]; l.edge = r.edges[n]; l.i = r.places[n]; l.n = n;
    l.post = undefined; l.out = false;
    return l;
  }
  /** The lamps that somebody has asked for. */
  made() { return this.#made.values(); }
  /** The numbers of the lamps in cell c, in the order of the list. */
  inCell(c) { const { items, starts } = this.#rows; return items.subarray(starts[c], starts[c + 1]); }
  /** The lamps of a cell by its name, as a Map of the cells would give them. */
  get(key) { const c = this.#cells.get(key); return c === undefined ? undefined : Array.from(this.inCell(c), (n) => this.at(n)); }
  /** Which lamps stand in which square of SQUARE_M (number-grid.ts). */
  get squares() { return (this.#squares ??= numberGrid(this.count, SQUARE_M, (n, out) => { out[0] = out[2] = this.x(n); out[1] = out[3] = this.z(n); })); }
  /** The numbers of the lamps in the squares that reach a box of r m round a point: west to east, north to south, in the order of the list. */
  *around(x, z, r) {
    const grid = this.squares, { starts, items } = grid;
    for (let i = Math.floor((x - r) / SQUARE_M); i <= Math.floor((x + r) / SQUARE_M); i++) for (let j = Math.floor((z - r) / SQUARE_M); j <= Math.floor((z + r) / SQUARE_M); j++)
      for (let s = squareOf(grid, i, j), k = starts[s]; k < starts[s + 1]; k++) yield items[k];
  }
  all() { return (this.#all ??= Array.from({ length: this.count }, (_, n) => this.at(n))); }
}

/** Light level from the shared night uniform: off by day, partly on in fog, near full at dusk, full at night. */
export function nightLevel(night) {
  const n = Number.isFinite(night) ? night : 0;
  const t = Math.min(1, Math.max(0, (n - 0.5) / 0.45));
  return t * t * (3 - 2 * t);
}

/**
 * How far the sky has gone dark for a flood, from the shared night uniform: 0 at dusk (night 0.88 and under: the sky
 * still lights the stone), 1 at full night (0.98 and over). A flood with `dusk` shows that share of its strength at 0.
 */
export function duskShare(night) {
  const n = Number.isFinite(night) ? night : 0;
  const t = Math.min(1, Math.max(0, (n - 0.88) / 0.1));
  return t * t * (3 - 2 * t);
}

/**
 * The haze (the game's fog amount, 0..1, on the way from the camera to the lit surface) over which a flood's dusk share
 * goes from `dusk` (near) to `duskFar` (through haze). The dusk haze is lit by the sky, so a far landmark already looks
 * bright through it and a near-strength flood clips it; near, the stone is its own dark dusk colour and needs the flood.
 */
export const DUSK_HAZE = Object.freeze([0.06, 0.24]);

/** A flood's share of its night strength at dusk (duskShare 0) through `haze` of fog (the shader's rule, for the spec). */
export function duskFloodShare(spec, haze) {
  const near = spec?.dusk ?? 1, far = spec?.duskFar ?? near;
  const h = Number.isFinite(haze) ? haze : 0;
  const t = Math.min(1, Math.max(0, (h - DUSK_HAZE[0]) / (DUSK_HAZE[1] - DUSK_HAZE[0])));
  const k = t * t * (3 - 2 * t);
  return near * (1 - k) + far * k;
}
