// The offer of something far away (offer.mjs): a few seconds on the screen, back when taken, back when near.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EDGE_M, FAR_M, LOOK_TICKS, NEAR_M, OFFER_TICKS, createOffer } from './offer.mjs';

const FAR = 900;
/** `n` frames of one tick with the card on the screen; the last answer. */
const run = (o, n, away = FAR, area = false, seen = 1) => { let up = false; for (let i = 0; i < n; i++) up = o.shows(away, area, 1, seen); return up; };

test('an offer shows for its few seconds, then its card goes', () => {
  const o = createOffer();
  assert.equal(o.shows(FAR, false, 1, 0), false, 'no offer made yet');
  o.make();
  assert.equal(run(o, OFFER_TICKS - 1), true);
  assert.equal(run(o, 1), false);
  assert.equal(run(o, 5000), false, 'it does not come back by itself');
  assert.ok(OFFER_TICKS <= 15 * 60, 'a few seconds');
  o.make();
  assert.equal(run(o, 1), true, 'the next one is an offer again');
});

test('only the time on the screen counts: an offer behind another card waits', () => {
  const o = createOffer();
  o.make();
  assert.equal(run(o, 5000, FAR, false, 0), true);
  assert.equal(run(o, OFFER_TICKS), false);
});

test('taken (the waypoint stands at it): the card stays, until the player clears the waypoint on the way', () => {
  let at = false;
  const o = createOffer(() => at);
  o.make();
  run(o, OFFER_TICKS + 10);
  at = true;
  assert.equal(run(o, LOOK_TICKS), true);
  assert.equal(o.mine(), true);
  assert.equal(run(o, 20_000), true, 'for as long as it takes');
  at = false;
  assert.equal(run(o, LOOK_TICKS), false, 'cleared far away: no longer wanted');
});

test('the waypoint goes on arrival: the offer stays taken until the player leaves', () => {
  let at = true;
  const o = createOffer(() => at);
  o.make();
  run(o, OFFER_TICKS + 10, FAR, true);
  assert.equal(run(o, 10, 0, true), true);
  at = false;
  assert.equal(run(o, 5000, 0, true), true, 'in the area they came for');
  assert.equal(o.mine(), false, 'and the card says the distance itself again');
  assert.equal(run(o, 1, EDGE_M + 1, true), false);
});

test('a press on the card is seen at once, not at the next look', () => {
  let at = false;
  const o = createOffer(() => at);
  o.make();
  o.shows(FAR, false, 1, 1);
  at = true;
  o.shows(FAR, false, 1, 1);
  assert.equal(o.mine(), false);
  o.look();
  o.shows(FAR, false, 1, 1);
  assert.equal(o.mine(), true);
});

test('near a place the card is back, with no flicker at the edge', () => {
  const o = createOffer();
  o.make();
  run(o, OFFER_TICKS);
  assert.equal(run(o, 1, NEAR_M + 1), false);
  assert.equal(run(o, 1, NEAR_M), true);
  assert.equal(run(o, 5000, NEAR_M + 20), true, 'as long as the player is about');
  assert.equal(run(o, 1, FAR_M + 1), false);
  assert.equal(run(o, 1, FAR_M - 1), false);
  assert.equal(run(o, 1, null), false, 'the distance is not known: not near');
});

test('an area is said again on the way in, not all the way through', () => {
  const o = createOffer();
  o.make();
  run(o, OFFER_TICKS, 400, true);
  assert.equal(run(o, 1, 100, true), false, 'near its edge is not in it');
  assert.equal(run(o, 1, 0, true), true);
  assert.equal(run(o, OFFER_TICKS, 0, true), false);
  assert.equal(run(o, 1, EDGE_M - 1, true), false, 'a step over the edge and back is no new way in');
  assert.equal(run(o, 1, 0, true), false);
  run(o, 1, EDGE_M + 1, true);
  assert.equal(run(o, 1, 0, true), true, 'left and back');
});
