// Golden Gate Park ground: the path surface (no step over 3 cm for a walker across the verge behind a
// walk or the road shoulder, which is the kerb ramp where no strip stands), paths that meet the drives,
// the baked mask against its data, the trees off the drives and the paths, and the lawn the car rides.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodePng } from '../../scripts/qa/waterfront/postcards/png.mjs';
import { sha256 } from './mask-webp.mjs';
import { MASK, MASK_W, MASK_H, decodeDistance, KEEP_BELOW, PHONE_MASK_PX } from './mask-codec.mjs';
import { parkRoads, parkPaths, kerbDistance, nearestOnLine, insidePolygon, EDGE, treeClear } from './site.mjs';
import { plantPark, infillTrees } from './tree-plan.mjs';
import { crossSection, shoulderLift, vergeRows, shoulderRows, kerbRamp, otherRoadBelow, ROAD_LIFT, LAWN_LIFT, MAX_STEP, KERB, VERGE, SHOULDER } from './walk-profile.mjs';
import { CURB_HEIGHT, CURB_BASE_LIFT } from '../curbs.mjs';
import { GRASS_RIPPLE } from '../landscape/driving-surface.mjs';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const data = read('./data.json'), walks = read('./walks.json'), infill = read('./grove-infill.json');
const roads = parkRoads(read('../../public/tiles/sf/roads.json'));
const drives = walks.drives.map((d) => { const xs = d.points.map((p) => p[0]), zs = d.points.map((p) => p[1]); return { ...d, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] }; });
const mask = decodePng(readFileSync(new URL('./mask.png', import.meta.url)));
const px = (x, z) => { const c = Math.floor(x - MASK.x0), r = Math.floor(z - MASK.z0); return mask.data.subarray((r * MASK_W + c) * 4, (r * MASK_W + c) * 4 + 4); };
const steps = (profile) => { let worst = 0; for (let i = 1; i < profile.length; i++) worst = Math.max(worst, Math.abs(profile[i] - profile[i - 1])); return worst; };

test('the verge behind a walk: from the walk top down to the lawn with no step over 3 cm and a walkable slope', () => {
  for (const slope of [0, 0.08, -0.08]) {
    const { top, verge } = crossSection(50, 2.35, slope);
    assert.ok(Math.abs(verge[0][1] - top) < 0.01, 'the verge meets the walk top');
    const last = verge.at(-1), lawn = 50 + slope * last[0] + LAWN_LIFT;
    assert.ok(Math.abs(last[1] - lawn) < 0.01, `the verge meets the lawn (${last[1]} vs ${lawn})`);
    // sampled every centimetre: no jump; every 5 cm: a grass bank a walker takes (under 0.3, 17 degrees, over the ground's own slope)
    const fine = crossSection(50, 2.35, slope, 0.01).verge.map((v) => v[1]);
    assert.ok(steps(fine) <= MAX_STEP / 5, 'jump ' + steps(fine));
    const grade = steps(verge.map((v) => v[1])) / 0.05 - Math.abs(slope);
    assert.ok(grade <= 0.3, 'grade ' + grade);
  }
  // the old drop behind the strip, for the record: 0.31 m
  assert.ok(CURB_BASE_LIFT + CURB_HEIGHT - LAWN_LIFT > 0.3);
});

test('the road shoulder (the kerb ramp where no strip stands): road edge to lawn with no step over 3 cm', () => {
  const h = [];
  for (let o = -0.4; o <= SHOULDER.run + 0.2; o += 0.02) h.push(o > SHOULDER.run ? LAWN_LIFT : shoulderLift(o));
  assert.ok(steps(h) <= MAX_STEP / 3, 'shoulder steps ' + steps(h));
  assert.ok(ROAD_LIFT - shoulderLift(0) <= 0.01 && ROAD_LIFT - shoulderLift(0) >= 0, 'the shoulder meets the asphalt edge from just under it');
  assert.ok(shoulderLift(-0.4) < ROAD_LIFT, 'under the asphalt it stays below the road');
  assert.ok(Math.abs(shoulderLift(SHOULDER.run) - LAWN_LIFT) < 0.01, 'and it ends at the lawn');
  // the rows the drawn mesh uses, over a slope
  const rows = shoulderRows({ x: 0, z: 0, nx: 1, nz: 0 }, (x) => 10 + 0.05 * x, () => false);
  assert.equal(rows.length, SHOULDER.offsets.length);
  for (const [x, y] of rows) assert.ok(y - (10 + 0.05 * x) <= ROAD_LIFT && y - (10 + 0.05 * x) >= LAWN_LIFT - 0.01);
  const vr = vergeRows({ x: 0, z: 0, nx: 0, nz: 1 }, 2.35, 10.39, () => 10);
  assert.equal(vr.length, VERGE.offsets.length);
});

test('a road shoulder goes under every other drive that covers it: the quick search finds what a search of all drives finds', () => {
  const all = (self, x, z) => walks.drives.some((d, i) => i !== self && nearestOnLine(x, z, d.points).d < d.half + 0.25);
  let covered = 0, looked = 0;
  walks.drives.forEach((d, self) => {
    for (let i = 1; i < d.points.length; i++) {
      const [ax, az] = d.points[i - 1], [bx, bz] = d.points[i], l = Math.hypot(bx - ax, bz - az);
      if (!(l > 0)) continue;
      for (const side of [1, -1]) for (const s of [0, 0.5, 1]) {
        const o = side * (d.half + 0.75), x = ax + (bx - ax) * s - ((bz - az) / l) * o, z = az + (bz - az) * s + ((bx - ax) / l) * o, under = all(self, x, z);
        assert.equal(otherRoadBelow(walks.drives, self, x, z), under, `drive ${d.id} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
        looked++; if (under) covered++;
      }
    }
  });
  assert.ok(looked > 4000 && covered > 300, `looked at ${looked}, covered ${covered}`);
});

test('the kerb ramp where a walk stops at a crosswalk or a junction: walk top to road, no step over 3 cm, under 1 in 8', () => {
  const { top, road, ramp } = kerbRamp(20);
  assert.ok(Math.abs(ramp[0][1] - top) < 1e-9 && Math.abs(ramp.at(-1)[1] - road) < 1e-9);
  assert.ok(Math.abs(road - (20 + ROAD_LIFT)) <= 0.01, 'the ramp foot meets the asphalt');
  assert.ok(steps(ramp.map((r) => r[1])) <= MAX_STEP, 'step ' + steps(ramp.map((r) => r[1])));
  assert.ok((top - road) / KERB.ramp <= 0.125, 'grade ' + (top - road) / KERB.ramp);
});

test('the kerb dressing stays out of the lane: a face 4 mm proud of the kerb line, grime paint on the road only', () => {
  assert.ok(KERB.faceOut <= 0.01);
  assert.ok(KERB.gutterLift <= 0.015, 'the gutter grime is paint, not a step');
  assert.ok(KERB.below > 0.02, 'the kerb face reaches under the asphalt: no gap under it');
});

test('paths meet the drives: every carried path end stops just under the asphalt', () => {
  const paths = parkPaths(data, roads);
  const carried = paths.filter((p) => p.extended);
  assert.ok(carried.length > 100, 'carried ends: ' + carried.length);
  let checked = 0;
  for (const p of carried) for (const q of [p.points[0], p.points.at(-1)]) {
    const k = kerbDistance(roads, q[0], q[1]);
    if (k.d < -1 || k.d > EDGE.carry) continue; // the other end, out in the park
    // (under the asphalt it is hidden by the road: at a junction the nearest kerb line may be another drive's)
    if (k.d <= 0.05) { checked++; assert.ok(k.d >= -1.2, `end ${q} is ${k.d} m from the kerb line`); }
  }
  assert.ok(checked >= carried.length, 'checked ' + checked);
  // and no path is left ending in the lawn just short of a drive
  const ends = new Map(), key = (p) => Math.round(p[0]) + ',' + Math.round(p[1]);
  for (const p of data.paths) for (const q of p.p) ends.set(key(q), (ends.get(key(q)) ?? 0) + 1);
  for (const p of paths) for (const q of [p.points[0], p.points.at(-1)]) {
    if ((ends.get(key(q)) ?? 0) > 1) continue;
    const d = kerbDistance(roads, q[0], q[1]).d;
    assert.ok(!(d > 0.05 && d < EDGE.carry), `a path ends ${d.toFixed(2)} m short of a drive at ${q}`);
  }
});

test('the mask is the data: paths, their widths, the areas that keep the aerial', () => {
  assert.equal(mask.width, MASK_W); assert.equal(mask.height, MASK_H);
  let n = 0, err = 0;
  for (const p of data.paths) {
    if (!p.p.every(([x, z]) => x > MASK.x0 + 2 && x < MASK.x1 - 2 && z > MASK.z0 + 2 && z < MASK.z1 - 2)) continue;
    const [x, z] = p.p[Math.floor(p.p.length / 2)], v = px(x, z);
    const d = decodeDistance(p.soft ? v[1] : v[0]);
    // on the centre line: half the width inside (other paths may cross; a pixel is a metre)
    assert.ok(d <= -p.w / 2 + 0.75, `path ${p.id} centre reads ${d}`);
    err += Math.abs(d + p.w / 2); n++;
  }
  assert.ok(n > 1000 && err / n < 0.35, 'mean error ' + (err / n));
  const water = data.areas.filter((a) => a.what === 'natural:water');
  assert.ok(water.length > 5);
  let wet = 0, all = 0;
  for (const a of water) {
    const r = a.rings[0], cx = r.reduce((s, p) => s + p[0], 0) / r.length, cz = r.reduce((s, p) => s + p[1], 0) / r.length;
    if (!insidePolygon(cx, cz, r) || a.rings.slice(1).some((h) => insidePolygon(cx, cz, h)) || cx < MASK.x0 || cx > MASK.x1 || cz < MASK.z0 || cz > MASK.z1) continue;
    if (Math.min(...r.map((p) => Math.hypot(p[0] - cx, p[1] - cz))) < 3) continue; // a sliver: its middle is its shore
    all++; if (px(cx, cz)[2] < KEEP_BELOW) wet++;
  }
  assert.ok(all > 3 && wet === all, `lakes keep the aerial: ${wet} of ${all}`);
});

test('the trees: the same plan for the bake and the game, trunks off the drives and the paths', () => {
  const samples = read('../golden-gate-park/trees.json');
  const a = plantPark(samples, treeClear(drives), infill), b = plantPark(samples, treeClear(drives), infill);
  assert.deepEqual(a, b);
  assert.ok(a.length > 8000 && a.length < 12000, 'trees ' + a.length);
  for (const t of a) assert.ok(kerbDistance(drives, t.x, t.z).d > EDGE.trunk - 0.05, `trunk ${t.id} at ${t.x},${t.z} by a drive`);
  for (const t of infillTrees(infill)) {
    const v = px(t.x, t.z);
    // (a pixel is a metre: the bake tested 2 m and 1.6 m at the trunk itself)
    assert.ok(decodeDistance(v[0]) > 0.8 && decodeDistance(v[1]) > 0.6, `infill trunk on a path at ${t.x},${t.z}`);
  }
  const species = new Set(a.map((t) => t.species));
  assert.deepEqual([...species].sort(), ['cypress', 'eucalyptus', 'pine', 'round', 'spreading']);
});

test('the lawn the car rides: the park ground stays within 5 cm of the tyre on grass', () => {
  assert.ok(Math.abs(LAWN_LIFT - GRASS_RIPPLE.height) <= 0.05);
  assert.ok(Math.abs(shoulderLift(SHOULDER.run) - GRASS_RIPPLE.height) <= 0.05);
});

/** The share of the paved paths that is still a path when a browser opens the map at this width (each pixel the mean of what it covers, read between four). */
function pathsLeftAt(width) {
  const height = Math.round(MASK_H * width / MASK_W), sum = new Float64Array(width * height), count = new Float64Array(width * height), at = (n, to, from) => Math.min(to - 1, Math.floor((n + 0.5) * to / from));
  for (let r = 0; r < MASK_H; r++) for (let c = 0; c < MASK_W; c++) { const k = at(r, height, MASK_H) * width + at(c, width, MASK_W); sum[k] += mask.data[(r * MASK_W + c) * 4]; count[k]++; }
  const small = (c, r) => { const k = Math.max(0, Math.min(height - 1, r)) * width + Math.max(0, Math.min(width - 1, c)); return sum[k] / count[k]; };
  let paths = 0, left = 0;
  for (let r = 0; r < MASK_H; r += 2) for (let c = 0; c < MASK_W; c += 2) {
    if (mask.data[(r * MASK_W + c) * 4] >= 128) continue;
    const x = (c + 0.5) * width / MASK_W - 0.5, y = (r + 0.5) * height / MASK_H - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), u = x - x0, v = y - y0;
    paths++;
    if ((small(x0, y0) * (1 - u) + small(x0 + 1, y0) * u) * (1 - v) + (small(x0, y0 + 1) * (1 - u) + small(x0 + 1, y0 + 1) * u) * v < 128) left++;
  }
  return left / paths;
}
test('on a phone the map is opened smaller, and its paths are still there', () => {
  assert.ok(PHONE_MASK_PX <= 4096, 'every phone with WebGL 2 takes it');
  const left = pathsLeftAt(PHONE_MASK_PX);
  assert.ok(left > 0.85, `${Math.round(left * 100)} percent`);
  assert.equal(pathsLeftAt(256), 0, 'at the size of a phone’s other maps none is left (2026-12-30)');
  assert.match(readFileSync(new URL('./ground-material.js', import.meta.url), 'utf8'), /mask\.userData\.mostPx = PHONE_MASK_PX;/);
});

test('the game loads the map of the paths as a lossless WebP of the same pixels', () => {
  // (mask-webp.mjs compares every pixel when it writes the copy: run it again after make-mask.mjs)
  assert.deepEqual(read('./mask-webp.json'), { png: sha256('./mask.png'), webp: sha256('./mask.webp') });
  for (const file of ['./ground-material.js', '../landscape/park-blades.js']) assert.match(readFileSync(new URL(file, import.meta.url), 'utf8'), /mask\.webp', import\.meta\.url/);
});
