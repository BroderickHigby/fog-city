// node --test scripts/qa/waterfront/playthrough/scenarios/talk.spec-node.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { answerWrong } from './talk.mjs';

test('an answer of twelve words that is gone in time is right; each thing that is wrong with one is named', () => {
  const text = 'one two three four five six seven eight nine ten eleven twelve';
  assert.equal(answerWrong({ text, seconds: 5.8 }), '');
  assert.match(answerWrong({ text: text + ' thirteen', seconds: 3 }), /13 words/);
  assert.match(answerWrong({ text, seconds: 6.4 }), /6\.4 s/);
  assert.match(answerWrong({ text, seconds: Infinity }), /Infinity s/);
  assert.match(answerWrong({ text: ' ', seconds: 2 }), /no words/);
  assert.match(answerWrong({ text: null, seconds: 2 }), /no words/);
  assert.match(answerWrong({ text, seconds: 2, whole: false }), /off the screen/);
});

/** The two page files with a street of `people` ({ id, x, y, z }) around a player at 0, 0 who faces north. `offer`: whom the game offers a word with. */
function page({ people, offer = () => null, player = { x: 0, y: 0, z: 0, heading: 0 } }) {
  const pt = { goals: {}, views: {}, finding() {} };
  vm.runInNewContext(['on-foot', 'talk'].map((name) => readFileSync(new URL(`../${name}.page.js`, import.meta.url), 'utf8')).join('\n'), { pt, Math, Object, Set, Boolean, document: {}, window: {} });
  const feet = (q) => Math.hypot(q.x - player.x, q.z - player.z) * 3.281;
  const w = { talk: { info: () => ({ target: offer() }) }, guns: { people: () => people.map((q) => ({ ...q, feet: feet(q) })).sort((a, b) => a.feet - b.feet) } };
  const bot = { goal: { kind: 'meet' }, skill: { react: 6 } };
  return { bot, at: (tick) => Array.from(pt.goals.meet({ onFoot: player, simTick: tick }, w, bot).pad.axes) };
}

test('the player walks up to the nearest person on their level, slowly for the last steps, and stands when a word is offered', () => {
  let offered = null;
  const people = [{ id: 7, x: 0, y: 0, z: -9 }, { id: 8, x: 0, y: -4, z: 3 }], p = page({ people, offer: () => offered });
  assert.deepEqual(p.at(0), [0, -1, 0, 0]);          // straight on, at a walk (8 stands on the beach below)
  people[0].z = -3;
  const [, forward] = p.at(6);
  assert.ok(forward < 0 && forward > -.6, `the last steps are slow (${forward})`);
  offered = 7;
  assert.deepEqual(p.at(12), [0, 0, 0, 0]);
});

test('a person who gives no line for 14 s is left alone, and who was asked before is not asked again', () => {
  // (the jogger stays 5 m ahead, and the player walks: who stands still is stuck, and steps aside)
  const player = { x: 0, y: 0, z: 0, heading: 0 }, people = [{ id: 7, x: 0, y: 0, z: -5 }, { id: 9, x: 12, y: 0, z: -2 }], p = page({ people, player });
  assert.equal(p.at(0)[0], 0);
  player.z = -1; people[0].z = -6; p.at(60 * 14 + 1);
  player.z = -2;
  assert.ok(p.at(60 * 14 + 7)[0] > .5, 'the player turns to the other person');
  const q = page({ people, player });
  q.bot.goal.not = [7];
  assert.ok(q.at(0)[0] > .5);
});
