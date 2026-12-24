// The mixer's rules: the call clock, sight by weather, the pay and XP, the result and the clock text.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CAB_MAX_M, PAY, RUN_MS, WALK_MS, PAY_LEAST, PAY_MOST, SIGHT, STEP_S, STEPS_PER_S, clockFor, clockText, payFor, resultOf, sightFor, tierOf, weatherLine } from './rules.mjs';

test('sight by weather: fog 6 m, low light 9 m, clear 14 m; an unknown weather counts as clear', () => {
  assert.equal(sightFor('fog'), 6);
  for (const w of ['dusk', 'blue-hour', 'night']) assert.equal(sightFor(w), 9);
  for (const w of ['clear', 'morning', undefined, 'storm']) assert.equal(sightFor(w), 14);
  assert.deepEqual(Object.keys(SIGHT).sort(), ['blue-hour', 'clear', 'dusk', 'fog', 'morning', 'night']);
  assert.match(weatherLine('fog'), /Fog.*20 ft/);
  assert.match(weatherLine('night'), /30 ft/);
  assert.match(weatherLine('clear'), /50 ft/);
  assert.equal(STEP_S * STEPS_PER_S, 1);
});

test('the call clock: 35 s and 0.55 s a metre, in 5 s steps, 60 to 120 s: the walk to the cab and time to spare', () => {
  assert.equal(clockFor(114.5), 100); // (the cab on Laguna St)
  assert.equal(clockFor(0), 60);
  assert.equal(clockFor(20), 60);
  assert.equal(clockFor(60), 70);
  assert.equal(clockFor(CAB_MAX_M), 120);
  assert.equal(clockFor(1000), 120);
  for (let m = 0; m <= 220; m += 7) { const c = clockFor(m); assert.ok(c % 5 === 0 && c >= 60 && c <= 120, String(m)); }
  // (a longer walk never gets a shorter clock, and walking the straight line at the game's pace leaves 30 s or more)
  for (let m = 1; m <= 220; m++) assert.ok(clockFor(m) >= clockFor(m - 1));
  for (let m = 0; m <= CAB_MAX_M; m++) assert.ok(clockFor(m) - m / WALK_MS >= 30, String(m));
  assert.ok(RUN_MS > 3 * WALK_MS);
});

test('pay: unseen $50 to $80, seen $35 to $55, one corner $25 to $40, two $20 to $30; nothing when not out', () => {
  assert.deepEqual(payFor({ escaped: true, cornered: 0, spotted: 0, seconds: 0, clock: 90 }), { cents: 8000, xp: 250 });
  assert.deepEqual(payFor({ escaped: true, cornered: 0, spotted: 0, seconds: 90, clock: 90 }), { cents: 5000, xp: 150 });
  assert.deepEqual(payFor({ escaped: true, cornered: 0, spotted: 0, seconds: 45, clock: 90 }), { cents: 6500, xp: 200 });
  assert.deepEqual(payFor({ escaped: true, cornered: 0, spotted: 2, seconds: 45, clock: 90 }), { cents: 4500, xp: 130 });
  assert.deepEqual(payFor({ escaped: true, cornered: 1, spotted: 2, seconds: 45, clock: 90 }), { cents: 3300, xp: 90 });
  assert.deepEqual(payFor({ escaped: true, cornered: 2, spotted: 0, seconds: 45, clock: 90 }), { cents: 2500, xp: 65 });
  assert.deepEqual(payFor({ escaped: true, cornered: 3, seconds: 45, clock: 90 }), { cents: 0, xp: 0 });
  assert.deepEqual(payFor({ escaped: false, cornered: 0, seconds: 45, clock: 90 }), { cents: 0, xp: 0 });
  assert.deepEqual([[0, 0], [0, 1], [0, 9], [1, 0], [1, 4], [2, 0], [5, 0]].map(([c, sp]) => tierOf(c, sp)), [0, 1, 1, 2, 2, 3, 3]);
  for (let tier = 0; tier < PAY.length; tier++) {
    const [cornered, spotted] = [[0, 0], [0, 1], [1, 1], [2, 1]][tier];
    let last = Infinity;
    for (let s = 0; s <= 100; s += 0.7) {
      const p = payFor({ escaped: true, cornered, spotted, seconds: s, clock: 100 });
      assert.ok(p.cents % 100 === 0 && p.cents >= PAY_LEAST && p.cents <= PAY_MOST, tier + ' ' + s);
      assert.ok(p.xp >= 50 && p.xp <= 250);
      assert.ok(p.cents <= last); // (slower never pays more)
      last = p.cents;
    }
  }
  // (a better tier always pays more, at any time)
  for (let s = 0; s <= 90; s += 3) {
    const p = [[0, 0], [0, 1], [1, 1], [2, 1]].map(([cornered, spotted]) => payFor({ escaped: true, cornered, spotted, seconds: s, clock: 90 }));
    for (let k = 1; k < p.length; k++) assert.ok(p[k - 1].cents > p[k].cents && p[k - 1].xp > p[k].xp, s + ' ' + k);
  }
});

test('the result: the wallet line id, unseen, clean or cornered, a last line and a title', () => {
  const unseen = resultOf({ serial: 4, how: 'escaped', cornered: 0, spotted: 0, seconds: 41.26, clock: 90, u: 0.2 });
  assert.equal(unseen.id, 'mixer:4');
  assert.equal(unseen.escaped, true);
  assert.equal(unseen.clean, true);
  assert.equal(unseen.unseen, true);
  assert.equal(unseen.seconds, 41.3);
  assert.equal(unseen.cents, 6600); // ($50 and 54 % of $30, to the dollar)
  assert.equal(unseen.title, 'Out unseen in 0:42');
  assert.ok(unseen.line.length > 0);
  const seen = resultOf({ serial: 5, how: 'escaped', cornered: 0, spotted: 2, seconds: 60, clock: 90 });
  assert.equal(seen.clean, true);
  assert.equal(seen.unseen, false);
  assert.equal(seen.title, 'Out in 1:00, spotted twice');
  const once = resultOf({ serial: 5, how: 'escaped', cornered: 1, spotted: 2, seconds: 60, clock: 90 });
  assert.equal(once.clean, false);
  assert.equal(once.title, 'Out in 1:00, cornered once');
  const caught = resultOf({ serial: 6, how: 'caught', cornered: 3, seconds: 30, clock: 90 });
  assert.equal(caught.escaped, false);
  assert.equal(caught.cents, 0);
  assert.equal(caught.xp, 0);
  assert.equal(caught.line, "You're in a quick sync now.");
  for (const how of ['late', 'left']) {
    const r = resultOf({ serial: 7, how, cornered: 0, seconds: 90, clock: 90 });
    assert.equal(r.cents, 0);
    assert.ok(r.line.length > 0 && r.title.length > 0);
  }
});

test('the card says a thing once: the last line has no word of the title', () => {
  const words = (s) => s.toLowerCase().match(/[a-z]{4,}/g) ?? [];
  for (const how of ['escaped', 'caught', 'late', 'left']) for (const cornered of [0, 1, 2]) for (const spotted of [0, 1, 2]) for (const u of [0, 0.4, 0.99]) {
    const r = resultOf({ serial: 1, how, cornered, spotted, seconds: 60, clock: 90, u }), title = new Set(words(r.title));
    assert.deepEqual(words(r.line).filter((w) => title.has(w)), [], r.title + ' / ' + r.line);
  }
});

test('clock text: m:ss, counting up to the next whole second', () => {
  assert.equal(clockText(90), '1:30');
  assert.equal(clockText(89.2), '1:30');
  assert.equal(clockText(5), '0:05');
  assert.equal(clockText(0), '0:00');
  assert.equal(clockText(-3), '0:00');
});
