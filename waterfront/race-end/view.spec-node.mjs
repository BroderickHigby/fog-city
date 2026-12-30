// LC_ALL=C node --test waterfront/race-end/view.spec-node.mjs
// The list after a race on the page (issue 885, the review of 858): when its count ends, when it goes, and whose the Enter key is.
import assert from 'node:assert/strict';
import test from 'node:test';
import { END } from './choice.mjs';
import { attachRaceEnd } from './view.js';

/** As much of a page as the list uses. */
function page() {
  const listeners = {};
  class Node {
    constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {}; this.className = ''; this.on = new Set(); this.classList = { toggle: (c, y) => { if (y) this.on.add(c); else this.on.delete(c); } }; }
    append(...kids) { for (const k of kids) { this.children.push(k); if (k instanceof Node) k.parent = this; } }
    replaceChildren(...kids) { this.children = []; this.append(...kids); }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter((k) => k !== this); this.parent = null; }
    setAttribute() {} removeAttribute() {}
    all() { return this.children.flatMap((k) => (k instanceof Node ? [k, ...k.all()] : [])); }
    has(name) { return this.className.split(' ').includes(name); }
    querySelector(q) { return this.all().find((n) => (q[0] === '.' ? n.has(q.slice(1)) : n.tagName === q.toUpperCase())) ?? null; }
    querySelectorAll() { return this.querySelector('.rows')?.all().filter((n) => n.tagName === 'BUTTON') ?? []; }
    /** (the one question the list asks: is this a button of the list?) */
    closest() { let top = this; while (top.parent && top.id !== 'race-end-choice') top = top.parent; return this.tagName === 'BUTTON' && top.id === 'race-end-choice' ? this : null; }
  }
  const parent = new Node('div');
  return { parent, doc: { createElement: (t) => new Node(t), addEventListener: (type, fn) => { listeners[type] = fn; } },
    key(name, target = parent) { let kept = false; listeners.keydown({ key: name, target, preventDefault: () => { kept = true; }, stopPropagation() {} }); return kept; } };
}
function setup(over = {}) {
  const p = page(), did = [], now = { riding: false, away: false, hold: false };
  const list = attachRaceEnd({ parent: p.parent, doc: p.doc, riding: () => now.riding, away: () => now.away, hold: () => now.hold });
  const offer = (more = {}) => list.offer({ key: 'race:1', stays: true, choices: ['next', 'again', 'race:wharf'].map((id) => ({ id, group: 'next', label: id, note: '', run: () => did.push(id) })), ...more });
  Object.assign(now, over);
  return { ...p, list, did, now, offer, run: (s) => { for (let t = 0; t < s; t += .1) list.frame(.1); } };
}

test('a trainer that drops out takes its count along: nothing starts by itself', () => {
  const s = setup({ riding: true });
  s.offer();
  s.run(END.rideS - 1);
  assert.ok(s.list.view().left > 0);
  s.now.riding = false;
  s.run(60);
  assert.deepEqual(s.did, []);
  assert.equal(s.list.view().left, null);
  assert.equal(s.list.up(), true, 'the list stays: a press still starts one');
});
test('the count of the getaway is not the trainer\'s: it goes on', () => {
  const s = setup({ riding: true });
  s.offer({ autoS: 10 });
  s.run(3);
  s.now.riding = false;
  s.run(9.5);
  assert.deepEqual(s.did, []);
  s.run(1);
  assert.deepEqual(s.did, ['next']);
});
test('a rider whose legs keep going gets the lit one', () => {
  const s = setup({ riding: true });
  s.offer();
  s.run(END.rideS + .5);
  assert.deepEqual(s.did, ['next']);
});
test('on foot, with a rider booked or on the map the list goes, whoever offered it, and nothing starts', () => {
  const s = setup();
  let gone = 0;
  s.offer({ autoS: 10, gone: () => gone++ });
  s.run(9);
  s.now.away = true;
  s.run(5);
  assert.equal(s.list.up(), false);
  assert.equal(gone, 1);
  assert.deepEqual(s.did, []);
});
test('Enter on a button that has the focus is that button\'s; anywhere else it starts the lit row', () => {
  const s = setup();
  s.offer();
  const rows = s.parent.children[0].querySelectorAll();
  assert.equal(rows.length, 3);
  assert.equal(s.key('Enter', rows[1]), false, 'the browser presses it');
  assert.deepEqual(s.did, []);
  rows[1].onclick();
  assert.deepEqual(s.did, ['again']);
  s.offer({ key: 'race:2' });
  assert.equal(s.key('Enter'), true);
  assert.deepEqual(s.did, ['again', 'next']);
});
