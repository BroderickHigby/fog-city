// What the race scenarios expect the meter to gain at the line: the stake and the purse by place, or a ladder
// race's prize by place (race/ladder.mjs, PR 323).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { COURSES, purseCheck, ladderPrize, LADDER, PURSE } from './races.mjs';
import { COURSES as GAME } from '../../../../../waterfront/race/courses.mjs';

test('the bots race every course of the game, by its name in the list', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(COURSES).map(([id, c]) => [id, c.name])), Object.fromEntries(GAME.map((c) => [c.id, c.name])));
});

test('off the ladder, the meter gains the stake and the purse by place', () => {
  assert.equal(purseCheck({ gained: 100000 + PURSE[0], deltaCents: 100000, position: 1, how: 'line' }), null);
  assert.equal(purseCheck({ gained: -100000, deltaCents: -100000, position: 7, how: 'line' }), null);
  assert.match(purseCheck({ gained: -25000, deltaCents: 100000, position: 4, how: 'line' }), /not \$1050\.00/);
  // (the north course: the chase can add a catch bonus or cancel the loss)
  assert.equal(purseCheck({ gained: -100000 + 100000, deltaCents: -100000, position: 5, how: 'line', north: true }), null);
});

test('a ladder race pays its prize by place alone, with no stake and no purse', () => {
  assert.equal(ladderPrize(1, 1), 100000);
  assert.equal(ladderPrize(1, 3), 150000);
  assert.equal(ladderPrize(2, 7), 50000);
  assert.equal(ladderPrize(3, 2), 20000);
  assert.equal(ladderPrize(4, 1), -25000);
  assert.equal(ladderPrize(8, 1), -100000);
  assert.equal(ladderPrize(3, 1, 'forfeit'), LADDER.forfeit);
  // (the park race on PR 323: 4th of 8 on a level course, the player ahead of Dax: the meter gained -$250)
  assert.equal(purseCheck({ gained: -25000, deltaCents: 100000, position: 4, how: 'line', level: 2 }), null);
  assert.match(purseCheck({ gained: 125000, deltaCents: 100000, position: 4, how: 'line', level: 2 }), /level 2 race of 8 cars pays −\$250\.00 for place 4/);
  // (a rematch or the opening race is not a ladder race)
  assert.equal(purseCheck({ gained: 0, deltaCents: 0, position: 1, how: 'line', level: 2, rematch: true }), null);
});

test('the bot\'s ladder prizes are the game\'s, where the game has the ladder', async (t) => {
  const file = fileURLToPath(new URL('../../../../../waterfront/race/ladder.mjs', import.meta.url));
  if (!existsSync(file)) { t.skip('this checkout has no waterfront/race/ladder.mjs (the ladder comes with PR 323)'); return; }
  const { prizeFor, FORFEIT_CENTS, LEVELS } = await import(file);
  assert.equal(LADDER.forfeit, -FORFEIT_CENTS);
  for (let level = 1; level <= (LEVELS ?? 10); level++) {
    for (let position = 1; position <= 8; position++) assert.equal(ladderPrize(position, level), prizeFor(position, level), `level ${level}, place ${position}`);
  }
  // (a game that spreads the losses over a bigger field, PR 334: the bot spreads them the same way)
  if (prizeFor(9, 1, 24) === prizeFor(9, 1, 8)) return;
  for (const cars of [8, 10, 16, 24]) {
    for (let position = 1; position <= cars; position++) assert.equal(ladderPrize(position, 1, 'line', cars), prizeFor(position, 1, cars), `${cars} cars, place ${position}`);
  }
});

test('in a field bigger than eight the losses spread from 4th back (24 cars as PR 334 pays them)', () => {
  const pays = (cars) => Array.from({ length: cars - 3 }, (_, i) => ladderPrize(i + 4, 1, 'line', cars) / 100);
  assert.deepEqual(pays(8), [-250, -500, -750, -1000, -1000]);
  assert.deepEqual(pays(24), [...Array(5).fill(-250), ...Array(4).fill(-500), ...Array(4).fill(-750), ...Array(8).fill(-1000)]);
  assert.deepEqual(pays(10), [-250, -250, -500, -750, -750, -1000, -1000]);
  assert.equal(purseCheck({ gained: -25000, deltaCents: 0, position: 5, how: 'line', level: 1, cars: 10 }), null);
  assert.match(purseCheck({ gained: -50000, deltaCents: 0, position: 5, how: 'line', level: 1, cars: 10 }), /of 10 cars pays −\$250\.00 for place 5/);
});
