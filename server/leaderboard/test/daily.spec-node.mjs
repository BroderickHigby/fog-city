// node --test server/leaderboard/test/
// The daily board: the San Francisco day key (midnight and both clock-change days), the limits and
// their derivation, the daily endpoints and every check on a finish. A loopback server only.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { COURSES } from '../courses.mjs';
import { BEST_FARE_CENTS, DAILY_CEILING_CENTS, DAILY_DATA_VERSION, DAILY_GRACE_MS, DAILY_MIN_SHIFT_MS, DAILY_TOP, FIRST_PLACE_CENTS,
  HISTORY_DAYS, MOST_FARES, PART_CEILINGS, SHORTEST_FARE_MS, SHORTEST_RACE_MS, TOP_MULTIPLIER, addDays, countStreak, dailyRunKey,
  dayEnd, dayOf, dayStart, isDay, totalProblem } from '../daily.mjs';
import { startBoard } from './helpers.mjs';

const HOUR = 60 * 60_000, DAY_MS = 24 * HOUR;
const utc = (text) => Date.parse(text);
/** A total split into its parts: the race part first, the rest fares. */
const split = (totalCents, race = 0) => ({ fares: totalCents - race, race });

describe('the San Francisco day key', () => {
  test('the day turns at San Francisco midnight, in summer and in winter', () => {
    // (summer: 7 hours behind UTC)
    assert.equal(dayOf(utc('2026-07-01T06:59:59.999Z')), '2026-06-30');
    assert.equal(dayOf(utc('2026-07-01T07:00:00.000Z')), '2026-07-01');
    // (winter: 8 hours behind UTC)
    assert.equal(dayOf(utc('2026-01-15T07:59:59.999Z')), '2026-01-14');
    assert.equal(dayOf(utc('2026-01-15T08:00:00.000Z')), '2026-01-15');
    // (the year turns in San Francisco eight hours after it does in UTC)
    assert.equal(dayOf(utc('2027-01-01T07:59:59.999Z')), '2026-12-31');
    assert.equal(dayOf(utc('2027-01-01T08:00:00.000Z')), '2027-01-01');
    assert.equal(dayStart('2026-07-01'), utc('2026-07-01T07:00:00Z'));
    assert.equal(dayStart('2026-01-15'), utc('2026-01-15T08:00:00Z'));
    assert.equal(dayEnd('2026-07-01') - dayStart('2026-07-01'), 24 * HOUR);
  });

  test('the day the clocks go forward (8 March 2026) is one day of 23 hours', () => {
    const day = '2026-03-08';
    assert.equal(dayStart(day), utc('2026-03-08T08:00:00Z'), 'midnight is still winter time');
    assert.equal(dayEnd(day), utc('2026-03-09T07:00:00Z'), 'the next midnight is summer time');
    assert.equal(dayEnd(day) - dayStart(day), 23 * HOUR);
    assert.equal(dayOf(dayStart(day) - 1), '2026-03-07');
    // (1:59 am winter time, then 3:00 am summer time one minute later: the same day)
    assert.equal(dayOf(utc('2026-03-08T09:59:00Z')), day);
    assert.equal(dayOf(utc('2026-03-08T10:00:00Z')), day);
    assert.equal(dayOf(dayEnd(day) - 1), day);
    assert.equal(dayOf(dayEnd(day)), '2026-03-09');
  });

  test('the day the clocks go back (1 November 2026) is one day of 25 hours', () => {
    const day = '2026-11-01';
    assert.equal(dayStart(day), utc('2026-11-01T07:00:00Z'), 'midnight is still summer time');
    assert.equal(dayEnd(day), utc('2026-11-02T08:00:00Z'), 'the next midnight is winter time');
    assert.equal(dayEnd(day) - dayStart(day), 25 * HOUR);
    assert.equal(dayOf(dayStart(day) - 1), '2026-10-31');
    // (1:30 am happens twice that night: both are the same day)
    assert.equal(dayOf(utc('2026-11-01T08:30:00Z')), day);
    assert.equal(dayOf(utc('2026-11-01T09:30:00Z')), day);
    assert.equal(dayOf(dayEnd(day) - 1), day);
    assert.equal(dayOf(dayEnd(day)), '2026-11-02');
  });

  test('every day of two years starts once, ends where the next starts, and is 23, 24 or 25 hours long', () => {
    const lengths = new Map();
    for (let day = '2026-01-01'; day < '2028-01-01'; day = addDays(day, 1)) {
      const start = dayStart(day), end = dayEnd(day);
      assert.equal(dayOf(start), day);
      assert.equal(dayOf(end - 1), day);
      assert.equal(end, dayStart(addDays(day, 1)));
      lengths.set((end - start) / HOUR, (lengths.get((end - start) / HOUR) ?? 0) + 1);
    }
    assert.deepEqual([...lengths].sort(), [[23, 2], [24, 726], [25, 2]]);
  });

  test('day arithmetic and the day format', () => {
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2028-03-01', -1), '2028-02-29');
    assert.equal(addDays('2026-03-01', -1), '2026-02-28');
    assert.equal(addDays('2026-11-30', -29), '2026-11-01');
    for (const good of ['2026-11-30', '2028-02-29']) assert.ok(isDay(good), good);
    for (const bad of ['2026-02-30', '2026-13-01', '2026-1-1', '26-11-30', '2026-11-30T00:00', ' 2026-11-30', '', null, 20261130, ['2026-11-30']])
      assert.ok(!isDay(bad), String(bad));
  });
});

describe('the limits of a daily total', () => {
  test('the ceiling is the best possible fares at x4 and first place, from the named constants', () => {
    assert.equal(BEST_FARE_CENTS, 5_000, '1,250 + 3,000 m x 1.25');
    assert.equal(PART_CEILINGS.fares, MOST_FARES * BEST_FARE_CENTS * TOP_MULTIPLIER);
    assert.deepEqual({ ...PART_CEILINGS }, { fares: 240_000, race: 50_000 });
    assert.equal(PART_CEILINGS.race, FIRST_PLACE_CENTS);
    assert.equal(DAILY_CEILING_CENTS, 290_000);
  });

  test('the floor is the shortest possible shift: one fare and the quickest race', () => {
    assert.equal(SHORTEST_FARE_MS, 5_429, '240 m at 70 m/s and two 1 s stops');
    assert.equal(SHORTEST_RACE_MS, Math.min(...Object.values(COURSES).map((c) => c.floorMs)));
    assert.equal(SHORTEST_RACE_MS, 25_000);
    assert.equal(DAILY_MIN_SHIFT_MS, 30_429);
  });

  test('a total is whole cents from 0 to the ceiling, and its parts add up to it', () => {
    assert.equal(totalProblem(0, split(0)), null);
    assert.equal(totalProblem(12_345, split(12_345, 5_000)), null);
    assert.equal(totalProblem(DAILY_CEILING_CENTS, { ...PART_CEILINGS }), null);
    for (const total of [-1, 1.5, '100', null, undefined, NaN, Infinity, 2 ** 53])
      assert.equal(totalProblem(total, split(100))?.[0], 'bad_total', String(total));
    assert.equal(totalProblem(DAILY_CEILING_CENTS + 1, { fares: PART_CEILINGS.fares + 1, race: PART_CEILINGS.race })?.[0], 'over_ceiling');
    // (under the total ceiling, but one part is over its own)
    assert.equal(totalProblem(60_000, { fares: 9_999, race: 50_001 })?.[0], 'over_ceiling');
    for (const parts of [undefined, null, 'fares', [100], {}, { fares: 100 }, { fares: 100, race: 0, tips: 0 }, { fares: 100.5, race: -0.5 },
      { fares: 101, race: -1 }, { fares: '100', race: 0 }, { fares: 99, race: 0 }, { fares: 100, race: 1 }])
      assert.equal(totalProblem(100, parts)?.[0], 'bad_parts', JSON.stringify(parts));
  });

  test('a daily run key cannot be a race course id', () => {
    assert.equal(dailyRunKey('2026-11-30'), 'daily:2026-11-30');
    for (const id of Object.keys(COURSES)) assert.ok(!id.includes(':'), id);
  });

  test('the opening course is on the board with its floor', () => {
    assert.equal(COURSES.opening.floorMs, 30_000);
    // (the rule of courses.mjs: the floor is under the course length driven at about 70 m/s)
    assert.ok(COURSES.opening.floorMs < 2_220 / 70 * 1000);
  });

  test('the streak counts days in a row back from today, or from yesterday when today is not played yet', () => {
    const today = '2026-11-30';
    const back = (...offsets) => offsets.map((n) => addDays(today, -n));
    assert.equal(countStreak([], today).streak, 0);
    assert.equal(countStreak(back(0), today).streak, 1);
    assert.equal(countStreak(back(0, 1, 2), today).streak, 3);
    assert.equal(countStreak(back(1, 2, 3), today).streak, 3, 'today not played yet');
    assert.equal(countStreak(back(2, 3), today).streak, 0, 'yesterday was missed');
    assert.equal(countStreak(back(0, 2, 3), today).streak, 1, 'a gap ends it');
    assert.equal(countStreak(back(0, 1, 3, 4), today).streak, 2);
    // (in pages: the count goes on from where the last page stopped)
    const first = countStreak(back(0, 1), today);
    assert.deepEqual([first.streak, first.open], [2, true]);
    assert.deepEqual(countStreak(back(2, 4), today, first), { streak: 3, open: false, expect: addDays(today, -3) });
  });
});

describe('daily endpoints', () => {
  let b;
  beforeEach(async () => { b = await startBoard(); });
  afterEach(async () => { await b.close(); });

  const today = () => dayOf(b.clock.t);
  const start = (token, day = today()) => b.req('POST', '/daily/runs', { token, body: { day } });
  const finish = (token, runToken, totalCents, extra = {}) =>
    b.req('POST', '/daily/finish', { token, body: { runToken, day: today(), totalCents, parts: split(totalCents), ...extra } });
  /** Start a shift, drive it for `ms` of wall clock, and finish it with `totalCents`. */
  async function shift(token, totalCents, { ms = DAILY_MIN_SHIFT_MS + 60_000, ...extra } = {}) {
    const run = await start(token);
    assert.equal(run.status, 201);
    b.advance(ms);
    return finish(token, run.data.runToken, totalCents, extra);
  }

  test('GET /daily names the server day, the data version and when the day ends', async () => {
    const at = async (text) => { b.clock.t = utc(text); return (await b.req('GET', '/daily')).data; };
    assert.deepEqual(await at('2026-11-30T12:00:00Z'), { day: '2026-11-30', dataVersion: DAILY_DATA_VERSION, endsAt: utc('2026-12-01T08:00:00Z') });
    // (one millisecond before San Francisco midnight, and at it)
    assert.deepEqual(await at('2026-12-01T07:59:59.999Z'), { day: '2026-11-30', dataVersion: DAILY_DATA_VERSION, endsAt: utc('2026-12-01T08:00:00Z') });
    assert.deepEqual(await at('2026-12-01T08:00:00.000Z'), { day: '2026-12-01', dataVersion: DAILY_DATA_VERSION, endsAt: utc('2026-12-02T08:00:00Z') });
    // (the clocks go forward: that day ends 23 hours after it starts)
    assert.deepEqual(await at('2026-03-08T08:00:00Z'), { day: '2026-03-08', dataVersion: DAILY_DATA_VERSION, endsAt: utc('2026-03-09T07:00:00Z') });
    // (the clocks go back: that day ends 25 hours after it starts)
    assert.deepEqual(await at('2026-11-01T07:00:00Z'), { day: '2026-11-01', dataVersion: DAILY_DATA_VERSION, endsAt: utc('2026-11-02T08:00:00Z') });
    assert.equal((await b.req('GET', '/daily')).headers.get('cache-control'), 'no-store');
  });

  test('a good finish is stored and answers with best, rank, players and the top in one answer', async () => {
    const p = await b.player();
    const day = today();
    const run = await start(p.token);
    assert.equal(run.status, 201);
    assert.deepEqual([run.data.day, run.data.issuedAt], [day, b.clock.t]);
    assert.match(run.data.runToken, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    b.advance(4 * 60_000);
    const r = await b.req('POST', '/daily/finish', { token: p.token, body: { runToken: run.data.runToken, day, totalCents: 61_250, parts: { fares: 11_250, race: 50_000 } } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, {
      accepted: true, day, totalCents: 61_250, improved: true,
      best: { totalCents: 61_250, parts: { fares: 11_250, race: 50_000 }, at: b.clock.t },
      rank: 1, players: 1, top: [{ rank: 1, name: p.name, totalCents: 61_250 }],
    });
    assert.deepEqual(await b.store.getDailyBest(p.id, day), { playerId: p.id, day, totalCents: 61_250, parts: { fares: 11_250, race: 50_000 }, at: b.clock.t });

    const top = await b.req('GET', `/daily/${day}/top`);
    assert.equal(top.status, 200);
    assert.deepEqual(top.data, { day, entries: [{ rank: 1, name: p.name, totalCents: 61_250 }] });
    assert.equal(top.headers.get('cache-control'), 'public, max-age=2');
    assert.equal(top.headers.get('vary'), 'Origin');
    const me = await b.req('GET', `/daily/${day}/me`, { token: p.token });
    assert.deepEqual(me.data, { day, best: r.data.best, rank: 1, players: 1 });
    assert.equal(me.headers.get('cache-control'), 'no-store');
    // (a zero total is a shift too)
    const zero = await shift((await b.player()).token, 0);
    assert.deepEqual([zero.status, zero.data.rank, zero.data.players], [200, 2, 2]);
  });

  test('a wrong day is refused: at the start, at the finish, and after the day is over', async () => {
    const p = await b.player();
    for (const day of [addDays(today(), -1), addDays(today(), 1), '2026-02-30', 'today', 20261130, null, undefined]) {
      const r = await b.req('POST', '/daily/runs', { token: p.token, body: { day } });
      assert.deepEqual([r.status, r.data.error], [422, 'wrong_day'], String(day));
    }
    // (the finish names another day than its token: refused, and the token is spent)
    const run = await start(p.token);
    b.advance(5 * 60_000);
    const other = await finish(p.token, run.data.runToken, 1000, { day: addDays(today(), -1) });
    assert.deepEqual([other.status, other.data.error], [422, 'wrong_day']);
    const retry = await finish(p.token, run.data.runToken, 1000);
    assert.deepEqual([retry.status, retry.data.error], [409, 'token_used']);
    assert.equal(await b.store.getDailyBest(p.id, today()), null);
  });

  test('a shift that started before midnight may finish up to 10 minutes after it, for its own day', async () => {
    const p = await b.player();
    const day = today(), midnight = dayEnd(day);
    assert.equal(DAILY_GRACE_MS, 10 * 60_000);

    b.clock.t = midnight - 5 * 60_000;
    const late = await start(p.token);
    b.clock.t = midnight + DAILY_GRACE_MS - 1000;
    assert.equal(today(), addDays(day, 1), 'the server is on the next day now');
    const ok = await b.req('POST', '/daily/finish', { token: p.token, body: { runToken: late.data.runToken, day, totalCents: 2000, parts: split(2000) } });
    assert.deepEqual([ok.status, ok.data.day, ok.data.best.totalCents], [200, day, 2000]);
    assert.equal((await b.store.getDailyBest(p.id, day)).totalCents, 2000);
    assert.equal(await b.store.getDailyBest(p.id, addDays(day, 1)), null, 'nothing lands on the new day');

    // (one second past the grace: the day is over, and the token is spent)
    const q = await b.player();
    b.clock.t = midnight - 5 * 60_000;
    const tooLate = await start(q.token);
    b.clock.t = midnight + DAILY_GRACE_MS + 1000;
    const over = await b.req('POST', '/daily/finish', { token: q.token, body: { runToken: tooLate.data.runToken, day, totalCents: 2000, parts: split(2000) } });
    assert.deepEqual([over.status, over.data.error], [422, 'wrong_day']);
    assert.equal(await b.store.getDailyBest(q.id, day), null);
    // (and a new run must be for the new day)
    assert.equal((await start(q.token, day)).data.error, 'wrong_day');
    assert.equal((await start(q.token)).status, 201);
  });

  test('a replayed token is refused and changes nothing', async () => {
    const p = await b.player();
    const run = await start(p.token);
    b.advance(5 * 60_000);
    assert.equal((await finish(p.token, run.data.runToken, 5000)).status, 200);
    const again = await finish(p.token, run.data.runToken, 9000);
    assert.deepEqual([again.status, again.data.error], [409, 'token_used']);
    assert.equal((await b.store.getDailyBest(p.id, today())).totalCents, 5000);
  });

  test('tokens are signed and bound to the player and to the daily board, and expire after 30 minutes', async () => {
    const p = await b.player(), q = await b.player();
    const run = await start(p.token);
    b.advance(5 * 60_000);
    assert.equal((await finish(q.token, run.data.runToken, 1000)).data.error, 'bad_token', 'another player');
    const [head, mac] = run.data.runToken.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(head, 'base64url')), i: b.clock.t - 60 * 60_000 })).toString('base64url') + '.' + mac;
    assert.equal((await finish(p.token, forged, 1000)).data.error, 'bad_token', 'forged');
    for (const runToken of [undefined, null, 42, '', 'a.b', 'x'.repeat(600)])
      assert.equal((await finish(p.token, runToken, 1000)).data.error, 'bad_token', String(runToken).slice(0, 12));
    // (a race token is not a daily token, and a daily token is not a race token)
    const race = await b.req('POST', '/runs', { token: p.token, body: { courseId: 'north' } });
    assert.equal((await finish(p.token, race.data.runToken, 1000)).data.error, 'bad_token', 'a race token');
    b.advance(COURSES.north.floorMs);
    const asRace = await b.req('POST', '/runs/finish', { token: p.token, body: { runToken: run.data.runToken, courseId: 'north', timeMs: COURSES.north.floorMs + 1 } });
    assert.equal(asRace.data.error, 'bad_token', 'a daily token on a race');
    assert.equal((await b.req('POST', '/runs/finish', { token: p.token, body: { runToken: run.data.runToken, courseId: dailyRunKey(today()), timeMs: 60_000 } })).status, 404);
    // (none of those spent it: they were not this player's daily finish)
    assert.equal((await finish(p.token, run.data.runToken, 1000)).status, 200);

    const old = await start(p.token);
    b.advance(30 * 60_000 + 1);
    const expired = await finish(p.token, old.data.runToken, 1000);
    assert.deepEqual([expired.status, expired.data.error], [400, 'token_expired']);
  });

  test('a total over the ceiling is refused, and the token is spent', async () => {
    const p = await b.player();
    const over = await shift(p.token, DAILY_CEILING_CENTS + 1, { parts: { fares: PART_CEILINGS.fares + 1, race: PART_CEILINGS.race } });
    assert.deepEqual([over.status, over.data.error], [422, 'over_ceiling']);
    assert.equal(await b.store.getDailyBest(p.id, today()), null);
    // (a part over its own ceiling, under the total ceiling)
    const part = await shift(p.token, 60_000, { parts: { fares: 9_999, race: PART_CEILINGS.race + 1 } });
    assert.deepEqual([part.status, part.data.error], [422, 'over_ceiling']);

    const run = await start(p.token);
    b.advance(5 * 60_000);
    assert.equal((await finish(p.token, run.data.runToken, DAILY_CEILING_CENTS * 10, { parts: split(DAILY_CEILING_CENTS * 10) })).data.error, 'over_ceiling');
    const retry = await finish(p.token, run.data.runToken, 1000);
    assert.deepEqual([retry.status, retry.data.error], [409, 'token_used'], 'the refused finish spent the token');

    // (exactly the ceiling is the highest total the board takes)
    const top = await shift(p.token, DAILY_CEILING_CENTS, { parts: { ...PART_CEILINGS } });
    assert.deepEqual([top.status, top.data.best.totalCents], [200, DAILY_CEILING_CENTS]);
  });

  test('totals and parts that are not whole cents adding up are refused, and the token is spent', async () => {
    const p = await b.player();
    for (const totalCents of [-1, 1.5, '1000', null, undefined]) {
      const run = await start(p.token);
      b.advance(5 * 60_000);
      const r = await b.req('POST', '/daily/finish', { token: p.token, body: { runToken: run.data.runToken, day: today(), totalCents, parts: split(1000) } });
      assert.deepEqual([r.status, r.data.error], [422, 'bad_total'], String(totalCents));
      assert.equal((await finish(p.token, run.data.runToken, 1000)).data.error, 'token_used');
    }
    for (const parts of [undefined, null, [1000], { fares: 1000 }, { fares: 999, race: 0 }, { fares: 1001, race: -1 }, { fares: 1000, race: 0, note: 'rider@example.com' }]) {
      const r = await shift(p.token, 1000, { parts });
      assert.deepEqual([r.status, r.data.error], [422, 'bad_parts'], JSON.stringify(parts));
    }
    assert.equal(await b.store.getDailyBest(p.id, today()), null);
  });

  test('a finish that is too fast is refused, and the token is spent', async () => {
    const p = await b.player();
    const run = await start(p.token);
    b.advance(DAILY_MIN_SHIFT_MS - 1);
    const fast = await finish(p.token, run.data.runToken, 5000);
    assert.deepEqual([fast.status, fast.data.error], [422, 'too_fast']);
    b.advance(60_000);
    const retry = await finish(p.token, run.data.runToken, 5000);
    assert.deepEqual([retry.status, retry.data.error], [409, 'token_used']);
    assert.equal(await b.store.getDailyBest(p.id, today()), null);
    // (the shortest possible shift itself is accepted)
    const ok = await shift(p.token, 5000, { ms: DAILY_MIN_SHIFT_MS });
    assert.equal(ok.status, 200);
  });

  test('rank order: the higher total first, and of equal totals the earlier finish', async () => {
    const a = await b.player(), c = await b.player(), d = await b.player();
    const first = await shift(a.token, 50_000);
    assert.deepEqual([first.data.rank, first.data.players], [1, 1]);
    const tie = await shift(c.token, 50_000);
    assert.deepEqual([tie.data.rank, tie.data.players], [2, 2], 'the same total later ranks below');
    const high = await shift(d.token, 70_000);
    assert.deepEqual([high.data.rank, high.data.players], [1, 3]);
    assert.deepEqual(high.data.top, [{ rank: 1, name: d.name, totalCents: 70_000 }, { rank: 2, name: a.name, totalCents: 50_000 }, { rank: 3, name: c.name, totalCents: 50_000 }]);

    // (the earlier player drives the same total again, later: their place holds)
    const same = await shift(a.token, 50_000);
    assert.deepEqual([same.data.improved, same.data.rank, same.data.best.at], [false, 2, first.data.best.at]);
    // (the later player reaches the leader's total: second, behind the earlier finish)
    const caught = await shift(c.token, 70_000);
    assert.deepEqual([caught.data.improved, caught.data.rank], [true, 2]);
    const top = (await b.req('GET', `/daily/${today()}/top`)).data.entries;
    assert.deepEqual(top.map((e) => [e.rank, e.name, e.totalCents]), [[1, d.name, 70_000], [2, c.name, 70_000], [3, a.name, 50_000]]);
    for (const [player, rank] of [[d, 1], [c, 2], [a, 3]])
      assert.equal((await b.req('GET', `/daily/${today()}/me`, { token: player.token })).data.rank, rank, 'each rank is the place in the list');
  });

  test('two finishes in the same millisecond with the same total still get two different ranks', async () => {
    const a = await b.player(), c = await b.player();
    const ra = await start(a.token), rc = await start(c.token);
    b.advance(5 * 60_000);
    const fa = await finish(a.token, ra.data.runToken, 30_000), fc = await finish(c.token, rc.data.runToken, 30_000);
    assert.equal(fa.data.best.at, fc.data.best.at);
    const ranks = [(await b.req('GET', `/daily/${today()}/me`, { token: a.token })).data.rank, (await b.req('GET', `/daily/${today()}/me`, { token: c.token })).data.rank];
    assert.deepEqual(ranks.toSorted(), [1, 2]);
    const top = (await b.req('GET', `/daily/${today()}/top`)).data.entries;
    assert.equal(top[ranks[0] - 1].name, a.name);
    assert.equal(top[ranks[1] - 1].name, c.name);
  });

  test('best of the day: a lower total changes nothing, a higher one replaces it, and a new day starts empty', async () => {
    const p = await b.player();
    const day = today();
    const first = await shift(p.token, 40_000, { parts: { fares: 40_000, race: 0 } });
    assert.deepEqual([first.data.improved, first.data.best.totalCents], [true, 40_000]);
    const lower = await shift(p.token, 15_000);
    assert.deepEqual([lower.status, lower.data.totalCents, lower.data.improved], [200, 15_000, false]);
    assert.deepEqual(lower.data.best, first.data.best, 'the best and its finish time stay');
    const higher = await shift(p.token, 90_000, { parts: { fares: 40_000, race: 50_000 } });
    assert.deepEqual([higher.data.improved, higher.data.best.totalCents, higher.data.best.at], [true, 90_000, b.clock.t]);
    assert.deepEqual(higher.data.best.parts, { fares: 40_000, race: 50_000 });
    assert.equal(higher.data.players, 1, 'one row per player and day');

    b.clock.t = dayEnd(day) + HOUR;
    const next = today();
    assert.equal(next, addDays(day, 1));
    assert.deepEqual((await b.req('GET', `/daily/${next}/me`, { token: p.token })).data, { day: next, best: null, rank: null, players: null });
    assert.deepEqual((await b.req('GET', `/daily/${next}/top`)).data.entries, []);
    const fresh = await shift(p.token, 1000);
    assert.deepEqual([fresh.data.day, fresh.data.improved, fresh.data.best.totalCents, fresh.data.rank], [next, true, 1000, 1]);
    assert.equal((await b.req('GET', `/daily/${day}/me`, { token: p.token })).data.best.totalCents, 90_000, 'the day before keeps its best');
  });

  test('the top list stops at 20 and shows names and totals only', async () => {
    await b.close();
    b = await startBoard({ rates: { ...structuredClone(b.config.rates), create: { limit: 100, windowMs: 60_000 } } });
    const players = [];
    for (let i = 0; i < DAILY_TOP + 3; i++) {
      const p = await b.player();
      players.push(p);
      await b.req('PUT', '/players/me/email', { token: p.token, body: { email: `driver${i}@example.com`, consent: true, consentVersion: '2026-11-30',
        consentText: 'Send me occasional Fog City update emails. I can unsubscribe at any time with the link in each email, and delete my data from this menu.' } });
      assert.equal((await shift(p.token, 1000 * (i + 1))).status, 200);
    }
    const top = await b.req('GET', `/daily/${today()}/top`);
    assert.equal(top.data.entries.length, DAILY_TOP);
    assert.deepEqual(top.data.entries.map((e) => e.totalCents), Array.from({ length: DAILY_TOP }, (_, i) => 1000 * (DAILY_TOP + 3 - i)));
    for (const e of top.data.entries) assert.deepEqual(Object.keys(e).sort(), ['name', 'rank', 'totalCents']);
    assert.deepEqual(Object.keys(top.data).sort(), ['day', 'entries']);
    assert.ok(!top.text.includes('@'), 'no address');
    for (const p of players) assert.ok(!top.text.includes(p.id), 'no player id');
    // (a player below the list still gets their own place)
    const last = await b.req('GET', `/daily/${today()}/me`, { token: players[0].token });
    assert.deepEqual([last.data.rank, last.data.players], [DAILY_TOP + 3, DAILY_TOP + 3]);
  });

  test('days must be real calendar days; the signed-in routes need a sign-in', async () => {
    for (const day of ['2026-02-30', 'today', '20261130', '2026-11-3'])
      for (const what of ['top', 'me']) {
        const r = await b.req('GET', `/daily/${day}/${what}`, { token: what === 'me' ? (await b.player()).token : undefined });
        assert.deepEqual([r.status, r.data.error], [404, 'unknown_day'], day + ' ' + what);
      }
    assert.equal((await b.req('POST', '/daily/runs', { body: { day: today() } })).status, 401);
    assert.equal((await b.req('POST', '/daily/finish', { body: { runToken: 'a.b', day: today(), totalCents: 1, parts: split(1) } })).status, 401);
    assert.equal((await b.req('GET', `/daily/${today()}/me`)).status, 401);
    assert.equal((await b.req('GET', '/players/me/history')).status, 401);
    // (a day nobody has played is an empty list)
    assert.deepEqual((await b.req('GET', '/daily/2031-01-01/top')).data, { day: '2031-01-01', entries: [] });
  });

  test('history: the last 30 days with best and rank, and the streak by the server count', async () => {
    const p = await b.player(), other = await b.player();
    const empty = await b.req('GET', '/players/me/history', { token: p.token });
    assert.deepEqual(empty.data, { today: today(), streak: 0, days: [] });

    // (three days in a row; on the second the other player scores higher)
    const day1 = today();
    await shift(p.token, 10_000);
    b.advance(DAY_MS);
    const day2 = today();
    await shift(other.token, 30_000);
    await shift(p.token, 20_000, { parts: { fares: 15_000, race: 5_000 } });
    b.advance(DAY_MS);
    const day3 = today();
    await shift(p.token, 5_000);
    const h = (await b.req('GET', '/players/me/history', { token: p.token })).data;
    assert.deepEqual([h.today, h.streak], [day3, 3]);
    assert.deepEqual(h.days.map((d) => [d.day, d.best.totalCents, d.rank, d.players]), [[day3, 5_000, 1, 1], [day2, 20_000, 2, 2], [day1, 10_000, 1, 1]]);
    assert.deepEqual(h.days[1].best.parts, { fares: 15_000, race: 5_000 });

    // (the next day, not played yet: the streak still stands; a day later it is gone)
    b.advance(DAY_MS);
    assert.equal((await b.req('GET', '/players/me/history', { token: p.token })).data.streak, 3);
    b.advance(DAY_MS);
    const broken = (await b.req('GET', '/players/me/history', { token: p.token })).data;
    assert.deepEqual([broken.streak, broken.days.length], [0, 3]);
    await shift(p.token, 1_000);
    assert.equal((await b.req('GET', '/players/me/history', { token: p.token })).data.streak, 1);
  });

  test('history keeps to 30 days, and a streak longer than that is still counted whole', async () => {
    const p = await b.player();
    const days = 70;
    for (let i = 0; i < days; i++) {
      assert.equal((await shift(p.token, 1000 + i)).status, 200);
      if (i < days - 1) b.advance(DAY_MS);
    }
    const h = (await b.req('GET', '/players/me/history', { token: p.token })).data;
    assert.equal(h.streak, days);
    assert.equal(h.days.length, HISTORY_DAYS);
    assert.equal(h.days[0].day, today());
    assert.equal(h.days.at(-1).day, addDays(today(), 1 - HISTORY_DAYS));
    assert.deepEqual(h.days.map((d) => d.best.totalCents), Array.from({ length: HISTORY_DAYS }, (_, i) => 1000 + days - 1 - i));
  });

  test('delete my data removes the daily rows, and the others keep their places', async () => {
    const p = await b.player(), other = await b.player();
    const day1 = today();
    await shift(p.token, 80_000);
    await shift(other.token, 20_000);
    b.advance(DAY_MS);
    const day2 = today();
    await shift(p.token, 60_000);
    const pending = await start(p.token);
    assert.equal((await b.req('GET', `/daily/${day1}/me`, { token: other.token })).data.rank, 2);

    const r = await b.req('DELETE', '/players/me', { token: p.token });
    assert.deepEqual([r.status, r.data], [200, { deleted: true }]);
    assert.equal(await b.store.getDailyBest(p.id, day1), null);
    assert.equal(await b.store.getDailyBest(p.id, day2), null);
    assert.deepEqual(await b.store.dailyHistory(p.id, addDays(day2, 1), 100), []);
    assert.deepEqual((await b.req('GET', `/daily/${day1}/top`)).data.entries, [{ rank: 1, name: other.name, totalCents: 20_000 }]);
    assert.deepEqual((await b.req('GET', `/daily/${day2}/top`)).data.entries, []);
    assert.deepEqual((await b.req('GET', `/daily/${day1}/me`, { token: other.token })).data, { day: day1, best: { totalCents: 20_000, parts: split(20_000), at: (await b.store.getDailyBest(other.id, day1)).at }, rank: 1, players: 1 });
    // (the deleted player's sign-in and their open run token are dead)
    assert.equal((await b.req('GET', '/players/me/history', { token: p.token })).status, 401);
    assert.equal((await finish(p.token, pending.data.runToken, 1000)).status, 401);
    assert.equal(await b.store.claimRun(JSON.parse(Buffer.from(pending.data.runToken.split('.')[0], 'base64url')).r, b.clock.t), null);
  });

  test('rate limits: daily shift starts per player, and every daily route per address', async () => {
    await b.close();
    b = await startBoard({ rates: { ...structuredClone(b.config.rates), dailyRun: { limit: 2, windowMs: 60_000 } } });
    const p = await b.player(), q = await b.player();
    assert.equal((await start(p.token)).status, 201);
    assert.equal((await start(p.token)).status, 201);
    const third = await start(p.token);
    assert.deepEqual([third.status, third.data.error], [429, 'rate_limited']);
    assert.ok(Number(third.headers.get('retry-after')) > 0);
    assert.equal((await start(q.token)).status, 201, 'another player has their own count');

    await b.close();
    b = await startBoard({ rates: { ...structuredClone(b.config.rates), player: { limit: 3, windowMs: 60_000 } } });
    const r = await b.player();
    for (let i = 0; i < 3; i++) assert.equal((await b.req('GET', `/daily/${today()}/me`, { token: r.token })).status, 200);
    assert.equal((await b.req('GET', '/players/me/history', { token: r.token })).status, 429, 'per player, across the signed-in routes');
    assert.equal((await b.req('POST', '/daily/finish', { token: r.token, body: {} })).status, 429);

    await b.close();
    b = await startBoard({ rates: { ...structuredClone(b.config.rates), ip: { limit: 4, windowMs: 60_000 } } });
    assert.equal((await b.req('GET', '/daily')).status, 200);
    for (let i = 0; i < 3; i++) assert.equal((await b.req('GET', `/daily/${today()}/top`)).status, 200);
    const limited = await b.req('GET', `/daily/${today()}/top`);
    assert.equal(limited.status, 429, 'per address');
    assert.equal(limited.headers.get('cache-control'), 'no-store', 'a refusal is not cached');
    assert.equal((await b.req('GET', '/daily')).status, 429);
  });
});
