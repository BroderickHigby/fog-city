// The highway in the driven world.
//
// The city's ground has one height at each place. A highway on a viaduct or in a tunnel needs a second one:
// `highwayLevel` gives it (src/sim/world.ts World.level), so a car on the viaduct stays up there, the streets
// below stay streets, and a hill with its houses stays over the tunnel. Beside the highway the ground is cut
// and filled to meet it (`gradeHighway`, called by road-level/index.mjs for the driven and the drawn ground).
import { LINES as BAKED, DIPPED, PILLARS as BAKED_PILLARS, BESIDE, CROSSED } from './lines.mjs';
import { CLEAR_M, COVER_M, DECK_M } from './plan.mjs';
import { housesIn } from '../../src/sim/pack.ts';
import { PLAZA_HOUSES } from './plaza-houses.mjs';

let lines = BAKED, dips = DIPPED, pillars = BAKED_PILLARS, cells = null, byTile = null;
/** For the bake and tests: other lines, or none. */
export function useLines(list, dipped = [], posts = []) { lines = list; dips = dipped; pillars = posts; cells = byTile = null; }
export const highwayLines = () => lines;
export const dippedStreets = () => dips;
/** Columns under the viaducts: [x, z, underside, direction of the road, width of the deck]. */
export const highwayPillars = () => pillars;
export const GROUND = 0, DECK = 1, TUNNEL = 2;
const TILE = 500, CELL = 20, EDGE = .6;

/** Pieces between two stations. */
function pieces() {
  const out = [];
  for (const { id, at } of lines) for (let i = 1; i < at.length; i++) {
    const a = at[i - 1], b = at[i], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
    out.push({ id, x: a[0], z: a[1], dx: dx / l, dz: dz / l, l, y: a[2], rise: (b[2] - a[2]) / l, left: Math.max(a[3], b[3]), right: Math.max(a[4], b[4]),
      kind: a[8] === b[8] ? a[8] : a[8] === TUNNEL || b[8] === TUNNEL ? GROUND : Math.max(a[8], b[8]),
      // (a cut ends at a tunnel's mouth like a wall)
      mouthA: at[i - 2]?.[8] === TUNNEL || a[8] === TUNNEL, mouthB: at[i + 1]?.[8] === TUNNEL || b[8] === TUNNEL });
  }
  return out;
}
const key = (cx, cz) => cx * 4096 + cz;
function near(x, z) {
  if (!cells) {
    cells = new Map();
    for (const p of pieces()) {
      const w = Math.max(p.left, p.right) + 1, x1 = p.x + p.dx * p.l, z1 = p.z + p.dz * p.l;
      for (let cx = Math.floor((Math.min(p.x, x1) - w) / CELL); cx <= Math.floor((Math.max(p.x, x1) + w) / CELL); cx++)
        for (let cz = Math.floor((Math.min(p.z, z1) - w) / CELL); cz <= Math.floor((Math.max(p.z, z1) + w) / CELL); cz++) {
          let list = cells.get(key(cx, cz)); if (!list) cells.set(key(cx, cz), list = []);
          list.push(p);
        }
    }
  }
  return cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
}

/** How far above its feet a body can step up, as on a roof (src/sim/world.ts ROOF_STEP_M). */
const STEP_UP = .5;
/**
 * The height a body with its feet at `feet` stands on at (x, z), where the ground is `ground`: the highest of
 * the ground and the highways there that it can reach; when it can reach none, the lowest.
 */
export function highwayLevel(x, z, feet, ground) {
  if (x > -4700 || x < -7400 || z < -1500 || z > 1050) return ground;
  const list = near(x, z);
  if (!list) return ground;
  const reach = feet + STEP_UP;
  let best = -Infinity, low = Infinity, road = -Infinity;
  for (const p of list) {
    const px = x - p.x, pz = z - p.z, s = px * p.dx + pz * p.dz;
    if (s < -.6 || s > p.l + .6) continue;
    const side = pz * p.dx - px * p.dz;
    if (side < -p.left - EDGE || side > p.right + EDGE) continue;
    const y = p.y + p.rise * s;
    if (y > road) road = y;
    if (y <= reach) { if (y > best) best = y; } else if (y < low) low = y;
  }
  if (road === -Infinity) return ground;
  if (best === -Infinity) return Math.min(ground, low);
  // On the hill over a tunnel the feet are at the ground; on the road at its mouth they are at the road.
  return ground > best + STEP_UP && ground <= reach && feet - best > Math.abs(ground - feet) ? ground : best;
}
/**
 * Which things near `point` ({ x, y, z }, y at its feet) can touch it there: on a deck or in a tunnel not the
 * parked cars, traffic, lamps and trees of the street below or above. `null`: all of them, as on any street.
 */
export function onLevel(point, ground) {
  if (point.y == null || !near(point.x, point.z) || !highwaysAt(point.x, point.z, 1).length || Math.abs(ground(point.x, point.z) - point.y) < APART) return null;
  const by = y => y != null && Math.abs(y - point.y) < APART;
  return o => by(o.y) || by(ground(o.x, o.z));
}
const APART = 2.5;
/** Heights of the highway at (x, z), lowest first: [{ y, id, kind }]. */
export function highwaysAt(x, z, margin = 0) {
  const out = new Map();
  for (const p of near(x, z) ?? []) {
    const px = x - p.x, pz = z - p.z, s = px * p.dx + pz * p.dz, side = pz * p.dx - px * p.dz;
    if (s < 0 || s > p.l || side < -p.left - margin || side > p.right + margin) continue;
    if (!out.has(p.id)) out.set(p.id, { y: p.y + p.rise * s, id: p.id, kind: p.kind, side });
  }
  return [...out.values()].sort((a, b) => a.y - b.y);
}

const FILL = .55, FLAT_FILL = .22, CUT = .9, REACH = 32, PARK = .12, PARK_REACH = 40;
export function tilePieces(id) {
  if (!byTile) {
    byTile = new Map();
    const add = p => {
      const w = Math.max(p.left, p.right) + PARK_REACH, x1 = p.x + p.dx * p.l, z1 = p.z + p.dz * p.l;
      for (let tx = Math.floor((Math.min(p.x, x1) - w) / TILE); tx <= Math.floor((Math.max(p.x, x1) + w) / TILE); tx++)
        for (let tz = Math.floor((Math.min(p.z, z1) - w) / TILE); tz <= Math.floor((Math.max(p.z, z1) + w) / TILE); tz++) {
          const t = 't' + tx + '_' + tz; if (!byTile.has(t)) byTile.set(t, []); byTile.get(t).push(p);
        }
    };
    pieces().forEach(add);
    for (const { half, at } of dips) for (let i = 1; i < at.length; i++) {
      const [ax, az, ay] = at[i - 1], [bx, bz, by] = at[i], l = Math.hypot(bx - ax, bz - az);
      add({ x: ax, z: az, dx: (bx - ax) / l, dz: (bz - az) / l, l, y: ay, rise: (by - ay) / l, left: half + 1.5, right: half + 1.5, kind: GROUND, dip: true });
    }
  }
  return byTile.get(id);
}
export const gradesTile = id => Boolean(tilePieces(id));

/** Nodes of a tile's lattice that lie on a street beside the highway. */
function streetsHeld(x0, z0, n, M) {
  const held = new Uint8Array(n * n);
  for (const [half, ...points] of BESIDE) for (let q = 1; q < points.length; q++) {
    const [ax, az] = points[q - 1], [bx, bz] = points[q], w = half + 2.6, dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx) - w - x0) / M)), i1 = Math.min(n - 1, Math.floor((Math.max(ax, bx) + w - x0) / M));
    const k0 = Math.max(0, Math.ceil((Math.min(az, bz) - w - z0) / M)), k1 = Math.min(n - 1, Math.floor((Math.max(az, bz) + w - z0) / M));
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
      const px = x0 + i * M - ax, pz = z0 + k * M - az, t = Math.max(0, Math.min(1, (px * dx + pz * dz) / l2));
      if (Math.hypot(px - dx * t, pz - dz * t) < w) held[k * n + i] = 1;
    }
  }
  return held;
}

/** Nodes where the bank beside a street is flatter (CROSSED), or null when the tile has none. */
function gentleNodes(x0, z0, n, M) {
  let gentle = null;
  for (const [cx, cz, far] of CROSSED) {
    const i0 = Math.max(0, Math.floor((cx - far - x0) / M)), i1 = Math.min(n - 1, Math.ceil((cx + far - x0) / M));
    const k0 = Math.max(0, Math.floor((cz - far - z0) / M)), k1 = Math.min(n - 1, Math.ceil((cz + far - z0) / M));
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) if (Math.hypot(x0 + i * M - cx, z0 + k * M - cz) < far) (gentle ??= new Uint8Array(n * n))[k * n + i] = 1;
  }
  return gentle;
}

/** Cut and fill the lattice `heights` (n x n, every M metres from x0, z0) to meet the highway. Returns the nodes that moved. */
export function gradeHighway(id, heights, x0, z0, n, M) {
  const list = tilePieces(id);
  if (!list) return null;
  const held = streetsHeld(x0, z0, n, M), gentle = gentleNodes(x0, z0, n, M);
  const size = n * n, lo = new Float32Array(size).fill(-1e9), hi = new Float32Array(size).fill(1e9), roof = new Float32Array(size).fill(-1e9);
  // First what lies abreast of a piece, then what lies beyond its ends: there a piece has seldom more to say than its
  // neighbours, and so the slow Math.hypot is needed for few nodes.
  for (const beyond of [false, true]) for (const p of list) {
    const { x: ax, z: az, dx, dz, l, y: ay, rise, left, right, dip } = p, tunnel = p.kind === TUNNEL, deck = p.kind === DECK;
    const reach = tunnel ? PARK_REACH : REACH, ends = beyond ? reach : 0, w = Math.max(left, right) + reach, x1 = ax + dx * l, z1 = az + dz * l;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, x1) - w - x0) / M)), i1 = Math.min(n - 1, Math.floor((Math.max(ax, x1) + w - x0) / M));
    const k0 = Math.max(0, Math.ceil((Math.min(az, z1) - w - z0) / M)), k1 = Math.min(n - 1, Math.floor((Math.max(az, z1) + w - z0) / M));
    for (let k = k0; k <= k1; k++) {
      const pz = z0 + k * M - az;
      let from = i0, to = i1;
      const clip = (at, per, least, most) => { // the nodes of this row where least <= at + per * px <= most, and one more on each side
        if (Math.abs(per) < 1e-3) return;
        const a = (least - at) / per, b = (most - at) / per;
        from = Math.max(from, Math.floor((Math.min(a, b) + ax - x0) / M) - 1); to = Math.min(to, Math.ceil((Math.max(a, b) + ax - x0) / M) + 1);
      };
      clip(pz * dx, -dz, -left - 1 - reach, right + 1 + reach);
      clip(pz * dz, dx, -ends, l + ends);
      for (let i = from; i <= to; i++) {
        const px = x0 + i * M - ax, s = px * dx + pz * dz, past = s < 0 ? -s : s > l ? s - l : 0;
        if (past > 0 !== beyond || past > reach) continue;
        const side = pz * dx - px * dz, beside = side < 0 ? -side - left - 1 : side - right - 1;
        if (beside > reach || beyond && (tunnel && past > 1.5 || (s < 0 ? p.mouthA : p.mouthB))) continue;
        const j = k * n + i, street = held[j], out = beside > 0 ? beside : 0, y = ay + rise * (s < 0 ? 0 : s > l ? l : s);
        const bank = !tunnel && !deck && !dip && !(street && (side < .5 - left || side > right - .5)); // (no bank on a street beside it: the road stands on its wall there)
        const fill = gentle?.[j] ? FLAT_FILL : FILL;
        if (beyond && !tunnel) {
          const least = Math.sqrt(out * out + past * past) * .999999;
          if (!(deck ? y - DECK_M - 1 + CUT * least < hi[j] : y + CUT * Math.max(0, least - 1.6) < hi[j] || bank && y - fill * least > lo[j])) continue;
        }
        const r = beyond ? Math.hypot(out, past) : out;
        if (r > reach || r >= 1.2 && street && !tunnel) continue; // (a street beside the highway keeps its ground)
        if (tunnel) { const top = y + COVER_M - PARK * Math.max(0, r - 1); if (r <= 1 && top > roof[j]) roof[j] = top; if (top > lo[j]) lo[j] = top; }
        else {
          const top = deck ? y - DECK_M - 1 + CUT * r : y + CUT * Math.max(0, r - 1.6);
          if (top < hi[j]) hi[j] = top;
          if (bank && y - fill * r > lo[j]) lo[j] = y - fill * r;
        }
      }
    }
  }
  const moved = new Uint8Array(size);
  for (let j = 0; j < size; j++) {
    const was = heights[j], y = Math.max(roof[j], Math.min(hi[j], Math.max(was, lo[j])));
    if (Math.abs(y - was) > .002) { heights[j] = y; moved[j] = 1; }
  }
  return moved;
}

/** Barriers, tunnel walls and columns, as solid as buildings: [{ id, footprint, baseY, underY, topY }]. */
export function highwayWalls() {
  const out = [], THICK = .4;
  for (const { id, at } of lines) for (const side of [-1, 1]) {
    const flag = side < 0 ? 1 : 2;
    for (let i = 0; i + 1 < at.length; i += 2) {
      const j = Math.min(i + 2, at.length - 1), m = Math.min(i + 1, at.length - 1), tunnel = at[i][8] === TUNNEL && at[j][8] === TUNNEL;
      const run = [i, m, j].filter((v, q, a) => q === 0 || v !== a[q - 1]);
      const solid = run.filter(v => at[v][9] & flag || at[v][8] === TUNNEL && at[v][side < 0 ? 5 : 6] >= at[v][side < 0 ? 3 : 4] - .1);
      if (solid.length < 2 || solid.at(-1) - solid[0] !== solid.length - 1) continue;
      const edge = (v, off) => { const a = at[Math.max(0, v - 1)], b = at[Math.min(at.length - 1, v + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]), w = side * ((side < 0 ? at[v][3] : at[v][4]) + off); return [at[v][0] - (b[1] - a[1]) / l * w, at[v][1] + (b[0] - a[0]) / l * w]; };
      const ys = solid.map(v => at[v][2]);
      out.push({ id: `highway-${id}-${side < 0 ? 'l' : 'r'}${i}`, footprint: [...solid.map(v => edge(v, 0)), ...solid.reverse().map(v => edge(v, THICK))],
        baseY: Math.min(...ys) - .3, underY: Math.min(...ys) - .3, topY: tunnel ? Math.min(...ys) + COVER_M - .7 : Math.max(...ys) + .85 });
    }
  }
  pillars.forEach(([x, z, top, dir], i) => {
    const c = Math.cos(dir), s = Math.sin(dir), at = (u, v) => [x + c * u - s * v, z + s * u + c * v];
    out.push({ id: 'highway-column-' + i, footprint: [at(-.9, -.9), at(.9, -.9), at(.9, .9), at(-.9, .9)], baseY: -2, topY: top });
  });
  return out;
}
export function addHighwayWalls(tiles) {
  const add = new Map();
  for (const b of highwayWalls()) {
    const id = 't' + Math.floor(b.footprint[0][0] / TILE) + '_' + Math.floor(b.footprint[0][1] / TILE);
    if (!add.has(id)) add.set(id, []); add.get(id).push(b);
  }
  return tiles.map(tile => {
    const more = add.get(tile.tileId);
    if (!more && !housesIn(tile, REPLACED).length) return tile; // (the houses of the other tiles stay packed)
    return { ...tile, buildings: [...tile.buildings.filter(b => !REPLACED.has(b.id)), ...more ?? []] };
  });
}
/** The survey's one block round the toll plaza stood across the lanes: view.js draws the plaza's roof instead. */
export const REPLACED = new Set(PLAZA_HOUSES.map(b => b.id));
