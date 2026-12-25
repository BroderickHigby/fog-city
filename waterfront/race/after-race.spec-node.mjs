import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { mayBeSeen, staying, VIEW } from './after-race.mjs';

const at = (key, x) => ({ key, d: { car: { x, z: 0 } } });

test('after a race a rival in view stays, one out of view and a wreck go', () => {
  const list = [at('race:a', 18), at('race:b', 200), at('race:c', 20)];
  const seen = (c) => c.x < 100;
  assert.deepEqual(staying(list, { seen, loose: new Map([['race:c', {}]]) }).map((it) => it.key), ['race:a']);
  assert.deepEqual(staying(list, { seen: () => false }), []);
  assert.deepEqual(staying(list, { seen: undefined }), [], 'without a street to ask, all go as before');
});

test('a car in front of the camera or beside it may be seen, one behind it or further than cars are drawn not', () => {
  const eye = { x: 0, z: 0, dx: 0, dz: -1 };
  assert.ok(mayBeSeen(eye, { x: 0, z: -250 }));
  assert.ok(mayBeSeen(eye, { x: 60, z: -30 }), 'at the edge of the picture');
  assert.ok(mayBeSeen(eye, { x: 0, z: 15 }), 'right behind: in the picture as soon as the player looks round');
  assert.ok(!mayBeSeen(eye, { x: 0, z: 60 }));
  assert.ok(!mayBeSeen(eye, { x: 0, z: -VIEW.far - 1 }));
  assert.ok(!mayBeSeen(null, { x: 0, z: -5 }));
});

test('the end of a race takes away only the rivals the player can not see', () => {
  const source = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  const end = source.slice(source.indexOf("case 'end':"), source.indexOf("case 'result': banner"));
  assert.match(end, /others = staying\(/);
  assert.doesNotMatch(end, /others = \[\]|hideAll/);
});
