// The cable car line's two waiting lines as real people near the camera (core/cable-line-crowds.mjs on
// core/standing-crowd.mjs) against the web game's own: the lines split and handed to near-crowd.js standingCrowd as
// cable-car/index.js does, from the queue people it lays out (core/cable-cars.mjs queuePoints, index.js's own lines
// under the drift guard); the same people in the same places and poses, part by part as figures.js writes them, at
// every time; drawn only while live (within 110 m of a line's middle person), the app's simple figures of that line
// left out meanwhile (the cable cars' info says which rows each group stands for); and the drive core lists them as
// park groups on the line's record, the bundle the app runs alike.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
// (before anything loads near-crowd.js: its hook widens standingCrowd)
import { gameStandingCrowd } from '../tools/game-turnaround-crowd.mjs';
import { cableLines, cableQueueLines, createCableLineCrowds, CABLE_LINE_CROWDS } from '../core/cable-line-crowds.mjs';
import { queuePoints, cableQueues, restoreCableLine, CABLE_QUEUE_FIELDS } from '../core/cable-cars.mjs';
import { PARK_SHAPES } from '../core/park-life.mjs';
import { NEAR_CROWD } from '../core/near-crowd.mjs';
import { createBridge } from '../core/bridge.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import * as turnaroundSite from '../../waterfront/hyde-pier/turnaround-site.mjs';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const record = JSON.parse(sliceText).cableCars;
const { route } = restoreCableLine(record);
const TIMES = [0, 3.7, 61.25, 400.5, 1234.567];
// (a slope, so that each one's height is their own)
const slope = (x, z) => 3 + 0.01 * x - 0.02 * z;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** index.js's own split and spots, from its queue people (its lines, quoted in the drift guard). */
function gameLines(queues) {
  const rail = queues.findIndex((q, k) => k && Math.hypot(q.x - queues[k - 1].x, q.z - queues[k - 1].z) > 50);
  return [queues.slice(0, rail), queues.slice(rail)].map((line, n) => {
    const { x, z } = line[line.length >> 1];
    return { centre: [x, z], spots: line.map((q, k) => ({ x: q.x, y: q.y, z: q.z, heading: -q.yaw - Math.sin((k + n * rail) * 2.3) * 0.4, seed: 63000 + n * 9001 + k * 1123 })) };
  });
}

test('the lines are index.js\'s, split where it splits them and handed to standingCrowd with its spots, from the queue rows the app draws', () => {
  const queues = queuePoints(route, turnaroundSite, slope), rows = cableQueues(route, turnaroundSite, slope);
  assert.equal(queues.length, 20);
  assert.equal(rows.length, 20 * CABLE_QUEUE_FIELDS.length);
  const want = gameLines(queues), got = cableLines(rows);
  assert.equal(got.length, 2);
  for (let n = 0; n < 2; n++) {
    assert.deepEqual(got[n].centre, want[n].centre, `line ${n}'s centre`);
    assert.deepEqual(got[n].spots, want[n].spots, `line ${n}'s spots, to the last bit (the row's turn negated)`);
  }
  assert.deepEqual(got.map((l) => [l.from, l.spots.length]), [[0, 11], [11, 9]], 'eleven at Hyde and Beach, nine at Powell and Market');
  assert.deepEqual(cableQueueLines(rows), [{ from: 0, count: 11, group: 9004 }, { from: 11, count: 9, group: 9005 }]);
  assert.deepEqual(cableLines([]), [], 'no lines without rows');
});

test('each line\'s people are standingCrowd\'s: the same people, places and poses, part by part as figures.js writes them, at every time', async () => {
  const rows = cableQueues(route, turnaroundSite, slope), lines = cableLines(rows);
  const mine = createCableLineCrowds({ rows, lazy: false });
  let compared = 0;
  for (let n = 0; n < 2; n++) {
    const game = await gameStandingCrowd(PARK_SHAPES, lines[n].spots, lines[n].centre, 'cable car line ' + n);
    const [cx, cz] = lines[n].centre, eye = { x: cx, y: lines[n].spots[0].y + 1.6, z: cz };
    for (const t of TIMES) {
      const want = game.parts(t);
      mine[n].step(t, eye);
      const got = mine[n].parts();
      assert.equal(got.length, want.length);
      for (let i = 0; i < want.length; i++) {
        assert.equal(got[i].length, want[i].length, `line ${n}, ${t} s, ${i}: the parts`);
        for (let k = 0; k < want[i].length; k++) { assert.deepEqual(got[i][k], want[i][k], `line ${n}, ${t} s, ${i}, part ${k}`); compared++; }
      }
    }
    const group = mine[n].group();
    assert.equal(group.id, CABLE_LINE_CROWDS.groups[n]);
    mine[n].parts().forEach((p, i) => assert.deepEqual(p.map(([shape, , , , , c]) => [shape, ...c]), group.members[i], `line ${n}, member ${i}'s layout`));
  }
  assert.ok(compared > 1500, `${compared} parts compared`);
});

test('drawn only while live, within 110 m of the line\'s middle person: else the simple figures stand there and nothing here', () => {
  const rows = cableQueues(route, turnaroundSite, slope);
  const [hyde] = createCableLineCrowds({ rows, lazy: false });
  const [cx, cz] = hyde.centre, at = (d) => ({ x: cx + d, y: 5, z: cz });
  assert.equal(hyde.group(), null, 'nothing at first');
  assert.ok(hyde.parts().every((p) => p === null));
  const v0 = hyde.version;
  hyde.step(10, at(150));
  assert.equal(hyde.group(), null, 'beyond 110 m: the simple ones');
  assert.equal(hyde.version, v0);
  hyde.step(11, at(80));
  assert.ok(hyde.live() && hyde.group(), 'live: drawn');
  assert.ok(hyde.version > v0, 'a new version tells the app');
  assert.ok(hyde.parts().every((p) => p && p.length > 10), 'every one of them (at their distance\'s detail)');
  assert.deepEqual(hyde.folks(), [], 'all of them beyond 70 m: nobody to knock over yet');
  hyde.step(11.5, at(30));
  assert.ok(hyde.folks().length === 11, 'within 70 m, persons the car can reach');
  const v1 = hyde.version;
  hyde.step(12, at(120));
  assert.ok(!hyde.live() && hyde.group() === null, 'gone with the camera');
  assert.ok(hyde.version > v1);
  assert.ok(hyde.parts().every((p) => p === null));
  assert.deepEqual(hyde.folks(), [], 'and nobody to knock over');
});

test('the drive core makes the two lines from the line\'s record and lists them as park groups while live, the info says which rows they stand for, and the bundle the app runs tells them alike', { timeout: 600_000 }, () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const app = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const module = createBridge(sliceText);
  const crowds = module.core.cableLineCrowds;
  assert.equal(crowds.length, 2);
  const lines = cableLines(record.queues);
  crowds.forEach((c, n) => assert.deepEqual(c.cast.map((e) => [e.wx, e.wy, e.wz, e.wh]), lines[n].spots.map((s) => [s.x, s.y, s.z, s.heading]), `line ${n} on the record's rows`));
  const info = JSON.parse(module.cableCars());
  assert.deepEqual(info.queues.lines, cableQueueLines(record.queues), 'which rows each group stands for');
  assert.deepEqual(JSON.parse(app.cableCars()).queues, info.queues);
  // (the cab on Beach Street by the turnaround, stopped: Hyde and Beach's line is live)
  const [cx, cz] = crowds[0].centre, x = cx + 12, z = cz + 30;
  for (const b of [app, module]) b.core.placeCar({ x, y: b.core.ground(x, z), z, heading: -Math.PI / 2, speed: 0 });
  for (let t = 0; t < 20; t++) {
    app.tick(3, 0, 0, 1, 0, 1, 0); module.tick(3, 0, 0, 1, 0, 1, 0);
    app.events(); module.events();
    assert.equal(app.parkLifeVersion(), module.parkLifeVersion());
    assert.equal(app.parkLife(), module.parkLife(), `tick ${t}: the groups`);
    assert.deepEqual(Array.from(app.parkLifePoses()), Array.from(module.parkLifePoses()), `tick ${t}: the poses`);
  }
  assert.ok(crowds[0].live() && !crowds[1].live(), 'Hyde and Beach live, Powell and Market not');
  const ids = JSON.parse(module.parkLife()).groups.map((g) => g.id);
  assert.ok(ids.includes(9004) && !ids.includes(9005), 'Hyde and Beach\'s line among the groups, Powell and Market\'s not');
  assert.ok(crowds[0].folks().every((w) => w.id >= NEAR_CROWD.firstId && w.knockable));
});
