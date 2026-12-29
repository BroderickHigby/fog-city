// Issue 717: who Dax is, what he wants and what to do about him, when he talks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDaxIntro, MEET, ROLE_LINES, INTRO_LINES } from './dax-intro.mjs';
import { LINES } from './state.mjs';
import { gameLines, lineId } from '../voices/lines.mjs';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

test('his first lines say who he is: in a race what to do, on the street what he wants', () => {
  const d = createDaxIntro(memory());
  assert.match(d.role('a', 'racing'), /^Robot-car billionaire · beat him to the line$/);
  assert.equal(d.role('b', 'countdown'), ROLE_LINES.race);
  assert.equal(d.role('c', 'grid'), ROLE_LINES.race);
  assert.match(d.role('d', 'idle'), /^Robot-car billionaire · wants robots driving every car$/);
  assert.equal(d.role('e', 'result'), ROLE_LINES.street);
});

test('one caption counts once and keeps its line while it stands', () => {
  const d = createDaxIntro(memory());
  for (let i = 0; i < 20; i++) assert.equal(d.role('same', 'racing'), ROLE_LINES.race);
  assert.equal(d.info().met, 1);
});

test(`after ${MEET} of his lines only the name shows again, also on a later visit`, () => {
  const store = memory();
  const d = createDaxIntro(store);
  for (let i = 0; i < MEET; i++) assert.notEqual(d.role('line ' + i, 'racing'), '');
  assert.equal(d.role('one more', 'racing'), '');
  assert.equal(createDaxIntro(store).role('next visit', 'idle'), '');
  // (counted across visits: three now, two next time)
  const s2 = memory(), a = createDaxIntro(s2);
  for (let i = 0; i < 3; i++) a.role('x' + i, 'idle');
  const b = createDaxIntro(s2);
  assert.notEqual(b.role('y0', 'idle'), ''); assert.notEqual(b.role('y1', 'idle'), ''); assert.equal(b.role('y2', 'idle'), '');
});

test('he introduces himself once, with the $1,000 only while the finish pays it', () => {
  const store = memory();
  const d = createDaxIntro(store);
  const first = d.intro(true);
  assert.equal(first, INTRO_LINES.paid);
  assert.match(first, /^I'm Dax\./); assert.match(first, /robots/i); assert.match(first, /grand/);
  assert.equal(d.intro(true), null);
  assert.equal(createDaxIntro(store).intro(true), null);
  const free = createDaxIntro(memory()).intro(false);
  assert.equal(free, INTRO_LINES.free);
  assert.doesNotMatch(free, /grand|thousand|\$/i);
  // (the race car of the opening race is no cab: no line about a cab)
  for (const t of Object.values(INTRO_LINES)) assert.doesNotMatch(t, /\b(cab|cabbie|taxi)\b/i);
});

test('his introduction is one of his lines, so it gets recorded with the rest', () => {
  const dax = new Set(gameLines().filter((l) => l.speaker === 'Dax').map((l) => l.id));
  for (const t of LINES.intro) assert.ok(dax.has(lineId(t)), t);
});

test('no storage, or damaged storage: he is met as new, and nothing throws', () => {
  assert.equal(createDaxIntro(null).role('a', 'idle'), ROLE_LINES.street);
  const bad = { getItem: () => '{not json', setItem: () => { throw new Error('full'); } };
  const d = createDaxIntro(bad);
  assert.equal(d.role('a', 'racing'), ROLE_LINES.race);
  assert.equal(d.intro(true), INTRO_LINES.paid);
});
