// The leaderboard of the ten-minute loop's robot: the game's own server on this machine, with the clock of the played
// page. Run: node --test --test-reporter=tap scripts/qa/waterfront/playthrough/scenarios/presidio-run.spec-node.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withBoard } from './presidio-run.mjs';

const COURSE = 'presidio-run';

test('the robot\'s leaderboard takes the time of a loop, although the page\'s clock has parts of a millisecond', async () => {
  const s = { last: { clock: { virtualMs: 4100.3 } } };
  await withBoard(async () => {
    const { data: player } = await s.board.req('POST', '/players');
    const post = (at, body) => s.board.req('POST', at, { body, token: player.token });
    const run = await post('/runs', { courseId: COURSE });
    assert.equal(run.status, 201);
    s.last.clock.virtualMs += 500_800.45;
    // (a loop that took longer than the page's clock saw is refused, as on the real server)
    const tooLong = await post('/runs', { courseId: COURSE });
    assert.equal((await post('/runs/finish', { courseId: COURSE, runToken: tooLong.data.runToken, timeMs: 500_800 })).status, 422);
    const done = await post('/runs/finish', { courseId: COURSE, runToken: run.data.runToken, timeMs: 500_800 });
    assert.equal(done.status, 200, JSON.stringify(done.data));
    assert.deepEqual([done.data.rank, done.data.of], [1, 1]);
    assert.equal((await s.board.req('GET', `/courses/${COURSE}/top`)).data.entries.length, 1);
  })(s, {});
});

test('the time of a loop counts although the robot last looked at the page some seconds before its end, in a second loop too', async () => {
  const s = { last: { clock: { virtualMs: 4100 } } };
  await withBoard(async () => {
    const { data: player } = await s.board.req('POST', '/players');
    const post = (at, body) => s.board.req('POST', at, { body, token: player.token });
    for (const timeMs of [500_000, 480_000]) {
      const run = await post('/runs', { courseId: COURSE });
      s.board.loopBegan();
      s.last.clock.virtualMs += timeMs - 8000; // (the last look, eight seconds before the end)
      const done = await post('/runs/finish', { courseId: COURSE, runToken: run.data.runToken, timeMs });
      assert.equal(done.status, 200, JSON.stringify(done.data));
      assert.equal(done.data.rank, 1);
    }
  })(s, {});
});
