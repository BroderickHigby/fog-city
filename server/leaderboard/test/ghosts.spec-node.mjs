// node --test server/leaderboard/test/
// Ghost races on the board: a best time's packed run goes up, and comes back as the leader's, the
// next driver ahead's or the player's own. A loopback server only: no network.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { encodeGhost } from '../../../waterfront/ghost/codec.mjs';
import { GHOST_MAX_CHARS, ghostProblem } from '../ghosts.mjs';
import { startBoard } from './helpers.mjs';

let b;
beforeEach(async () => { b = await startBoard(); });
afterEach(async () => { await b.close(); });

/** The packed run of a straight drive of `ms`: a sample every 0.1 s from the green light to the line. */
function runOf(ms, lane = 0) {
  const n = Math.ceil(ms / 100) + 1;
  return encodeGhost(Array.from({ length: n }, (_, i) => ({ x: lane, z: -i * 3, y: 2, heading: 0 })));
}

async function race(token, ms, courseId = 'north') {
  const start = await b.req('POST', '/runs', { token, body: { courseId } });
  b.advance(ms + 4000);
  return b.req('POST', '/runs/finish', { token, body: { runToken: start.data.runToken, courseId, timeMs: ms } });
}
const put = (token, ms, data = runOf(ms), courseId = 'north') => b.req('PUT', `/courses/${courseId}/ghost`, { token, body: { timeMs: ms, data } });
const get = (who, token, courseId = 'north') => b.req('GET', `/courses/${courseId}/ghost?who=${who}`, { token });

describe('ghost runs', () => {
  test('the run of a best time is kept and comes back as the leader', async () => {
    const p = await b.player();
    assert.equal((await get('leader')).data.ghost, null);
    assert.equal((await race(p.token, 80_000)).data.improved, true);
    const saved = await put(p.token, 80_000);
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.data, { saved: true, courseId: 'north', timeMs: 80_000 });
    const r = await get('leader');
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, { courseId: 'north', who: 'leader', ghost: { name: p.name, ms: 80_000, data: runOf(80_000), me: false } });
    assert.equal((await get('leader', p.token)).data.ghost.me, true);
    assert.equal((await get('leader', undefined, 'wharf')).data.ghost, null);
  });

  test('only the run of the time on the board is taken', async () => {
    const p = await b.player();
    assert.equal((await put(p.token, 80_000)).data.error, 'not_best'); // (no time yet)
    await race(p.token, 80_000);
    assert.equal((await put(p.token, 79_000)).data.error, 'not_best');
    assert.equal((await put(p.token, 80_000, runOf(70_000))).data.error, 'bad_ghost'); // (too short for the time)
    assert.equal((await put(p.token, 80_000, runOf(95_000))).data.error, 'bad_ghost');
    for (const data of ['', 'not base64!', 'AAAA', 42, null, runOf(80_000).slice(0, -8)])
      assert.equal((await put(p.token, 80_000, data)).status, 422, String(data));
    assert.equal((await put(undefined, 80_000)).status, 401);
    assert.equal((await put(p.token, 80_000, undefined, 'nowhere')).status, 404);
    assert.equal((await get('leader')).data.ghost, null);
  });

  test('a faster time retires the old ghost until its own run arrives', async () => {
    const p = await b.player();
    await race(p.token, 80_000);
    await put(p.token, 80_000);
    await race(p.token, 75_000);
    assert.equal((await get('me', p.token)).data.ghost, null);
    await put(p.token, 75_000);
    assert.equal((await get('me', p.token)).data.ghost.ms, 75_000);
  });

  test('"ahead" is the next faster driver, then the player\'s own run, then the leader', async () => {
    const [fast, mid, slow, fresh] = [await b.player(), await b.player(), await b.player(), await b.player()];
    for (const [p, ms] of [[fast, 70_000], [mid, 80_000], [slow, 90_000]]) { await race(p.token, ms); await put(p.token, ms); }
    assert.equal((await get('ahead', slow.token)).data.ghost.name, mid.name);
    assert.equal((await get('ahead', mid.token)).data.ghost.name, fast.name);
    const top = (await get('ahead', fast.token)).data.ghost;
    assert.deepEqual([top.name, top.me], [fast.name, true]); // (nobody ahead: their own)
    assert.equal((await get('ahead', fresh.token)).data.ghost.name, fast.name); // (no time yet: the leader)
    assert.equal((await get('ahead')).data.ghost.name, fast.name); // (no player on this device)
    assert.equal((await get('me')).status, 401);
    assert.equal((await get('nobody')).status, 422);
    // (a driver ahead with no ghost is passed over)
    const noGhost = await b.player();
    await race(noGhost.token, 85_000);
    assert.equal((await get('ahead', slow.token)).data.ghost.name, mid.name);
  });

  test('"Delete my data" deletes the ghost', async () => {
    const p = await b.player();
    await race(p.token, 80_000);
    await put(p.token, 80_000);
    await b.req('DELETE', '/players/me', { token: p.token });
    assert.equal((await get('leader')).data.ghost, null);
  });

  test('a run longer than the board keeps, and a body past the limit, are refused', async () => {
    const p = await b.player();
    await race(p.token, 80_000);
    assert.equal((await put(p.token, 80_000, 'A'.repeat(GHOST_MAX_CHARS + 1))).status, 422);
    assert.equal((await put(p.token, 80_000, 'A'.repeat(GHOST_MAX_CHARS + 400))).status, 413);
    // (every other route keeps its small limit)
    assert.equal((await b.req('PATCH', '/players/me', { token: p.token, body: { name: 'x'.repeat(5000) } })).status, 413);
  });

  test('ghostProblem reads the header', () => {
    assert.equal(ghostProblem(runOf(60_000), 60_000), null);
    assert.equal(ghostProblem(runOf(60_050), 60_000), null); // (a sample of slack)
    const bytes = Buffer.from(runOf(60_000), 'base64url');
    for (const [at, v] of [[0, 0], [2, 9], [3, 30], [4, 7]]) {
      const bad = Buffer.from(bytes); bad[at] = v;
      assert.notEqual(ghostProblem(bad.toString('base64url'), 60_000), null, 'byte ' + at);
    }
  });
});
