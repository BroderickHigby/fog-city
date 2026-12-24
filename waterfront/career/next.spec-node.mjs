import assert from 'node:assert/strict';
import test from 'node:test';
import { doNext, roundAbove, KIND_LABEL } from './next.mjs';
import { standing } from './ranks.mjs';

const kinds = (list) => list.map((x) => x.kind);
const challenges = [
  { id: 'trial-crissy', kind: 'trial', name: 'Crissy Field to the bridge', d: 2400, medal: null },
  { id: 'jump-beach', kind: 'jump', name: 'East Beach ramp', d: 310, medal: null },
  { id: 'drift-marina', kind: 'drift', name: 'Marina Green ring', d: 120, medal: 'silver' },
];

test('a new driver is pointed at the first rank, the nearest challenge and today\'s shift', () => {
  const list = doNext({ standing: standing(0), challenges, daily: { ready: true, done: false, running: false, streak: 0 }, postcards: { found: 0, total: 40 } });
  assert.deepEqual(kinds(list), ['rank', 'challenge', 'daily']);
  assert.deepEqual([list[0].title, list[0].line, list[0].action], ['60 XP to Meter Runner', 'One fare will do it · pays $100', null]);
  assert.equal(list[1].title, 'East Beach ramp', 'the nearest with no medal, not the nearest of all');
  assert.equal(list[1].line, 'Stunt jump · 0.2 mi away · up to 840 XP');
  assert.deepEqual(list[1].action, { type: 'waypoint', id: 'jump-beach', label: 'Set waypoint' });
  assert.deepEqual([list[2].title, list[2].line], ['Today\'s shift', 'Not driven yet today · 400 XP']);
  assert.deepEqual(list[2].action, { type: 'daily', label: 'Start the shift' });
});

test('always three, of three different kinds, the cheapest first', () => {
  const cases = [
    {},
    null,
    { standing: standing(99_000) },
    { standing: standing(0), challenges, daily: { ready: true }, postcards: { found: 3, total: 40 }, rivals: [{ id: 'priya', name: 'Priya' }] },
    { challenges: challenges.map((c) => ({ ...c, medal: 'gold' })), postcards: { found: 40, total: 40 }, daily: { ready: true, done: true } },
  ];
  for (const facts of cases) {
    const list = doNext(facts);
    assert.ok(list.length >= 2 && list.length <= 3, JSON.stringify(kinds(list)));
    assert.equal(new Set(kinds(list)).size, list.length, 'no kind twice');
    for (let i = 1; i < list.length; i++) assert.ok(list[i].cost >= list[i - 1].cost, 'cheapest first');
    for (const x of list) assert.ok(x.title && x.line && x.kicker && x.tone, x.kind + ' has its words');
  }
  // (with nothing known: what is always there)
  assert.deepEqual(kinds(doNext({})), ['fare', 'race']);
  assert.deepEqual(doNext({}).map((x) => x.line), ['Press E to find a rider · from 60 XP', 'Press T · 150 XP to finish, 500 to win']);
  assert.deepEqual(doNext({ touch: true }).map((x) => x.line), ['From 60 XP, more for a longer ride', '150 XP to finish, 500 to win'], 'a touch screen has no keys');
  // (each has a button that does what the key does: the game's own "Find a fare" and race buttons)
  assert.deepEqual(doNext({}).map((x) => x.action), [{ type: 'fare', label: 'Find a rider' }, { type: 'race', label: 'Choose a course' }]);
  assert.equal(doNext({ touch: true })[0].action.label, 'Find a fare', 'the touch button is named as the game names it');
  assert.deepEqual(kinds(doNext({ pages: [{ id: 'streets', module: 'streets', title: 'Streets' }] })), ['fare', 'race', 'street']);
  assert.equal(doNext({ standing: standing(0), challenges }, { most: 1 }).length, 1);
});

test('while a fare is on, no other fare and no race are offered', () => {
  assert.deepEqual(kinds(doNext({ fare: true })), []);
  const list = doNext({ fare: true, standing: standing(0), challenges, postcards: { found: 2, total: 32 } });
  assert.deepEqual(kinds(list), ['rank', 'challenge', 'postcard']);
  assert.ok(list.every((x) => x.kind !== 'fare' && x.kind !== 'race'));
});

test('a rank is suggested only when it is close', () => {
  const rank = (xp) => doNext({ standing: standing(xp) }).find((x) => x.kind === 'rank') ?? null;
  assert.equal(rank(0).title, '60 XP to Meter Runner');
  assert.equal(rank(100).line, 'A race will do it, or two fares · pays $100', '150 to go');
  assert.equal(rank(300), null, '300 of 350 to go: not close');
  assert.equal(rank(400).line, 'A race win will do it · pays $100', '200 to go');
  assert.equal(rank(83_000), null, 'Fog Pilot, 18,000 to go');
  assert.equal(rank(100_000).title, '1,000 XP to Crosstown Comet');
  assert.equal(rank(100_000).line, 'Nearly there: keep driving · pays $400');
  assert.equal(rank(400_000), null, 'the top rank has no next');
  // (a rank with a prize names it: the Career page passes the name in standing.next.prize)
  const prized = (xp, prize) => { const s = standing(xp); return doNext({ standing: { ...s, next: { ...s.next, prize } } }).find((x) => x.kind === 'rank'); };
  assert.equal(prized(1_700, 'Marine layer pearl paint').line, 'A race will do it, or two fares · pays $150 and the Marine layer pearl paint');
  assert.equal(prized(1_700, null).line, 'A race will do it, or two fares · pays $150');
  // (the closer the rank, the earlier it comes)
  const near = doNext({ standing: standing(590), challenges });
  assert.equal(near[0].kind, 'rank');
  const far = doNext({ standing: standing(400), challenges });
  assert.deepEqual(kinds(far).slice(0, 2), ['challenge', 'rank']);
});

test('the challenge: the nearest with no medal; when each has one, the nearest not yet gold', () => {
  const pick = (list) => doNext({ challenges: list }).find((x) => x.kind === 'challenge') ?? null;
  assert.equal(pick(challenges).action.id, 'jump-beach');
  const medaled = challenges.map((c) => ({ ...c, medal: c.id === 'drift-marina' ? 'silver' : 'bronze' }));
  const up = pick(medaled);
  assert.equal(up.action.id, 'drift-marina');
  assert.equal(up.line, 'Drift zone · 400 ft away · 400 XP more for gold');
  assert.equal(pick(challenges.map((c) => ({ ...c, medal: 'gold' }))), null);
  assert.equal(pick(challenges.map((c) => ({ ...c, medal: 3 }))), null, 'a medal as a tier number');
  assert.equal(pick([{ id: 'new-1', kind: 'gauntlet', name: 'Lombard gauntlet', d: 50, medal: 0 }]).line, 'Challenge · 150 ft away · up to 840 XP', 'a kind added later');
  assert.equal(pick([{ id: 'far', kind: 'trap', name: 'Great Highway trap', d: 9000, medal: null }]).cost, 19);
  assert.equal(pick([null, { id: '', d: 5 }, { id: 'x', d: NaN }, { kind: 'jump', d: 3 }]), null, 'broken entries are passed over');
  assert.equal(pick('none'), null);
  assert.equal(Object.keys(KIND_LABEL).length, 9);
  assert.equal(pick([{ id: 'spill-filbert', kind: 'oranges', name: 'Filbert St hill spill', d: 80, medal: null }]).line.split(' · ')[0], 'Hill spill', 'the kinds of wave 1 by their own names');
});

test('today\'s shift: only when it is there to drive and not driven yet', () => {
  const daily = (d) => doNext({ daily: d }).find((x) => x.kind === 'daily') ?? null;
  assert.equal(daily({ ready: true, done: false, running: false, streak: 3 }).line, 'Keeps your 3-day streak · 475 XP');
  assert.equal(daily({ ready: true, streak: 30 }).line, 'Keeps your 30-day streak · 600 XP');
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
  assert.deepEqual([rival.title, rival.line, rival.action.type], ['Priya wants a rematch', 'Win it for their car and 500 XP', 'garage']);
  assert.equal(of({ rivals: [] }, 'rival'), null);
});

test('a number of another module that is near a round one', () => {
  const pages = [{ id: 'streets', module: 'streets', title: 'Streets' }, { id: 'relics', module: 'relics', title: 'Relics' }];
  const row = (rows, p = pages) => doNext({ rows, pages: p }, { most: 9 }).find((x) => x.kind === 'row') ?? null;
  const near = row([{ module: 'streets', id: 'names', label: 'Streets driven', value: 230, of: 2438 }]);
  assert.deepEqual([near.kicker, near.title, near.line], ['Streets', 'Streets driven: 230 of 2,438', '20 more to reach 250']);
  assert.deepEqual(near.action, { type: 'page', id: 'streets', label: 'Open Streets' });
  assert.equal(row([{ module: 'streets', id: 'names', label: 'Streets driven', value: 212, of: 2438 }]), null, '38 to go is not near 250');
  const last = row([{ module: 'relics', id: 'found', label: 'Relics found', value: 48, of: 50 }]);
  assert.deepEqual([last.title, last.line], ['Relics found: 48 of 50', '2 more and you have every one']);
  // (the nearest of several rows; the career's own rows, text values and empty rows are passed over)
  const best = row([
    { module: 'career', id: 'rank', label: 'Rank', value: 9, of: 30 },
    { module: 'gigs', id: 'done', label: 'Gigs done', value: 23 },
    { module: 'relics', id: 'found', label: 'Relics found', value: 9, of: 50 },
    { module: 'flow', id: 'best', label: 'Best chain', value: '×6' },
    { module: 'streets', id: 'blocks', label: 'Blocks', value: 0, of: 15671 },
    null,
  ]);
  assert.equal(best.title, 'Relics found: 9 of 50');
  assert.equal(best.line, '1 more to reach 10');
  const noPage = row([{ module: 'gigs', id: 'done', label: 'Gigs done', value: 24 }]);
  assert.deepEqual([noPage.kicker, noPage.line, noPage.action], ['Nearly there', '1 more to reach 25', null], 'a module with no page: no button');
  assert.equal(row([]), null);
  assert.equal(row('rows'), null);
});

test('roundAbove: the next round number, and the whole as the last one', () => {
  assert.deepEqual(roundAbove(0), { goal: 1, before: 0 });
  assert.deepEqual(roundAbove(1), { goal: 3, before: 1 });
  assert.deepEqual(roundAbove(7), { goal: 10, before: 5 });
  assert.deepEqual(roundAbove(10), { goal: 25, before: 10 });
  assert.deepEqual(roundAbove(249), { goal: 250, before: 100 });
  assert.deepEqual(roundAbove(2600, 15671), { goal: 5000, before: 2500 });
  assert.deepEqual(roundAbove(12_000, 15_671), { goal: 15_671, before: 10_000 });
  assert.deepEqual(roundAbove(30, 41), { goal: 41, before: 25 });
  assert.equal(roundAbove(50, 50), null, 'nothing left');
  assert.equal(roundAbove(-1), null);
  assert.equal(roundAbove(NaN), null);
  assert.equal(roundAbove(3e12), null);
});
