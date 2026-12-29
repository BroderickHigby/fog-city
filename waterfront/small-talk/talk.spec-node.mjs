import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { cameraSide, canAnswer, createTalk, inReach, pickPerson, TALK } from './talk.mjs';
import { makeHold, standHeld, turned } from './hold.mjs';
import { ACTIVITIES } from '../park-life/activities.mjs';
import { STYLES } from '../street-music/bands.mjs';

const DT = 1 / 60, me = (o = {}) => ({ x: 0, y: 0, z: 0, heading: 0, speed: 0, ...o });
const her = (o = {}) => ({ id: 1, x: 0, y: 0, z: -2, kind: 'street', ...o });
const run = (talk, s, player, people, clear) => { for (let t = 0; t < s; t += DT) talk.step(DT, player, people, clear); };
const make = () => createTalk({ random: () => .4 });

test('the person in front is meant, not the one behind, above or past a wall', () => {
  assert.ok(inReach(me(), her()));
  assert.equal(inReach(me(), her({ z: 2 })), null);
  assert.equal(inReach(me(), her({ y: 3 })), null);
  assert.equal(inReach(me(), her({ z: -3 })), null);
  assert.equal(inReach(me(), her(), TALK.reach, () => false), null);
  assert.equal(pickPerson(me(), [her({ id: 2, x: 1.6, z: -1.6 }), her()]).id, 1);
});

test('the person meant does not change from step to step between two at the same distance', () => {
  const two = [her({ id: 1, x: -.5 }), her({ id: 2, x: .45 })];
  assert.equal(pickPerson(me(), two, 1).id, 1);
  assert.equal(pickPerson(me(), two, 2).id, 2);
});

test('a person stops for a player who stands, waits, then walks on and is not stopped twice', () => {
  const talk = make();
  run(talk, .2, me(), [her()]); assert.equal(talk.hold.id, null);
  run(talk, .3, me(), [her()]); assert.equal(talk.hold.id, 1);
  run(talk, 7, me(), [her()]); assert.equal(talk.hold.id, null);
  run(talk, 5, me({ speed: 5 }), [her()]); run(talk, 2, me(), [her()]);
  assert.equal(talk.hold.id, null);
  assert.equal(talk.offers, 'talk');
});

test('nobody stops for a player who runs by', () => {
  const talk = make();
  run(talk, 2, me({ speed: 6 }), [her()]);
  assert.equal(talk.hold.id, null);
});

test('the key gives an answer after the turn, and it ends by itself within 6 seconds', () => {
  const talk = make(), people = [her()];
  run(talk, .1, me(), people);
  assert.equal(talk.press(), true);
  assert.equal(talk.speech, null);
  run(talk, .5, me(), people);
  assert.ok(talk.speech.text && talk.hold.speaking);
  run(talk, 5.6, me(), people);
  assert.equal(talk.speech, null);
  assert.equal(talk.hold.id, null);
});

test('the key sends the person on, twice in a row, and does not touch a second person', () => {
  const talk = make(), people = [her(), her({ id: 2, x: 2.2, z: -.9 })];
  for (let i = 0; i < 2; i++) {
    run(talk, .1, me(), people); talk.press(); run(talk, .5, me(), people);
    assert.equal(talk.hold.id, 1);
    assert.equal(talk.press(), true);
    assert.equal(talk.speech, null); assert.equal(talk.hold.id, null);
  }
  assert.equal(talk.info().talks, 2);
});

test('the key is free with nobody in reach', () => {
  const talk = make();
  run(talk, 1, me(), []);
  assert.equal(talk.press(), false);
});

test('the talk ends when the player leaves, gets in a car, or the person turns into a robot or falls', () => {
  for (const [player, people] of [[me({ z: 4 }), [her()]], [null, []], [me(), []]]) {
    const talk = make();
    run(talk, .1, me(), [her()]); talk.press(); run(talk, .5, me(), [her()]);
    talk.step(DT, player, people);
    assert.equal(talk.speech, null); assert.equal(talk.hold.id, null); assert.equal(talk.hold.speaking, false);
  }
});

test('a held person stands and turns to the player at a person\'s pace', () => {
  const hold = Object.assign(makeHold(), { id: 7, x: 0, z: 5, speaking: true }), p = { id: 7, x: 0, z: 0, heading: 0, v: 1.2 };
  assert.equal(standHeld(hold, { ...p, id: 8 }, DT), false);
  assert.equal(standHeld(null, p, DT), false);
  standHeld(hold, p, DT);
  assert.equal(p.v, 0); assert.equal(p.chat, true);
  assert.ok(Math.abs(p.heading) <= 4 * DT + 1e-9);
  for (let i = 0; i < 60; i++) p.heading = turned(hold, 0, 0, p.heading, DT);
  assert.ok(Math.abs(Math.abs(p.heading) - Math.PI) < .01);
});

test('the camera goes to the side that keeps the person in view beside the player', () => {
  assert.equal(cameraSide(me(), her({ x: .8 })), -1);
  assert.equal(cameraSide(me(), her({ x: -.8 })), 1);
  assert.equal(cameraSide(me({ heading: 3 }), her({ x: .8, z: 2 })), 1);
});

test('the ray gun is out of the way while somebody stops for the player and a moment after, and not for people who walk past', () => {
  const talk = make();
  run(talk, .2, me({ speed: 4 }), [her()]); assert.equal(talk.friendly, false);
  run(talk, 1, me(), [her()]); assert.equal(talk.friendly, true);
  talk.press(); run(talk, .5, me(), [her()]); assert.equal(talk.friendly, true);
  talk.press(); run(talk, TALK.calm / 2, me(), []); assert.equal(talk.friendly, true);
  run(talk, TALK.calm, me(), []); assert.equal(talk.friendly, false);
  run(talk, 1, me(), [her({ id: 2 })]); assert.equal(talk.friendly, true);
  talk.step(DT, null); assert.equal(talk.friendly, false, 'at once when he raises it');
});

test('with a controller an offer on the screen comes before a talk, and the game asks for something that is there', () => {
  const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8'), line = read('main.js').match(/const offerHasX = .*/)?.[0] ?? '';
  assert.match(line, /holding\(\) === 'pad' && Boolean\(loops\?\.offering\(\)/);
  assert.match(read('main.js'), /const mayTalk = .*!offerHasX\(\)/);
  assert.match(read('loops/index.js'), /^ {4}offering: hud\.offering,$/m);
  assert.match(line, /gunplay\?\.wantsX/, 'by Robot night X pulls the gun, so the prompt must not say "X \u00b7 Talk"');
});

test('nobody is talked to in a look through a coin viewer: the controller\'s X, held, ends the look', () => {
  const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  assert.match(read('main.js'), /const mayTalk = .*!globalThis\.__fogLoops\?\.handsOn\?\.\(\)/);
  assert.match(read('loops/index.js'), /^ {4}handsOn: hud\.handsOn,$/m);
  assert.match(read('loops/hud.js'), /return \{ [^}]*handsOn: busyHands,/);
});

test('who plays an instrument or juggles is not talked to, the people who listen are', () => {
  assert.ok(canAnswer({ still: true, member: { role: 'listener' } }));
  for (const no of [{ still: false, member: {} }, { still: true, member: { fall: {} } }, { still: true, member: { plays: true } }]) assert.equal(canAnswer(no), false);
  for (const act of [...Object.keys(STYLES).filter((a) => a !== 'street-dancers'), 'town-player', 'juggler']) {
    const cast = ACTIVITIES[act].cast({ seed: 3 }), players = cast.filter((m) => m.plays);
    assert.ok(players.length > 0 && players.length < cast.length, `${act}: ${players.length} of ${cast.length} play`);
    assert.ok(cast.every((m) => !/listener|fan/.test(m.role) || !m.plays), act);
  }
});
