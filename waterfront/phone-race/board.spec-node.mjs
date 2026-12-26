// The board with the best times: node --test waterfront/phone-race/board.spec-node.mjs
// The owner's wish of December 25: a leaderboard that says who has the best time. These tests came before the code.
import assert from 'node:assert/strict';
import test from 'node:test';
import { FIELD, PACK } from '../race/field.mjs';
import { createBoard, ME } from './board.mjs';

const memory = (start = {}) => { const kept = new Map(Object.entries(start)); return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), kept }; };
const names = (rows) => rows.map((it) => `${it.rank} ${it.name} ${it.seconds}`);

test('the five best times, the quickest first, each driver once', () => {
  const it = createBoard(memory());
  assert.deepEqual(it.rows(false), [], 'nobody has raced yet: nothing is made up');
  it.add(false, [['dax', 101.2], [ME, 104.4], ['priya', 103], ['moss', 105.5], ['juno', 106.1], ['tobias', 109]]);
  assert.deepEqual(names(it.rows(false)), ['1 Dax 101.2', '2 Priya Okonjo 103', '3 You 104.4', '4 Moss Calder 105.5', '5 Juno Reyes 106.1']);
  assert.deepEqual(it.rows(false).filter((r) => r.me).map((r) => r.name), ['You']);
  it.begin(); it.add(false, [['dax', 102], ['tobias', 100.9], [ME, 103.9]]);
  assert.deepEqual(names(it.rows(false)), ['1 Tobias Wren 100.9', '2 Dax 101.2', '3 Priya Okonjo 103', '4 You 103.9', '5 Moss Calder 105.5']);
  assert.deepEqual(it.rows(false).filter((r) => r.fresh).map((r) => r.name), ['Tobias Wren', 'You'], 'what this race brought');
});

test('each way has its own board, and each piece of the street; they stay after a restart', () => {
  const storage = memory(), here = createBoard(storage), there = createBoard(storage, { piece: 'gate' });
  here.add(false, [['dax', 101]]); here.add(true, [[ME, 99]]); there.add(false, [['wes', 88]]);
  const again = createBoard(storage);
  assert.deepEqual(names(again.rows(false)), ['1 Dax 101']); assert.deepEqual(names(again.rows(true)), ['1 You 99']); assert.deepEqual(names(createBoard(storage, { piece: 'gate' }).rows(false)), ['1 Wes Pemberton 88']);
  assert.deepEqual(again.rows(false).map((r) => r.fresh), [false], 'an old time is not new');
});

test('a player who is not among the five sees the own best time and place below', () => {
  const it = createBoard(memory()); it.add(false, ['dax', 'priya', 'moss', 'juno', 'tobias', 'lark', 'wes'].map((id, i) => [id, 100 + i])); it.add(false, [[ME, 106.5]]);
  const rows = it.rows(false); assert.equal(rows.length, 6); assert.deepEqual(names(rows).at(-1), '8 You 106.5'); assert.deepEqual(rows.map((r) => r.rank), [1, 2, 3, 4, 5, 8]);
});

test('a rival who comes in later is added while the board shows', () => {
  const it = createBoard(memory()); it.add(false, [[ME, 100]]); it.add(false, [[ME, 100], ['dax', 100.8]]); it.add(false, [[ME, 100], ['dax', 100.8], ['ana', 103.3]]);
  assert.deepEqual(names(it.rows(false)), ['1 You 100', '2 Dax 100.8', '3 Ana Reis 103.3']); assert.ok(it.rows(false).every((r) => r.fresh), 'all of them are of this race');
  it.begin(); assert.ok(it.rows(false).every((r) => !r.fresh), 'the next race begins');
});

test('the best times that the player had before there was a board count too', () => {
  const it = createBoard(memory(), { mine: { there: 107.2, back: 100.4 } });
  assert.deepEqual(names(it.rows(false)), ['1 You 107.2']); assert.deepEqual(names(it.rows(true)), ['1 You 100.4']);
});

test('only drivers of this game and real times; broken or missing storage never stops the game', () => {
  const it = createBoard(memory()); it.add(false, [['nobody', 90], ['dax', 0], ['priya', NaN], ['moss', -3], ['juno', 99.94]]);
  assert.deepEqual(names(it.rows(false)), ['1 Juno Reyes 99.94']);
  for (const bad of ['{oops', 'null', '[]', '{"piers":4}', '{"piers":{"there":{"dax":"x","nobody":3}}}']) assert.deepEqual(createBoard(memory({ 'fogcity.phone.board': bad })).rows(false), [], bad);
  const none = createBoard({ getItem() { throw Error('no'); }, setItem() { throw Error('no'); } }); none.add(false, [['dax', 100]]); assert.equal(none.rows(false).length, 1);
  const all = createBoard(memory()); all.add(false, [...FIELD, ...PACK].map((e, i) => [e.id, 100 + i])); assert.equal(all.rows(false).length, 5);
});
