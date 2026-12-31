// LC_ALL=C node --test waterfront/race-end/list.spec-node.mjs
// The list after a race (issue 848): what is in it, in which order, what each row does, and when it goes by itself.
import assert from 'node:assert/strict';
import test from 'node:test';
import { END, endList, drivenOn, drivenWay, createEndChoice } from './choice.mjs';
import { endOffer } from './offer.mjs';

const races = [
  { id: 'north', name: 'North', level: 0, prize: '', miles: '3.1', laps: 1, meters: 20, best: '' },
  { id: 'wharf', name: 'Wharf', level: 1, prize: '$500', miles: '2.0', laps: 2, meters: 900, best: 'Your best 2:10.0 · 3rd' },
  { id: 'hills', name: 'Hills', level: 2, prize: '$900', miles: '4.0', laps: 1, meters: 2500, best: '' },
  { id: 'park', name: 'Park', level: 3, prize: '$1,200', miles: '5.2', laps: 1, meters: 400, best: '' },
];

test('next race first, race again second, the nearest races, the city, then every other race once', () => {
  const rows = endList({ races, next: 'hills', now: 'wharf', missions: [{ id: 'bomb', name: 'Bomb on board', goal: 'Stay above 50!', meters: 800 }],
    challenges: [{ id: 't1', kind: 'trial', name: 'Trial one', meters: 100 }, { id: 't2', kind: 'trial', name: 'Trial two', meters: 200 }, { id: 'p1', kind: 'photo', name: 'Postcards', meters: 300 }] });
  assert.deepEqual(rows.map((r) => r.id), ['next', 'again', 'race:north', 'race:park', 'do:bomb', 'try:t1', 'try:p1']);
  assert.deepEqual(rows.map((r) => r.group), ['next', 'next', 'races', 'races', 'city', 'city', 'city']);
  assert.equal(rows[0].label, 'Next race · Hills');
  assert.equal(rows[0].note, 'Level 2 · $900 to win · 4.0 mi');
  assert.equal(rows[1].note, 'Wharf · Your best 2:10.0 · 3rd');
  assert.match(rows[5].note, /^Time trial · /);
});

test('the nearest races and the city show before the long rest of the races', () => {
  const all = Array.from({ length: 14 }, (_, i) => ({ id: 'r' + i, name: 'R' + i, level: i, prize: '$1', miles: '1.0', laps: 1, meters: 100 * (14 - i), best: '' }));
  const rows = endList({ races: all, next: 'r0', now: 'r1', missions: [{ id: 'm', name: 'M', goal: '', meters: 9 }] });
  assert.deepEqual([...new Set(rows.map((r) => r.group))], ['next', 'races', 'city', 'rest']);
  assert.equal(rows.filter((r) => r.group === 'races').length, END.racesFirst);
  assert.deepEqual(rows.filter((r) => r.id.startsWith('race:')).map((r) => r.id).sort(), all.slice(2).map((r) => 'race:' + r.id).sort(), 'every other race, once');
  assert.equal(rows.find((r) => r.group === 'races').id, 'race:r13', 'nearest first');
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

test('in a city the foot comes off the gas all the time: the seconds on the gas count together, and the list goes (issue 891)', () => {
  let s = null, seconds = 0;
  // (a second on the gas, a second off it, 15 m each)
  for (let k = 0; k < 40 && !s?.away; k++, seconds++) s = drivenOn(s, { meters: 15 * k, gas: k % 2 === 0, dt: 1 });
  assert.equal(s.away, true, 'still up after ' + seconds + ' s');
  assert.ok(seconds <= 2 * END.awayS + 5, 'it took ' + seconds + ' s');
});

test('a light foot counts too: 30 mph need a tenth of the pedal, and the list goes (issue 891)', () => {
  let s = null, seconds = 0;
  for (; seconds < 40 && !s?.away; seconds++) s = drivenOn(s, { meters: 13.4 * seconds, gas: .1, dt: 1 });
  assert.equal(s.away, true, 'still up after ' + seconds + ' s');
  assert.ok(13.4 * seconds < END.awayM + 30, 'it stood for ' + Math.round(13.4 * seconds) + ' m');
  // (a trigger that does not come back to zero is no foot on the gas)
  s = null;
  for (let k = 0; k < 20; k++) s = drivenOn(s, { meters: 400, gas: .02, dt: 1 });
  assert.equal(s.away, false);
});

test('round a block the way counts, not how far off he is (issue 891)', () => {
  let s = null, from = { x: 0, z: 40 }, seconds = 0;
  // (13 m a second on a circle of 80 m: he is never more than 80 m from where the list opened)
  for (; seconds < 40 && !s?.away; seconds++) {
    const a = 13 * (seconds + 1) / 40, at = { x: 40 * Math.sin(a), z: 40 * Math.cos(a) };
    s = drivenOn(s, { meters: drivenWay(s, from, at), gas: 1, dt: 1 }); from = at;
  }
  assert.equal(s.away, true, 'still up after ' + seconds + ' s');
  assert.ok(13 * seconds < END.awayM + 30, 'it stood for ' + 13 * seconds + ' m');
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

test('the list\'s "Next race" row and the race its count starts are the same one, with or without a trainer (issue 833)', async () => {
  const { COURSES } = await import('../race/courses.mjs');
  const { ladderOf } = await import('../race/ladder.mjs');
  const { nextAfter } = await import('../race/next-course.mjs');
  for (const long of [false, true]) {
    const next = nextAfter({ current: 'opening', listed: COURSES, long, ladderOf });
    const started = [];
    const race = { raceRows: () => COURSES.filter((c) => c.level || c.long).map((c, i) => ({ id: c.id, name: c.name, level: c.level ?? 0, prize: '', miles: '1.0', laps: 1, meters: i, best: '' })),
      goRace: (id) => { started.push(id); return true; }, stop() {} };
    const rows = endOffer({ race, car: { x: 0, z: 0 }, now: 'opening', next, again: () => {} });
    const row = rows.find((r) => r.id === 'next');
    assert.equal(row.label, 'Next race · ' + COURSES.find((c) => c.id === next).name);
    assert.match(row.label, long ? /Lake Merced/ : /Alamo Square/);
    // (what the count starts: view.js runs the lit row, ridePick 'next' for a rider)
    const c = createEndChoice();
    c.open('opening:1', rows.map((r) => r.id), { pick: 'next', autoS: 0.05 });
    let id = null;
    for (let i = 0; i < 10 && !id; i++) id = c.step(1 / 60);
    rows.find((r) => r.id === id).run();
    assert.deepEqual(started, [next]);
  }
});
