// The race courses in the map (grade-pack.mjs): the build's file gives every height that the map works out itself, to the last digit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { courseGradeAt, gradedPlaces } from './course-grade.mjs';
import { layGrades, packGrades } from './grade-pack.mjs';

const read = (file) => readFileSync(new URL('../../public/tiles/sf/' + file, import.meta.url));
const city = (grades) => prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')), null, grades).world;
const placesNow = () => new Map([...gradedPlaces()].map(([z, row]) => [z, new Map(row)]));

const worked = city(null), places = placesNow(), file = packGrades(worked, places);

test('a start lays the heights of the race courses as the map works them out, every one the same', () => {
  const laid = city(file.buffer);
  assert.equal(laid.courseGrade, undefined, 'and works none of them out');
  let heights = 0, changed = 0;
  worked.tiles.forEach(({ tileId, ground }, i) => {
    assert.equal(laid.tiles[i].tileId, tileId);
    const other = laid.tiles[i].ground.heights;
    assert.equal(other.length, ground.heights.length);
    for (let k = 0; k < other.length; k++) { heights++; if (!Object.is(other[k], ground.heights[k])) assert.fail(`${tileId}, sample ${k}: ${other[k]} for ${ground.heights[k]}`); }
  });
  for (const { undo } of [worked.courseGrade, ...worked.courseGrades]) changed += undo.length;
  assert.ok(heights > 9e6 && changed > 10000, `${heights} heights, ${changed} of a course`);
});

test('the drawn ground gets the same heights, and nowhere else one', () => {
  const now = placesNow();
  assert.deepEqual([...now.keys()].sort(), [...places.keys()].sort());
  let n = 0;
  for (const [z, row] of places) {
    assert.equal(now.get(z).size, row.size);
    for (const [x, value] of row) { n++; assert.ok(Object.is(courseGradeAt(x, z, null), value), `${x}, ${z}`); }
  }
  assert.ok(n > 10000, // (24,500 before the whole city had level streets: a course finds less to smooth on them)
     `${n} places`);
});

test('a map of a few streets takes the heights of its own grounds only', () => {
  const near = { tiles: worked.tiles.filter(({ tileId }) => /^t-?[01]_-?[01]$/.test(tileId)).map((tile) => ({ ...tile, ground: { ...tile.ground, heights: tile.ground.heights.slice().fill(0) } })) };
  layGrades(near, file.buffer);
  const its = near.tiles.flatMap(({ ground }) => [...ground.heights].filter((h) => h !== 0));
  assert.ok(near.tiles.length > 3 && its.length > 50, `${its.length} heights in ${near.tiles.length} grounds`);
});

test('of another file it lays nothing', () => {
  const now = placesNow();
  assert.equal(layGrades(worked, new ArrayBuffer(64)), false);
  assert.deepEqual(placesNow(), now);
});
