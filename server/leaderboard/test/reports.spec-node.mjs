// Reports of a player's name on a fastest-times list, the friendly name a much-reported name goes
// back to, and the owner's review routes (on only with the admin token). A loopback server only.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { REPORTER_AGE_MS, REPORTS_TO_RESET } from '../app.mjs';
import { startBoard } from './helpers.mjs';

const ADMIN = 'admin-token-for-tests-0123456789';
let b;
beforeEach(async () => { b = await startBoard({ adminToken: ADMIN, origins: ['https://game.example', 'fogcity-game://local'] }); });
afterEach(async () => { await b.close(); });

async function named(name) {
  const p = await b.player();
  assert.equal((await b.req('PATCH', '/players/me', { token: p.token, body: { name } })).status, 200);
  return { ...p, name };
}

describe('reports', () => {
  test('a player reports a name; enough different players send it back to a friendly name', async () => {
    const rude = await named('Rude-Name');
    const reporters = [];
    for (let i = 0; i < REPORTS_TO_RESET; i++) reporters.push(await b.player());
    // (players made to gang up on a name do nothing: only players a day old when they report count)
    for (let i = 0; i < REPORTS_TO_RESET; i++) assert.equal((await b.req('POST', '/reports', { token: (await b.player()).token, body: { name: 'Rude-Name', why: 'name' } })).status, 200);
    assert.equal((await b.req('GET', '/players/me', { token: rude.token })).data.name, 'Rude-Name');
    b.advance(REPORTER_AGE_MS);
    // (a report needs a player, a name that exists, and not one's own)
    assert.equal((await b.req('POST', '/reports', { body: { name: 'Rude-Name', why: 'name' } })).status, 401);
    assert.equal((await b.req('POST', '/reports', { token: reporters[0].token, body: { name: 'Nobody-Here', why: 'name' } })).status, 404);
    assert.equal((await b.req('POST', '/reports', { token: rude.token, body: { name: 'Rude-Name', why: 'name' } })).status, 422);
    // (one reporter twice counts once; any spelling of the name finds the player)
    for (let i = 0; i < 2; i++) assert.deepEqual((await b.req('POST', '/reports', { token: reporters[0].token, body: { name: 'rude_name', why: 'name', courseId: 'north' } })).data, { reported: true });
    assert.equal((await b.req('GET', '/players/me', { token: rude.token })).data.name, 'Rude-Name');
    // (a report about a time renames nobody)
    await b.req('POST', '/reports', { token: reporters[1].token, body: { name: 'Rude-Name', why: 'cheating', courseId: 'daily' } });
    for (const r of reporters.slice(1)) await b.req('POST', '/reports', { token: r.token, body: { name: 'Rude-Name', why: 'name' } });
    const now = (await b.req('GET', '/players/me', { token: rude.token })).data.name;
    assert.notEqual(now, 'Rude-Name');
    assert.match(now, /^[A-Za-z]+-\d{4}$/);
    const rows = await b.store.reports(10);
    assert.equal(rows.length, 8);
    assert.deepEqual(rows.map((r) => r.why).sort(), ['cheating', 'name', 'name', 'name', 'name', 'name', 'name', 'name']);
    assert.ok(rows.every((r) => r.reported === 'Rude-Name' && r.name === now));
    assert.deepEqual([...new Set(rows.map((r) => r.place))].sort(), ['board', 'course:north', 'daily']);
  });

  test('a player may send a handful of reports an hour', async () => {
    const me = await b.player();
    const others = [];
    for (let i = 0; i < 21; i++) others.push(await b.player());
    const statuses = [];
    for (const o of others) statuses.push((await b.req('POST', '/reports', { token: me.token, body: { name: o.name, why: 'other' } })).status);
    assert.equal(statuses.filter((s) => s === 200).length, 20);
    assert.equal(statuses.at(-1), 429);
  });

  test('deleting a player deletes the reports about them', async () => {
    const rude = await named('Rude-Name');
    const reporter = await b.player();
    await b.req('POST', '/reports', { token: reporter.token, body: { name: 'Rude-Name', why: 'name' } });
    assert.equal((await b.store.reports(10)).length, 1);
    assert.equal((await b.req('DELETE', '/players/me', { token: rude.token })).status, 200);
    assert.equal((await b.store.reports(10)).length, 0);
  });
});

describe('the owner\'s review', () => {
  test('only with the admin token: list the reports, reset a name, close the reports, delete a player', async () => {
    const rude = await named('Rude-Name');
    const reporter = await b.player();
    await b.req('POST', '/reports', { token: reporter.token, body: { name: 'Rude-Name', why: 'name' } });
    assert.equal((await b.req('GET', '/admin/reports')).status, 404);
    assert.equal((await b.req('GET', '/admin/reports', { token: reporter.token })).status, 404);
    assert.equal((await b.req('GET', '/admin/reports', { headers: { authorization: 'Bearer ' + ADMIN.slice(0, -1) + 'X' } })).status, 404);
    const list = await b.req('GET', '/admin/reports', { token: ADMIN });
    assert.equal(list.status, 200);
    assert.equal(list.data.reports[0].playerId, rude.id);
    const reset = await b.req('POST', '/admin/moderate', { token: ADMIN, body: { name: 'Rude-Name', action: 'reset-name' } });
    assert.notEqual(reset.data.name, 'Rude-Name');
    assert.equal((await b.req('POST', '/admin/moderate', { token: ADMIN, body: { id: rude.id, action: 'dismiss' } })).data.dismissed, 1);
    assert.equal((await b.req('POST', '/admin/moderate', { token: ADMIN, body: { id: rude.id, action: 'shout' } })).status, 422);
    assert.equal((await b.req('POST', '/admin/moderate', { token: ADMIN, body: { id: rude.id, action: 'delete' } })).data.deleted, true);
    assert.equal((await b.req('GET', '/players/me', { token: rude.token })).status, 401);
  });

  test('a board with no admin token has no review routes', async () => {
    await b.close();
    b = await startBoard();
    assert.equal((await b.req('GET', '/admin/reports', { headers: { authorization: 'Bearer ' + ADMIN } })).status, 404);
  });

  test('the game inside the apps may use the board', async () => {
    const r = await b.req('GET', '/courses/north/top', { headers: { origin: 'fogcity-game://local' } });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('access-control-allow-origin'), 'fogcity-game://local');
    const pre = await b.req('OPTIONS', '/reports', { headers: { origin: 'fogcity-game://local' } });
    assert.equal(pre.status, 204);
  });
});
