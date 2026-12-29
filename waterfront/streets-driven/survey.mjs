// Which blocks can no car drive? A tool for Node (not part of the game: it reads the sim's world), and the
// source of closed.mjs. Run it when the road file or the colliders change:
//
//   node waterfront/streets-driven/survey.mjs            print what it finds
//   node waterfront/streets-driven/survey.mjs --write    and write closed.mjs
//
// A block counts when the car drives through its gate (blocks.mjs, detect.mjs), so a block is closed when no car
// can do that. Two surveys, both with the game's own tests (the car's body against the building colliders, the
// walls of the shore and the world's edge, the barriers at the bridges):
//   shut      no car fits through the gate anywhere across it: a building stands on the street (the road file
//             has streets through blocks that were built over, and planned ones), or it is open water.
//             gateOpen() below; city.spec-node.mjs repeats this survey on every run.
//   cut off   the gate is free, but no car gets there from any place the game starts a drive (the 41 district
//             starts): a flood over the free ground of the whole city in cells of 1 m. A car may leave the
//             street (a lot, a park, a plaza), so the flood is over the ground, not over the road graph.
//             About a minute of work: the spec does not repeat it.
// And one list by hand, IN_TUNNEL: the freeway inside Yerba Buena Island. The gate is on the hill over the tunnel,
// where a car can go but where no road is drawn (bay-bridge/approach-render.js).
// Slopes are not looked at (the car climbs what it meets), nor is traffic.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { boxBlocked } from '../../src/sim/collide.ts';
import { CAR } from '../../src/sim/car.ts';
import { inCorridor } from '../../src/sim/boundary.ts';
import { ROOF_STEP_M, blocksBand, circleTouchesPolygon, groundWater, meshGroundHeight } from '../../src/sim/world.ts';

/** The blocks in the tunnel through Yerba Buena Island: I-80 Eastbound and Westbound. */
export const TUNNEL_BLOCKS = Object.freeze(['c14240000', 'c14245000']);
/** How far before and after the gate the car must fit too, m (a little more than its half length). */
const GATE_RUN_M = 2.5;
/** The gate is tried every this many metres across. */
const LANE_STEP_M = 0.5;
/** The flood's cell, m, and the clearance a cell's middle needs from a building or a wall, m (half the car's width). */
const FLOOD_CELL_M = 1, FLOOD_CLEAR_M = CAR.halfWidth;

/** Does the car fit at (x, z) with this heading? (the game's own test for a place to put a car, car.ts clearCarSpot, plus the water) */
export function carFits(world, x, z, heading) {
  if (groundWater(world, x, z) && !(world.walls && inCorridor(world.walls, x, z))) return false;
  const free = y => !boxBlocked(world, { x, z, heading, hl: CAR.halfLength, hw: CAR.halfWidth }, y + ROOF_STEP_M, [], y + CAR.bodyHeight);
  const y = meshGroundHeight(world, x, z);
  // (a highway on a viaduct or in a tunnel has a height of its own there: World.level)
  return free(y) || Boolean(world.level) && free(world.level(x, z, 1e4, y));
}

/**
 * The places across block i's gate where a car fits through, going along the street: [[x, z], ...] from the
 * middle outward. `first` stops at the first one.
 */
export function gateLanes(world, blocks, i, first = false) {
  const tx = blocks.tx[i], tz = blocks.tz[i], heading = Math.atan2(tx, -tz), out = [];
  for (let o = 0; o <= blocks.gh[i] + 1e-6; o += LANE_STEP_M) {
    for (const side of o ? [1, -1] : [1]) {
      const x = blocks.gx[i] - tz * o * side, z = blocks.gz[i] + tx * o * side;
      if (!carFits(world, x, z, heading) || !carFits(world, x - tx * GATE_RUN_M, z - tz * GATE_RUN_M, heading) || !carFits(world, x + tx * GATE_RUN_M, z + tz * GATE_RUN_M, heading)) continue;
      out.push([x, z]);
      if (first) return out;
    }
  }
  return out;
}
/** Can a car drive through block i's gate at all? */
export const gateOpen = (world, blocks, i) => gateLanes(world, blocks, i, true).length > 0;

/** The ids of the blocks whose gate no car fits through, sorted. */
export function shutBlocks(world, blocks) {
  const out = [];
  for (let i = 0; i < blocks.count; i++) if (!gateOpen(world, blocks, i)) out.push(blocks.idOf(i));
  return out.sort();
}

/**
 * The free ground a car can get to from `seeds` ([[x, z], ...]): { reached(x, z), cells } over cells of
 * FLOOD_CELL_M. A cell is free when its middle is FLOOD_CLEAR_M clear of every building that blocks a car
 * standing there and of every wall.
 */
export function floodGround(world, blocks, seeds) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const e of blocks.edges) for (const p of e.points) { if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0]; if (p[1] < minZ) minZ = p[1]; if (p[1] > maxZ) maxZ = p[1]; }
  const c = FLOOD_CELL_M, r = FLOOD_CLEAR_M, x0 = minX - 60, z0 = minZ - 60, nx = Math.ceil((maxX - minX + 120) / c), nz = Math.ceil((maxZ - minZ + 120) / c);
  /** Per cell: 0 free, 1 blocked, 2 reached. */
  const grid = new Uint8Array(nx * nz);
  const seen = new Set();
  for (const list of world.cells.values()) for (const b of list) {
    if (seen.has(b) || !(b.topY > b.baseY)) continue;
    seen.add(b);
    let bx0 = Infinity, bz0 = Infinity, bx1 = -Infinity, bz1 = -Infinity;
    for (const [x, z] of b.footprint) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (z < bz0) bz0 = z; if (z > bz1) bz1 = z; }
    // (a tall building with no underside blocks wherever the car stands; a low one or a deck only where the ground puts the car in its band)
    const always = b.underY === undefined && b.topY - b.baseY >= 12;
    const ix0 = Math.max(0, Math.floor((bx0 - r - x0) / c)), ix1 = Math.min(nx - 1, Math.floor((bx1 + r - x0) / c));
    const iz0 = Math.max(0, Math.floor((bz0 - r - z0) / c)), iz1 = Math.min(nz - 1, Math.floor((bz1 + r - z0) / c));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const k = iz * nx + ix;
      if (grid[k]) continue;
      const x = x0 + (ix + 0.5) * c, z = z0 + (iz + 0.5) * c;
      if (!circleTouchesPolygon(x, z, r * r, b.footprint)) continue;
      if (!always) { const y = meshGroundHeight(world, x, z); if (!blocksBand(b, y + ROOF_STEP_M, y + CAR.bodyHeight)) continue; }
      grid[k] = 1;
    }
  }
  for (const w of world.walls?.segments ?? []) {
    const ax = w.ax - w.ux * w.reachA, az = w.az - w.uz * w.reachA, bx = w.bx + w.ux * w.reachB, bz = w.bz + w.uz * w.reachB, dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const ix0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - x0) / c)), ix1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx) + r - x0) / c));
    const iz0 = Math.max(0, Math.floor((Math.min(az, bz) - r - z0) / c)), iz1 = Math.min(nz - 1, Math.floor((Math.max(az, bz) + r - z0) / c));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const x = x0 + (ix + 0.5) * c, z = z0 + (iz + 0.5) * c, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      if (Math.hypot(ax + t * dx - x, az + t * dz - z) <= r) grid[iz * nx + ix] = 1;
    }
  }
  // The flood: a queue of cells, four neighbours each.
  let queue = new Int32Array(1 << 22), head = 0, tail = 0, size = 0, cells = 0;
  const push = (k) => {
    if (size === queue.length) { const bigger = new Int32Array(queue.length * 2); for (let q = 0; q < size; q++) bigger[q] = queue[(head + q) % queue.length]; queue = bigger; head = 0; tail = size; }
    queue[tail] = k; tail = (tail + 1) % queue.length; size++;
  };
  const take = (k) => { if (grid[k] === 0) { grid[k] = 2; cells++; push(k); } };
  for (const [sx, sz] of seeds) {
    // (the nearest free cell within 6 m of the seed)
    const ix = Math.floor((sx - x0) / c), iz = Math.floor((sz - z0) / c);
    let best = -1, bestD = Infinity;
    for (let dz = -6; dz <= 6; dz++) for (let dx = -6; dx <= 6; dx++) {
      const jx = ix + dx, jz = iz + dz;
      if (jx < 0 || jz < 0 || jx >= nx || jz >= nz || grid[jz * nx + jx] === 1) continue;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = jz * nx + jx; }
    }
    if (best >= 0) take(best);
  }
  while (size) {
    const k = queue[head]; head = (head + 1) % queue.length; size--;
    const ix = k % nx, iz = (k - ix) / nx;
    if (ix > 0) take(k - 1);
    if (ix < nx - 1) take(k + 1);
    if (iz > 0) take(k - nx);
    if (iz < nz - 1) take(k + nx);
  }
  return {
    cells,
    reached(x, z) { const ix = Math.floor((x - x0) / c), iz = Math.floor((z - z0) / c); return ix >= 0 && iz >= 0 && ix < nx && iz < nz && grid[iz * nx + ix] === 2; },
  };
}

/** Where the game starts a drive in each district (waterfront/businesses/district-starts.json): [[x, z], ...]. */
export function startPlaces(roads, starts) {
  const byId = new Map(roads.edges.map((e) => [e.id, e]));
  const out = [];
  for (const s of starts) {
    const e = byId.get(s.edge);
    if (!e) continue;
    let length = 0;
    for (let k = 1; k < e.points.length; k++) length += Math.hypot(e.points[k][0] - e.points[k - 1][0], e.points[k][1] - e.points[k - 1][1]);
    let want = Number.isFinite(s.station) ? Math.min(length, Math.max(0, s.station)) : length * 0.45, at = e.points[0];
    for (let k = 1; k < e.points.length; k++) {
      const d = Math.hypot(e.points[k][0] - e.points[k - 1][0], e.points[k][1] - e.points[k - 1][1]);
      if (want <= d && d > 0) { at = [e.points[k - 1][0] + ((e.points[k][0] - e.points[k - 1][0]) * want) / d, e.points[k - 1][1] + ((e.points[k][1] - e.points[k - 1][1]) * want) / d]; break; }
      want -= d; at = e.points[k];
    }
    out.push(at);
  }
  return out;
}

/** Both surveys: { shut: [ids], cutOff: [ids], cells } (sorted ids; cutOff has no id of shut). */
export function survey(world, roads, blocks, starts) {
  const ground = floodGround(world, blocks, startPlaces(roads, starts));
  const shut = [], cutOff = [];
  for (let i = 0; i < blocks.count; i++) {
    const lanes = gateLanes(world, blocks, i);
    if (TUNNEL_BLOCKS.includes(blocks.idOf(i))) continue;
    if (!lanes.length) shut.push(blocks.idOf(i));
    else if (!lanes.some(([x, z]) => ground.reached(x, z))) cutOff.push(blocks.idOf(i));
  }
  return { shut: shut.sort(), cutOff: cutOff.sort(), cells: ground.cells };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { prepareWorld } = await import('../world.mjs');
  const { createBlocks } = await import('./blocks.mjs');
  const tile = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
  const t0 = performance.now();
  const { roads, world } = prepareWorld(tile('world.colliders.bin'), JSON.parse(tile('roads.json')), JSON.parse(tile('boundary.json')));
  const blocks = createBlocks(roads, JSON.parse(tile('districts.json'))).finish();
  const starts = JSON.parse(readFileSync(new URL('../businesses/district-starts.json', import.meta.url)));
  const found = survey(world, roads, blocks, starts);
  const km = (ids) => (ids.reduce((s, id) => s + blocks.len[blocks.indexOf(id)], 0) / 1000).toFixed(1);
  const row = (id) => { const i = blocks.indexOf(id); return '  ' + id.padEnd(10) + ' ' + String(Math.round(blocks.len[i])).padStart(5) + ' m  ' + (blocks.districtAt(i)?.id ?? '-').padEnd(32) + blocks.edges[i].name; };
  console.log('blocks ' + blocks.count + ', free ground reached ' + (found.cells * FLOOD_CELL_M * FLOOD_CELL_M / 1e6).toFixed(1) + ' km2, ' + Math.round((performance.now() - t0) / 1000) + ' s');
  console.log('shut: ' + found.shut.length + ' blocks, ' + km(found.shut) + ' km');
  for (const id of found.shut) console.log(row(id));
  console.log('cut off: ' + found.cutOff.length + ' blocks, ' + km(found.cutOff) + ' km');
  for (const id of found.cutOff) console.log(row(id));
  if (process.argv.includes('--write')) {
    const list = (ids) => ids.map((id) => { const i = blocks.indexOf(id); return "  '" + id + "', // " + blocks.edges[i].name + ', ' + Math.round(blocks.len[i]) + ' m'; }).join('\n');
    const text = `// The blocks no car can drive (waterfront/streets-driven): they do not count, so every street, every district
// and the city can reach 100%. Written by survey.mjs (read its header for the two surveys) from the road file and
// the colliders of this commit: do not edit by hand, run \`node waterfront/streets-driven/survey.mjs --write\`.
// city.spec-node.mjs repeats the first survey on every run and fails when a block that counts is shut.
//
// ${found.shut.length} blocks are shut (${km(found.shut)} km) and ${found.cutOff.length} are cut off (${km(found.cutOff)} km), ${TUNNEL_BLOCKS.length} are in a tunnel, of ${blocks.count} blocks.

/** No car fits through the gate: a building stands on the street, or it is open water. */
export const SHUT = Object.freeze([
${list(found.shut)}
]);

/** The gate is free, but no car gets there from any place the game starts a drive. */
export const CUT_OFF = Object.freeze([
${list(found.cutOff)}
]);

/** In a tunnel that no car can enter: the street is not on the ground over it. */
export const IN_TUNNEL = Object.freeze([
${list(TUNNEL_BLOCKS)}
]);

/** Every block that does not count. */
export const CLOSED = Object.freeze([...SHUT, ...CUT_OFF, ...IN_TUNNEL]);
`;
    writeFileSync(new URL('./closed.mjs', import.meta.url), text);
    console.log('closed.mjs written');
  }
}
