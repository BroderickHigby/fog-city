// Which open gigs have a place on the map, and where their tags stand: every one of the gigs' templates is asked,
// with the gigs' own district points (gigs/places.mjs) and a small made-up Playground.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES, titleOf } from '../gigs/templates.mjs';
import { districtOf } from '../gigs/places.mjs';
import { MAX_TARGETS, gigPlaces, placesKey } from './gig-places.mjs';

const challenges = [
  { id: 'j1', kind: 'jump', name: 'Filbert Leap', district: 'russian', x: 0, z: 0 },
  { id: 'j2', kind: 'jump', name: 'Bay Hop', district: 'wharf', x: 500, z: 0 },
  { id: 't1', kind: 'trial', name: 'Ferry Dash', district: 'embarcadero', x: 100, z: 0 },
  { id: 't2', kind: 'trial', name: 'Lombard Loop', district: 'russian', x: 900, z: 0 },
  { id: 'd1', kind: 'drift', name: 'Pier Slide', district: 'russian', x: 300, z: 0 },
  { id: 'bad', kind: 'jump', name: 'Nowhere', district: 'russian', x: NaN, z: 0 },
];
const world = (o = {}) => ({ challenges, medals: {}, here: { x: 80, z: 0 }, district: districtOf, ...o });
let serial = 0;
const slot = (tpl, o = {}) => {
  const t = TEMPLATES.find((x) => x.id === tpl);
  const g = { tpl, need: t.need, arg: null, goal: null, ...o };
  return { id: 'gig:test:' + ++serial, size: t.size, title: titleOf(g), have: 0, need: g.need, cents: t.cents, done: false, tpl, type: t.type, arg: g.arg, ...o };
};

test('a Playground gig tags the nearest challenge that can still give a medal', () => {
  const [p] = gigPlaces([slot('pg-medal')], world());
  assert.equal(p.kind, 'challenge');
  assert.deepEqual(p.targets.map((t) => t.id), ['t1'], 'the nearest one only');
  assert.deepEqual(p.pick, { id: 't1' }, 'a click sets the waypoint to it (the map\'s own pick)');
  assert.deepEqual([p.x, p.z], [100, 0]);
  assert.equal(p.gig.title, 'Win a medal in a challenge');
  const [g] = gigPlaces([slot('pg-gold')], world({ medals: { t1: 'gold', j1: 'gold' } }));
  assert.deepEqual(g.targets.map((t) => t.id), ['d1'], 'one with gold already is passed over');
  const [all] = gigPlaces([slot('pg-try')], world({ medals: Object.fromEntries(challenges.map((c) => [c.id, 'gold'])) }));
  assert.deepEqual(all.targets.map((t) => t.id), ['t1'], 'all gold: the nearest');
  const [far] = gigPlaces([slot('pg-medal')], world({ here: null }));
  assert.equal(far.targets[0].id, 'j1', 'no place known: the Playground\'s own order');
});

test('a kind or a district of the Playground tags every challenge that counts, nearest first', () => {
  const [k] = gigPlaces([slot('pg-kind', { arg: 'trial' })], world());
  assert.equal(k.gig.title, 'Win a medal in a time trial');
  assert.deepEqual(k.targets.map((t) => t.id), ['t1', 't2']);
  const [d] = gigPlaces([slot('pg-district', { arg: 'russian' })], world());
  assert.equal(d.gig.title, 'Win a medal on Russian Hill');
  assert.deepEqual(d.targets.map((t) => t.id), ['j1', 'd1', 't2'], 'nearest first (80, 220, 820 m); a challenge with no place is left out');
  assert.deepEqual(gigPlaces([slot('pg-kind', { arg: 'photo' })], world()), [], 'a kind with no challenge here: no tag');
  const many = Array.from({ length: 10 }, (_, i) => ({ id: 'x' + i, kind: 'jump', name: 'Jump ' + i, district: 'nob', x: i * 10, z: 0 }));
  assert.equal(gigPlaces([slot('pg-kind', { arg: 'jump' })], world({ challenges: many }))[0].targets.length, MAX_TARGETS);
});

test('a gig with a city district: the district, at its point on a street', () => {
  const [s] = gigPlaces([slot('street-district-m', { arg: 'mission' })], world());
  assert.equal(s.kind, 'district');
  assert.equal(s.gig.title, 'Drive 20 new blocks in the Mission');
  assert.deepEqual(s.district, { id: 'mission', name: 'the Mission' });
  const m = districtOf('mission');
  assert.deepEqual(s.pick, { x: m.x, z: m.z });
  const [q] = gigPlaces([slot('district-quick', { arg: 'japantown', goal: 25 })], world());
  assert.equal(q.gig.title, 'Drive 25% of Japantown');
  assert.equal(q.district.id, 'japantown');
  assert.deepEqual(gigPlaces([slot('street-district-s', { arg: 'atlantis' })], world()), [], 'a district the gigs do not know: no tag');
});

test('every template: a place exactly for the Playground gigs and the gigs with a district', () => {
  const args = { 'pg-kind': 'jump', 'pg-district': 'russian' };
  const withDistrict = new Set(['street-district-s', 'street-district-m', 'street-district-l', 'district-quick', 'district-named']);
  for (const t of TEMPLATES) {
    const arg = args[t.id] ?? (withDistrict.has(t.id) ? 'marina' : null);
    const places = gigPlaces([slot(t.id, { arg, goal: 50 })], world());
    if (t.type === 'challenge') assert.equal(places[0]?.kind, 'challenge', t.id);
    else if (withDistrict.has(t.id)) assert.equal(places[0]?.kind, 'district', t.id);
    else assert.deepEqual(places, [], t.id + ' (' + t.type + ') has no one place');
  }
});

test('a finished gig, an empty slot and broken input give no tag; the key moves with what is drawn', () => {
  assert.deepEqual(gigPlaces([slot('pg-medal', { done: true })], world()), []);
  assert.deepEqual(gigPlaces([null, {}, { id: 3 }], world()), []);
  assert.deepEqual(gigPlaces(null, world()), []);
  assert.deepEqual(gigPlaces([slot('pg-medal')], { challenges: null }), []);
  const a = gigPlaces([slot('pg-medal'), slot('street-district-s', { arg: 'marina' })], world());
  const b = gigPlaces([a[0] && slot('pg-medal'), slot('street-district-s', { arg: 'marina' })], world({ here: { x: 880, z: 0 } }));
  assert.equal(a.length, 2);
  assert.notEqual(placesKey(a), placesKey(b), 'another nearest challenge, another key');
  assert.equal(placesKey(a), placesKey(a.map((p) => ({ ...p }))));
});
