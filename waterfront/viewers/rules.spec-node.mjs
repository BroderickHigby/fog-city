// The coin viewer's rules: the bearings, the guide's pick (the middle of the view, one name at a time), the
// wrong-name odds with a seeded random, the flag judge (5 s, right and wrong flags), the score, the pay and the XP.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { LANDMARKS, VIEWERS, marksOf, viewerById } from './places.mjs';
import {
  DWELL_TICKS, FIRST_LOOK, FLAG_TICKS, GUIDE, HOLD_TICKS, IDLE_TICKS, LINES, LOOK_TICKS, MAX_TOL, MIN_TOL, NAMED_TO_PAY, POINTS, RIGHT_RUN,
  CLAIM_MAX, aimAt, bearingTo, claimLines, claimsFor, coinId, compass, endLine, fill, flagLook, leaveLook, lineId, lookResult, nextRandom, payOf,
  prepareSight, secondsLeft, flagLeft, seedOf, SHORT, startLook, stepLook, turn, viewBearing, wrongName, wrongNext, xpOf,
} from './rules.mjs';

const DEG = Math.PI / 180;
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;
const sightOf = (id) => { const v = viewerById(id); return prepareSight(v, marksOf(v)); };
const look = (id, opts = {}) => { const v = viewerById(id); return startLook({ viewer: v, sight: prepareSight(v, marksOf(v)), all: LANDMARKS, serial: 1, seed: 7, ...opts }); };
/** Rest the view on bearing b for n ticks, a tick at a time; what was said. */
function rest(l, b, n) { const out = []; for (let i = 0; i < n; i++) out.push(...stepLook(l, 1, b)); return out; }

test('bearings: compass radians in the game\'s frame (+x east, +z south)', () => {
  assert.ok(near(bearingTo(0, 0, 0, -10), 0));
  assert.ok(near(bearingTo(0, 0, 10, 0), Math.PI / 2));
  assert.ok(near(bearingTo(0, 0, 0, 10), Math.PI));
  assert.ok(near(bearingTo(0, 0, -10, 0), 3 * Math.PI / 2));
  assert.ok(near(turn(350 * DEG, 10 * DEG), 20 * DEG));
  assert.ok(near(turn(10 * DEG, 350 * DEG), -20 * DEG));
  assert.ok(near(viewBearing(0, -1), 0) && near(viewBearing(1, 0), Math.PI / 2));
  assert.equal(viewBearing(0, 0), null);
  assert.deepEqual([0, 45, 90, 180, 270, 337].map((d) => compass(d * DEG)), ['N', 'NE', 'E', 'S', 'W', 'NW']);
  // from Coit Tower's telescope the Golden Gate Bridge is west-northwest, the Pyramid south-southeast
  const coit = Object.fromEntries(sightOf('coit').map((m) => [m.id, m]));
  assert.ok(Math.abs(coit.goldenGate.b / DEG - 287) < 1, String(coit.goldenGate.b / DEG));
  assert.ok(Math.abs(coit.pyramid.b / DEG - 158) < 1);
  // a landmark's width: at least 8 degrees, wider for something wide and near, at most 25
  for (const v of VIEWERS) for (const m of sightOf(v.id)) assert.ok(m.tol >= MIN_TOL && m.tol <= MAX_TOL + 1e-9, v.id + ' ' + m.id);
  const grand = Object.fromEntries(sightOf('grandview').map((m) => [m.id, m]));
  assert.ok(near(grand.ggPark.tol, MAX_TOL) && near(grand.sutro.tol, MIN_TOL)); // (the park below fills the view; the tower is a mast)
});

test('the guide\'s pick: the landmark nearest the middle of the view, within its width', () => {
  for (const v of VIEWERS) {
    const sight = sightOf(v.id);
    for (const m of sight) assert.equal(aimAt(sight, m.b)?.id, m.id, v.id + ' points at ' + m.id);
  }
  // between two landmarks, the nearer the middle
  const sight = sightOf('coit'), gg = sight.find((m) => m.id === 'goldenGate'), hd = sight.find((m) => m.id === 'headlands');
  assert.equal(aimAt(sight, gg.b + 0.4 * turn(gg.b, hd.b))?.id, 'goldenGate');
  assert.equal(aimAt(sight, gg.b + 0.6 * turn(gg.b, hd.b))?.id, 'headlands');
  assert.equal(aimAt(sight, null), null);
  assert.equal(aimAt(sight, NaN), null);
  // due east from Coit Tower there is open bay and no landmark of the list
  assert.equal(aimAt(sight, 90 * DEG), null);
});

test('one name at a time: the view rests half a second, each landmark is named once, never while a name is open', () => {
  const l = look('coit');
  const [a, b] = l.sight;
  assert.equal(rest(l, a.b, DWELL_TICKS).length, 0, 'not before the view rests');
  const said = rest(l, a.b, 1);
  assert.equal(said.length, 1);
  assert.equal(said[0].type, 'claim');
  assert.equal(l.claim.id, a.id);
  // turning to the next landmark while the name is open names nothing new
  assert.equal(rest(l, b.b, FLAG_TICKS - 2).filter((s) => s.type === 'claim').length, 0);
  // the 5 s run out: the name stands, and the landmark in view is named next
  const next = rest(l, b.b, 3);
  assert.equal(next.length, 2, JSON.stringify(next));
  assert.ok(['kept', 'missed'].includes(next[0].type));
  assert.equal(next[1].type, 'claim');
  assert.equal(l.claim.id, b.id);
  // back to the first: named once a look
  rest(l, a.b, FLAG_TICKS + DWELL_TICKS + 5);
  assert.equal(l.named.filter((id) => id === a.id).length, 1);
  assert.equal(l.claim, null);
});

test('the wrong-name odds: one in 4 with a seeded random, never two in a row, never six right in a row', () => {
  const holder = { rng: seedOf('odds') }, odds = { wrongs: 0, rights: 0, last: false, fixed: null };
  let wrongs = 0, run = 0, maxRun = 0, prev = false;
  const N = 20000;
  for (let i = 0; i < N; i++) {
    const w = wrongNext(odds, holder);
    assert.ok(!(w && prev), 'two wrong in a row at ' + i);
    run = w ? 0 : run + 1;
    maxRun = Math.max(maxRun, run);
    wrongs += w ? 1 : 0;
    prev = w;
  }
  assert.ok(Math.abs(wrongs / N - 0.25) < 0.015, 'rate ' + wrongs / N);
  assert.ok(maxRun <= RIGHT_RUN, 'right in a row ' + maxRun);
  // the same seed, the same answers
  const again = (seed) => { const h = { rng: seed }, o = { wrongs: 0, rights: 0, last: false, fixed: null }; return Array.from({ length: 40 }, () => wrongNext(o, h)); };
  assert.deepEqual(again(99), again(99));
  assert.notDeepEqual(again(99), again(100));
  // the first look ever: the second name is wrong
  const first = { wrongs: 0, rights: 0, last: false, fixed: [...FIRST_LOOK] };
  assert.deepEqual(Array.from({ length: 4 }, () => wrongNext(first, holder)), [false, true, false, false]);
  // the random stays in [0, 1)
  const h = { rng: 1 };
  for (let i = 0; i < 1000; i++) { const r = nextRandom(h); assert.ok(r >= 0 && r < 1); }
});

test('a wrong name is never the right one: another landmark of the same kind, or one of its made-up names', () => {
  const holder = { rng: 5 };
  let swaps = 0, fakes = 0;
  for (let i = 0; i < 400; i++) for (const m of LANDMARKS) {
    const w = wrongName(m, LANDMARKS, holder);
    assert.notEqual(w.name, m.name);
    if (w.as) {
      swaps++;
      const o = LANDMARKS.find((x) => x.id === w.as);
      assert.equal(o.kind, m.kind);
      assert.equal(o.name, w.name);
    } else { fakes++; assert.ok(m.fakes.includes(w.name)); }
  }
  assert.ok(swaps > 3000 && fakes > 3000, swaps + ' ' + fakes);
  // a kind of one (the street, the beach, the park): made-up names only
  const lombard = LANDMARKS.find((m) => m.id === 'lombard');
  for (let i = 0; i < 50; i++) assert.equal(wrongName(lombard, LANDMARKS, holder).as, null);
});

/** A look at `id` that names the landmarks in order, flagging by `flag(claim)` at `at` ticks into each name. */
function play(id, { seed = 7, flag = () => false, at = 60, firstEver = false, first = false } = {}) {
  const l = look(id, { seed, firstEver, first });
  const said = [];
  for (const m of l.sight) {
    if (l.done) break;
    said.push(...rest(l, m.b, DWELL_TICKS + 1));
    if (l.claim?.id !== m.id) continue;
    said.push(...rest(l, m.b, at));
    if (flag(l.claim)) said.push(...flagLook(l));
    said.push(...rest(l, m.b, FLAG_TICKS + HOLD_TICKS));
  }
  while (!l.done) said.push(...stepLook(l, 60, null));
  return { l, said, r: lookResult(l) };
}

test('the flag judge: a wrong name flagged in 5 s scores, a right one flagged costs, a miss lets the guide go on', () => {
  // flag every wrong name: all caught, nothing missed
  const sharp = play('twin', { flag: (c) => c.wrong });
  const wrongs = sharp.said.filter((x) => x.type === 'claim' && x.wrong).length;
  assert.ok(wrongs >= 1 && sharp.r.caught === wrongs, JSON.stringify(sharp.r));
  assert.equal(sharp.r.missed, 0);
  assert.equal(sharp.r.falseFlags, 0);
  const caught = sharp.said.find((s) => s.type === 'caught');
  assert.equal(fill(LINES.caught, caught.name), 'You\'re absolutely right! ' + caught.name.charAt(0).toUpperCase() + caught.name.slice(1) + '.');
  // flag nothing: every wrong name is a miss, and the guide named on regardless
  const lazy = play('twin');
  assert.equal(lazy.r.caught, 0);
  assert.equal(lazy.r.missed, sharp.r.caught);
  assert.equal(lazy.r.named, sharp.r.named);
  // flag every name: the right ones cost
  const jumpy = play('twin', { flag: () => true });
  assert.equal(jumpy.r.falseFlags + jumpy.r.caught, jumpy.r.named);
  assert.ok(jumpy.said.some((s) => s.type === 'falseFlag'));
  // too late: after the 5 s there is nothing to flag
  const late = look('coit', { seed: 3 });
  rest(late, late.sight[0].b, DWELL_TICKS + 1);
  rest(late, late.sight[0].b, FLAG_TICKS + 1);
  assert.deepEqual(flagLook(late).map((s) => s.type), ['nothing']);
  assert.equal(late.line, LINES.nothing);
  assert.deepEqual(flagLook(late), [], 'the same line twice says nothing new');
  // one press is one flag: a second press within a second is the same press
  const twice = look('coit', { seed: 3 });
  rest(twice, twice.sight[0].b, DWELL_TICKS + 1);
  assert.equal(flagLook(twice).length, 1);
  assert.deepEqual(flagLook(twice), []);
  // the scores
  assert.equal(sharp.r.score, sharp.r.kept * POINTS.kept + sharp.r.caught * POINTS.caught);
  assert.ok(sharp.r.score > lazy.r.score && lazy.r.score >= 0 && jumpy.r.score >= 0);
});

test('the first look ever: the second name is the wrong one', () => {
  const { said } = play('coit', { firstEver: true });
  const claims = said.filter((s) => s.type === 'claim');
  assert.deepEqual(claims.slice(0, 4).map((c) => c.wrong), [false, true, false, false]);
});

test('the clock: 25 cents buys a minute; the look ends when the view is all named, or unpaid when the player walks off', () => {
  const l = look('twin');
  assert.equal(secondsLeft(l), 60);
  assert.equal(l.line, LINES.hello);
  // on nothing for 4 s: pan
  const pan = rest(l, 135 * DEG, IDLE_TICKS);
  assert.deepEqual(pan.map((s) => s.type), ['pan']);
  assert.equal(l.line, LINES.pan);
  const ended = [];
  for (let t = 0; t < LOOK_TICKS && !l.done; t += 30) ended.push(...stepLook(l, 30, null));
  assert.equal(l.done, 'time');
  assert.deepEqual(ended.at(-1), { type: 'end', reason: 'time', paid: false });
  assert.equal(l.line, LINES.unpaid, 'no names heard: no pay');
  assert.equal(lookResult(l).cents, 0);
  assert.deepEqual(stepLook(l, 60, 0), [], 'an ended look says nothing more');
  // Coit Tower's 7 landmarks named in well under a minute: the look ends there, paid
  const all = play('coit');
  assert.equal(all.r.reason, 'all');
  assert.ok(all.l.t < LOOK_TICKS);
  assert.equal(all.r.named, 7);
  assert.equal(all.l.line, LINES.all);
  assert.ok(all.r.paid && all.r.cents >= 300);
  // walking off: unpaid, whatever was named, and nothing said about it
  const off = look('coit');
  rest(off, off.sight[0].b, DWELL_TICKS + 1);
  const wasWrong = off.claim.wrong, before = off.line;
  assert.deepEqual(leaveLook(off).map((s) => s.type), [wasWrong ? 'missed' : 'kept', 'end']);
  assert.deepEqual(leaveLook(off), [], 'the second leave says nothing');
  const r = lookResult(off);
  assert.equal(r.reason, 'left');
  assert.equal(r.paid, false);
  assert.equal(r.cents, 0);
  assert.equal(off.line, before, 'no last word');
  // two names only: no pay, unless the wrong one was caught (the first look ever: its second name is the wrong one)
  const two = (flag) => {
    const l2 = look('coit', { firstEver: true });
    rest(l2, l2.sight[0].b, DWELL_TICKS + 1 + FLAG_TICKS);
    rest(l2, l2.sight[1].b, DWELL_TICKS + 1);
    assert.equal(l2.claim?.wrong, true);
    if (flag) assert.equal(flagLook(l2)[0]?.type, 'caught');
    for (let t = 0; t < LOOK_TICKS && !l2.done; t += 30) stepLook(l2, 30, null);
    return { l2, r2: lookResult(l2) };
  };
  const caughtOne = two(true), heardTwo = two(false);
  assert.equal(caughtOne.r2.named, 2);
  assert.ok(caughtOne.r2.paid && caughtOne.r2.cents === payOf(1 + POINTS.caught, false), 'a wrong name caught: paid');
  assert.equal(caughtOne.l2.line, LINES.time);
  assert.equal(heardTwo.r2.paid, false);
  assert.equal(heardTwo.r2.cents, 0);
  assert.equal(heardTwo.l2.line, LINES.few, 'two names heard and none caught: no pay');
  assert.equal(endLine(heardTwo.r2), 'Fewer than 3 names heard and none caught: no pay.');
  assert.equal(lookResult(look('coit')), null, 'a look still going comes to nothing yet');
  // the flag's bar: full when the name is said, empty when the 5 s are over
  const bar = look('coit');
  rest(bar, bar.sight[0].b, DWELL_TICKS + 1);
  assert.ok(flagLeft(bar) > 0.99);
  rest(bar, bar.sight[0].b, FLAG_TICKS / 2);
  assert.ok(Math.abs(flagLeft(bar) - 0.5) < 0.01);
});

test('the pay and the XP: $3 to $12, 30 to 200 XP; the first paid look at a viewer pays more', () => {
  for (let s = 0; s <= 60; s++) for (const first of [false, true]) {
    const c = payOf(s, first), x = xpOf(s, first);
    assert.ok(c >= 300 && c <= 1200 && Number.isSafeInteger(c), s + ' ' + c);
    assert.ok(x >= 30 && x <= 200 && Number.isSafeInteger(x), s + ' ' + x);
    assert.ok(payOf(s, true) > payOf(s, false) || payOf(s, false) === 1200);
  }
  assert.equal(payOf(0, false), 300);
  assert.equal(payOf(10, false), 700);
  assert.equal(payOf(10, true), 1100);
  assert.equal(payOf(-5, false), 300);
  assert.equal(xpOf(0, false), 30);
  assert.equal(xpOf(10, true), 150);
  // a whole look: the pay follows the score; the first look pays more
  const a = play('twin', { flag: (c) => c.wrong }), b = play('twin', { flag: (c) => c.wrong, first: true });
  assert.equal(a.r.cents, payOf(a.r.score, false));
  assert.equal(b.r.cents, payOf(b.r.score, true));
  assert.ok(b.r.cents > a.r.cents && b.r.xp > a.r.xp && b.r.first && !a.r.first);
  assert.equal(lineId('twin', 12), 'viewer:twin-12');
  assert.equal(coinId('twin', 12), 'viewer:twin-12-coin');
  assert.equal(a.r.id, 'viewer:twin-1');
  // the same seed and the same turns: the same look
  assert.deepEqual(play('alamo', { seed: 11 }).r, play('alamo', { seed: 11 }).r);
  assert.ok(NAMED_TO_PAY === 3);
});

test('the lines: short enough for one line on the card, and the guide is the invented one from the name parts', () => {
  // (a name line fits the card's two lines: a long name takes the shorter lines only; checked on the card in the sandbox)
  for (const m of LANDMARKS) for (const n of [m.name, ...m.fakes]) {
    const lines = claimsFor(n);
    assert.ok(lines.length >= 2, n + ': ' + lines.length + ' lines');
    for (const c of lines) assert.ok(fill(c, n).length <= CLAIM_MAX, fill(c, n));
  }
  assert.equal(claimsFor('Alcatraz').length, claimLines().length);
  for (const line of Object.values(LINES)) assert.ok(line.length <= 64, line);
  // a phone's one line: short lines, and a name said as the name alone
  assert.deepEqual(Object.keys(SHORT).sort(), Object.keys(LINES).sort());
  for (const line of Object.values(SHORT)) assert.ok(fill(line, 'Coit Tower').length <= 34, line);
  const named = look('coit', { seed: 3 });
  rest(named, named.sight[0].b, DWELL_TICKS + 1);
  assert.equal(named.short, named.claim.said.charAt(0).toUpperCase() + named.claim.said.slice(1) + '.');
  assert.ok(named.line.includes(named.claim.said));
  for (const c of claimLines()) assert.ok(c.includes('{name}') || c.includes('{Name}'), c);
  assert.equal(fill('{Name}. I\'m certain.', 'the Bay Bridge'), 'The Bay Bridge. I\'m certain.');
  // CupolaMind: head "cupola" and tail "mind-c" (camel glue) of content/name-parts.json, not a banned pair
  const parts = JSON.parse(readFileSync(new URL('../../content/name-parts.json', import.meta.url), 'utf8')).pools;
  const head = parts.startupHead.find((p) => p.id === 'cupola'), tail = parts.startupTail.find((p) => p.id === 'mind-c');
  assert.equal(head.text + tail.text, GUIDE);
  assert.equal(tail.glue, 'camel');
  const banned = JSON.parse(readFileSync(new URL('../../content/banned-pairs.json', import.meta.url), 'utf8')).pairs;
  assert.equal(banned.some((p) => p.kind === 'startup' && p.a === 'cupola' && p.b === 'mind-c'), false);
  // the end note: caught, missed, one miss told right
  const r = { paid: true, caught: 2, missed: 1, falseFlags: 1, misses: [{ said: 'Pelican Island', name: 'Alcatraz' }] };
  assert.equal(endLine(r), '2 caught \u00b7 1 missed \u00b7 1 wrong flag. Missed: \u201cPelican Island\u201d was Alcatraz.');
});
