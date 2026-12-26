import assert from 'node:assert/strict';
import test from 'node:test';
import { CARD_ROWS, orderWindow, resultCardRows } from './result-rows.mjs';

const order = (n, me) => orderWindow(Array.from({ length: n }, (_, i) => ({ key: 'c' + i, player: i === me })), { top: 1, around: 1, all: 3 });

test('a long order shows the winner and the cars round the player', () => {
  assert.deepEqual(order(24, 9).map((r) => r.place), [1, 9, 10, 11]);
  assert.deepEqual(order(24, 0).map((r) => r.place), [1, 2]);
  assert.deepEqual(order(24, 23).map((r) => r.place), [1, 23, 24]);
});

test('the result card has the money, the balance, the time and the order, in at most ten rows', () => {
  const base = { money: [['Prize', '−$250']], balance: '$10.00', time: '2:00.4', best: [['Best time', 'First finish']], order: order(24, 9).map((r) => [r.place + '. car', '+1 s']) };
  assert.deepEqual(resultCardRows(base).map(([k]) => k), ['Prize', 'Balance', 'Time', 'Best time', '1. car', '9. car', '10. car', '11. car']);
  const news = [['Wes', 'a line'], ['Rematch', 'Wes asks'], ['Car', 'Stock car']];
  const full = resultCardRows({ ...base, money: [['Race', '+$1,000'], ['Chase', '+$200'], ['Purse', '+$90']], news });
  assert.equal(full.length, CARD_ROWS);
  assert.deepEqual(full.slice(-2), news.slice(0, 2), 'a rival who has something to say comes before a car of the order');
});
