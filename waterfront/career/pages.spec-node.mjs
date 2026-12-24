import assert from 'node:assert/strict';
import test from 'node:test';
import { OWN_ID, askPages, pageList, pickPage, stepPage, badgeOf } from './pages.mjs';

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
