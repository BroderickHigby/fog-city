import assert from 'node:assert/strict';
import test from 'node:test';
import { OWN_ID, askPages, badgeOf, pageList, pickPage, rowText, stepBox, stepPage, tileOf, tilesOf } from './pages.mjs';
import { says } from '../loops/ui.js';

const render = () => {};
const own = { id: OWN_ID, title: 'Career', render };
const page = (id, order, more = {}) => ({ module: id, id, title: id[0].toUpperCase() + id.slice(1), order, render, ...more });
const ids = (pages) => pages.map((p) => p.id);

test('the career\'s own page is first, the others follow in their order', () => {
  const pages = pageList(own, [page('relics', 50), page('gigs', 10), page('streets', 40), page('flow', 30)]);
  assert.deepEqual(ids(pages), ['career', 'gigs', 'flow', 'streets', 'relics']);
  assert.equal(pages[0], own);
  assert.deepEqual(ids(pageList(own)), ['career']);
  assert.deepEqual(ids(pageList(own, null)), ['career']);
  // (the same order keeps the source's order; no order is 50)
  assert.deepEqual(ids(pageList(own, [page('b', 20), page('a', 20), { id: 'z', title: 'Z', render }, page('c', 60)])), ['career', 'b', 'a', 'z', 'c']);
});

test('a page that is not sound is left out, and no id comes twice', () => {
  const pages = pageList(own, [
    null, 'page', 7, {}, { id: 'no-render', title: 'X' }, { id: '', render }, { id: 5, render }, { id: 'x'.repeat(41), render },
    page('gigs', 10), page('gigs', 20, { title: 'Gigs again' }), { id: OWN_ID, title: 'Impostor', order: 0, render },
    { id: 'relic-sets', render }, { id: 'long', title: '  ' + 'A very long page title that goes on and on'.repeat(2), render }, { id: 'blank', title: '   ', render },
  ]);
  assert.deepEqual(ids(pages), ['career', 'gigs', 'relic-sets', 'long', 'blank']);
  assert.equal(pages[0].title, 'Career');
  assert.equal(pages[1].title, 'Gigs');
  assert.equal(pages[2].title, 'Relic sets', 'a page with no title is named by its id');
  assert.equal(pages[3].title.length, 24);
  assert.equal(pages[4].title, 'Blank');
});

test('askPages: whatever the source does, a list', () => {
  const list = [page('gigs', 10)];
  assert.equal(askPages(() => list), list);
  assert.equal(askPages(list), list);
  assert.deepEqual(askPages(() => null), []);
  assert.deepEqual(askPages(() => ({ gigs: 1 })), []);
  assert.deepEqual(askPages(() => { throw new Error('not yet'); }), []);
  assert.deepEqual(askPages(undefined), []);
});

test('pickPage: the page asked for, else the one shown before, else the first', () => {
  const pages = pageList(own, [page('gigs', 10), page('flow', 30), { module: 'streets', id: 'districts', title: 'Districts', order: 40, render }]);
  assert.equal(pickPage(pages), 0);
  assert.equal(pickPage(pages, 'flow'), 2);
  assert.equal(pickPage(pages, 'career', 'flow'), 0);
  assert.equal(pickPage(pages, 'streets'), 3, 'a module\'s name opens its first page');
  assert.equal(pickPage(pages, 'gone', 'gigs'), 1);
  assert.equal(pickPage(pages, null, 'gigs'), 1);
  assert.equal(pickPage(pages, 'gone', 'also-gone'), 0);
  assert.equal(pickPage(pages, 42), 0);
  assert.equal(pickPage([own], 'gigs'), 0);
});

test('stepPage goes round the ends', () => {
  const pages = pageList(own, [page('gigs', 10), page('flow', 30)]);
  assert.equal(stepPage(pages, 0, 1), 1);
  assert.equal(stepPage(pages, 2, 1), 0);
  assert.equal(stepPage(pages, 0, -1), 2);
  assert.equal(stepPage(pages, 1, -1), 0);
  assert.equal(stepPage([own], 0, 1), 0);
  assert.equal(stepPage([], 0, 1), 0);
});

test('badgeOf: a short text, or nothing', () => {
  assert.equal(badgeOf(page('gigs', 10, { badge: () => '2 of 3' })), '2 of 3');
  assert.equal(badgeOf(page('relics', 50, { badge: () => 7 })), '7');
  assert.equal(badgeOf(page('flow', 30, { badge: () => '  ' })), null);
  assert.equal(badgeOf(page('flow', 30, { badge: () => null })), null);
  assert.equal(badgeOf(page('flow', 30, { badge: () => ({ text: 'x' }) })), null);
  assert.equal(badgeOf(page('flow', 30, { badge: () => { throw new Error('broken'); } })), null);
  assert.equal(badgeOf(page('flow', 30, { badge: 'new' })), null, 'a badge is a function');
  assert.equal(badgeOf(page('flow', 30)), null);
  assert.equal(badgeOf(page('streets', 40, { badge: () => 'x'.repeat(50) })).length, 12);
  assert.equal(badgeOf(null), null);
});

test('says: a value that counts something', () => {
  for (const v of [2, '8 drafts', '3 of 50', '$670', '2,802 XP', '0.4%', '×6']) assert.equal(says(v), true, String(v));
  for (const v of [0, -1, NaN, null, undefined, '', '0 of 50', '$0', '0.0%', 'None yet', '—', {}]) assert.equal(says(v), false, String(v));
});

test('rowText: a module\'s number as a short text', () => {
  assert.equal(rowText({ value: 230, of: 2438 }), '230 of 2,438');
  assert.equal(rowText({ value: '$670' }), '$670');
  assert.equal(rowText({ value: '2', of: 7 }), '2 of 7');
  assert.equal(rowText({}), '');
});

test('the tiles: what the player has touched in sight, the rest behind "more to try"', () => {
  const rows = [{ module: 'flow', id: 'best', label: 'Best chain', value: 'None yet' }, { module: 'flow', id: 'tips', label: 'Flow tips', value: '$12' },
    { module: 'relics', id: 'relics', label: 'Relics found', value: 0, of: 50 }, null];
  const pages = pageList(own, [page('gigs', 10, { main: true, badge: () => null }), page('angel', 20, { badge: () => '2 open' }), page('flow', 30), page('relics', 50, { badge: () => '0 of 50' }),
    page('viewers', 76, { badge: () => { throw new Error('broken'); } })]);
  const { used, more } = tilesOf(pages, rows);
  assert.deepEqual(used.map((t) => [t.id, t.text]), [['gigs', null], ['angel', '2 open'], ['flow', '$12']], 'a main page always, a badge or a number that says something');
  assert.deepEqual(more.map((t) => [t.id, t.text]), [['relics', null], ['viewers', null]], 'no zero is shown');
  // (a text too long for a tile is left out, the page stays in sight)
  assert.deepEqual(tileOf(page('x', 1), [{ module: 'x', value: 12_345, of: 678_901_234 }]), { id: 'x', title: 'X', text: null, main: true });
  assert.deepEqual(tilesOf([own]), { used: [], more: [] });
});

test('stepBox: a gamepad\'s cross goes to the nearest button that way', () => {
  // a header with a close button, three rows, two tiles side by side, one under them
  const box = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height });
  const boxes = [box(340, 0, 44, 44), box(0, 60, 380, 50), box(0, 120, 380, 50), box(0, 200, 180, 48), box(200, 200, 180, 48), box(0, 260, 180, 48)];
  const go = (at, ...dirs) => dirs.reduce((i, d) => stepBox(boxes, i, d), at);
  assert.equal(go(0, 'down'), 1);
  assert.equal(go(1, 'down', 'down'), 3);
  assert.equal(go(3, 'right'), 4);
  assert.equal(go(4, 'left'), 3);
  assert.equal(go(4, 'down'), 5, 'nothing straight under it: the nearest below');
  assert.equal(go(5, 'up', 'up', 'up', 'up'), 0);
  assert.equal(stepBox(boxes, 5, 'down'), -1, 'the end of the page');
  assert.equal(stepBox(boxes, 1, 'right'), -1, 'nothing beside a whole row');
  assert.equal(stepBox([], 0, 'up'), -1);
});
