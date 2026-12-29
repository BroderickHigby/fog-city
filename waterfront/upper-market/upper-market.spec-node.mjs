// Upper Market Street's F-line rails and wires and the Castro flag (issue 733, part 2).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Builder } from '../marina-landmarks/geometry.js';
import { loadRaceCity } from '../race/field-table.mjs';
import { createRoadDepth } from '../street-fixes/road-depth.mjs';
import { createPoleCheck } from '../street-fixes/poles-off-road.mjs';
import { circleBlocked } from '../../src/sim/world.ts';
import { RAIL_LIFT, buildOverhead, buildTracks, flagGeometry } from './index.js';
import { TRACK, WIRE, upperMarketSite } from './site.mjs';

const { roads, world, ground } = await loadRaceCity();
const blocked = (x, z, r) => circleBlocked(world, x, z, r);
const site = upperMarketSite(roads, blocked), depth = createRoadDepth(roads, { reach: 12 });

test('two tracks run in Market Street\'s inner lanes all the way from Octavia Boulevard to Castro Street', () => {
  assert.ok(site.middle.at(-1).s > 1400, 'metres ' + site.middle.at(-1).s);
  assert.equal(site.tracks.length, 2);
  const out = site.tracks.flat().filter((p) => depth(p.x, p.z) < TRACK.gauge / 2 + 0.5).map((p) => [Math.round(p.x), Math.round(p.z)]);
  assert.deepEqual(out, [], 'rails off the asphalt');
  // the two tracks never touch: a streetcar's width apart at least
  for (let i = 0; i < site.middle.length; i++) assert.ok(Math.hypot(site.tracks[0][i].x - site.tracks[1][i].x, site.tracks[0][i].z - site.tracks[1][i].z) >= 2 * TRACK.offset - 0.01, 'at ' + i);
  // the rails bend gently through the junctions, as a streetcar must: under 4 degrees each 2 m (a radius over 28 m)
  for (const t of site.tracks) for (let i = 2; i < t.length; i++) {
    let d = Math.abs(Math.atan2(t[i].x - t[i - 1].x, t[i].z - t[i - 1].z) - Math.atan2(t[i - 1].x - t[i - 2].x, t[i - 1].z - t[i - 2].z));
    if (d > Math.PI) d = 2 * Math.PI - d;
    assert.ok(d < (4 * Math.PI) / 180, `a kink at ${t[i].x.toFixed(0)}, ${t[i].z.toFixed(0)}`);
  }
  const [ox, oz] = [-2616, 2621], end = site.tracks[0].at(-1);
  assert.ok(Math.hypot(site.middle[0].x - ox, site.middle[0].z - oz) < 15, 'starts at Octavia');
  assert.ok(Math.hypot(end.x - site.castro.x, end.z - site.castro.z) < 15, 'ends at Castro');
});

test('the rails lie flush on the drawn road, within 1 cm of it and under the lane lines', () => {
  const b = new Builder();
  buildTracks(b, site, ground);
  let worst = 0;
  for (let i = 0; i < b.p.length; i += 3) worst = Math.max(worst, Math.abs(b.p[i + 1] - RAIL_LIFT - ground(b.p[i], b.p[i + 2])));
  assert.ok(RAIL_LIFT < 0.276 && worst < 0.01, 'worst ' + worst.toFixed(3));
  // every face looks up (a face turned down is culled and the rails vanish)
  for (let i = 0; i < b.p.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = b.p.slice(i, i + 9);
    assert.ok((bz - az) * (cx - ax) - (bx - ax) * (cz - az) > 0, 'face ' + i / 9 + ' turned down');
  }
});

test('the wire poles stand on the sidewalk, clear of buildings and corners, and the pole check finds none in the road', () => {
  assert.ok(site.poles.length >= 30, 'poles ' + site.poles.length);
  const inRoad = createPoleCheck(roads);
  for (const p of site.poles) {
    const d = depth(p.x, p.z);
    assert.ok(d < 0 && d > -2.5, `pole at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}: ${d.toFixed(2)} m`);
    assert.ok(!blocked(p.x, p.z, 0.3), 'in a building');
    assert.equal(inRoad(p.x, p.z), null, 'in the road');
  }
  // a span wire clears a truck: 6 m over the road at its lowest
  assert.ok(WIRE.span - 0.25 > 6 && WIRE.contact > 5.4);
});

test('the rainbow flag flies over the plaza west of Castro Street and south of Market, off the road and clear of buildings', () => {
  const { flag, castro } = site;
  assert.ok(flag, 'a flag');
  assert.ok(Math.hypot(flag.x - castro.x, flag.z - castro.z) < 45, 'near the corner');
  assert.ok(flag.x < castro.x && flag.z > castro.z, 'west of Castro and south of Market');
  assert.ok(depth(flag.x, flag.z) < -4 && !blocked(flag.x, flag.z, 1.5));
  // six even stripes, red at the top and violet at the bottom
  const g = flagGeometry(), pos = g.getAttribute('position'), col = g.getAttribute('color');
  const at = (y) => { let k = 0; for (let i = 1; i < pos.count; i++) if (Math.abs(pos.getY(i) - y) < Math.abs(pos.getY(k) - y)) k = i; return [col.getX(k), col.getY(k), col.getZ(k)]; };
  assert.ok(at(6.1)[0] > 0.6 && at(6.1)[1] < 0.1, 'red on top ' + at(6.1));
  assert.ok(at(0)[2] > 0.1 && at(0)[1] < 0.05, 'violet below ' + at(0));
  for (let i = 0; i < col.count * 3; i++) assert.ok(Number.isFinite(col.array[i]));
});

test('a small cost: one mesh for the line, two for the flag and its pole, under 16,000 triangles in all', () => {
  const b = new Builder();
  buildTracks(b, site, ground); buildOverhead(b, site, ground);
  assert.ok(b.triangles + 16 * 12 * 2 + 400 < 16000, 'triangles ' + b.triangles);
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(main, /'upper-market': \[LATE_SITES\.upperMarket, \(\) => import\('\.\/upper-market\/index\.js'\)\]/);
  assert.match(main, /upperMarket\?\.update\(camera\.position\)/);
});
