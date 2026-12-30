// The ballpark's contract with the city and the sim world. No three.js (world.mjs and the node
// specs import it).
//
// Render suppression (required). The baked tile draws the DataSF outline as a 12 m podium over
// the whole site, field included, and a 55 m LiDAR box over the infield. Add BALLPARK_RECORDS to
// main.js's `replacedIds`; createCity's existing `replacedBuildings` option then hides both in
// the near tiles and masks them out of the far skyline.
//
// Palms (required for the plaza). BALLPARK_TREES are street-tree rows [id, x, z, class, height]
// with class 2 (palm): append them where world.mjs appends the landscape canopy. The city's own
// palm model draws them, and propsFromStreetDetail gives each a trunk the cab can hit.
//
// Collision (optional). Without it the sim keeps the baked podium, whose outline is the
// ballpark's outer wall, so the cab meets a wall where it sees one. replaceBallparkTiles swaps
// the two records for the drawn parts (street hall, arcade, perimeter, towers, videoboard),
// which leaves the field, bowl and outfield open above the walls for cameras.
import { ODOUL_GATE, FOOTPRINT, SOURCE_RECORDS, SITES, PORTWALK, PORTWALK_Y, PORTWALK_LAND, COVE_EDGE } from './plan.mjs';
import { plazaPalms, sealsPlazaPalms } from './site.mjs';
import { housesIn } from '../../src/sim/pack.ts';

export const BALLPARK_RECORDS = SOURCE_RECORDS;
export const BALLPARK_TREES = Object.freeze([...plazaPalms(), ...sealsPlazaPalms()].map(Object.freeze));

/** Heights above the podium's base (its baseY is the surveyed ground, 3.58 m). */
const TOPS = Object.freeze({ hall: 21.6, arcade: 9.1, perimeter: 10.6, tower: 37.6, smallTower: 14.8, board: 31.6 });

function inward(a, b, d) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l;
  return [tz * d, -tx * d]; // left of travel: inside the footprint's winding
}

function square(x, z, heading, size) {
  const fx = Math.sin(heading), fz = -Math.cos(heading), rx = Math.cos(heading), rz = Math.sin(heading), h = size / 2;
  return [[x + fx * h - rx * h, z + fz * h - rz * h], [x + fx * h + rx * h, z + fz * h + rz * h], [x - fx * h + rx * h, z - fz * h + rz * h], [x - fx * h - rx * h, z - fz * h - rz * h]];
}

/**
 * The drawn ballpark's solid parts as BuildingColliders, from the podium's base height. A
 * closed ring of walls round the outline (street hall, cove arcade, north-east and east
 * perimeter) plus the towers and the videoboard. The field, bowl and outfield are open.
 */
export function ballparkColliders(baseY) {
  const o0 = inward(FOOTPRINT[39], FOOTPRINT[40], 3);
  // Street hall: the outline from the north-east notch round King St, the plaza and 3rd St,
  // 14 m deep (the hall's depth at its narrowest; the bowl rises behind it).
  const hallChain = FOOTPRINT.slice(0, 40);
  const hall = [];
  for (let i = 0; i + 1 < hallChain.length; i++) {
    const a = hallChain[i], b = hallChain[i + 1], [dx, dz] = inward(a, b, 12);
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.5) continue;
    hall.push({ id: `ballpark:hall:${i}`, footprint: [a, b, [b[0] + dx, b[1] + dz], [a[0] + dx, a[1] + dz]], baseY, topY: baseY + TOPS.hall });
  }
  const arcade = { id: 'ballpark:arcade', footprint: [FOOTPRINT[39], FOOTPRINT[40], [FOOTPRINT[40][0] + o0[0], FOOTPRINT[40][1] + o0[1]], [FOOTPRINT[39][0] + o0[0], FOOTPRINT[39][1] + o0[1]]], baseY, topY: baseY + TOPS.arcade };
  const perimeter = [];
  const chain = [...FOOTPRINT.slice(40), FOOTPRINT[0]];
  for (let i = 0; i + 1 < chain.length; i++) {
    const a = chain[i], b = chain[i + 1], [dx, dz] = inward(a, b, 4);
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.5) continue;
    perimeter.push({ id: `ballpark:perimeter:${i}`, footprint: [a, b, [b[0] + dx, b[1] + dz], [a[0] + dx, a[1] + dz]], baseY, topY: baseY + TOPS.perimeter });
  }
  // Joints: at each corner of a chain, a quad bridging the two edge strips (the wedge an
  // inside corner leaves between them).
  const joints = [];
  const joint = (chain, depth, tag, top) => {
    for (let i = 1; i + 1 < chain.length; i++) {
      const p = chain[i - 1], v = chain[i], n = chain[i + 1];
      if (Math.hypot(v[0] - p[0], v[1] - p[1]) < 0.05 || Math.hypot(n[0] - v[0], n[1] - v[1]) < 0.05) continue;
      const [ax, az] = inward(p, v, depth), [bx, bz] = inward(v, n, depth);
      joints.push({ id: `ballpark:${tag}-joint:${i}`, footprint: [v, [v[0] + ax, v[1] + az], [v[0] + (ax + bx) * 0.75, v[1] + (az + bz) * 0.75], [v[0] + bx, v[1] + bz]], baseY, topY: baseY + top });
    }
  };
  joint(hallChain, 12, 'hall', TOPS.hall);
  joint(chain, 4, 'perimeter', TOPS.perimeter);
  joint([FOOTPRINT[38], FOOTPRINT[39], FOOTPRINT[40], FOOTPRINT[41]], 3, 'arcade', TOPS.arcade);
  const kingHeading = Math.atan2(FOOTPRINT[13][0] - FOOTPRINT[12][0], -(FOOTPRINT[13][1] - FOOTPRINT[12][1]));
  const towers = [
    { id: 'ballpark:tower:plaza', footprint: square(250.6, 1898.6, kingHeading, 12.4), baseY, topY: baseY + TOPS.tower },
    { id: 'ballpark:tower:king', footprint: square(386.0, 1759.4, kingHeading, 12.4), baseY, topY: baseY + TOPS.tower },
    { id: 'ballpark:tower:marina', footprint: square(500.5, 1912.5, kingHeading, 5.6), baseY, topY: baseY + TOPS.smallTower },
    { id: 'ballpark:tower:odoul', footprint: square(318.5, 2001.5, kingHeading, 5.6), baseY, topY: baseY + TOPS.smallTower },
  ];
  // The videoboard stands on legs over the garden: a deck from 9.5 m up.
  const { x: bx, z: bz } = SITES.scoreboard;
  const board = { id: 'ballpark:videoboard', footprint: [[bx - 4.5, bz - 23.3], [bx + 4.5, bz - 23.3], [bx + 4.5, bz + 23.3], [bx - 4.5, bz + 23.3]], baseY, topY: baseY + TOPS.board, underY: baseY + 9.5 };
  // Portwalk rail at the cove edge: a low wall the cab cannot cross into the water.
  const rail = [];
  for (let i = 0; i + 1 < COVE_EDGE.length; i++) {
    const a = COVE_EDGE[i], b = COVE_EDGE[i + 1];
    const [ix, iz] = inward(a, b, 0.35); // left of a->b is the deck; the water is on the right
    rail.push({ id: `ballpark:portwalk-rail:${i}`, footprint: [[a[0] + ix, a[1] + iz], [b[0] + ix, b[1] + iz], [b[0] + ix * 0.3, b[1] + iz * 0.3], [a[0] + ix * 0.3, a[1] + iz * 0.3]], baseY: PORTWALK_Y - 0.6, topY: PORTWALK_Y + 1.07 });
  }
  return [...hall, arcade, ...perimeter, ...joints, ...towers, board, ...rail];
}

function inRing(ring, x, z) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function edgeDistance(x, z) {
  let best = Infinity, side = 0;
  for (let i = 0; i + 1 < COVE_EDGE.length; i++) {
    const [ax, az] = COVE_EDGE[i], [bx, bz] = COVE_EDGE[i + 1], ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2)), d = Math.hypot(ax + ex * t - x, az + ez * t - z);
    if (d < best) { best = d; side = Math.sign(ex * (z - az) - ez * (x - ax)); }
  }
  return { d: best, water: side > 0 };
}

function landDistance(x, z) {
  let best = Infinity;
  for (let i = 0; i + 1 < PORTWALK_LAND.length; i++) {
    const [ax, az] = PORTWALK_LAND[i], [bx, bz] = PORTWALK_LAND[i + 1], ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
    best = Math.min(best, Math.hypot(ax + ex * t - x, az + ez * t - z));
  }
  return best;
}

/**
 * The surveyed 10 m lattice slopes to the water across the Portwalk; the drawn deck is flat.
 * Lattice nodes under the deck, and the first row out over the water (so bilinear ground stays
 * flat to the rail), move to the deck height. Nodes under the deck lose their water flag. Same
 * object if the tile has none of them.
 */
export function gradePortwalk(tile) {
  const g = tile?.ground;
  // (where it lies comes first: an opened pack makes the list of a tile's heights only when somebody asks for it)
  if (!g || g.x0 > 570 || g.z0 > 2050 || g.x0 + (g.nx - 1) * g.cellSizeM < 280 || g.z0 + (g.nz - 1) * g.cellSizeM < 1890) return tile;
  if (!Array.isArray(g.heights)) return tile;
  const y = PORTWALK_Y - 0.03;
  let heights = null, water = null;
  for (let j = 0; j < g.nz; j++) for (let i = 0; i < g.nx; i++) {
    const x = g.x0 + i * g.cellSizeM, z = g.z0 + j * g.cellSizeM;
    if (x < 280 || x > 570 || z < 1890 || z > 2050) continue;
    const under = inRing(PORTWALK, x, z), e = edgeDistance(x, z);
    const out = !under && (e.water || e.d < 1.5) && e.d < g.cellSizeM + 0.5 && x > 290 && x < 556 && z < 2042;
    // The row behind the deck, under the arcade (a collider), so the deck's land side stays flat too.
    const behind = !under && !out && landDistance(x, z) < g.cellSizeM + 0.5;
    if (!under && !out && !behind) continue;
    const k = j * g.nx + i;
    heights ??= g.heights.slice();
    heights[k] = y;
    if (under && g.water?.[k]) { water ??= g.water.slice(); water[k] = 0; }
  }
  if (!heights) return tile;
  return { ...tile, ground: { ...g, heights, ...(water ? { water } : {}) } };
}

const SOURCE_IDS = new Set(SOURCE_RECORDS);
/** One tile with the ballpark's records replaced (city.js TerrainCache transform). Same object if untouched. */
export function replaceBallparkCollider(tile) {
  tile = gradePortwalk(tile);
  const ids = SOURCE_IDS;
  const sources = housesIn(tile, ids);
  if (!sources.length) return tile;
  const podium = sources.find((b) => b.id === SOURCE_RECORDS[0]);
  // Across the 2000 m tile seam, DataSF models the gate as a seven-metre, windowed house.
  // Replace that isolated record with the two real posts and clearance beneath the signal arch.
  if(!podium && sources.every(entry=>entry.id===SOURCE_RECORDS[2])){
    const a=FOOTPRINT[30],b=FOOTPRINT[31],dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz),baseY=sources[0].baseY;
    const {centerFraction,setback,halfWidth}=ODOUL_GATE;
    const footing=(shift,width)=>square(a[0]+dx*(centerFraction+shift/length)-dz*setback/length,
      a[1]+dz*(centerFraction+shift/length)+dx*setback/length,Math.atan2(dx,-dz),width);
    const posts=[-halfWidth,halfWidth].map((shift,i)=>({id:'ballpark:odoul-post:'+i,footprint:footing(shift,.37),baseY,topY:baseY+6.32}));
    return {...tile,buildings:[...tile.buildings.filter(b=>!ids.has(b.id)),...posts]};
  }
  if (!podium) throw new Error(`Ballpark: tile ${tile.tileId} has ${sources.map((b) => b.id).join(', ')} without the podium ${SOURCE_RECORDS[0]}`);
  return { ...tile, buildings: [...tile.buildings.filter((b) => !ids.has(b.id)), ...ballparkColliders(podium.baseY)] };
}

/**
 * Every tile with the ballpark replaced (world.mjs prepareWorld). Returns { tiles, sources }:
 * `sources` are the original records, for main.js's replacedBuildings (they are no longer in
 * world.tiles). Unchanged tiles keep their identity.
 */
export function replaceBallparkTiles(tiles) {
  const sources = [];
  const out = tiles.map((tile) => {
    const next = replaceBallparkCollider(tile);
    if (next !== tile) sources.push(...housesIn(tile, SOURCE_IDS));
    return next;
  });
  return { tiles: out, sources };
}

/**
 * Viewpoints for tour navigation, on ground the cab or a walker can reach (none is inside a
 * collider). `at`: where to stand or stop; `look`: the point to frame (x, height above the
 * ground at `at`, z); `heading`: compass radians from `at` toward `look`.
 */
export const BALLPARK_TOUR = Object.freeze([
  { id: 'willie-mays-plaza', name: 'Willie Mays Plaza', at: [206, 1950], look: [250, 8, 1911] },
  { id: 'king-st-facade', name: 'King Street brick bays', at: [272, 1851], look: [300, 10, 1850] },
  { id: 'second-and-king', name: '2nd and King clock tower', at: [366, 1742], look: [386, 22, 1759] },
  { id: 'portwalk-arcade', name: 'Portwalk arches on McCovey Cove', at: [398, 1979.5], look: [425, 4, 1962] },
  { id: 'mccovey-cove', name: 'McCovey Cove from China Basin Park', at: [455, 2094], look: [410, 10, 1960] },
  { id: 'lefty-odoul-bridge', name: "Lefty O'Doul Bridge", at: [300, 2058], look: [420, 8, 1955] },
  { id: 'seals-plaza', name: 'Seals Plaza and the Marina Gate', at: [536, 1886], look: [490, 20, 1891] },
].map((s) => Object.freeze({ ...s, heading: Math.atan2(s.look[0] - s.at[0], -(s.look[2] - s.at[1])) })));
