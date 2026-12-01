import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { addDays, dayKey, daysBetween, endsAt, isDayKey, makeRng, pickSorted, seedFor } from './day.mjs';

const HOUR = 3600000;
const at = (iso) => Date.parse(iso);

// San Francisco midnights as UTC instants, with the day before and the day that starts.
// (PST is UTC-8, PDT is UTC-7; the instants are written by hand, not taken from endsAt)
const MIDNIGHTS = [
  ['2026-12-01T08:00:00Z', '2026-11-30', '2026-12-01'], // winter
  ['2026-07-04T07:00:00Z', '2026-07-03', '2026-07-04'], // summer
  ['2027-01-01T08:00:00Z', '2026-12-31', '2027-01-01'], // New Year
  ['2026-03-08T08:00:00Z', '2026-03-07', '2026-03-08'], // 2026 clocks forward: the day starts
  ['2026-03-09T07:00:00Z', '2026-03-08', '2026-03-09'], // and ends, 23 hours later
  ['2026-11-01T07:00:00Z', '2026-10-31', '2026-11-01'], // 2026 clocks back: the day starts
  ['2026-11-02T08:00:00Z', '2026-11-01', '2026-11-02'], // and ends, 25 hours later
  ['2027-03-14T08:00:00Z', '2027-03-13', '2027-03-14'], // 2027 clocks forward
  ['2027-03-15T07:00:00Z', '2027-03-14', '2027-03-15'],
  ['2027-11-07T07:00:00Z', '2027-11-06', '2027-11-07'], // 2027 clocks back
  ['2027-11-08T08:00:00Z', '2027-11-07', '2027-11-08'],
];
const DEVICE_ZONES = ['Asia/Tokyo', 'Pacific/Pago_Pago', 'Europe/London'];
const dayUrl = JSON.stringify(new URL('./day.mjs', import.meta.url).href);

/** Runs a module script in a new Node process, with the device time zone set, and returns the JSON it prints. */
function inChild(script, zone) {
  const env = { ...process.env };
  if (zone) env.TZ = zone;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env, encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
  return JSON.parse(child.stdout);
}

/** A copy of a list in another order, from a seed (no Math.random in a spec either). */
function shuffled(list, seed) {
  const rng = makeRng(seed);
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

test('the day key is right one second before and after each San Francisco midnight', () => {
  for (const [iso, before, after] of MIDNIGHTS) {
    assert.equal(dayKey(at(iso) - 1000), before, iso + ' minus 1 s');
    assert.equal(dayKey(at(iso) - 1), before, iso + ' minus 1 ms');
    assert.equal(dayKey(at(iso)), after, iso);
    assert.equal(dayKey(at(iso) + 1000), after, iso + ' plus 1 s');
    assert.equal(dayKey(new Date(at(iso) + 1000)), after, 'a Date gives the same key as milliseconds');
  }
});

test('three device time zones give the same day keys, also on the daylight-saving change days', () => {
  const script = `
    import { dayKey } from ${dayUrl};
    const pad = (n) => String(n).padStart(2, '0');
    const local = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
    const rows = ${JSON.stringify(MIDNIGHTS)}.map(([iso]) => {
      const ms = Date.parse(iso);
      return { before: dayKey(ms - 1000), after: dayKey(new Date(ms + 1000)), localBefore: local(ms - 1000), localAfter: local(ms + 1000) };
    });
    console.log(JSON.stringify({ zone: Intl.DateTimeFormat().resolvedOptions().timeZone, rows }));`;
  for (const zone of DEVICE_ZONES) {
    const seen = inChild(script, zone);
    assert.equal(seen.zone, zone, 'the child process runs in the device time zone');
    let localDiffers = 0;
    seen.rows.forEach((row, i) => {
      const [iso, before, after] = MIDNIGHTS[i];
      assert.equal(row.before, before, `${zone} ${iso} minus 1 s`);
      assert.equal(row.after, after, `${zone} ${iso} plus 1 s`);
      if (row.localBefore !== before || row.localAfter !== after) localDiffers++;
    });
    // (the device's own calendar day is a different day at these instants: the key never comes from it)
    assert.equal(localDiffers, MIDNIGHTS.length, `${zone}: the device day differs from the San Francisco day`);
  }
});

test('dayKey takes a Date or milliseconds and never reads the clock itself', () => {
  for (const bad of [undefined, null, NaN, Infinity, '2026-12-01', new Date(NaN), {}]) {
    assert.throws(() => dayKey(bad), RangeError);
  }
});

test('endsAt is the next San Francisco midnight, on both daylight-saving change days of 2026 and 2027', () => {
  for (const [iso, before] of MIDNIGHTS) assert.equal(endsAt(before), at(iso), before);
  const length = (day) => (endsAt(day) - endsAt(addDays(day, -1))) / HOUR;
  assert.equal(length('2026-03-08'), 23);
  assert.equal(length('2026-11-01'), 25);
  assert.equal(length('2027-03-14'), 23);
  assert.equal(length('2027-11-07'), 25);
  assert.equal(typeof endsAt('2026-12-01'), 'number');
});

test('every day of 2026 and 2027 ends where the next day starts', () => {
  const lengths = {};
  for (let day = '2026-01-01'; day < '2028-01-01'; day = addDays(day, 1)) {
    const end = endsAt(day);
    assert.equal(dayKey(end - 1), day);
    assert.equal(dayKey(end), addDays(day, 1));
    const hours = (end - endsAt(addDays(day, -1))) / HOUR;
    lengths[hours] = (lengths[hours] ?? 0) + 1;
  }
  assert.deepEqual(lengths, { 23: 2, 24: 726, 25: 2 });
});

test('day keys: real calendar days only, with whole-day steps', () => {
  for (const day of ['2026-12-01', '2028-02-29', '1999-12-31']) assert.equal(isDayKey(day), true, day);
  for (const bad of ['2026-02-30', '2027-02-29', '2026-13-01', '2026-00-10', '2026-1-5', '20261201', '', ' 2026-12-01',
    '2026-12-01T08:00:00Z', 20261201, null, undefined]) {
    assert.equal(isDayKey(bad), false, String(bad));
    assert.throws(() => endsAt(bad), TypeError);
    assert.throws(() => seedFor(bad, 1), TypeError);
  }
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2026-12-01', 0), '2026-12-01');
  assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
  assert.equal(daysBetween('2026-03-07', '2026-03-09'), 2);
  assert.equal(daysBetween('2026-11-02', '2026-11-01'), -1);
  assert.throws(() => addDays('2026-12-01', 0.5), RangeError);
});

test('the seed is a 32-bit hash of the day and the data version', () => {
  // (pinned: a change to the hash or to the generator would give players a different shift)
  assert.equal(seedFor('2026-12-01', 1), 105066453);
  assert.equal(seedFor('2026-12-02', 1), 627909217);
  assert.equal(seedFor('2026-12-01', 2), 1780677839);
  assert.equal(seedFor('2026-12-01', '1'), seedFor('2026-12-01', 1));
  assert.notEqual(seedFor('2026-12-01', 'v2'), seedFor('2026-12-01', 'v3'));
  for (const day of ['2026-12-01', '2026-03-08', '2027-11-07']) {
    const seed = seedFor(day, 'data-7');
    assert.ok(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff, `${day} gives ${seed}`);
  }
  for (const bad of [undefined, null, NaN, {}]) assert.throws(() => seedFor('2026-12-01', bad), TypeError);
});

test('60 different days give 60 different seeds', () => {
  const seeds = new Set();
  for (let i = 0; i < 60; i++) seeds.add(seedFor(addDays('2026-12-01', i), 1));
  assert.equal(seeds.size, 60);
  // (and so do all the days of 2026 and 2027)
  const twoYears = new Set();
  for (let day = '2026-01-01'; day < '2028-01-01'; day = addDays(day, 1)) twoYears.add(seedFor(day, 1));
  assert.equal(twoYears.size, 730);
});

test('the generator gives the same numbers for the same seed', () => {
  // (pinned: the first numbers of mulberry32 for the seeds 0 and 1)
  assert.equal(makeRng(0).next(), 0.26642920868471265);
  assert.equal(makeRng(1).next(), 0.6270739405881613);
  const a = makeRng(seedFor('2026-12-01', 1));
  const b = makeRng(seedFor('2026-12-01', 1));
  const other = makeRng(seedFor('2026-12-02', 1));
  const run = (rng) => Array.from({ length: 50 }, () => rng.next());
  const first = run(a);
  assert.deepEqual(run(b), first);
  assert.notDeepEqual(run(other), first);
  assert.ok(first.every((n) => n >= 0 && n < 1));
  assert.equal(first[0], 0.9015720887109637);
  assert.throws(() => makeRng(undefined), TypeError);
  assert.throws(() => makeRng(1.5), TypeError);
});

test('int and pick stay inside their range and reach all of it', () => {
  const rng = makeRng(2026);
  const counts = new Array(6).fill(0);
  for (let i = 0; i < 6000; i++) {
    const n = rng.int(6);
    assert.ok(Number.isInteger(n) && n >= 0 && n < 6);
    counts[n]++;
  }
  assert.ok(counts.every((count) => count > 850 && count < 1150), counts.join(' '));
  assert.equal(rng.int(1), 0);
  const list = ['pier', 'wharf', 'marina'];
  const picked = new Set();
  for (let i = 0; i < 100; i++) picked.add(rng.pick(list));
  assert.deepEqual([...picked].sort(), [...list].sort());
  for (const bad of [0, -1, 2.5, NaN, undefined]) assert.throws(() => rng.int(bad), RangeError);
  assert.throws(() => rng.pick([]), RangeError);
});

test('pickSorted gives the same picks for a shuffled input, with no repeats', () => {
  const fares = Array.from({ length: 40 }, (_, i) => ({ id: 'fare-' + String(i * 7 % 40).padStart(2, '0'), metres: 400 + i * 35 }));
  const seed = seedFor('2026-12-01', 1);
  const picks = pickSorted(fares, makeRng(seed), 6, (fare) => fare.id);
  assert.equal(picks.length, 6);
  assert.equal(new Set(picks.map((fare) => fare.id)).size, 6);
  assert.ok(picks.every((fare) => fares.includes(fare)));
  for (let order = 1; order <= 25; order++) {
    const loaded = shuffled(fares, order);
    assert.notDeepEqual(loaded, fares);
    assert.deepEqual(pickSorted(loaded, makeRng(seed), 6, (fare) => fare.id), picks, 'load order ' + order);
  }
  assert.deepEqual(pickSorted([...fares].reverse(), makeRng(seed), 6, (fare) => fare.id), picks);
  // (another day picks another set)
  const tomorrow = pickSorted(fares, makeRng(seedFor('2026-12-02', 1)), 6, (fare) => fare.id);
  assert.notDeepEqual(tomorrow, picks);
});

test('pickSorted leaves the input alone and handles short lists', () => {
  const list = ['d', 'a', 'c', 'b', 'e'];
  const copy = [...list];
  // (pinned, like the seed: another way to draw would give players a different shift)
  assert.deepEqual(pickSorted(list, makeRng(5), 3), ['d', 'e', 'c']);
  const all = pickSorted(list, makeRng(5), 9);
  assert.deepEqual(list, copy);
  assert.deepEqual([...all].sort(), [...list].sort());
  assert.deepEqual(pickSorted(list, makeRng(5), 0), []);
  assert.deepEqual(pickSorted([], makeRng(5), 3), []);
  assert.deepEqual(pickSorted(list, makeRng(5), 3), pickSorted(new Set(copy.reverse()), makeRng(5), 3));
  // (number keys sort as text; the order is still the same on every device)
  const numbers = pickSorted([10, 9, 100, 1], makeRng(5), 4);
  assert.deepEqual(pickSorted([1, 100, 9, 10], makeRng(5), 4), numbers);
  assert.throws(() => pickSorted(list, makeRng(5), -1), RangeError);
  assert.throws(() => pickSorted(list, makeRng(5), 1.5), RangeError);
  // (two items with one key: the picks would depend on the load order, so it is refused)
  assert.throws(() => pickSorted([{ id: 'a' }, { id: 'a' }], makeRng(5), 1, (item) => item.id), /share the key "a"/);
});

test('the same day gives the same seed and the same picks in separate processes', () => {
  const day = '2026-12-01';
  const races = ['embarcadero-sprint', 'lombard-descent', 'marina-loop', 'presidio-climb', 'ballpark-dash', 'coit-circuit', 'pier-39-slalom'];
  const script = (order) => `
    import { dayKey, seedFor, makeRng, pickSorted } from ${dayUrl};
    const day = dayKey(Date.parse('2026-12-01T20:00:00Z'));
    const seed = seedFor(day, 'data-7');
    const rng = makeRng(seed);
    const picks = pickSorted(${JSON.stringify(order)}, rng, 3);
    console.log(JSON.stringify({ pid: process.pid, day, seed, picks, next: [rng.next(), rng.next(), rng.int(1000)] }));`;
  const first = inChild(script(races), 'Asia/Tokyo');
  const second = inChild(script(shuffled(races, 9)), 'Pacific/Pago_Pago');
  assert.notEqual(first.pid, second.pid);
  assert.notEqual(first.pid, process.pid);
  const { pid: _a, ...one } = first;
  const { pid: _b, ...two } = second;
  assert.deepEqual(one, two);
  // (and this process agrees with both)
  const rng = makeRng(seedFor(day, 'data-7'));
  const here = { day, seed: seedFor(day, 'data-7'), picks: pickSorted(races, rng, 3), next: [rng.next(), rng.next(), rng.int(1000)] };
  assert.deepEqual(one, here);
  assert.equal(one.picks.length, 3);
});
