import test from 'node:test';
import assert from 'node:assert/strict';
import { earlyRace } from './early-race.mjs';

function setup(t, { online = false } = {}) {
  class Control extends EventTarget {
    classList = { contains: name => name === 'grid-start', toggle() {} };
    append() {}
    prepend() {}
    remove() {}
    querySelector() { return this; }
    setAttribute() {}
    focus() { document.activeElement = this; }
  }
  let button;
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), {
    body: {}, createElement(name) {
      if (name === 'button') return button = new Control();
      return new Control();
    },
  });
  document.activeElement = document.body;
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  const options = new Control(), events = [];
  const grid = earlyRace({ $: id => id === 'start-options' ? options : new Control(),
    ...(online && { online: { mount() {}, done() {}, choose: (on) => events.push(on ? 'menu' : 'asked'), ask: () => events.push('asked') } }),
    play: () => events.push('play'), pause: () => events.push('pause') });
  const key = (key, type = 'keydown', extra = {}) => {
    const e = Object.assign(new Event(type, { cancelable: true }), { key, ...extra });
    Object.defineProperty(e, 'target', { value: document.activeElement });
    window.dispatchEvent(e);
  };
  const finish = () => grid.finish((tap, held) => { events.push([tap, ...held]); return true; });
  return { events, key, button, options, finish, grid };
}

test('one held key starts music immediately and passes gas only once on the first frame', t => {
  const { key, events, finish } = setup(t);
  key('W');
  key('w', 'keydown', { repeat: true });
  assert.deepEqual(events, ['play']);
  finish(); key('W'); finish();
  assert.deepEqual(events, ['play', [false, 'w']]);
});

test('no stuck gas if the player released the key while the road loaded', t => {
  const { key, events, finish } = setup(t);
  key('ArrowUp'); key('ArrowUp', 'keyup'); finish();
  assert.deepEqual(events, ['play', [false]]);
});

test('Options, Escape and backgrounding cancel a pending start and pause music', t => {
  const { key, events, finish, options } = setup(t);
  key('W', 'keydown', { metaKey: true });
  key('Enter'); key('Escape');
  key(' '); options.dispatchEvent(new Event('click'));
  key('W'); document.hidden = true; document.dispatchEvent(new Event('visibilitychange'));
  document.hidden = false; finish();
  assert.deepEqual(events, ['play', 'pause', 'play', 'pause', 'play', 'pause']);
});

test('a completed touch carries through as a tap for the race controls', t => {
  const { button, events, finish } = setup(t);
  button.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: 'touch' }));
  assert.deepEqual(events, []);
  button.dispatchEvent(Object.assign(new Event('click'), { detail: 1 }));
  finish();
  assert.deepEqual(events, ['play', [true]]);
});

// (Safari and Firefox leave the focus on a button that cannot be seen any more: the second press of somebody in a hurry met "Cancel start" there)
test('a second press while the loading photo stands in front cancels nothing', t => {
  const { key, button, events, finish } = setup(t), photo = new Set(['loading-photo']);
  document.documentElement = { classList: { contains: (name) => photo.has(name) } };
  key('Enter');
  document.activeElement = button;
  key('Enter'); key(' ');
  button.dispatchEvent(Object.assign(new Event('click'), { detail: 0 })); // (A on a controller: menu-clean/index.js)
  finish();
  assert.deepEqual(events, ['play', [false]]);
  // (the photo is not there: the button says "Cancel start")
  const seen = setup(t);
  seen.key('Enter'); document.activeElement = seen.button; seen.key('Enter');
  assert.deepEqual(seen.events, ['play', 'pause']);
});

// Issue 744: the city loads behind the menu, so it is often ready before anybody presses.
test('a press after the city is ready starts the race at once, and only once', t => {
  const { key, events, finish, button } = setup(t);
  finish(); // (ready, nobody pressed: the menu stays)
  assert.deepEqual(events, []);
  assert.equal(button.textContent, 'Start race');
  key('Enter');
  assert.deepEqual(events, ['play', [false]]);
  key('Enter'); key('W');
  assert.deepEqual(events, ['play', [false]], 'the start is done: later keys belong to the race');
});

test('a ready start the game refuses keeps the button for another press', t => {
  const { key, events, grid } = setup(t);
  let allow = false;
  grid.finish((tap) => { events.push(allow ? 'started' : 'refused'); return allow; });
  key('Enter');
  allow = true;
  key('Enter');
  assert.deepEqual(events, ['play', 'refused', 'play', 'started']);
});

test('the page asks for the game first: where the city is not complete yet, the loading photo stands in front before the race takes its grid', t => {
  const { key, events, grid } = setup(t, { online: true });
  let allow = false;
  grid.finish(() => { events.push(allow ? 'started' : 'refused'); return allow; });
  assert.deepEqual(events.splice(0), ['menu']);
  key('Enter');
  assert.deepEqual(events.splice(0), ['asked', 'play', 'refused', 'menu'], 'refused: the menu as it was');
  allow = true;
  key('Enter');
  assert.deepEqual(events.splice(0), ['asked', 'play', 'started']);
  grid.ask();
  assert.deepEqual(events, ['asked'], 'another start of the menu asks for it too (main.js)');
});
