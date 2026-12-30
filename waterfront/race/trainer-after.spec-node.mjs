import test from 'node:test';
import assert from 'node:assert/strict';
import { AFTER_RACE, afterRaceCruise, afterRaceStarts } from './trainer-after.mjs';

test('after the line a trainer rider cruises the run-out at an easy pace and stops near its end (issue 872)', () => {
  assert.equal(afterRaceCruise(60, 150), AFTER_RACE.easy, '320 W after the line: about 30 mph, not the legs\' 140');
  assert.equal(afterRaceCruise(8, 150), 8, 'a slower rider keeps the legs\' own pace');
  assert.ok(afterRaceCruise(60, 10) < AFTER_RACE.easy && afterRaceCruise(60, 10) > 0, 'slowing toward the end');
  assert.equal(afterRaceCruise(60, 0), 0, 'stopped at the end');
  assert.equal(afterRaceCruise(60, -5), 0, 'and held past it');
  for (let left = 100; left > 0; left -= 1) assert.ok(afterRaceCruise(60, left - 1) <= afterRaceCruise(60, left), 'never faster nearer the end');
});

test('the run-out starts only after the rider\'s own crossing', () => {
  assert.equal(afterRaceStarts({ how: 'line', crossed: true }), true, 'crossed the line');
  assert.equal(afterRaceStarts({ how: 'line', crossed: false }), false, 'DNF timer ended the race 10 m short of the line');
  assert.equal(afterRaceStarts({ how: 'forfeit', crossed: false }), false, 'left the race');
  assert.equal(afterRaceStarts({ how: 'time', crossed: false }), false, 'timed out');
});
