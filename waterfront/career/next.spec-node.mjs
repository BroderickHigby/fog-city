import assert from 'node:assert/strict';
import test from 'node:test';
import { doNext, KIND_LABEL } from './next.mjs';

const kinds = (list) => list.map((x) => x.kind);
const challenges = [
  { id: 'trial-crissy', kind: 'trial', name: 'Crissy Field to the bridge', d: 2400, medal: null },
  { id: 'jump-beach', kind: 'jump', name: 'East Beach ramp', d: 310, medal: null },
  { id: 'drift-marina', kind: 'drift', name: 'Marina Green ring', d: 120, medal: 'silver' },
];

test('a new driver is pointed at the nearest challenge, today\'s shift and the first postcard', () => {
  const list = doNext({ challenges, daily: { ready: true, done: false, running: false, streak: 0 }, postcards: { found: 0, total: 40 } });
  assert.deepEqual(kinds(list), ['challenge', 'daily', 'postcard']);
  assert.equal(list[0].title, 'East Beach ramp', 'the nearest with no medal, not the nearest of all');
  assert.deepEqual([list[0].line, list[0].gain], ['Stunt jump · 0.2 mi', '840 XP']);
  assert.deepEqual(list[0].action, { type: 'waypoint', id: 'jump-beach', label: 'Set waypoint' });
  assert.deepEqual([list[1].title, list[1].line, list[1].gain], ['Today\'s shift', null, '400 XP']);
  assert.deepEqual(list[1].action, { type: 'daily', label: 'Start the shift' });
});

test('always three, of three different kinds, the cheapest first', () => {
  const cases = [
    {},
    null,
    { feats: [{ name: 'Fifty fares', xp: 250, have: 49, need: 50, unit: 'fares' }] },
    { challenges, daily: { ready: true }, postcards: { found: 3, total: 40 }, rivals: [{ id: 'priya', name: 'Priya' }] },
    { challenges: challenges.map((c) => ({ ...c, medal: 'gold' })), postcards: { found: 40, total: 40 }, daily: { ready: true, done: true } },
  ];
  for (const facts of cases) {
    const list = doNext(facts);
    assert.ok(list.length >= 2 && list.length <= 3, JSON.stringify(kinds(list)));
    assert.equal(new Set(kinds(list)).size, list.length, 'no kind twice');
    for (let i = 1; i < list.length; i++) assert.ok(list[i].cost >= list[i - 1].cost, 'cheapest first');
    for (const x of list) {
      assert.ok(x.title && x.tone, x.kind + ' has its words');
      // (a row is short enough for a phone held upright: one line, at most a few words under it)
      assert.ok(x.title.length <= 34 && (x.line ?? '').length <= 40 && (x.gain ?? '').length <= 8, x.title + ' / ' + x.line + ' / ' + x.gain);
    }
  }
  // (with nothing known: what is always there)
  assert.deepEqual(kinds(doNext({})), ['fare', 'race']);
  assert.deepEqual(doNext({}).map((x) => [x.title, x.line, x.gain]), [['Drive a fare', null, '60 XP'], ['Race Dax', null, '500 XP']]);
  // (each has a button that does what the key does: the game's own "Find a fare" and race buttons)
  assert.deepEqual(doNext({}).map((x) => x.action), [{ type: 'fare', label: 'Find a rider' }, { type: 'race', label: 'Choose a course' }]);
  assert.equal(doNext({ touch: true })[0].action.label, 'Find a fare', 'the touch button is named as the game names it');
  assert.deepEqual(kinds(doNext({ pages: [{ id: 'streets', module: 'streets', title: 'Streets' }] })), ['fare', 'race', 'street']);
  assert.equal(doNext({ challenges }, { most: 1 }).length, 1);
});

test('while a fare is on, no other fare and no race are offered', () => {
  assert.deepEqual(kinds(doNext({ fare: true })), []);
  const list = doNext({ fare: true, challenges, postcards: { found: 2, total: 32 } });
  assert.deepEqual(kinds(list), ['challenge', 'postcard']);
  assert.ok(list.every((x) => x.kind !== 'fare' && x.kind !== 'race'));
});

test('the challenge: the nearest with no medal; when each has one, the nearest not yet gold', () => {
  const pick = (list) => doNext({ challenges: list }).find((x) => x.kind === 'challenge') ?? null;
  assert.equal(pick(challenges).action.id, 'jump-beach');
  const medaled = challenges.map((c) => ({ ...c, medal: c.id === 'drift-marina' ? 'silver' : 'bronze' }));
  const up = pick(medaled);
  assert.equal(up.action.id, 'drift-marina');
  assert.deepEqual([up.line, up.gain], ['Drift zone · 400 ft · go for gold', '400 XP']);
  assert.equal(pick(challenges.map((c) => ({ ...c, medal: 'gold' }))), null);
  assert.equal(pick(challenges.map((c) => ({ ...c, medal: 3 }))), null, 'a medal as a tier number');
  assert.equal(pick([{ id: 'new-1', kind: 'gauntlet', name: 'Lombard gauntlet', d: 50, medal: 0 }]).line, 'Challenge · 150 ft', 'a kind added later');
  assert.equal(pick([{ id: 'far', kind: 'trap', name: 'Great Highway trap', d: 9000, medal: null }]).cost, 19);
  assert.equal(pick([null, { id: '', d: 5 }, { id: 'x', d: NaN }, { kind: 'jump', d: 3 }]), null, 'broken entries are passed over');
  assert.equal(pick('none'), null);
  assert.equal(Object.keys(KIND_LABEL).length, 9);
  assert.equal(pick([{ id: 'spill-filbert', kind: 'oranges', name: 'Filbert St hill spill', d: 80, medal: null }]).line.split(' · ')[0], 'Hill spill', 'the kinds of wave 1 by their own names');
});

test('today\'s shift: only when it is there to drive and not driven yet', () => {
  const daily = (d) => doNext({ daily: d }).find((x) => x.kind === 'daily') ?? null;
  const at = (streak) => { const x = daily({ ready: true, done: false, running: false, streak }); return [x.line, x.gain]; };
  assert.deepEqual(at(3), ['Keeps your 3-day streak', '475 XP']);
  assert.deepEqual(at(30), ['Keeps your 30-day streak', '600 XP']);
  assert.equal(daily({ ready: false }), null, 'the shift has not loaded');
  assert.equal(daily({ ready: true, done: true }), null);
  assert.equal(daily({ ready: true, running: true }), null);
  assert.equal(daily(null), null);
});

test('postcards, and a rival who asked for a rematch', () => {
  const of = (facts, kind) => doNext(facts, { most: 9 }).find((x) => x.kind === kind) ?? null;
  assert.equal(of({ postcards: { found: 0, total: 40 } }, 'postcard').title, 'Find your first postcard');
  assert.equal(of({ postcards: { found: 12, total: 40 } }, 'postcard').title, '28 postcards left to find');
  assert.equal(of({ postcards: { found: 39, total: 40 } }, 'postcard').title, 'One postcard left to find');
  assert.equal(of({ postcards: { found: 40, total: 40 } }, 'postcard'), null);
  assert.equal(of({ postcards: { found: '3' } }, 'postcard'), null);
  assert.deepEqual(of({ postcards: { found: 1, total: 40 } }, 'postcard').action, { type: 'album', label: 'Open the album' });
  const rival = of({ rivals: [{ id: 'priya', name: 'Priya' }, { id: 'wes', name: 'Wes' }] }, 'rival');
  assert.deepEqual([rival.title, rival.line, rival.gain, rival.action.type], ['Priya wants a rematch', 'Win their car', '500 XP', 'garage']);
  assert.equal(of({ rivals: [] }, 'rival'), null);
});

test('a feat that is at least half done: the one with the fewest left', () => {
  const pages = [{ id: 'streets', module: 'streets', title: 'Streets' }, { id: 'feats', module: 'feats', title: 'Feats' }];
  const feat = (feats, p = pages) => doNext({ feats, pages: p }, { most: 9 }).find((x) => x.kind === 'feat') ?? null;
  const fares = { id: 'cab-10', name: 'Regular', xp: 75, have: 7, need: 10, unit: 'fares' };
  const near = feat([fares, { id: 'cab-50', name: 'Fifty fares', xp: 250, have: 7, need: 50, unit: 'fares' }, { id: 'hills-4', name: 'Hill hopper', xp: 100, have: 2, need: 4, unit: 'hilltops' }]);
  assert.deepEqual([near.title, near.line, near.gain], ['Hill hopper', '2 of 4 hilltops', '100 XP']);
  assert.deepEqual(near.action, { type: 'page', id: 'feats', label: 'Open Feats' });
  assert.equal(feat([{ ...fares, have: 4 }]), null, 'not half done yet');
  assert.equal(feat([{ ...fares, have: 10 }]), null, 'done');
  assert.equal(feat([fares], []).action, null, 'no page: no button');
  assert.equal(feat([null, { name: 'x' }, { name: '', have: 1, need: 2 }]), null, 'broken entries are passed over');
  assert.equal(feat('feats'), null);
});
