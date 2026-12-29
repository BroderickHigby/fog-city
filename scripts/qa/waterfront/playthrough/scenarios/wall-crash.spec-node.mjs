import assert from 'node:assert/strict';
import test from 'node:test';
import { afterCrash, crashWrong } from './wall-crash.mjs';

/** Looks of car-view.page.js, one for each tenth of a second: a crash in picture 3, then one letter for each picture. "." the car
 *  drives or stands, "w" it is a wreck, "b" it blinks; a capital: it is not in the picture. */
const looks = (text) => [...'...'].concat([...text]).map((c, k) => ({
  crashes: k < 3 ? 2 : 3, inside: c === '.' || c === c.toLowerCase(), phase: { w: 'wreck', b: 'blink' }[c.toLowerCase()] ?? 'drive', foot: c.toLowerCase() === 'w', metres: 6,
}));

test('a crash that keeps the car in the picture until it is whole again', () => {
  const r = afterCrash(looks('wwwwwwwwwwwwwwwwwwwwbbbbbbbbbbbb.....'));
  assert.deepEqual(r, { hit: true, out: 0, wreck: true, whole: 3.2, thrown: true, farthest: 6 });
  assert.equal(crashWrong(r), '');
});

test('the car out of the picture for a second is a fault, for one or two pictures it is not', () => {
  const gone = afterCrash(looks('wwwwWWWWWWWWWWwwwwbbbb...'));
  assert.equal(gone.out, 1);
  assert.match(crashWrong(gone), /out of the picture for 1 s/);
  assert.equal(crashWrong(afterCrash(looks('wwWWwwWWwwwbbb...'))), '');
});

test('a wreck that is never whole again, a crash that never came, and a crash too soft for a wreck', () => {
  assert.match(crashWrong(afterCrash(looks('wwwwwwwwwwwwww'))), /not whole again/);
  assert.match(crashWrong(afterCrash(looks('').concat(looks('').slice(1)))), /did not hit the wall/);
  assert.match(crashWrong(afterCrash(looks('w'.repeat(70) + '..'))), /only after 7 s/);
  assert.equal(crashWrong(afterCrash(looks('........'))), '');
});
