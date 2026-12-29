import test from 'node:test';
import assert from 'node:assert/strict';
import { handOf, rowsWrong, KNOWN } from './pad-bindings.mjs';

/** Just enough of a page for the help screen: an element keeps its children and its words. */
const element = (tag) => ({ tag, children: [], dataset: {}, className: '', textContent: '',
  append(...c) { this.children.push(...c.filter((x) => typeof x !== 'string')); }, replaceChildren(...c) { this.children = c; } });
const all = (e, tag) => e.children.flatMap((c) => [...(c.tag === tag ? [c] : []), ...all(c, tag)]);

/** The rows of the game's own help screen: { section: [[action, words], ...] }. */
async function helpScreen(raceTune, guns) {
  const had = globalThis.document;
  globalThis.document = { createElement: element, createDocumentFragment: () => element('#fragment'), getElementById: () => null };
  try {
    const { fillControlGuide } = await import('../../../../../waterfront/start-menu.js'), box = element('div');
    fillControlGuide(box, raceTune, guns, true); // (true: a controller is plugged in)
    return Object.fromEntries(all(box, 'section').map((e) => [all(e, 'h3')[0].textContent, all(e, 'dt').map((dt, n) => [dt.textContent,
      all(e, 'dd')[n].children.map((c) => c.textContent).join(' ')])]));
  } finally { globalThis.document = had; }
}

test('the words of a row give the buttons by their number', () => {
  assert.deepEqual(handOf('A / LB'), [0, 4]);
  assert.deepEqual(handOf('B + steer'), [1]);
  assert.deepEqual(handOf('View'), [8]);
  assert.deepEqual(handOf('D-pad ↑'), [12]);
  assert.deepEqual(handOf('D-pad'), [13, 12]);
  assert.deepEqual(handOf('D-pad ← / →'), [14, 15]);
  assert.deepEqual(handOf('RT on foot / LB in the car'), [7, 4]);
  assert.deepEqual(handOf('Hold L3'), [10]);
  assert.deepEqual(handOf('RT half way'), [7]);
  assert.deepEqual(handOf('X with a gun out'), [2]);
  assert.equal(handOf('Left stick'), 'stick');
  assert.equal(handOf('Right stick'), 'right stick');
  assert.equal(handOf('Q'), null);
  assert.equal(handOf(''), null);
});

test('a row that the robot has no check for is named, and so is a row that is gone', () => {
  assert.equal(rowsWrong([['Gas', 'RT']], ['Gas']), '');
  assert.match(rowsWrong([['Gas', 'RT'], ['Fly', 'Y']], ['Gas']), /no check for "Fly: Y"/);
  assert.match(rowsWrong([['Gas', 'the pedal']], ['Gas']), /names no button/);
  assert.match(rowsWrong([], ['Gas']), /"Gas" is gone/);
});

test('the robot reads the buttons of the game\'s own help screen, in the street and in a race', async () => {
  for (const [raceTune, guns] of [[false, false], [false, true], [true, false], [true, true]]) {
    const { Controller: rows } = await helpScreen(raceTune, guns);
    // (without guns the rows about them are not there)
    assert.equal(rowsWrong(rows, KNOWN[raceTune ? 'race' : 'street'].filter((action) => guns || !/gun|[Ss]ho[ot]|Put it away|^Aim$|^Reload$|^Robot night/.test(action))), '');
  }
});
