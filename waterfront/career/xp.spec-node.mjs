import assert from 'node:assert/strict';
import test from 'node:test';
import { XP, COUNTERS, XP_GUIDE, award, freshSeen, medalXp, distanceText, placeText } from './xp.mjs';
import { GAME_EVENTS } from '../game-events.mjs';

const xpOf = (seen, type, e, env) => award(seen, type, e, env)?.xp ?? 0;

test('every event on the bus but the career\'s own is worth XP', () => {
  const events = {
    fare: { mode: 'drive', cents: 2450, metres: 900, tripId: 't1' },
    race: { course: 'north', won: false, how: 'line', position: 5, field: 8, seconds: 91 },
    challenge: { id: 'jump-1', kind: 'jump', score: 30, medal: null, isNew: true },
    postcard: { id: 'pc-1', page: 'marina', pageDone: false, found: 1, total: 40 },
    daily: { day: '2026-12-13', total: 18_000, streak: 1 },
    flow: { points: 900, cents: 450, moves: 6, chain: 4, top: 'Near miss', counts: { near: 6 } },
    street: { id: 'c100', name: 'Lombard St', district: 'marina', metres: 120, newName: true },
    district: { district: 'marina', percent: 25 },
    relic: { id: 'r1', name: 'Test', found: 1, total: 50 },
    gig: { id: 'g1', title: 'Five fares before the fog', size: 'M', cents: 15_000 },
    request: { id: 'scenic', tripId: 't1', title: 'Past the Painted Ladies', met: true, cents: 500 },
    happening: { id: 'h1', kind: 'drive-by', title: 'Food-truck rally', cents: 2000, xp: 120 },
    feat: { id: 'air-3s', title: 'Three seconds of air', xp: 150 },
    regular: { id: 'r1', step: 2, title: 'Second ride', choice: 'a', cents: 900, xp: 140 },
    lost: { id: 'l1', item: 'badge', title: 'A conference badge', returned: true, cents: 1500, xp: 90 },
    grip: { id: 'g1', title: 'Powell & Market to Hyde & Beach', stops: 7, score: 82, cents: 3000, xp: 180 },
    viewer: { id: 'v1', place: 'coit', title: 'Coit Tower viewer', flagged: 3, missed: 0, cents: 600, xp: 90 },
    angel: { id: 'a1', deal: 'd1', kind: 'exit', title: 'An exit', cents: 40_000, xp: 120 },
    coldchain: { id: 'c1', run: 'dough', title: 'Mother Dough Run', delivered: true, grade: 'A', cents: 4000, xp: 180 },
    mixer: { id: 'm1', title: 'Out of the mixer', escaped: true, cornered: 1, seconds: 74, cents: 2500, xp: 140 },
    mission: { id: 'getaway', name: 'Getaway driver', won: true, stars: 2, cents: 32_000, seconds: 81, first: true, xp: 300 },
  };
  for (const type of GAME_EVENTS.filter((t) => t !== 'rank')) {
    const a = award(freshSeen(), type, events[type]);
    assert.ok(a && a.xp > 0, type + ' pays');
    assert.equal(a.kind, type);
    assert.ok(a.label.length > 0 && a.label.length <= 24, type + ' has a short label');
  }
  assert.equal(award(freshSeen(), 'rank', { rank: 2, title: 'Meter Runner', xp: 60 }), null, 'a rank is not worth XP');
  assert.equal(award(freshSeen(), 'unknown', {}), null);
  assert.equal(award(freshSeen(), 'fare', null), null);
  assert.equal(award(null, 'fare', {}), null);
});

test('a fare: 60, and 4 for each 100 m with the rider; a ride-along pays little', () => {
  const seen = freshSeen();
  assert.equal(xpOf(seen, 'fare', { mode: 'drive', metres: 0 }), 60);
  assert.equal(xpOf(seen, 'fare', { mode: 'drive', metres: 900 }), 96);
  assert.equal(xpOf(seen, 'fare', { mode: 'drive', metres: 2500 }), 160);
  assert.equal(xpOf(seen, 'fare', { mode: 'drive', metres: 50_000 }), 300, 'the distance counts up to 6 km');
  assert.equal(xpOf(seen, 'fare', { mode: 'drive' }), 60, 'no distance told');
  assert.equal(xpOf(seen, 'fare', { mode: 'drive', metres: -40 }), 60);
  assert.equal(xpOf(seen, 'fare', { mode: 'ride_along', metres: 3000 }), 10, 'the game drove');
  assert.deepEqual([seen.counts.fares, seen.counts.rideAlongs, seen.counts.fareMetres], [6, 1, 900 + 2500 + 6000]);
  assert.equal(award(freshSeen(), 'fare', { mode: 'drive', metres: 1240 }).detail, '0.8 mi');
  assert.equal(award(freshSeen(), 'fare', { mode: 'drive', metres: 20 }).detail, null);
});

test('a race: more for a better place, nothing for a forfeit', () => {
  const seen = freshSeen();
  assert.equal(xpOf(seen, 'race', { won: true, how: 'line', position: 1, field: 8 }), 500);
  assert.equal(xpOf(seen, 'race', { won: false, how: 'line', position: 2, field: 8 }), 300);
  assert.equal(xpOf(seen, 'race', { won: false, how: 'line', position: 3, field: 8 }), 220);
  assert.equal(xpOf(seen, 'race', { won: false, how: 'line', position: 6, field: 8 }), 150);
  assert.equal(xpOf(seen, 'race', { won: false, how: 'line', position: 2, field: 2 }), 150, 'second of two is last');
  assert.equal(xpOf(seen, 'race', { won: false, how: 'time', position: 8, field: 8 }), 50, 'the clock ran out');
  assert.equal(xpOf(seen, 'race', { won: false, how: 'forfeit', position: 8, field: 8 }), 0);
  assert.equal(xpOf(seen, 'race', { won: true, how: 'line', position: 1, field: 2, rematch: 'dax' }), 500);
  assert.deepEqual([seen.counts.races, seen.counts.wins], [7, 2], 'a forfeit is not a race driven');
  assert.equal(award(freshSeen(), 'race', { won: true, rematch: 'dax' }).detail, 'the rematch');
  assert.equal(award(freshSeen(), 'race', { won: false, how: 'line', position: 6, field: 8 }).detail, '6th place');
});

test('a challenge: a medal pays once for each step, a repeat pays only the run', () => {
  const seen = freshSeen();
  const run = (medal, isNew = false) => award(seen, 'challenge', { id: 'drift-beach', kind: 'drift', score: 1, medal, isNew });
  assert.equal(run(null, true).xp, 40, 'a first run with no medal');
  const bronze = run('bronze', true);
  assert.deepEqual([bronze.xp, bronze.label], [40 + 150, 'Bronze medal']);
  assert.equal(run('bronze').xp, 15, 'the same medal again');
  assert.equal(run(null).xp, 15);
  const gold = run('gold', true);
  assert.deepEqual([gold.xp, gold.label], [40 + 250 + 400, 'Gold medal'], 'bronze to gold pays silver and gold');
  assert.equal(run('gold', true).xp, 40);
  assert.equal(run('silver').xp, 15, 'a lower medal after gold');
  assert.equal(seen.medals['drift-beach'], 3);
  assert.equal(seen.counts.runs, 7);
  // (a first run straight to gold pays every step)
  assert.equal(xpOf(freshSeen(), 'challenge', { id: 'a', medal: 'gold', isNew: true }), 40 + 800);
  assert.equal(medalXp(0, 3), 800);
  assert.equal(medalXp(1, 2), 250);
  assert.equal(medalXp(3, 3), 0);
  assert.equal(medalXp(2, 1), 0);
  // (the game's own medalUp is not trusted: a Playground record that began again pays no medal twice)
  assert.equal(xpOf(seen, 'challenge', { id: 'drift-beach', medal: 'gold', medalUp: true, previousMedal: null, isNew: true }), 40);
  assert.equal(award(freshSeen(), 'challenge', { medal: 'gold' }), null, 'no id, no run');
  assert.equal(award(freshSeen(), 'challenge', { id: 'a', medal: 'gold', isNew: true }, { challengeName: () => 'Baker Beach drift' }).detail, 'Baker Beach drift');
});

test('a postcard, a relic and a district milestone pay once each', () => {
  const seen = freshSeen();
  assert.equal(xpOf(seen, 'postcard', { id: 'pc-1', found: 1, total: 40 }), 60);
  assert.equal(xpOf(seen, 'postcard', { id: 'pc-1', found: 1, total: 40 }), 0);
  assert.equal(xpOf(seen, 'postcard', { id: 'pc-2', found: 2, total: 40 }), 60);
  assert.equal(xpOf(seen, 'postcard', {}), 0);
  assert.equal(xpOf(seen, 'relic', { id: 'r1', name: 'Kibblr dial-up modem', found: 1, total: 50 }), 120);
  assert.equal(xpOf(seen, 'relic', { id: 'r1', name: 'Kibblr dial-up modem', found: 1, total: 50 }), 0);
  assert.equal(award(seen, 'relic', { id: 'r2', name: 'Kibblr dial-up modem' }).detail, 'Kibblr dial-up modem');
  assert.equal(xpOf(seen, 'district', { district: 'marina', percent: 25 }), 150);
  assert.equal(xpOf(seen, 'district', { district: 'marina', percent: 25 }), 0);
  assert.equal(xpOf(seen, 'district', { district: 'marina', percent: 50 }), 150);
  assert.equal(xpOf(seen, 'district', { district: 'marina', percent: 100 }), 300);
  assert.equal(xpOf(seen, 'district', { district: 'marina', percent: 100 }), 0);
  assert.equal(xpOf(seen, 'district', { district: 'mission', percent: 75 }), 150);
  assert.equal(xpOf(seen, 'district', { district: 'mission', percent: 40 }), 0, 'not a milestone');
  assert.equal(xpOf(seen, 'district', { district: null, percent: 25 }), 0);
  assert.equal(seen.counts.milestones, 4);
  const named = award(freshSeen(), 'district', { district: 'marina', percent: 100 }, { districtName: (id) => (id === 'marina' ? 'Marina' : null) });
  assert.deepEqual([named.label, named.detail], ['Marina', 'every street driven']);
  assert.equal(award(freshSeen(), 'district', { district: 'marina', percent: 50 }).label, 'marina', 'no name known: the id');
});

test('today\'s shift pays once a day, more on a streak, a little for a second go', () => {
  const seen = freshSeen();
  assert.equal(xpOf(seen, 'daily', { day: '2026-12-13', total: 100, streak: 1 }), 400);
  assert.equal(xpOf(seen, 'daily', { day: '2026-12-13', total: 900, streak: 1 }), 100);
  assert.equal(xpOf(seen, 'daily', { day: '2026-12-14', total: 100, streak: 2 }), 425);
  assert.equal(xpOf(seen, 'daily', { day: '2026-12-15', total: 100, streak: 40 }), 600, 'the streak adds 200 at most');
  assert.equal(xpOf(seen, 'daily', { day: '2026-12-16', total: 100, streak: null }), 400);
  assert.equal(xpOf(seen, 'daily', { total: 100 }), 100, 'no day told: never the full pay');
  assert.equal(seen.counts.dailies, 6);
  assert.deepEqual(seen.days, ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16']);
  // (the days kept are bounded)
  const long = freshSeen();
  for (let i = 0; i < 100; i++) award(long, 'daily', { day: '2027-01-' + String(i).padStart(3, '0'), streak: 1 });
  assert.equal(long.days.length, 60);
});

test('a flow chain pays its points divided by 20, 150 at most', () => {
  const seen = freshSeen();
  assert.equal(xpOf(seen, 'flow', { points: 900, moves: 6 }), 45);
  assert.equal(xpOf(seen, 'flow', { points: 19 }), 0);
  assert.equal(xpOf(seen, 'flow', { points: 99_999 }), 150);
  assert.equal(xpOf(seen, 'flow', { points: -5 }), 0);
  assert.equal(award(freshSeen(), 'flow', { points: 400, moves: 1 }).detail, '1 move');
  assert.equal(award(freshSeen(), 'flow', { points: 400, moves: 7 }).detail, '7 moves');
});

test('streets: 6 for a new block, 20 for the first block of a name, and never more than the city has', () => {
  const seen = freshSeen();
  const first = award(seen, 'street', { id: 'c1', name: 'Lombard St', newName: true });
  assert.deepEqual([first.xp, first.label, first.detail, first.merge], [20, 'New streets', 'Lombard St', true]);
  assert.equal(xpOf(seen, 'street', { id: 'c2', name: 'Lombard St', newName: false }), 6);
  assert.deepEqual([seen.counts.blocks, seen.counts.names], [2, 1]);
  // (a streets record that began again tells every block once more: the city's totals are the limit)
  const small = freshSeen(), limits = { blocks: 3, names: 1 };
  assert.equal(xpOf(small, 'street', { id: 'a', newName: true }, { limits }), 20);
  assert.equal(xpOf(small, 'street', { id: 'b', newName: true }, { limits }), 6, 'every name has paid: a block');
  assert.equal(xpOf(small, 'street', { id: 'c', newName: false }, { limits }), 6);
  assert.equal(xpOf(small, 'street', { id: 'd', newName: true }, { limits }), 0, 'every block has paid');
  assert.deepEqual([small.counts.blocks, small.counts.names], [3, 1]);
});

test('a gig pays by its size', () => {
  const seen = freshSeen();
  assert.equal(xpOf(seen, 'gig', { id: 'g1', title: 'A', size: 'S' }), 120);
  assert.equal(xpOf(seen, 'gig', { id: 'g2', title: 'B', size: 'M' }), 300);
  assert.equal(xpOf(seen, 'gig', { id: 'g3', title: 'C', size: 'L' }), 700);
  assert.equal(xpOf(seen, 'gig', { id: 'g4', title: 'D', size: 'XXL' }), 120, 'a size not known pays the smallest');
  assert.equal(seen.counts.gigs, 4);
  assert.equal(award(freshSeen(), 'gig', { id: 'g', title: 'x'.repeat(200), size: 'S' }).detail.length, 60, 'a long title is cut');
});

test('what can pay once is bounded: a flood of new ids stops paying', () => {
  const seen = freshSeen();
  let paid = 0;
  for (let i = 0; i < 1000; i++) paid += xpOf(seen, 'relic', { id: 'r' + i });
  assert.equal(paid, 400 * XP.relic);
  assert.equal(Object.keys(seen.relics).length, 400);
  const medals = freshSeen();
  for (let i = 0; i < 1000; i++) award(medals, 'challenge', { id: 'c' + i, medal: 'gold', isNew: true });
  assert.equal(Object.keys(medals.medals).length, 400);
  assert.equal(xpOf(medals, 'challenge', { id: 'c5000', medal: 'gold', isNew: true }), 40, 'the run still pays');
});

test('a fresh record has every counter at zero, and the guide names every way to earn', () => {
  const seen = freshSeen();
  assert.deepEqual(Object.keys(seen.counts), [...COUNTERS]);
  assert.ok(Object.values(seen.counts).every((v) => v === 0));
  assert.notEqual(freshSeen().medals, freshSeen().medals, 'each record has maps of its own');
  assert.equal(XP_GUIDE.length, 22);
  for (const [label, pays] of XP_GUIDE) assert.ok(label.length > 0 && /\d/.test(pays), label);
});

test('distances and places as a driver reads them', () => {
  assert.equal(distanceText(0), '0 ft');
  assert.equal(distanceText(84), '300 ft');
  assert.equal(distanceText(1240), '0.8 mi');
  assert.equal(distanceText(12_400), '7.7 mi');
  assert.equal(distanceText(NaN), '0 ft');
  assert.deepEqual([1, 2, 3, 4, 8].map(placeText), ['1st', '2nd', '3rd', '4th', '8th']);
});

test('a rider\'s request pays when it is met; a happening and a feat pay what they name, inside their range', () => {
  assert.equal(xpOf(freshSeen(), 'request', { id: 'scenic', met: true }), XP.request);
  assert.equal(award(freshSeen(), 'request', { id: 'scenic', met: false }), null, 'a request not met pays nothing');
  assert.equal(xpOf(freshSeen(), 'happening', { id: 'h', xp: 180 }), 180);
  assert.equal(xpOf(freshSeen(), 'happening', { id: 'h', xp: 9000 }), XP.happening.most);
  assert.equal(xpOf(freshSeen(), 'happening', { id: 'h', xp: 1 }), XP.happening.least);
  assert.equal(xpOf(freshSeen(), 'happening', { id: 'h' }), XP.happening.plain);
  assert.equal(xpOf(freshSeen(), 'feat', { id: 'f', xp: -5 }), XP.feat.plain);
  const seen = freshSeen();
  assert.equal(xpOf(seen, 'feat', { id: 'air-3s', xp: 150, title: 'Three seconds of air' }), 150);
  assert.equal(award(seen, 'feat', { id: 'air-3s', xp: 150 }), null, 'a feat pays once');
  assert.equal(award(seen, 'feat', { xp: 150 }), null, 'no id, no feat');
  assert.deepEqual([seen.counts.feats, seen.feats], [1, { 'air-3s': 1 }]);
});

test('wave 4: a kept lost item, an angel stake and a fold pay no XP; named XP is kept in its range', () => {
  assert.equal(award(freshSeen(), 'lost', { id: 'l1', title: 'A badge', returned: false, cents: 0 }), null);
  assert.equal(award(freshSeen(), 'angel', { id: 'a1', kind: 'stake', title: 'A stake', cents: -50_000 }), null);
  assert.equal(award(freshSeen(), 'angel', { id: 'a1', kind: 'fold', title: 'Folded', cents: 0 }), null);
  assert.equal(award(freshSeen(), 'angel', { id: 'a1', kind: 'exit', title: 'Acqui-hired for parts', cents: 0 }), null, 'an exit that paid nothing');
  assert.equal(award(freshSeen(), 'regular', { id: 'r1', title: 'A ride', xp: 9999 }).xp, XP.regular.most);
  assert.equal(award(freshSeen(), 'grip', { id: 'g1', title: 'A run', xp: 1 }).xp, XP.grip.least);
  assert.equal(award(freshSeen(), 'viewer', { id: 'v1', title: 'A look' }).xp, XP.viewer.plain);
  const seen = freshSeen();
  award(seen, 'regular', { id: 'r1', title: 'A ride' });
  award(seen, 'lost', { id: 'l1', title: 'A badge', returned: true });
  award(seen, 'grip', { id: 'g1', title: 'A run' });
  award(seen, 'viewer', { id: 'v1', title: 'A look' });
  award(seen, 'angel', { id: 'a1', kind: 'exit', title: 'An exit', cents: 100 });
  assert.deepEqual([seen.counts.regulars, seen.counts.returns, seen.counts.grips, seen.counts.viewers, seen.counts.exits], [1, 1, 1, 1, 1]);
});

test('a delivery not made and a caught slip pay no XP; named XP is kept in its range', () => {
  assert.equal(award(freshSeen(), 'coldchain', { id: 'c1', run: 'bricks', title: 'Compute Brick Run', delivered: false, cents: 0 }), null);
  assert.equal(award(freshSeen(), 'mixer', { id: 'm1', title: 'Cornered', escaped: false, cornered: 4 }), null);
  assert.equal(award(freshSeen(), 'mixer', { id: 'm1', title: 'Out', escaped: true, xp: 9999 }).xp, XP.mixer.most);
  assert.equal(award(freshSeen(), 'coldchain', { id: 'c1', title: 'A run', delivered: true, xp: 1 }).xp, XP.coldchain.least);
  assert.equal(award(freshSeen(), 'coldchain', { id: 'c1', title: 'A run', delivered: true }).xp, XP.coldchain.plain);
  const seen = freshSeen();
  award(seen, 'coldchain', { id: 'c1', title: 'A run', delivered: true });
  award(seen, 'mixer', { id: 'm1', title: 'Out', escaped: true });
  assert.deepEqual([seen.counts.deliveries, seen.counts.escapes], [1, 1]);
});

test('a mission pays by its stars, and a lost one pays no XP', () => {
  const seen = freshSeen(), won = { id: 'getaway', name: 'Getaway driver', won: true };
  assert.deepEqual([award(seen, 'mission', { ...won, xp: 300 }).xp, award(seen, 'mission', won).xp, award(seen, 'mission', { ...won, xp: 9999 }).xp], [300, XP.mission.plain, XP.mission.most]);
  assert.equal(award(seen, 'mission', { ...won, xp: 300 }).detail, 'Getaway driver');
  assert.equal(award(seen, 'mission', { ...won, won: false, xp: 300 }), null);
  assert.equal(seen.counts.missions, 4);
});
