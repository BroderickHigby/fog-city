// Every kind in the registry and every challenge of the Playground meets the kind interface (README.md). No
// world and no roads, so it is fast: it catches what one kind's own spec cannot see, a slip in the merge of
// several kinds (a glyph or an id used twice, a district not listed, a challenge under another kind's name).
import assert from 'node:assert/strict';
import test from 'node:test';
import { KIND_LIST, KINDS, RULES, KIND_CHALLENGES, createRun, resolveChallenge } from './index.mjs';
import { ALL_CHALLENGES, ALL_DISTRICTS, CHALLENGES, MORE_DISTRICTS } from '../challenges.mjs';
import { AREA_CHALLENGES } from '../areas/index.mjs';
import { createRun as runsCreateRun } from '../runs.mjs';

/** Words and letters of what the countdown says: read in three seconds, with the car on the line. */
const TASK = { words: 5, letters: 28 };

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

test('every kind has the interface: id, label, colour, glyph, icon, rules, resolve, goal, task, createRun', () => {
  assert.ok(KIND_LIST.length >= 6);
  for (const k of KIND_LIST) {
    assert.match(k.id, /^[a-z][a-z0-9]*$/, `kind id ${k.id}`);
    assert.equal(KINDS[k.id], k);
    assert.ok(typeof k.label === 'string' && k.label.length > 0 && k.label.length <= 16, `${k.id}: label`);
    assert.match(k.colour, /^#[0-9a-f]{6}$/i, `${k.id}: colour is #rrggbb`);
    assert.match(k.glyph, /^[A-Z]$/, `${k.id}: glyph is one capital letter`);
    for (const f of ['icon', 'resolve', 'goal', 'task', 'createRun']) assert.equal(typeof k[f], 'function', `${k.id}: ${f}()`);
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
    assert.ok(districts.has(c.district), `${c.id}: district ${c.district} is not in DISTRICTS, MORE_DISTRICTS or an area's districts`);
    assert.ok(typeof c.name === 'string' && c.name.length > 0 && c.name.length <= 40, `${c.id}: name (40 characters at most)`);
    assert.ok(typeof c.line === 'string' && c.line.length > 0 && c.line.length <= 100, `${c.id}: line (100 characters at most)`);
  }
});

test('a kind brings its own challenges under its own id, after the first 43', () => {
  assert.equal(CHALLENGES.length, 43);
  let n = 0;
  for (const k of KIND_LIST) for (const c of k.challenges ?? []) { assert.equal(c.kind, k.id, `${c.id} is in ${k.id}'s list`); n++; }
  assert.equal(KIND_CHALLENGES.length, n);
  assert.equal(ALL_CHALLENGES.length, CHALLENGES.length + n + AREA_CHALLENGES.length, 'the areas add theirs after the kinds');
});

test('the extra districts: each listed once, with a name and a place; kept in id order', () => {
  const ids = ALL_DISTRICTS.map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length, 'a district is listed twice');
  for (const d of ALL_DISTRICTS) assert.ok(d.name && Number.isFinite(d.x) && Number.isFinite(d.z), d.id);
  // (sorted, so two branches that add districts merge line by line)
  const more = MORE_DISTRICTS.map((d) => d.id);
  assert.deepEqual(more, [...more].sort(), 'MORE_DISTRICTS is in id order');
});

test('people first, for every kind: the Playground makes its runs through the guard; a touch of a person fails a run', () => {
  assert.equal(runsCreateRun, createRun, 'runs.mjs (what index.js uses) hands out kinds/index.mjs createRun');
  const car = (o) => ({ x: 0, z: 0, y: 0, heading: 0, speed: 0, lateral: 0, grounded: true, airTicks: 0, landingSpeed: 0, roll: 0, pitch: 0, personBumps: 0, hits: 0, ...o });
  const tried = [];
  for (const k of KIND_LIST) {
    const resolved = ALL_CHALLENGES.filter((c) => c.kind === k.id).map((c) => { try { return resolveChallenge(c); } catch { return null; } });
    const ch = resolved.find((c) => c?.start);
    if (!ch) continue; // (trial and cargo routes need the real streets: the guard is the same one; cargo's spec checks it too)
    const at = { x: ch.start.x, z: ch.start.z, heading: ch.start.heading ?? ch.heading ?? 0 };
    const sample = (t, bumps) => ({ t, dt: 0.1, car: car({ ...at, personBumps: bumps }), onFoot: null, view: { x: at.x, z: at.z, fx: 0, fz: -1 } });
    // (a made-up street east of the start, for a kind that picks places on the streets: deliveries)
    const street = { edges: [{ id: 'made-up', name: 'Made-up St', kind: 'residential', points: Array.from({ length: 11 }, (_, i) => [at.x + 120 + 40 * i, at.z]) }] };
    const run = createRun(ch, { roads: street });
    assert.equal(run.step(sample(0.1, 0)).status, 'running', ch.id);
    const out = run.step(sample(0.2, 1));
    assert.deepEqual([out.status, out.reason], ['failed', 'People first: you touched someone. No score.'], ch.id);
    tried.push(k.id);
  }
  assert.ok(tried.length >= 5, tried.join(' '));
});

test('what to do, under the countdown: a few words, for every challenge', () => {
  for (const c of ALL_CHALLENGES) {
    const text = KINDS[c.kind].task(c);
    assert.ok(text.split(' ').length <= TASK.words && text.length <= TASK.letters, `${c.id}: ${text}`);
  }
});

test('what a run tells: every kind answers each event of a run with nothing or with one short line', () => {
  const events = [{ type: 'takeoff', speed: 20 }, { type: 'drop', n: 2, street: 'Bay St' }, { type: 'say', text: 'One got away.', seconds: 2 }, { type: 'catch', i: 0 }, { type: 'lost', i: 0 },
    { type: 'burst', n: 1 }, { type: 'lump', cause: 'impact', add: 0.2, mark: 0.5 }, { type: 'slosh', mark: 0.5 }, { type: 'inspect' }, { type: 'off' }, { type: 'parked' },
    { type: 'photo', target: { id: 'coit', name: 'Coit Tower', lat: 0, lon: 0, x: 0, z: 0 } }, { type: 'miss', hint: 'Get closer' }];
  const told = {};
  for (const k of KIND_LIST) for (const e of events) {
    const n = k.notify?.(e, {}) ?? null;
    if (!n) continue;
    assert.ok(typeof n.toast === 'string' && n.toast.length > 0 && n.toast.length <= 60, `${k.id}, ${e.type}: ${n.toast}`);
    (told[k.id] ??= []).push(e.type);
  }
  assert.deepEqual(told.jump, ['takeoff']);
  assert.equal(KINDS.jump.notify(events[0]).toast, 'Airborne at 45 mph!');
  assert.deepEqual(new Set(Object.values(told).flat()), new Set(['takeoff', 'drop', 'say', 'lump', 'slosh', 'inspect', 'off', 'photo', 'miss']));
});

test('every kind\'s map icon draws on a canvas', () => {
  for (const k of KIND_LIST) {
    const { g, drawn } = fakeCanvas();
    k.icon(g);
    assert.ok(Object.values(drawn).some((n) => n > 0), `${k.id}: icon() draws nothing`);
  }
});
