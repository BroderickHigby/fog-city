import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { correctEmbarcaderoRoads } from './junctions.mjs';
import { createTrackLine, across, EDGE, START } from './track-line.mjs';
import { addTrackBed, overheadGeometry, polePlaces, trackGeometry, trackProfile } from './track-bed.js';
import { MEDIAN_PALMS } from './median-palms.mjs';
import { LAYOUT } from '../streetcar/layout.mjs';
import { TRACK_RGB } from '../streetcar/track-view.js';

const roads = correctEmbarcaderoRoads(JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url))));
const line = createTrackLine(roads);
/** Any place on the median but a crossing at 1,000 to 1,030 m. */
const raised = (x, z) => { const l = line.local(x, z); return !!l && (l.station.s < 1000 || l.station.s > 1030); };
const rows = trackProfile(line, () => 3, raised);
const streetcars = () => ({ contact: () => 0, nearby: () => [], view: () => {} });

test('the tracks go on from the streetcars\' own block', () => {
  const first = line.stations[0];
  assert.equal(first.s, START);
  assert.ok(START > LAYOUT.north && START - LAYOUT.north < 5);
  // Its tracks lie 11.4 and 14.8 m from the middle of a 14.7 m carriageway.
  assert.ok(Math.abs(first.tracks[0] - (-LAYOUT.nb - 7.35)) < 0.01 && Math.abs(first.tracks[1] - (-LAYOUT.sb - 7.35)) < 0.01);
});

test('both tracks and the stones stay between the two curbs', () => {
  for (const r of rows.filter((r) => r.up)) {
    assert.ok(r.tracks[0] - 0.75 > EDGE, `s ${r.s}`);
    assert.ok(r.tracks[1] + 0.75 < r.bed && r.bed <= r.width - EDGE + 1e-9, `s ${r.s}`);
  }
  assert.ok(across(6).bed < 6);
});

test('the palms and the poles stand beside the stones', () => {
  for (const [x, z] of MEDIAN_PALMS) {
    const l = line.local(x, z);
    assert.ok(l.d > l.station.bed + 0.25 && l.d < l.station.width - 0.9, `${x}, ${z}`);
  }
  const poles = polePlaces(rows, MEDIAN_PALMS, line);
  assert.ok(poles.length > 25);
  for (const i of poles) for (const [x, z] of MEDIAN_PALMS) {
    const [px, pz] = line.place(rows[i], rows[i].row);
    assert.ok(Math.hypot(px - x, pz - z) > 4);
  }
});

test('at a crossing only the rails go on', () => {
  const open = rows.findIndex((r) => r.s > 1012), closed = rows.findIndex((r) => r.s > 900);
  const crossing = trackGeometry(line, rows, open, open + 1), block = trackGeometry(line, rows, closed, closed + 1);
  assert.equal(crossing.p.length / 9, 16);
  assert.ok(block.p.length / 9 > 16);
  assert.ok(Math.max(...crossing.p.filter((_, i) => i % 3 === 1)) < 3.3);
});

test('tires stand on the bed, cars meet the poles, and Low has neither', () => {
  const scene = { add() {} }, cars = streetcars();
  const bed = addTrackBed(scene, { streetcars: cars, roads, ground: () => 3, raised, palms: MEDIAN_PALMS, params: new URLSearchParams() });
  const r = rows.find((q) => q.s > 900), [x, z] = line.place(r, r.tracks[1]), [ox, oz] = line.place(r, -3);
  assert.ok(cars.contact(x, z) > 0.1);
  assert.equal(cars.contact(ox, oz), 0);
  assert.ok(cars.nearby({ x: bed.poles[3].x, z: bed.poles[3].z }).some((c) => c.r === 0.16));
  assert.ok(bed.info().triangles < 60000, `${bed.info().triangles} triangles`);
  assert.equal(addTrackBed(scene, { streetcars: streetcars(), roads, ground: () => 3, raised, low: true, params: new URLSearchParams() }), null);
});

test('another map has no tracks', () => assert.equal(createTrackLine({ edges: [] }), null));

test('rail heads are steel, not paint, and the wires are as thin as wires', () => {
  const light = (c) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  assert.ok(light(TRACK_RGB.rail) < light(TRACK_RGB.slab) * 1.15 && light(TRACK_RGB.rail) > light(TRACK_RGB.groove) * 5);
  const wires = overheadGeometry(line, rows, [], 0, 40).p;
  assert.ok(wires.length > 0);
  // The two ends of a wire's first triangle: across a wire no point is farther than its width from the next.
  const [a, b] = [wires.slice(0, 3), wires.slice(3, 6)];
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.025);
});
