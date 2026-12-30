import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardMission, takeMission, missionLive, storyTold } from './mission-offer.mjs';

const at = { x: -6900, z: -500, heading: 1 };

test('no missions module: no offer, nothing starts, nothing waits', () => {
  assert.equal(cardMission(undefined, at), null);
  assert.equal(takeMission(undefined, 'getaway'), null);
  assert.equal(missionLive(undefined), false);
});

test('the card gets the name and id of the mission near the player', () => {
  let asked = null;
  const m = { offer: (p) => { asked = p; return { id: 'getaway', name: 'Getaway driver', goal: 'Lose them!', meters: 300 }; } };
  assert.deepEqual(cardMission(m, at), { id: 'getaway', name: 'Getaway driver' });
  assert.deepEqual(asked, { x: at.x, z: at.z });
  assert.equal(cardMission({ offer: () => null }, at), null);
});

test('a press starts the mission; when it cannot start, the arrow leads there', () => {
  const calls = [];
  const m = (play, guide) => ({ play: (id) => { calls.push('play ' + id); return play; }, guide: (id) => { calls.push('guide ' + id); return guide; } });
  assert.equal(takeMission(m(true, true), 'getaway'), 'play');
  assert.deepEqual(calls.splice(0), ['play getaway']);
  assert.equal(takeMission(m(false, true), 'getaway'), 'guide');
  assert.deepEqual(calls.splice(0), ['play getaway', 'guide getaway']);
  assert.equal(takeMission(m(false, false), 'getaway'), null);
});

test('a fault in the missions never breaks the card', () => {
  const bad = () => { throw new Error('not ready'); };
  const m = { offer: bad, play: bad, guide: bad, live: bad };
  assert.equal(cardMission(m, at), null);
  assert.equal(takeMission(m, 'getaway'), null);
  assert.equal(missionLive(m), false);
});

test('a mission is live while it has an id', () => {
  assert.equal(missionLive({ live: () => 'getaway' }), true);
  assert.equal(missionLive({ live: () => null }), false);
});

test('key Y begins the next chapter only while the line under the map names one (issue 573)', () => {
  const line = (o = {}) => ({ hidden: false, dataset: { story: 'bomb' }, checkVisibility: () => true, ...o });
  assert.equal(storyTold(line()), true);
  assert.equal(storyTold(line({ hidden: true })), false, 'a rider is booked, or an offer stands on the screen');
  assert.equal(storyTold(line({ dataset: { story: '' } })), false, 'it names a fare');
  assert.equal(storyTold(line({ checkVisibility: () => false })), false, 'the player\'s own goal is on the map: the style hides it');
  assert.equal(storyTold(null), true, 'a page without that line');
  assert.match(readFileSync(new URL('./index.js', import.meta.url), 'utf8'), /next\.dataset\.story = thing\.story \?\? '';/);
});
