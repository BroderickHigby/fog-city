// The next race right after the finish: node --test waterfront/phone-race/next.spec-node.mjs
// The owner's wish of December 25: "as soon as they finish a race, let's get them on another race". These tests came before the code.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FILES, readPhoneRace } from './data/read.mjs';
import { createNext, NEXT } from './next.mjs';
import { createPhoneRace, DT, HZ } from './race.mjs';

const wait = (it, seconds) => { let starts = 0; for (let i = 0; i < Math.round(seconds * HZ); i++) if (it.step(DT)) starts++; return starts; };

test('the next race begins by itself after eight seconds, once', () => {
  const it = createNext(); assert.equal(wait(it, 20), 0, 'before a finish nothing begins');
  it.begin(); assert.equal(NEXT.seconds, 8); assert.equal(wait(it, 7.8), 0); assert.ok(it.part > .95 && it.part < 1, 'the button is almost full'); assert.equal(wait(it, .4), 1); assert.equal(wait(it, 30), 0);
});

test('a tap stops the countdown, and then it waits for the button', () => {
  const it = createNext(); it.begin(); wait(it, 3); it.stay(); assert.equal(it.part, 0); assert.equal(wait(it, 60), 0);
  it.begin(); assert.equal(wait(it, 8.2), 1, 'after the race after it again by itself');
});

test('after a race that nobody touched it waits: a phone on the table does not race all night', () => {
  const it = createNext(); it.begin({ alone: true }); assert.equal(it.part, 0); assert.equal(wait(it, 60), 0);
});

test('a thumb that is still on Gas at the finish does not press the button', () => {
  const it = createNext(); it.begin(); assert.equal(it.open, false); wait(it, NEXT.deaf - .1); assert.equal(it.open, false); wait(it, .2); assert.equal(it.open, true);
});

const [pack, boundary, street, race] = FILES.map((name, i) => { const b = readFileSync(new URL(`./data/${name}`, import.meta.url)); return i ? JSON.parse(b) : new Uint8Array(b); });
const data = readPhoneRace({ pack, boundary, street, race });

test('the next race has other drivers and another order; Dax is in every one', () => {
  const it = createPhoneRace(data), seen = new Set(); let before = [];
  for (let i = 0; i < 10; i++) {
    const ids = it.rivals.map((r) => r.entry.id), front = [...it.rivals].sort((a, b) => a.slot - b.slot).map((r) => r.entry.id);
    assert.equal(new Set(ids).size, 5); assert.ok(ids.includes('dax')); assert.deepEqual(it.entries.map((e) => e.id), ids);
    assert.deepEqual(ids.filter((id) => id !== 'dax' && before.includes(id)), [], `race ${i + 1} has a driver of the race before it`);
    assert.ok(it.rivals.every((r) => r.entry.drive.brake >= 12), 'all of them brake as late as the player');
    for (const id of ids) seen.add(id); before = ids; assert.equal(it.back, i % 2 === 1); it.again(!it.back); assert.notDeepEqual([...it.rivals].sort((a, b) => a.slot - b.slot).map((r) => r.entry.id), front);
  }
  assert.ok(seen.size >= 18, `${seen.size} drivers in ten races`);
  const ids = it.rivals.map((r) => r.entry.id); it.grid(); assert.deepEqual(it.rivals.map((r) => r.entry.id), ids, 'back to the menu: the same cars stay on the street');
});

test('every finishing time is a driven one, and the rivals behind the player come in while the card shows', () => {
  const it = createPhoneRace(data, { seed: 3, pace: .9 }); it.start(); assert.deepEqual(it.times, []);
  while (it.phase !== 'done') it.step(it.autopilot());
  const first = it.times; assert.equal(first.length, it.place); assert.equal(first.at(-1).id, 'me'); assert.equal(first.at(-1).seconds, it.seconds);
  for (let i = 0; i < 40 * HZ; i++) it.step(it.autopilot());
  const all = it.times; assert.equal(all.length, 6); assert.deepEqual(all.slice(0, first.length), first); assert.ok(all.every((r, i) => !i || r.seconds >= all[i - 1].seconds));
  assert.ok(all.at(-1).seconds < it.seconds + 40 && all.every((r) => r.seconds > 60)); it.again(true); assert.deepEqual(it.times, []);
});
