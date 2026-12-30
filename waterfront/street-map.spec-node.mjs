import test from 'node:test';
import assert from 'node:assert/strict';
import { createStreetMap } from './street-map.js';

// A canvas that counts what is asked of it; the clock moves 1 ms per fill or stroke.
function page() {
  let clock = 0;
  const made = [];
  globalThis.document = {
    createElement() {
      const log = { work: 0, wipes: 0 };
      const ink = new Proxy({}, {
        get: (_, k) => k === 'measureText' ? () => ({ width: 40 })
          : (...a) => { if (k === 'fill' || k === 'stroke') { log.work++; clock++; } if (k === 'fillRect' && a[2] === 768 && a[3] === 768) log.wipes++; },
        set: () => true,
      });
      const sheet = { width: 0, height: 0, getContext: () => ink, log };
      made.push(sheet);
      return sheet;
    },
  };
  return { made, now: () => clock };
}
const block = (i, j) => ({ id: `b${i}-${j}`, baseY: 0, topY: 12, footprint: [[i * 12, j * 12], [i * 12 + 9, j * 12], [i * 12 + 9, j * 12 + 9], [i * 12, j * 12 + 9]] });
const geography = () => {
  const buildings = [];
  for (let i = -40; i < 60; i++) for (let j = -30; j < 30; j++) buildings.push(block(i, j));
  const edges = Array.from({ length: 900 }, (_, i) => ({ id: 'r' + i, points: [[-500 + i, -300], [-500 + i, 300]], kind: 'street', lanes: 2, widthM: 8, name: 'Street ' + i }));
  return { world: { tiles: [{ tileId: 't', ground: null, buildings }] }, roads: { version: 1, nodes: [], edges }, boundary: null, districts: null };
};
const target = () => { const drawn = []; return { drawn, save() {}, restore() {}, translate() {}, rotate() {}, drawImage: (sheet) => drawn.push(sheet) }; };

test('the first sheet is whole at once, and a drive never spends more than a slice of a frame on the next', () => {
  const { made, now } = page();
  const map = createStreetMap(geography(), { now });
  const ctx = target();
  map.draw(ctx, { x: 0, z: 0, heading: 0 });
  assert.equal(map.info().repaints, 1, 'the first draw shows a finished sheet');
  const first = ctx.drawn.at(-1), firstWork = first.log.work;
  assert.ok(firstWork > 12, `the sheet takes ${firstWork} fills and strokes`);

  let longest = 0, frames = 0;
  for (let x = 1; x <= 99 && map.info().repaints < 2; x++) {
    const before = now();
    map.draw(ctx, { x, z: 0, heading: 0 });
    longest = Math.max(longest, now() - before);
    frames++;
    if (map.info().repaints < 2) assert.equal(ctx.drawn.at(-1), first, 'the finished sheet stays up while the next is painted');
  }
  assert.equal(map.info().repaints, 2, 'the next sheet is ready before the car outruns the first');
  assert.ok(frames > 45, 'no repaint before the car has moved 45 m');
  assert.ok(longest <= 3, `longest frame ${longest} ms of map work`);
  const second = ctx.drawn.at(-1);
  assert.notEqual(second, first);
  assert.equal(second.log.work, firstWork, 'the second sheet is as complete as the first');
  assert.equal(made.length, 2, 'two sheets, reused');
});

test('a car that jumps far away gets its sheet at once', () => {
  const { now } = page();
  const map = createStreetMap(geography(), { now });
  const ctx = target();
  map.draw(ctx, { x: 0, z: 0, heading: 0 });
  map.draw(ctx, { x: 60, z: 0, heading: 0 });
  assert.equal(map.info().repaints, 1);
  map.draw(ctx, { x: 400, z: 0, heading: 0 });
  assert.equal(map.info().repaints, 2);
  map.draw(ctx, { x: 400, z: 0, heading: 0 });
  assert.equal(map.info().repaints, 2, 'and nothing more is painted while it stands there');
});

test('behind the start menu the first sheet is painted a slice at a time: the first picture after the press paints nothing', () => {
  // (at once it held that picture for up to 40 ms of an M5 Max)
  const { now } = page(), car = { x: 0, z: 0, heading: 0 };
  const atOnce = createStreetMap(geography(), { now }), whole = target();
  atOnce.draw(whole, car);
  const map = createStreetMap(geography(), { now }), ctx = target();
  let longest = 0, turns = 0;
  for (; map.info().repaints < 1 && turns < 500; turns++) { const t = now(); map.prepare(car); longest = Math.max(longest, now() - t); }
  assert.equal(map.info().repaints, 1);
  assert.ok(turns > 4 && longest <= 3, `${turns} turns of at most ${longest} ms`);
  const t = now();
  map.prepare(car);
  map.draw(ctx, car);
  assert.equal(now() - t, 0, 'nothing is left to paint');
  assert.equal(ctx.drawn.at(-1).log.work, whole.drawn.at(-1).log.work, 'as complete as a sheet that was painted at once');
  // (a press before it is whole: it is finished in that picture, as ever)
  const early = createStreetMap(geography(), { now });
  early.prepare(car);
  assert.equal(early.info().repaints, 0);
  early.draw(ctx, car);
  assert.equal(early.info().repaints, 1);
  assert.equal(ctx.drawn.at(-1).log.work, whole.drawn.at(-1).log.work);
});
