// Bake mask.png (see mask-codec.mjs) from data.json (the park's OpenStreetMap paths and areas),
// ../golden-gate-park/trees.json (via tree-plan.mjs) and the game road graph. Offline:
//   node waterfront/ggp-ground/make-mask.mjs
// Paths that end within 7 m of a drive's kerb line are carried on to it, so every path meets the
// road (the kerb dressing in kerbs.js ramps it up to the walk or down to the road).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { encodePng } from '../../scripts/qa/waterfront/postcards/png.mjs';
import { MASK, MASK_W, MASK_H, INDOORS, encodeDistance, encodeShade } from './mask-codec.mjs';
import { plantPark, groveInfill, infillTrees } from './tree-plan.mjs';
import { deYoung } from '../de-young/house.mjs';
import { parkPaths, parkRoads, treeClear, insidePolygon, kerbDistance, resample } from './site.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => JSON.parse(readFileSync(path.join(HERE, p), 'utf8'));
const data = read('data.json');
const roads = parkRoads(read('../../public/tiles/sf/roads.json'));
const inPark = (x, z) => insidePolygon(x, z, data.outline);
// the drives in the park (also written to walks.json: the trees and the kerb dressing read the same set)
const drives = roads.filter((r) => r.points.some(([x, z]) => inPark(x, z)));
const paths = parkPaths(data, roads);
const primary = plantPark(read('../golden-gate-park/trees.json'), treeClear(drives));
// The Conservatory's terrace stair (golden-gate-park/valley.js: 12.6 m treads between cheek walls,
// traced on the valley crop) is paving, so the lawn does not grow over its lowest treads.
paths.push({ id: 0, kind: 'steps', soft: false, width: 14.2, points: [[-5856.75, 2578.0], [-5855.5, 2588.5]], extended: 0 });
// The de Young's entrance court and the walk to it (waterfront/de-young) are paving up to the glass
// doors, 17 m wide, out to the mapped path along the lawn. (Two strips: a path never reaches INDOORS.)
for (const u of [-19, -11]) paths.push({ id: 0, kind: 'footway', soft: false, width: 9, points: resample([deYoung.toWorld(u, -21), deYoung.toWorld(u, -42)], 2), extended: 0 });
// Below the stair the axis is a lawn panel with the long summer bed down its middle (valley.js
// "median") between two walks (park-polish, 2026-11-30, from the photographs; OpenStreetMap has one
// footway along the west side of the bed). The axis is the mapped bed's centre line, from the stair foot;
// the walks are 2.8 m wide, their centres 5 m either side, from the cross walk
// at the stair foot to the cross walk at the south end of the bed.
export const CONSERVATORY_AXIS = Object.freeze({ foot: [-5853.8, 2588.5], dir: [0.1047, 0.9945], walk: 2.8, offset: 5.0, from: 3.5, to: 51 });
{
  const old = paths.find((p) => p.id === 25176492);
  if (old) old.points = old.points.filter(([, z]) => z > 2637.5);
  const { foot: [fx, fz], dir: [dx, dz], walk, offset, from, to } = CONSERVATORY_AXIS;
  for (const side of [-1, 1]) {
    const at = (s) => [fx + dx * s + dz * offset * side, fz + dz * s - dx * offset * side];
    paths.push({ id: 0, kind: 'footway', soft: false, width: walk, points: resample([at(from), at(to)], 2), extended: 0 });
  }
}
// The park's sidewalks: where one runs along a drive (its centre within 5.2 m of the middle of the
// game's strip) the strip is that sidewalk; elsewhere (set back, or leaving the drive) it is a path.
const STRIP_MID = 2.35 / 2;
for (const w of data.sidewalks) {
  let run = [];
  const flush = () => { if (run.length > 1) paths.push({ id: 0, kind: 'sidewalk', soft: false, width: w.w, points: run, extended: 0 }); run = []; };
  for (const q of resample(w.p, 2)) {
    if (kerbDistance(roads, q[0], q[1]).d - STRIP_MID > 5.2) run.push(q); else flush();
  }
  flush();
}

// --- signed distances to the hard and the soft paths --------------------------------------------
const CELL = 16, REACH = 6;
function segGrid(list) {
  const grid = new Map();
  for (const p of list) for (let i = 1; i < p.points.length; i++) {
    const [ax, az] = p.points[i - 1], [bx, bz] = p.points[i], h = p.width / 2 + REACH;
    for (let cx = Math.floor((Math.min(ax, bx) - h) / CELL); cx <= Math.floor((Math.max(ax, bx) + h) / CELL); cx++)
      for (let cz = Math.floor((Math.min(az, bz) - h) / CELL); cz <= Math.floor((Math.max(az, bz) + h) / CELL); cz++) {
        const k = cx + ',' + cz; if (!grid.has(k)) grid.set(k, []); grid.get(k).push([ax, az, bx, bz, p.width / 2]);
      }
  }
  return grid;
}
function sdf(grid, x, z) {
  let best = REACH;
  for (const [ax, az, bx, bz, h] of grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) ?? []) {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz, t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t) - h;
    if (d < best) best = d;
  }
  return best;
}
const hard = segGrid(paths.filter((p) => !p.soft)), soft = segGrid(paths.filter((p) => p.soft));

// --- the areas that keep the aerial, the woodland, the shade under the trees --------------------
function rasterPolygon(rings, set) {
  // even-odd scanline fill at pixel centres
  const zs = rings.flat().map((p) => p[1]);
  const r0 = Math.max(0, Math.floor(Math.min(...zs) - MASK.z0)), r1 = Math.min(MASK_H - 1, Math.ceil(Math.max(...zs) - MASK.z0));
  for (let r = r0; r <= r1; r++) {
    const z = MASK.z0 + r + 0.5, xs = [];
    for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, zi] = ring[i], [xj, zj] = ring[j];
      if ((zi > z) !== (zj > z)) xs.push(xi + ((z - zi) * (xj - xi)) / (zj - zi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let c = Math.max(0, Math.ceil(xs[k] - MASK.x0 - 0.5)); c <= Math.min(MASK_W - 1, Math.floor(xs[k + 1] - MASK.x0 - 0.5)); c++) set(r * MASK_W + c);
    }
  }
}
const keep = new Uint8Array(MASK_W * MASK_H), shade = new Float32Array(MASK_W * MASK_H);
// The long bed on the Conservatory axis is drawn as lawn: valley.js plants the bed itself (its "median"), so
// the panel between the two axis walks reads as mown grass with the bed down the middle, not as aerial.
const axisBed = (a) => a.what === 'landuse:flowerbed' && a.rings.some((r) => insidePolygon(-5852, 2615, r));
for (const a of data.areas) {
  if (a.kind === 'keep' && axisBed(a)) continue;
  if (a.kind === 'keep') rasterPolygon(a.rings, (i) => { keep[i] = 1; });
  else if (a.kind === 'wood') rasterPolygon(a.rings, (i) => { shade[i] = Math.max(shade[i], 0.5); });
}
// grove infill: companions beside the dense samples, off paths, drives, mapped hard areas and water
const keepAt = (x, z) => { const c = Math.floor(x - MASK.x0), r = Math.floor(z - MASK.z0); return c < 0 || r < 0 || c >= MASK_W || r >= MASK_H || keep[r * MASK_W + c] === 1; };
const clearDrive = treeClear(drives);
const infill = groveInfill(primary, (x, z) => inPark(x, z) && clearDrive(x, z) && !keepAt(x, z) && sdf(hard, x, z) > 2 && sdf(soft, x, z) > 1.6);
writeFileSync(path.join(HERE, 'grove-infill.json'), JSON.stringify(infill));
const trees = primary.concat(infillTrees(infill));
// valley.js plants the Conservatory valley's beds itself, narrower than they are mapped, so the ground round
// the flowers is lawn too: as aerial it showed as pale patches. (After the infill: no tree stands in a bed.)
const valleyBed = (a) => a.what === 'landuse:flowerbed' && a.rings[0].every(([x, z]) => x > -5915 && x < -5790 && z > 2570 && z < 2650);
for (const a of data.areas) if (a.kind === 'keep' && valleyBed(a)) rasterPolygon(a.rings, (i) => { keep[i] = 0; });
const smooth = (e0, e1, v) => { const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
for (const t of trees) {
  const R = t.crown * 1.1 + 1;
  for (let r = Math.max(0, Math.floor(t.z - R - MASK.z0)); r <= Math.min(MASK_H - 1, Math.ceil(t.z + R - MASK.z0)); r++)
    for (let c = Math.max(0, Math.floor(t.x - R - MASK.x0)); c <= Math.min(MASK_W - 1, Math.ceil(t.x + R - MASK.x0)); c++) {
      const d = Math.hypot(MASK.x0 + c + 0.5 - t.x, MASK.z0 + r + 0.5 - t.z);
      // litter and thin grass under the crown, bare worn earth round the trunk
      const v = Math.max(0.62 * smooth(t.crown * 1.1, t.crown * 0.35, d), smooth(1.9, 0.5, d));
      const i = r * MASK_W + c; shade[i] = 1 - (1 - shade[i]) * (1 - v);
    }
}
// Under a building the player can walk into there is no lawn, no blade and no aerial: the ground there is not drawn.
const indoors = new Uint8Array(MASK_W * MASK_H);
rasterPolygon([deYoung.plan.skin.map(([u, v]) => deYoung.toWorld(u, v))], (i) => { indoors[i] = 1; });
// --- write ---------------------------------------------------------------------------------------
const img = { width: MASK_W, height: MASK_H, data: new Uint8Array(MASK_W * MASK_H * 4) };
for (let r = 0; r < MASK_H; r++) for (let c = 0; c < MASK_W; c++) {
  const x = MASK.x0 + c + 0.5, z = MASK.z0 + r + 0.5, i = r * MASK_W + c, o = i * 4;
  img.data[o] = indoors[i] ? 0 : encodeDistance(Math.max(INDOORS + .3, sdf(hard, x, z)));
  img.data[o + 1] = encodeDistance(sdf(soft, x, z));
  img.data[o + 2] = encodeShade(keep[i], shade[i]);
  img.data[o + 3] = 255;
}
writeFileSync(path.join(HERE, 'mask.png'), encodePng(img));
// walks.json: what the kerb dressing reads at run time (the park outline, the OSM sidewalks along the
// drives, the drives themselves for the road shoulders), with no path list.
const driveDoc = drives.map((r) => ({ id: r.id, half: r.half, points: r.points.map(([x, z]) => [Math.round(x * 100) / 100, Math.round(z * 100) / 100]) }));
// Each drive side, every 4 m (only the points where it does are kept): does the park have a sidewalk or a paved path along it (within 3 m of
// the middle of the game's 2.35 m strip)? Then the strip is dressed as a walk, else as a planted verge.
const alongWalk = segGrid(data.sidewalks.map((w) => ({ points: w.p, width: w.w }))), alongPath = segGrid(paths.filter((p) => !p.soft));
const sides = [];
for (const d of driveDoc) for (const side of [-1, 1]) {
  const pts = d.points;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az);
    if (!(L > 0.5)) continue;
    const nx = (-(bz - az) / L) * side, nz = ((bx - ax) / L) * side;
    for (let t = 2; t < L; t += 4) {
      const x = ax + ((bx - ax) * t) / L + nx * (d.half + STRIP_MID), z = az + ((bz - az) * t) / L + nz * (d.half + STRIP_MID);
      if (!inPark(x, z)) continue;
      if (sdf(alongWalk, x, z) < 4 || sdf(alongPath, x, z) < 1.5) sides.push(Math.round(x), Math.round(z));
    }
  }
}
writeFileSync(path.join(HERE, 'walks.json'), JSON.stringify({ source: data.source + '; drives: public/tiles/sf/roads.json', outline: data.outline, walkSides: sides, drives: driveDoc }));
console.log('mask', MASK_W, 'x', MASK_H, 'paths', paths.length, 'extended', paths.filter((p) => p.extended).length, 'trees', primary.length, '+ infill', infill.length);
