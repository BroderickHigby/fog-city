// What the game has on offer, read from its hooks: fakes shaped like the real ones (playground/index.js api,
// album/index.js api.info, daily/index.js api.info, progress/index.js api.info, loops/index.js modules), the
// Playground's real list of challenges, and hooks that are missing, broken or throw.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readOffer, roadTotals } from './offer.mjs';
import { createGigs, emptyOffer, onOffer } from './rules.mjs';
import { SIZES, TEMPLATE } from './templates.mjs';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
// (the Playground's own list, built as playground/index.js builds it: a trial's start comes from its course on the
// road graph there; here it stands at its district's sight, which is all a gig needs)
const challenges = await import('../playground/challenges.mjs').then((pg) => pg.CHALLENGES.map((c) => {
  const r = pg.resolveChallenge(c);
  if (r && !r.start) { const d = pg.districtOf(c.district); r.start = { x: d.x, z: d.z }; }
  return r;
}).filter(Boolean)).catch(() => null);
const playgroundOf = (list, bests = {}) => ({
  list: () => list.map((c) => ({ id: c.id, kind: c.kind, name: c.name, district: c.district, start: { ...c.start }, crest: c.crest ?? null, gate: c.gate ?? null })),
  state: () => ({ phase: 'free', id: null, t: 0, hud: null, last: null, bests: { ...bests }, view: {}, dismissed: null, waypoint: null, guide: {}, mapOpen: false }),
});
const SMALL = [
  { id: 'a', kind: 'jump', name: 'Leap A', district: 'russian', start: { x: -2200, z: -700 } },
  { id: 'b', kind: 'trial', name: 'Dash B', district: 'marina', start: { x: -4800, z: -800 } },
  { id: 'c', kind: 'drift', name: 'Ring C', district: 'presidio', start: { x: -5480, z: -940 } },
];
const throwing = new Proxy({}, { get: () => () => { throw new Error('broken hook'); } });

test('with no hooks at all, nothing is on offer and nothing throws', () => {
  assert.deepEqual(readOffer(), emptyOffer());
  assert.deepEqual(readOffer({ loops: null, playground: undefined, album: {}, daily: {}, progress: {}, car: null, totals: null }), emptyOffer());
});

test('hooks that throw or answer nonsense are simply not on offer', () => {
  const o = readOffer({ loops: throwing, playground: throwing, album: throwing, daily: throwing, progress: throwing, car: { x: NaN, z: 1 }, totals: { blocks: 'x' } });
  assert.deepEqual(o, emptyOffer());
  const odd = readOffer({
    loops: { modules: () => 'flow' },
    playground: { list: () => [null, 7, { id: '', kind: 'jump' }, { id: 'x' }, { id: 'y', kind: 'trap', start: null }], state: () => { throw new Error('no state'); } },
    album: { info: () => ({ found: ['a'], total: 'forty' }) },
    daily: { info: () => ({ shift: { rule: 'clear' } }) },
    progress: { info: () => ({ store: { rivals: null } }) },
  });
  assert.equal(odd.flow, false, 'modules must be a list');
  assert.deepEqual(odd.challenges, [{ id: 'y', kind: 'trap', district: null, name: null, x: null, z: null }], 'a challenge needs an id and a kind; no place is kept as null');
  assert.deepEqual(odd.medals, {});
  assert.equal(odd.postcardsLeft, 0);
  assert.equal(odd.daily, false, 'a shift with no day cannot be told apart from yesterday\'s');
  assert.equal(odd.rematch, false);
});

test('the loops attached decide the flow, streets and relics gigs', () => {
  assert.deepEqual(['flow', 'streets', 'relics'].map((k) => readOffer({ loops: { modules: () => ['career', 'gigs'] } })[k]), [false, false, false]);
  const all = readOffer({ loops: { modules: () => ['career', 'gigs', 'flow', 'streets', 'relics'] } });
  assert.deepEqual([all.flow, all.streets, all.relics], [true, true, true]);
});

test('the Playground: every challenge with its place, and the best medal of each', () => {
  const o = readOffer({ playground: playgroundOf(SMALL, { a: { score: 900, medal: 'gold' }, b: { score: 10, medal: null }, z: { medal: 'silver' } }) });
  assert.deepEqual(o.challenges, [
    { id: 'a', kind: 'jump', district: 'russian', name: 'Leap A', x: -2200, z: -700 },
    { id: 'b', kind: 'trial', district: 'marina', name: 'Dash B', x: -4800, z: -800 },
    { id: 'c', kind: 'drift', district: 'presidio', name: 'Ring C', x: -5480, z: -940 },
  ]);
  assert.deepEqual(o.medals, { a: 'gold' }, 'a run with no medal and a challenge not in the list add nothing');
});

test('the Playground\'s real list reads whole', { skip: !Array.isArray(challenges) && 'the Playground\'s list has another shape now' }, () => {
  const o = readOffer({ playground: playgroundOf(challenges) });
  assert.equal(o.challenges.length, challenges.length);
  for (const c of o.challenges) {
    assert.ok(Number.isFinite(c.x) && Number.isFinite(c.z), c.id + ' has a place');
    assert.ok(c.district && c.name, c.id + ' has a district and a name');
  }
});

test('the album: postcards left, from the found ids (or a count in an older build)', () => {
  assert.equal(readOffer({ album: { info: () => ({ open: false, found: ['ferry', 'coit'], total: 40, pages: [] }) } }).postcardsLeft, 38);
  assert.equal(readOffer({ album: { info: () => ({ found: 12, total: 40 }) } }).postcardsLeft, 28);
  assert.equal(readOffer({ album: { info: () => ({ found: Array(40).fill('x'), total: 40 }) } }).postcardsLeft, 0, 'a full album offers no postcard gig');
});

test('today\'s shift: on offer while it is loaded and not finished today', () => {
  const daily = (shift, days) => ({ info: () => ({ day: '2026-12-14', rule: shift?.rule ?? null, shift, record: { version: 1, days, streak: 0 } }) });
  assert.equal(readOffer({ daily: daily({ rule: 'clear', fares: [] }, {}) }).daily, true);
  assert.equal(readOffer({ daily: daily({ rule: 'fog', fares: [] }, { '2026-12-13': { best: 9000 } }) }).daily, true, 'yesterday\'s finish does not count');
  assert.equal(readOffer({ daily: daily({ rule: 'clear', fares: [] }, { '2026-12-14': { best: 7000, finishes: 1 } }) }).daily, false);
  assert.equal(readOffer({ daily: daily(null, {}) }).daily, false, 'not loaded yet');
});

test('a rival\'s rematch is open from the offer until it is won', () => {
  const progress = (rivals) => ({ info: () => ({ store: { rivals }, balance: 0 }) });
  assert.equal(readOffer({ progress: progress({}) }).rematch, false);
  assert.equal(readOffer({ progress: progress({ mae: { beats: 2, step: 1, rematch: null, tries: 0 } }) }).rematch, false);
  assert.equal(readOffer({ progress: progress({ mae: { beats: 3, step: 2, rematch: null, tries: 1 } }) }).rematch, true);
  assert.equal(readOffer({ progress: progress({ mae: { beats: 4, step: 3, rematch: 'won', tries: 2 } }) }).rematch, false);
});

test('the cab is where near is measured from; the road totals pass through', () => {
  const o = readOffer({ car: { x: -3940, y: 3, z: -1205, heading: 1 }, totals: { blocks: 14000, names: 2400 } });
  assert.deepEqual(o.here, { x: -3940, z: -1205 });
  assert.equal(o.blocks, 14000);
  assert.equal(o.names, 2400);
});

test('road totals count the drivable blocks and the names, not stairs and paths', () => {
  const roads = { edges: [
    { kind: 'residential', name: 'Bay St' }, { kind: 'arterial', name: 'Bay St' }, { kind: 'alley', name: '' },
    { kind: 'stairs', name: 'Filbert Steps' }, { kind: 'path', name: 'Crissy Path' }, null, { kind: 'collector', name: 'Chestnut St' },
  ] };
  assert.deepEqual(roadTotals(roads), { blocks: 4, names: 2 });
  assert.deepEqual(roadTotals(null), { blocks: 0, names: 0 });
});

test('a whole game read from its hooks deals three gigs of three types, each one on offer', { skip: !Array.isArray(challenges) && 'the Playground\'s list has another shape now' }, () => {
  const offer = readOffer({
    loops: { modules: () => ['career', 'gigs', 'flow', 'streets', 'relics'] },
    playground: playgroundOf(challenges),
    album: { info: () => ({ found: [], total: 40 }) },
    daily: { info: () => ({ day: '2026-12-14', shift: { rule: 'clear' }, record: { days: {} } }) },
    progress: { info: () => ({ store: { rivals: {} } }) },
    car: { x: -3940, z: -1205 },
    totals: { blocks: 14000, names: 2400 },
  });
  for (const size of SIZES) assert.ok(onOffer(size, offer, createGigs().record().seen).length > 3, size + ' has a choice');
  for (let seed = 1; seed <= 40; seed++) {
    const gigs = createGigs({ storage: memory(), seed });
    gigs.deal(offer);
    // (the first set, then a swap in each slot in turn: every hand holds three types)
    for (let round = 0; round < 6; round++) {
      const slots = SIZES.map((s) => gigs.slot(s));
      assert.ok(slots.every(Boolean), 'seed ' + seed + ': three gigs');
      assert.equal(new Set(slots.map((g) => TEMPLATE[g.tpl].type)).size, 3, 'seed ' + seed + ': three types');
      gigs.step(36_000, true);
      assert.equal(gigs.swap(SIZES[round % 3], offer).ok, true, 'seed ' + seed + ': the swap finds another gig');
    }
  }
});
