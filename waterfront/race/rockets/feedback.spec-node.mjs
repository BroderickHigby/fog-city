// Run: node --test waterfront/race/rockets/feedback.spec-node.mjs
// What the player is told about the rockets (issues 712, 713; owner 2026-12-28).
import test from 'node:test';
import assert from 'node:assert/strict';
import { FEEDBACK, createHealth, dodgeWords, hitLine, incoming, limp, tipWanted, tipWords } from './feedback.mjs';
import { barChips } from '../../control-hints/bar.mjs';

test('a hit, a car put out, a miss and a confetti pop each have their own line', () => {
  assert.deepEqual(hitLine({ outcome: 'explode', name: 'Moss' }), { text: 'BOOM! Moss is out', kind: 'out' });
  assert.deepEqual(hitLine({ outcome: 'flip', name: 'Moss' }), { text: 'HIT! Moss flipped', kind: 'hit' });
  assert.equal(hitLine({ outcome: 'shove', name: 'Moss' }).kind, 'hit');
  assert.deepEqual(hitLine({}), { text: 'Miss', kind: 'miss' });
  assert.equal(hitLine({ pop: true }).kind, 'pop');
});

test('the callout names the button in the player\'s hands, until three rockets were fired in all', () => {
  assert.equal(tipWords('pad').button, barChips({ show: true, race: true, rockets: true }, 'pad').find((c) => c.id === 'rocket').cap, 'the tip and the row of buttons name the same one');
  assert.equal(tipWords('pad').button, 'X', 'X always fires; Y lets the player out beside a stopped rival');
  assert.equal(tipWords('keys').button, 'X');
  assert.match(tipWords('touch').text, /^Tap Rocket/);
  assert.match(tipWords('pad').text, /Press X to fire the rockets on your roof/);
  assert.equal(tipWanted(0), true);
  assert.equal(tipWanted(FEEDBACK.tip.until), false);
});

test('a rival rocket chasing the player is a warning with a way to dodge; one aimed at another car or far away is not', () => {
  const me = { x: 0, z: 0, heading: 0 };
  const behind = { by: 'race:dax', target: 'player', x: 0, z: 30, vx: 0, vz: -60 };
  const t = incoming([behind], me);
  assert.ok(t && t.behind && Math.abs(t.side) < .1 && t.seconds < 1, JSON.stringify(t));
  assert.match(dodgeWords(t, 'pad'), /MISSILE BEHIND YOU! Swerve hard or boost \(A\)/);
  assert.equal(incoming([{ ...behind, target: 'race:moss' }], me), null);
  assert.equal(incoming([{ ...behind, by: 'player' }], me), null);
  assert.equal(incoming([{ ...behind, z: 400 }], me), null);
  const right = incoming([{ by: 'race:dax', target: 'player', x: 20, z: -5, vx: -60, vz: 0 }], me);
  assert.ok(right.side > .5 && !right.behind, JSON.stringify(right));
});

test('health falls with each blast, mends after a quiet spell, and at zero the car limps for a moment then is whole', () => {
  const h = createHealth();
  h.hit('flip');
  assert.equal(h.value, 100 - FEEDBACK.health.flip);
  h.step(1);
  assert.equal(h.value, 100 - FEEDBACK.health.flip, 'no mending right after a hit');
  for (let i = 0; i < 60 * 10; i++) h.step(1 / 60);
  assert.equal(Math.round(h.value), 100);
  let wrecked = false;
  for (let i = 0; i < 5 && !wrecked; i++) wrecked = h.hit('explode');
  assert.ok(wrecked && h.value === 0 && h.wrecked > 0);
  assert.equal(limp(40, h.wrecked), FEEDBACK.wrecked.limp);
  assert.equal(limp(10, h.wrecked), 10);
  for (let i = 0; i < 60 * (FEEDBACK.wrecked.s + .1); i++) h.step(1 / 60);
  assert.equal(h.wrecked, 0);
  assert.equal(h.value, 100);
  assert.equal(limp(40, h.wrecked), 40);
});
