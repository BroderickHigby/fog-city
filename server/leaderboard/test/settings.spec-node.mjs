// node --test server/leaderboard/test/
// The game's menu settings on the board (issue 724): a small JSON object per player, given back only to that
// player, capped at 4 KB, and deleted with the player. A loopback server only: no network.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { startBoard } from './helpers.mjs';

let b;
beforeEach(async () => { b = await startBoard(); });
afterEach(async () => { await b.close(); });

const put = (token, settings) => b.req('PUT', '/players/me/settings', { token, body: { settings } });
const get = (token) => b.req('GET', '/players/me/settings', { token });

describe('player settings', () => {
  test('a new player has none; a save comes back as sent', async () => {
    const p = await b.player();
    assert.deepEqual((await get(p.token)).data, { settings: null, at: null });
    const settings = { v: 1, keys: { 'fog-city-name.v1': { name: 'Breezy Hawk 35', asked: true } } };
    const saved = await put(p.token, settings);
    assert.equal(saved.status, 200);
    assert.equal(saved.data.saved, true);
    const back = await get(p.token);
    assert.deepEqual(back.data.settings, settings);
    assert.equal(back.data.at, saved.data.at);
  });

  test('a later save replaces the earlier one', async () => {
    const p = await b.player();
    await put(p.token, { v: 1, keys: { a: 1 } });
    b.advance(5000);
    await put(p.token, { v: 1, keys: { b: 2 } });
    assert.deepEqual((await get(p.token)).data.settings, { v: 1, keys: { b: 2 } });
  });

  test('each player sees only their own', async () => {
    const p = await b.player(), q = await b.player();
    await put(p.token, { v: 1, keys: { mine: true } });
    assert.equal((await get(q.token)).data.settings, null);
    assert.equal((await get()).status, 401);
    assert.equal((await put(undefined, { v: 1 })).status, 401);
  });

  test('only an object, and at most 4 KB', async () => {
    const p = await b.player();
    for (const bad of [null, [], 'text', 7]) assert.equal((await put(p.token, bad)).status, 422, JSON.stringify(bad));
    assert.equal((await put(p.token, { v: 1, pad: 'x'.repeat(3900) })).status, 413);
    assert.equal((await get(p.token)).data.settings, null);
  });

  test('deleting the player deletes the settings', async () => {
    const p = await b.player();
    await put(p.token, { v: 1, keys: { a: 1 } });
    assert.equal((await b.req('DELETE', '/players/me', { token: p.token })).status, 200);
    assert.equal((await get(p.token)).status, 401);
    assert.equal(await b.store.getSettings?.(p.id) ?? null, null);
  });
});
