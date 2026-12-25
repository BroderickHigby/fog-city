import test from 'node:test';
import assert from 'node:assert/strict';
import { handOf, rowsWrong, KNOWN } from './pad-bindings.mjs';

/** Just enough of a page for the help screen: an element keeps its children and its words. */
const element = (tag) => ({ tag, children: [], dataset: {}, className: '', textContent: '',
  append(...c) { this.children.push(...c.filter((x) => typeof x !== 'string')); }, replaceChildren(...c) { this.children = c; } });
const all = (e, tag) => e.children.flatMap((c) => [...(c.tag === tag ? [c] : []), ...all(c, tag)]);

/** The rows of the game's own help screen: { section: [[action, words], ...] }. */
async function helpScreen(raceTune) {
  const had = globalThis.document;
  globalThis.document = { createElement: element, createDocumentFragment: () => element('#fragment') };
  try {
    const { fillControlGuide } = await import('../../../../../waterfront/start-menu.js'), box = element('div');
    fillControlGuide(box, raceTune);
    return Object.fromEntries(all(box, 'section').map((e) => [all(e, 'h3')[0].textContent, all(e, 'dt').map((dt, n) => [dt.textContent,
      all(e, 'dd')[n].children.map((c) => c.textContent).join(' ')])]));
  } finally { globalThis.document = had; }
}

test('the words of a row give the buttons by their number', () => {
  assert.deepEqual(handOf('LB / R3'), [4, 11]);
  assert.deepEqual(handOf('View'), [8]);
  assert.deepEqual(handOf('D-pad ↑'), [12]);
  assert.deepEqual(handOf('D-pad'), [13, 12]);
  assert.equal(handOf('Left stick'), 'stick');
  assert.equal(handOf('Q'), null);
  assert.equal(handOf(''), null);
});

test('a row that the robot has no check for is named, and so is a row that is gone', () => {
  assert.equal(rowsWrong([['Gas', 'RT']], ['Gas']), '');
  assert.match(rowsWrong([['Gas', 'RT'], ['Fly', 'Y']], ['Gas']), /no check for "Fly: Y"/);
  assert.match(rowsWrong([['Gas', 'the pedal']], ['Gas']), /names no button/);
  assert.match(rowsWrong([], ['Gas']), /"Gas" is gone/);
});

test('the robot knows every row that the help screen has for a controller, in the street and in a race', async () => {
  const street = await helpScreen(false), race = await helpScreen(true);
  assert.equal(rowsWrong(street.Controller, KNOWN.street), '');
  assert.equal(rowsWrong(race.Controller, KNOWN.race), '');
  assert.equal(rowsWrong(street['Controller menu'], KNOWN.menu), '');
});
