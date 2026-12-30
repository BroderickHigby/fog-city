import assert from 'node:assert/strict';
import test from 'node:test';
import { placeChoice } from './view.js';

// A few elements, enough for placeChoice: children, parentElement, nextElementSibling, before, append, querySelector by id, classList.
function el(id = '', children = []) {
  const e = {
    id, children: [], parentElement: null, classes: new Set(),
    classList: { toggle(c, on) { if (on) e.classes.add(c); else e.classes.delete(c); }, contains: (c) => e.classes.has(c) },
    get nextElementSibling() { const p = e.parentElement; return p ? p.children[p.children.indexOf(e) + 1] ?? null : null; },
    append(c) { c.parentElement?.children.splice(c.parentElement.children.indexOf(c), 1); c.parentElement = e; e.children.push(c); },
    before(c) { const p = e.parentElement; c.parentElement?.children.splice(c.parentElement.children.indexOf(c), 1); c.parentElement = p; p.children.splice(p.children.indexOf(e), 0, c); },
    querySelector(sel) { for (const c of e.children) { if ('#' + c.id === sel) return c; const deep = c.querySelector(sel); if (deep) return deep; } return null; },
  };
  for (const c of children) e.append(c);
  return e;
}
function screen() {
  const actions = el('race-actions');
  const card = el('race-card', [el('race-card-lines'), el('race-card-body', [actions])]); // (the buttons sit deeper than the card's own children)
  const hud = el('hud', [card]);
  return { hud, card, actions };
}

test('in the result card the choice stands right above the card\'s own buttons, and asked again it stays', () => {
  const { card, actions } = screen(), box = el('race-end-choice');
  placeChoice(box, card, { inCard: true });
  assert.equal(box.nextElementSibling, actions);
  assert.equal(box.classList.contains('alone'), false);
  placeChoice(box, card, { inCard: true });
  assert.equal(box.nextElementSibling, actions);
});

test('on its own (after the opening race) it stands in the HUD, never in the hidden result card the HUD holds (833)', () => {
  const { hud, card } = screen(), box = el('race-end-choice');
  placeChoice(box, hud, { inCard: false });
  assert.equal(box.parentElement, hud);
  assert.ok(!card.querySelector('#race-end-choice'));
  assert.equal(box.classList.contains('alone'), true);
});
