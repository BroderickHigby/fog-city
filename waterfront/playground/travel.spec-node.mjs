import test from 'node:test';
import assert from 'node:assert/strict';
import { cardAllowed, createGone, createPutAway, fareLeads, GONE_M, jumpTarget, OFFER, offersAt } from './travel.mjs';
import { RULES } from './kinds/index.mjs';

test('the newest choice leads: a fare taken after the point does, the one that was on board when it was set does not', () => {
  assert.equal(fareLeads(null), false);
  assert.equal(fareLeads({ phase: 'pickup', tripId: 7 }), true);
  assert.equal(fareLeads({ phase: 'drop', tripId: 7 }, 7), false);
  assert.equal(fareLeads({ phase: 'pickup', tripId: 8 }, 7), true);
  // (a paid or expired fare left in place leads nobody)
  assert.equal(fareLeads({ phase: 'complete', tripId: 7 }), false);
  assert.equal(fareLeads({ phase: 'expired', tripId: 7 }), false);
});

test('an activity is joined on its own start line; a plain waypoint on its street', () => {
  const wp = { x: 100, z: -50, id: null, name: 'Bay Street' };
  assert.deepEqual(jumpTarget(wp, null), { x: 100, z: -50 });
  assert.deepEqual(jumpTarget({ ...wp, id: 'jump-1' }, { start: { x: 5, z: 6, heading: 1.2 } }), { x: 5, z: 6, heading: 1.2 });
});

test('a marker offers its challenge to a car that comes slowly, and the line goes when it drives past', () => {
  /** A drive past the marker at `speed` [m/s]: the way [m] on which the line stood. */
  const past = (speed, more = {}) => { let up = false, stood = 0; for (let x = -60; x < 60; x += 0.5) { up = offersAt({ d: Math.abs(x), speed, up, ...more }, RULES); if (up) stood += 0.5; } return { stood, up }; };
  assert.equal(past(16).stood, 0, 'at 36 mph it never comes up');
  const slow = past(8);
  assert.ok(slow.stood >= RULES.markerReach && slow.stood <= RULES.markerReach + OFFER.goneM + 1, slow.stood + ' m'); assert.equal(slow.up, false);
  // (it came up slowly, and the car sets off again: it goes all the same)
  assert.equal(offersAt({ d: OFFER.goneM - 1, speed: 20, up: true }, RULES), true); assert.equal(offersAt({ d: OFFER.goneM + 1, speed: 20, up: true }, RULES), false);
  // in the quiet minute after a game only what the player came for
  assert.equal(past(8, { rest: true }).stood, 0, 'passing by');
  assert.ok(past(8, { rest: true, mine: true }).stood > 0, 'their own point on the map');
  assert.equal(offersAt({ d: 3, speed: 0, rest: true }, RULES), true, 'they stopped at it');
});

test('a drive that begins beside a marker is not about it: its line waits until the player comes back, or picks it on the map', () => {
  const list = [{ id: 'hill-spill', start: { x: 0, z: 0 } }, { id: 'delivery', start: { x: 500, z: 0 } }], at = (x) => ({ x, z: 0 });
  // (issue 904: at Filbert Street and at Clement Street the first press of the controller's X was the challenge's, not a rider's)
  const away = createPutAway(list, RULES.rearm);
  away.frame(at(4)); assert.equal(away.id(), 'hill-spill', 'the drive begins at its marker');
  away.frame(at(RULES.rearm - 1)); assert.equal(away.id(), 'hill-spill', 'it is not left yet');
  away.frame(at(RULES.rearm + 1)); assert.equal(away.id(), null, 'the player has left it');
  away.frame(at(4)); assert.equal(away.id(), null, 'and comes back: it offers itself');
  away.frame(at(498)); assert.equal(away.id(), null, 'one that the player drives to offers itself at once');
  // the start menu again, and a new drive, which begins at the other one
  away.frame(at(498), true); away.frame(at(498)); assert.equal(away.id(), 'delivery');
  away.picked('hill-spill'); assert.equal(away.id(), 'delivery', 'another one was picked');
  away.picked('delivery'); assert.equal(away.id(), null, 'picked on the map: it offers itself where the player stands');
  // a game that the player put away, a jump that lands beside a marker, and one that lands in the clear
  away.put('hill-spill'); away.frame(at(3)); assert.equal(away.id(), 'hill-spill');
  away.landed(at(510)); assert.equal(away.id(), 'delivery');
  away.landed(at(250)); assert.equal(away.id(), null);
  away.put(null); assert.equal(away.id(), null);
  // (no place to be yet: the drive has not begun)
  const early = createPutAway(list, RULES.rearm); early.frame(null); early.frame(at(4)); assert.equal(early.id(), 'hill-spill');
});

test('driving away ends a run; a detour round a block does not, and a new place to go to begins anew', () => {
  const gone = createGone(), door = { x: 0, z: 0 };
  for (let x = 300; x > 0; x -= 5) assert.equal(gone({ x, z: 0 }, door), false, 'on the way to it');
  for (let x = 0; x < GONE_M - 10; x += 5) assert.equal(gone({ x, z: 0 }, door), false, x + ' m past it');
  assert.equal(gone({ x: GONE_M + 1, z: 0 }, door), true);
  assert.equal(gone({ x: GONE_M + 1, z: 0 }, { x: 900, z: 900 }), false, 'the next door');
  assert.equal(gone({ x: GONE_M + 1, z: 0 }, null), false, 'nowhere to go: a jump in the air');
  // (the point ahead on a course runs along with the car)
  const on = createGone(); for (let x = 0; x < 3000; x += 10) assert.equal(on({ x, z: 0 }, { x: x + 45, z: 0 }), false);
  // (it starts far away: the first place it is seen from counts, not the way there)
  const far = createGone(); assert.equal(far({ x: 5000, z: 0 }, door), false); assert.equal(far({ x: 5000 + GONE_M + 1, z: 0 }, door), true);
});

test('a marker offers its challenge in free roam, and again after a paid or expired fare', () => {
  const g = { car: { x: 0, z: 0 }, mode: 'driver' };
  assert.equal(cardAllowed(g), true);
  assert.equal(cardAllowed({ ...g, fare: { phase: 'complete', settled: true } }), true);
  assert.equal(cardAllowed({ ...g, fare: { phase: 'expired' } }), true);
});

test('no offer during a fare under way, a race, a menu, or away from the wheel', () => {
  const g = { car: { x: 0, z: 0 }, mode: 'driver' };
  assert.equal(cardAllowed({ ...g, fare: { phase: 'pickup' } }), false);
  assert.equal(cardAllowed({ ...g, fare: { phase: 'drop' } }), false);
  assert.equal(cardAllowed({ ...g, raceBusy: true }), false);
  assert.equal(cardAllowed({ ...g, menuOpen: true }), false);
  assert.equal(cardAllowed({ ...g, mode: 'tour' }), false);
  assert.equal(cardAllowed({ ...g, car: null }), false);
});
