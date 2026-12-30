// LC_ALL=C node --test waterfront/race-end/list.spec-node.mjs
// The list after a race (issue 848): what is in it, in which order, what each row does, and when it goes by itself.
import assert from 'node:assert/strict';
import test from 'node:test';
import { END, endList, drivenOn, createEndChoice } from './choice.mjs';
import { endOffer } from './offer.mjs';

const races = [
  { id: 'north', name: 'North', level: 0, prize: '', miles: '3.1', laps: 1, meters: 20, best: '' },
  { id: 'wharf', name: 'Wharf', level: 1, prize: '$500', miles: '2.0', laps: 2, meters: 900, best: 'Your best 2:10.0 · 3rd' },
  { id: 'hills', name: 'Hills', level: 2, prize: '$900', miles: '4.0', laps: 1, meters: 2500, best: '' },
  { id: 'park', name: 'Park', level: 3, prize: '$1,200', miles: '5.2', laps: 1, meters: 400, best: '' },
];

test('next race first, race again second, every other race once by distance, then the city', () => {
  const rows = endList({ races, next: 'hills', now: 'wharf', missions: [{ id: 'bomb', name: 'Bomb on board', goal: 'Stay above 50!', meters: 800 }],
    challenges: [{ id: 't1', kind: 'trial', name: 'Trial one', meters: 100 }, { id: 't2', kind: 'trial', name: 'Trial two', meters: 200 }, { id: 'p1', kind: 'photo', name: 'Postcards', meters: 300 }] });
  assert.deepEqual(rows.map((r) => r.id), ['next', 'again', 'race:north', 'race:park', 'do:bomb', 'try:t1', 'try:p1']);
  assert.deepEqual(rows.map((r) => r.group), ['next', 'next', 'races', 'races', 'city', 'city', 'city']);
  assert.equal(rows[0].label, 'Next race · Hills');
  assert.match(rows[0].note, /^Level 2 · 1st pays \$900 · 4\.0 mi · .* away$/);
  assert.equal(rows[1].note, 'Wharf · Your best 2:10.0 · 3rd');
  assert.match(rows[5].note, /^Time trial · /);
});

test('the caller\'s own row stands first; no next race and no rematch leave no empty rows', () => {
  const rows = endList({ first: [{ id: 'getaway', label: 'Getaway', note: 'Right here' }], races, next: null, now: null, again: false });
  assert.equal(rows[0].id, 'getaway');
  assert.equal(rows[0].group, 'next');
  assert.equal(rows.filter((r) => r.id.startsWith('race:')).length, races.length);
  assert.ok(rows.every((r) => r.label && r.group));
});

test('no more things to do than the list may have', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ id: 'm' + i, name: 'M' + i, goal: '', meters: i }));
  const kinds = ['trial', 'trap', 'photo', 'delivery', 'drift', 'jump'].map((kind, i) => ({ id: kind, kind, name: kind, meters: i }));
  const rows = endList({ races: [], again: false, missions: many, challenges: kinds });
  assert.equal(rows.filter((r) => r.id.startsWith('do:')).length, END.missions);
  assert.equal(rows.filter((r) => r.id.startsWith('try:')).length, END.challenges);
});

test('each row starts its own thing, and what is up ends first', () => {
  const log = [];
  const race = { raceRows: () => races, goRace: (id) => log.push('race ' + id), stop: () => log.push('stop') };
  const missions = { spots: () => [{ id: 'bomb', x: 9000, z: 0, row: { name: 'Bomb on board', goal: 'Stay above 50!' } }, { id: 'last', x: 1, z: 0, row: { name: 'Last race', race: {} } },
    { id: 'night', x: 1, z: 0, row: { name: 'Robot night', night: true } }], play: (id) => log.push('mission ' + id) };
  const playground = { nearest: () => [{ id: 't1', kind: 'trial', name: 'Trial', d: 50 }], startFromMap: (id) => log.push('challenge ' + id) };
  const rows = endOffer({ race, missions, playground, car: { x: 0, z: 0 }, now: 'wharf', next: 'hills', again: () => log.push('again'), leave: (id) => log.push('leave ' + id),
    first: [{ id: 'getaway', label: 'Getaway', run: () => log.push('getaway') }] });
  const go = (id) => { log.length = 0; rows.find((r) => r.id === id).run(); return log.slice(); };
  assert.deepEqual(go('getaway'), ['getaway'], 'the caller\'s own row looks after itself');
  assert.deepEqual(go('next'), ['leave next', 'race hills']);
  assert.deepEqual(go('again'), ['leave again', 'again']);
  assert.deepEqual(go('race:park'), ['leave race:park', 'race park']);
  assert.deepEqual(go('do:bomb'), ['leave do:bomb', 'stop', 'mission bomb'], 'a mission anywhere in the city is one press away');
  assert.deepEqual(go('try:t1'), ['leave try:t1', 'stop', 'challenge t1']);
  assert.ok(!rows.some((r) => /last|night/.test(r.id)), 'never the story\'s last race or Robot night');
});

test('the list stays until it is answered; a short choice still goes by itself', () => {
  const c = createEndChoice();
  c.open('race:1', ['next', 'again'], { stays: true });
  for (let i = 0; i < 100; i++) assert.equal(c.step(5), null);
  assert.equal(c.up(), true);
  c.close(); c.open('race:2', ['next']);
  c.step(END.lifeS + 1);
  assert.equal(c.up(), false);
});

test('driving on takes both the way and the gas: a car that rolls out keeps its list', () => {
  let s = null;
  for (let i = 0; i < 20; i++) s = drivenOn(s, { meters: 400, gas: false, dt: 1 });
  assert.equal(s.away, false, 'rolling out');
  for (let i = 0; i < 20; i++) s = drivenOn(s, { meters: 20, gas: true, dt: 1 });
  assert.equal(s.away, false, 'still beside the line');
  s = null;
  for (let i = 0; i < END.awayS - 1; i++) s = drivenOn(s, { meters: 400, gas: true, dt: 1 });
  assert.equal(s.away, false);
  assert.equal(drivenOn(s, { meters: 400, gas: true, dt: 1 }).away, true);
});
