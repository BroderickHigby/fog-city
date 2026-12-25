import test from 'node:test';
import assert from 'node:assert/strict';
import { installSameWriteSkip } from './same-writes.mjs';

// A small stand-in for the page: it counts the writes that reach the browser, and the new words of a text node.
function page() {
  const seen = { writes: 0, words: 0 };
  const textNode = (words, nextSibling = null) => { let data = words; return { nodeType: 3, nextSibling, get data() { return data; }, set data(d) { seen.words++; data = d; } }; };
  class Node {
    nodeType = 1; kids = [];
    get firstChild() { return this.kids[0] ?? null; }
    get textContent() { return this.kids.map((k) => k.data ?? k.textContent).join(''); }
    set textContent(value) { seen.writes++; const words = value == null ? '' : String(value); this.kids = words ? [textNode(words)] : []; }
  }
  class HTMLElement extends Node {
    state = false;
    get hidden() { return this.state; }
    set hidden(value) { seen.writes++; this.state = value === 'until-found' ? value : Boolean(value); }
  }
  const scope = { Node, HTMLElement };
  return { scope, textNode, node: () => new HTMLElement(), count: () => { const n = [seen.writes, seen.words]; seen.writes = seen.words = 0; return n; } };
}

test('a text that is there already is not written again, and another one goes into the same text node', () => {
  const { scope, node, count } = page();
  assert.equal(installSameWriteSkip({ scope }), true);
  const n = node();
  n.textContent = '12'; n.textContent = 12; n.textContent = '12';
  assert.deepEqual(count(), [1, 0]);
  const words = n.firstChild;
  n.textContent = '13';
  assert.deepEqual(count(), [0, 1]);
  assert.equal(n.textContent, '13');
  assert.equal(n.firstChild, words);
});

test('an empty text takes the text node out (a style may ask for :empty), once', () => {
  const { scope, node, count } = page();
  installSameWriteSkip({ scope });
  const n = node();
  n.textContent = 'Stop beside the rider';
  count();
  n.textContent = ''; n.textContent = ''; n.textContent = null; n.textContent = undefined;
  assert.deepEqual(count(), [1, 0]);
  assert.equal(n.firstChild, null);
});

test('an element that holds more than its text is written, although the text reads the same', () => {
  const { scope, textNode, node, count } = page();
  installSameWriteSkip({ scope });
  const n = node(), bold = node();
  bold.textContent = 'Race';
  n.kids = [bold];
  count();
  assert.equal(n.textContent, 'Race');
  n.textContent = 'Race';
  assert.deepEqual(count(), [1, 0]);
  assert.equal(n.firstChild.nodeType, 3);
  // (two texts beside each other)
  const second = textNode(' · Marina');
  n.kids = [textNode('Race', second), second];
  n.textContent = 'Race';
  assert.deepEqual(count(), [1, 0]);
  assert.equal(n.textContent, 'Race');
});

test('hidden is written only when it changes', () => {
  const { scope, node, count } = page();
  installSameWriteSkip({ scope });
  const n = node();
  n.hidden = false; n.hidden = undefined; n.hidden = 0;
  assert.deepEqual(count(), [0, 0]);
  n.hidden = true; n.hidden = true; n.hidden = 1;
  assert.deepEqual(count(), [1, 0]);
  assert.equal(n.hidden, true);
  n.hidden = 'until-found';
  assert.equal(n.hidden, 'until-found');
  n.hidden = true;
  assert.equal(n.hidden, true);
  n.hidden = false;
  assert.deepEqual(count(), [3, 0]);
  assert.equal(n.hidden, false);
});

test('it is installed once, and not at all when it is off or where there is no page', () => {
  const { scope } = page();
  assert.equal(installSameWriteSkip({ scope: {} }), false);
  assert.equal(installSameWriteSkip({ scope, enabled: false }), false);
  assert.equal(installSameWriteSkip({ scope }), true);
  const set = Object.getOwnPropertyDescriptor(scope.Node.prototype, 'textContent').set;
  assert.equal(installSameWriteSkip({ scope }), false);
  assert.equal(Object.getOwnPropertyDescriptor(scope.Node.prototype, 'textContent').set, set);
});
