import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inClosedGroup, menuItems, stepMenuFocus } from './menu-nav.mjs';

// A small stand-in for the DOM: what menu-nav.mjs reads of an element.
function node(tagName, props = {}, kids = []) {
  const n = { tagName, parentElement: null, open: false, disabled: false, hidden: false, children: kids, ...props };
  for (const k of kids) k.parentElement = n;
  n.closest = (sel) => { for (let p = n; p; p = p.parentElement) if (sel === '[hidden]' && p.hidden) return p; return null; };
  n.getClientRects = () => [1];
  n.focus = () => { if (!inClosedGroup(n)) doc.activeElement = n; };
  return n;
}
const doc = { activeElement: null };
const all = (root) => root.children.flatMap((k) => [k, ...all(k)]);
const rootOf = (kids) => { const r = node('DIV', {}, kids); r.ownerDocument = doc; r.querySelectorAll = () => all(r).filter((e) => ['BUTTON', 'A', 'SELECT', 'SUMMARY'].includes(e.tagName)); return r; };

test('the summary of a group nested in a closed group is inside it', () => {
  const inner = node('SUMMARY'), outer = node('SUMMARY');
  node('DETAILS', {}, [outer, node('DETAILS', {}, [inner])]);
  assert.equal(inClosedGroup(outer), false);
  assert.equal(inClosedGroup(inner), true);
});

test('the down arrow leaves the last closed group: the pause menu with its closed "Sources and credits"', () => {
  const first = node('BUTTON', { id: 'morning' }), sources = node('SUMMARY', { id: 'sources' }), credits = node('SUMMARY', { id: 'credits' });
  const root = rootOf([first, node('DETAILS', {}, [sources, node('A'), node('DETAILS', {}, [credits, node('A')])])]);
  assert.deepEqual(menuItems(root).map((e) => e.id), ['morning', 'sources']);
  doc.activeElement = sources;
  stepMenuFocus(root, 1);
  assert.equal(doc.activeElement.id, 'morning');
});

test('an open group shows its items and the summary of a closed group in it', () => {
  const sources = node('SUMMARY', { id: 'sources' }), credits = node('SUMMARY', { id: 'credits' }), link = node('A', { id: 'link' });
  const root = rootOf([node('DETAILS', { open: true }, [sources, link, node('DETAILS', {}, [credits, node('A', { id: 'hidden' })])])]);
  assert.deepEqual(menuItems(root).map((e) => e.id), ['sources', 'link', 'credits']);
});

test('in the pause menu the up and down arrows move the focus, on a list too; left and right turn the list', async () => {
  const { arrowMovesMenuFocus } = await import('./menu-nav.mjs');
  assert.equal(arrowMovesMenuFocus('arrowdown', true), true);
  assert.equal(arrowMovesMenuFocus('arrowup', true), true);
  assert.equal(arrowMovesMenuFocus('arrowleft', true), false);
  assert.equal(arrowMovesMenuFocus('arrowdown', false), false);
  const { readFileSync } = await import('node:fs');
  const main = readFileSync(new URL('./main.js', import.meta.url), 'utf8');
  assert.match(main, /event\.target instanceof HTMLSelectElement && !arrowMovesMenuFocus\(k, \$\('options'\)\.contains\(event\.target\)\)/);
});
