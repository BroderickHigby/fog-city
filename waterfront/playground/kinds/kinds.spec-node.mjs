// Every kind in the registry and every challenge of the Playground meets the kind interface (README.md). No
// world and no roads, so it is fast: it catches what one kind's own spec cannot see, a slip in the merge of
// several kinds (a glyph or an id used twice, a district not listed, a challenge under another kind's name).
import assert from 'node:assert/strict';
import test from 'node:test';
import { KIND_LIST, KINDS, RULES, KIND_CHALLENGES } from './index.mjs';
import { ALL_CHALLENGES, ALL_DISTRICTS, CHALLENGES, MORE_DISTRICTS } from '../challenges.mjs';

// (the Playground's own run rules share RULES with the kinds' rules, which sit under the kind ids)
const OWN_RULES = ['markerReach', 'markerSpeed', 'rearm', 'countdown'];
const FLAGS = ['placed', 'countsUp', 'snaps'];

/** A 2D context that takes every call and counts the ones that draw. */
function fakeCanvas() {
  const drawn = { fill: 0, stroke: 0, fillRect: 0, strokeRect: 0, fillText: 0 };
  const g = new Proxy({}, {
    get(target, key) {
      if (key in target) return target[key];
      return (...args) => { if (key in drawn) drawn[key]++; void args; };
    },
    set(target, key, value) { target[key] = value; return true; },
  });
  return { g, drawn };
}

test('every kind has the interface: id, label, colour, glyph, icon, rules, resolve, goal, createRun', () => {
  assert.ok(KIND_LIST.length >= 6);
  for (const k of KIND_LIST) {
    assert.match(k.id, /^[a-z][a-z0-9]*$/, `kind id ${k.id}`);
    assert.equal(KINDS[k.id], k);
    assert.ok(typeof k.label === 'string' && k.label.length > 0 && k.label.length <= 16, `${k.id}: label`);
    assert.match(k.colour, /^#[0-9a-f]{6}$/i, `${k.id}: colour is #rrggbb`);
    assert.match(k.glyph, /^[A-Z]$/, `${k.id}: glyph is one capital letter`);
    for (const f of ['icon', 'resolve', 'goal', 'createRun']) assert.equal(typeof k[f], 'function', `${k.id}: ${f}()`);
    assert.ok(k.rules && typeof k.rules === 'object', `${k.id}: rules`);
    for (const f of FLAGS) assert.ok(k[f] === undefined || typeof k[f] === 'boolean', `${k.id}: ${f} is true, false or left out`);
    assert.ok(k.notify === undefined || typeof k.notify === 'function', `${k.id}: notify`);
    assert.ok(k.plural === undefined || typeof k.plural === 'string', `${k.id}: plural`);
    assert.ok(k.challenges === undefined || Array.isArray(k.challenges), `${k.id}: challenges`);
  }
});

test('kind ids, glyphs and colours are each used once; a kind\'s rules sit in RULES under its id', () => {
  const unique = (values, what) => assert.equal(new Set(values).size, values.length, `${what} used twice: ${values.join(' ')}`);
  unique(KIND_LIST.map((k) => k.id), 'kind id');
  unique(KIND_LIST.map((k) => k.glyph), 'glyph');
  unique(KIND_LIST.map((k) => k.colour.toLowerCase()), 'colour');
  for (const k of KIND_LIST) {
    assert.ok(!OWN_RULES.includes(k.id), `${k.id} is a name of the Playground's own rules`);
    assert.equal(RULES[k.id], k.rules);
  }
  for (const r of OWN_RULES) assert.equal(typeof RULES[r], 'number', r);
});

test('every challenge: an id used once, a kind in the registry, a listed district, a name and one line', () => {
  const ids = ALL_CHALLENGES.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, 'a challenge id is used twice');
  const districts = new Set(ALL_DISTRICTS.map((d) => d.id));
  for (const c of ALL_CHALLENGES) {
    assert.match(c.id, /^[a-z0-9][a-z0-9-]*$/, `challenge id ${c.id}`);
    assert.ok(KINDS[c.kind], `${c.id}: kind ${c.kind} is not in kinds/index.mjs`);
    // (the map's side list groups by these districts: one not listed is missing from it, and the card shows no place)
    assert.ok(districts.has(c.district), `${c.id}: district ${c.district} is not in DISTRICTS or MORE_DISTRICTS`);
    assert.ok(typeof c.name === 'string' && c.name.length > 0 && c.name.length <= 40, `${c.id}: name (40 characters at most)`);
    assert.ok(typeof c.line === 'string' && c.line.length > 0 && c.line.length <= 100, `${c.id}: line (100 characters at most)`);
  }
});

test('a kind brings its own challenges under its own id, after the first 43', () => {
  assert.equal(CHALLENGES.length, 43);
  let n = 0;
  for (const k of KIND_LIST) for (const c of k.challenges ?? []) { assert.equal(c.kind, k.id, `${c.id} is in ${k.id}'s list`); n++; }
  assert.equal(KIND_CHALLENGES.length, n);
  assert.equal(ALL_CHALLENGES.length, CHALLENGES.length + n);
});

test('the extra districts: each listed once, with a name and a place; kept in id order', () => {
  const ids = ALL_DISTRICTS.map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length, 'a district is listed twice');
  for (const d of ALL_DISTRICTS) assert.ok(d.name && Number.isFinite(d.x) && Number.isFinite(d.z), d.id);
  // (sorted, so two branches that add districts merge line by line)
  const more = MORE_DISTRICTS.map((d) => d.id);
  assert.deepEqual(more, [...more].sort(), 'MORE_DISTRICTS is in id order');
});

test('every kind\'s map icon draws on a canvas', () => {
  for (const k of KIND_LIST) {
    const { g, drawn } = fakeCanvas();
    k.icon(g);
    assert.ok(Object.values(drawn).some((n) => n > 0), `${k.id}: icon() draws nothing`);
  }
});
