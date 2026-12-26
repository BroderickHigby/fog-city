// LC_ALL=C node --test waterfront/daily/daily.spec-node.mjs
// S3, the daily shift: the day key, the seed, the shift and the day rules.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sfDay, addDays, dayEnds, dayRule, dailyShift, fareCandidates, farePossible, routeMetres, DAILY, DAILY_COURSES, ROTATION, isDay } from './daily.mjs';
import { fareClock, MOODS } from '../sticky/fare-run.mjs';
import { COURSES } from '../race/courses.mjs';

const roads = JSON.parse(fs.readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url)));
const world = { roads };
const here = fileURLToPath(new URL('./daily.mjs', import.meta.url));
const days = (from, n) => Array.from({ length: n }, (_, i) => addDays(from, i));

test('the day is the San Francisco calendar day at 23:59 and 00:01 there', () => {
  // 2026-11-30 is standard time (UTC-8): 23:59 PST is 07:59 UTC the next day
  assert.equal(sfDay(Date.UTC(2026, 11, 1, 7, 59)), '2026-11-30');
  assert.equal(sfDay(Date.UTC(2026, 11, 1, 8, 1)), '2026-12-01');
  // 2026-07-04 is daylight time (UTC-7)
  assert.equal(sfDay(Date.UTC(2026, 6, 5, 6, 59)), '2026-07-04');
  assert.equal(sfDay(Date.UTC(2026, 6, 5, 7, 1)), '2026-07-05');
});

test('the day key holds on both daylight-saving change days', () => {
  // spring forward 2026-03-08 (02:00 PST -> 03:00 PDT): the day starts at 08:00 UTC and ends at 07:00 UTC
  assert.equal(sfDay(Date.UTC(2026, 2, 8, 8, 1)), '2026-03-08');
  assert.equal(sfDay(Date.UTC(2026, 2, 8, 7, 59)), '2026-03-07');
  assert.equal(sfDay(Date.UTC(2026, 2, 9, 6, 59)), '2026-03-08');
  assert.equal(sfDay(Date.UTC(2026, 2, 9, 7, 1)), '2026-03-09');
  assert.equal(dayEnds('2026-03-08'), Date.UTC(2026, 2, 9, 7));
  // fall back 2026-11-01 (02:00 PDT -> 01:00 PST): a 25-hour day
  assert.equal(sfDay(Date.UTC(2026, 10, 1, 7, 1)), '2026-11-01');
  assert.equal(sfDay(Date.UTC(2026, 10, 2, 7, 59)), '2026-11-01');
  assert.equal(sfDay(Date.UTC(2026, 10, 2, 8, 1)), '2026-11-02');
  assert.equal(dayEnds('2026-11-01'), Date.UTC(2026, 10, 2, 8));
  assert.equal(dayEnds('2026-07-04'), Date.UTC(2026, 6, 5, 7));
});

test('a device in Tokyo gets the San Francisco day, not its own', () => {
  const at = Date.UTC(2026, 11, 1, 7, 30); // 16:30 on 1 December in Tokyo, 23:30 on 30 November in San Francisco
  const out = execFileSync(process.execPath, ['--input-type=module', '-e',
    `import { sfDay } from ${JSON.stringify(here)}; console.log(new Date(${at}).getDate() + ' ' + sfDay(${at}));`],
  { env: { ...process.env, TZ: 'Asia/Tokyo' }, encoding: 'utf8' }).trim();
  assert.equal(out, '1 2026-11-30');
});

test('the same day gives a deep-equal shift in two separate processes', () => {
  const run = () => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e',
    `import fs from 'node:fs'; import { dailyShift } from ${JSON.stringify(here)};
     const roads = JSON.parse(fs.readFileSync(${JSON.stringify(fileURLToPath(new URL('../../public/tiles/sf/roads.json', import.meta.url)))}));
     console.log(JSON.stringify(dailyShift('2026-11-30', { roads })));`], { encoding: 'utf8' }));
  const a = run(), b = run();
  assert.deepEqual(a, b);
  assert.deepEqual(a, JSON.parse(JSON.stringify(dailyShift('2026-11-30', world))));
  assert.equal(a.fares.length, 3);
});

test('a different load order of the road graph gives the same shift', () => {
  const shuffled = { ...roads, edges: roads.edges.slice().reverse() };
  assert.deepEqual(dailyShift('2026-12-05', { roads: shuffled }), dailyShift('2026-12-05', world));
});

test('30 different days give at least 20 different fare sets', () => {
  const sets = new Set(days('2026-12-01', 30).map((d) => dailyShift(d, world).fares.map((f) => f.pickup.id + '>' + f.drop.id).join('|')));
  assert.ok(sets.size >= 20, String(sets.size));
});

test('every fare of 60 seeded days is possible inside its clock, and chains within 150 m', () => {
  const cands = fareCandidates(roads), byId = new Map(cands.spots.map((s) => [s.id, s]));
  for (const day of days('2026-12-01', 60)) {
    const s = dailyShift(day, world);
    assert.ok(s, day);
    for (const [i, f] of s.fares.entries()) {
      const mood = MOODS.find((m) => m.id === f.mood);
      assert.equal(f.clock, fareClock(f.metres, mood), day);
      assert.ok(f.clock >= 35 && f.clock <= 90, day); // (short rides, issue 578: 35 to 90 s)
      assert.ok(farePossible(f.metres, f.clock), `${day} fare ${i + 1}: ${f.metres} m in ${f.clock} s`);
      assert.ok(f.metres / DAILY.pace + DAILY.stop <= f.clock);
      // (the street route exists by the dispatcher's rules, and is the one priced)
      assert.equal(routeMetres(cands, byId.get(f.pickup.id)).get(f.drop.id), f.metres, day);
      if (i > 0) assert.ok(Math.hypot(f.pickup.x - s.fares[i - 1].drop.x, f.pickup.z - s.fares[i - 1].drop.z) <= DAILY.nextWithin, day);
    }
    assert.ok(DAILY_COURSES.includes(s.race.course));
    assert.equal(s.race.grid.rivals.length, 7);
  }
});

test('the race courses include the opening and Russian Hill, and the day rules keep 2 clear days in 7', () => {
  const ids = COURSES.map((c) => c.id);
  for (const id of ['opening', 'hills']) assert.ok(ids.includes(id) && DAILY_COURSES.includes(id), id);
  assert.ok(ROTATION.filter((r) => r === 'clear').length >= 2);
  const rules = days('2026-11-01', 120).map((d) => dayRule(d).id);
  for (let i = 0; i + 7 <= rules.length; i++) assert.ok(rules.slice(i, i + 7).filter((r) => r === 'clear').length >= 2, 'window ' + i);
  assert.deepEqual(new Set(rules), new Set(['clear', 'fog', 'night']));
  assert.ok(isDay('2026-02-28') && !isDay('2026-02-30') && !isDay('x'));
});
