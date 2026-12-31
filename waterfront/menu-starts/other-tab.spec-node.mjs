import test from 'node:test';
import assert from 'node:assert/strict';
import { followOtherTabs, PLAYED } from './other-tab.mjs';

/** A browser with one store and as many tabs as asked for: each write is told to the other tabs, as a browser does. */
function browser() {
  const kept = new Map(), tabs = [];
  let clock = 1000;
  const wait = (ms) => { clock += ms; };
  function tab({ hidden = false } = {}) {
    const page = new EventTarget(), document = new EventTarget(), watches = [], heard = [];
    let opened = 0, closed = false;
    const intro = { get hidden() { return closed; }, set hidden(on) { closed = on; for (const watch of watches.slice()) watch(); } };
    Object.assign(document, { hidden, focus: !hidden, hasFocus() { return this.focus; } });
    page.document = document;
    const store = {
      getItem: (k) => kept.get(k) ?? null,
      setItem(k, v) { if (kept.get(k) === v) return; kept.set(k, v); for (const other of tabs) if (other.page !== page) other.page.dispatchEvent(Object.assign(new Event('storage'), { key: k, newValue: v })); },
    };
    class Watch { constructor(run) { this.run = () => run([], this); } observe(what) { assert.equal(what, intro); watches.push(this.run); } disconnect() { watches.splice(watches.indexOf(this.run), 1); } }
    const own = { page, document, intro, heard, get opened() { return opened; },
      open() {
        followOtherTabs({ page, intro, store, now: () => clock, anew: () => { opened++; }, Watch });
        // (the menu's own listeners come later)
        for (const name of ['click', 'keydown']) page.addEventListener(name, (e) => heard.push(e.target.id ?? name), true);
        return own;
      },
      /** The start menu closes: a race, a drive or a flight has begun. */
      play() { intro.hidden = true; },
      blur() { document.focus = false; page.dispatchEvent(new Event('blur')); },
      hide() { document.hidden = true; document.dispatchEvent(new Event('visibilitychange')); },
      focus() { document.focus = true; page.dispatchEvent(new Event('focus')); },
      show() { document.hidden = false; document.dispatchEvent(new Event('visibilitychange')); },
      /** The player goes to another tab, after ten seconds here if nothing else is said, and comes back. */
      leave(after = 10_000) { wait(after); own.blur(); own.hide(); }, look() { own.show(); own.focus(); },
      close() { wait(10_000); page.dispatchEvent(new Event('pagehide')); if (!document.hidden) own.hide(); },
      press(name = 'click', target = page) { const e = new Event(name, { cancelable: true }); Object.defineProperty(e, 'target', { value: target }); page.dispatchEvent(e); return e; } };
    tabs.push(own);
    return own;
  }
  const two = (how) => [tab().open(), tab({ hidden: true, ...how }).open()];
  return { tab, two, kept, wait };
}

test('a tab that waits on its start menu opens anew when it is looked at after somebody played in another one', () => {
  const [first, second] = browser().two();
  first.leave(); second.look();
  assert.equal(first.opened, 0, 'nobody has played yet');
  second.play();
  assert.equal(first.opened, 0, 'not while the other tab is in front: two games at once would load beside the race');
  second.leave(); first.look();
  assert.equal(first.opened, 1);
});

test('the Options and a start that was taken back are no play', () => {
  // (the start menu stands in both, whatever the page has loaded by then)
  const b = browser(), [first, second] = b.two();
  first.press(); first.leave(); second.look(); second.press(); second.leave(); first.look();
  assert.equal(first.opened, 0, 'nobody has played in the second tab');
  assert.equal(b.kept.has(PLAYED), false);
  first.leave(); second.look(); second.play(); second.leave(); first.look();
  assert.equal(first.opened, 1, 'the first tab has its Options open, and nobody has played in it');
});

test('two windows side by side: the waiting one opens anew when the player goes to it, not while they play', () => {
  const [first, second] = browser().two({ hidden: false });
  first.blur(); second.play();
  assert.equal(first.opened, 0);
  second.blur(); first.focus();
  assert.equal(first.opened, 1);
});

test('each way back to the tab is enough: the window, the tab, a page out of the browser\'s memory, a word that comes late, a press', () => {
  for (const back of [(tab) => tab.focus(), (tab) => tab.show(), (tab) => tab.page.dispatchEvent(new Event('pageshow')), (tab) => tab.page.dispatchEvent(new Event('storage')), (tab) => tab.press(), (tab) => tab.press('keydown')]) {
    const b = browser(), tab = b.tab().open();
    b.kept.set(PLAYED, '5'); // (nothing has told the tab)
    back(tab);
    assert.equal(tab.opened, 1, String(back));
  }
});

test('nothing begins with old records: not with the click that brings the window to the front, and not until the new page is here', () => {
  const [first, second] = browser().two({ hidden: false }), button = { id: 'early-race', closest: () => null };
  first.press('click', button);
  assert.deepEqual(first.heard, ['early-race'], 'a press as always');
  first.blur(); second.play();
  // (two windows hear one controller: its A is a click in both of them, and the one behind stays as it is)
  assert.equal(first.press('click', button).defaultPrevented, true);
  assert.deepEqual([first.heard.length, first.opened], [1, 0]);
  second.blur(); first.focus();
  assert.equal(first.opened, 1);
  first.press('click', button); first.press('keydown');
  assert.deepEqual([first.heard.length, first.opened], [1, 1], 'the page is on its way, once');
  assert.equal(first.press('keydown').defaultPrevented, false, 'the browser keeps its own keys');
  // (a link leads away from old records just as well)
  assert.equal(first.press('click', { id: 'link', closest: () => ({}) }).defaultPrevented, false);
  assert.equal(first.heard.at(-1), 'link');
});

test('a page that the player has stopped on its way is asked for again, and the menu does not stay dead', () => {
  const b = browser(), [first, second] = b.two();
  first.leave(); second.look(); second.play(); second.leave(); first.look();
  assert.equal(first.opened, 1);
  b.wait(1000); first.press();
  assert.equal(first.opened, 1, 'it may still be on its way');
  b.wait(15000); first.press();
  assert.deepEqual([first.opened, first.heard.length], [2, 0]);
});

test('a glance at a drive that stands still is no play: the other tab does not lose its start', () => {
  const b = browser(), drive = b.tab().open();
  drive.play(); drive.leave();
  const waits = b.tab().open();
  waits.leave(); drive.look(); drive.leave(2000); waits.look();
  assert.equal(waits.opened, 0);
  waits.leave(); drive.look(); drive.leave(4000); waits.look();
  assert.equal(waits.opened, 1);
});

test('a tab in which somebody plays never opens anew, and hears every press', () => {
  const [first, second] = browser().two();
  first.play(); first.leave(); second.look(); second.play(); second.leave(); first.look(); first.press('keydown');
  assert.deepEqual([first.opened, first.heard.length], [0, 1]);
  first.intro.hidden = false; // (back on the start menu after a flight: what was played there is in this page)
  first.leave(); first.look();
  assert.equal(first.opened, 0);
});

test('what is played after a return counts too, and a hidden tab that is closed is no news', () => {
  const b = browser(), [first, second] = b.two();
  first.leave(); second.look(); second.play(); second.leave();
  const third = b.tab().open(), word = b.kept.get(PLAYED);
  assert.equal(third.opened, 0, 'a new page has read the newest records');
  third.leave(); second.look(); second.leave();
  assert.notEqual(b.kept.get(PLAYED), word, 'the drive went on');
  third.look();
  assert.equal(third.opened, 1);
  const fourth = b.tab().open(), last = b.kept.get(PLAYED);
  second.close();
  assert.deepEqual([b.kept.get(PLAYED), fourth.opened], [last, 0]);
});

test('a page that is closed in the middle of a drive leaves its last word', () => {
  const b = browser(), first = b.tab().open();
  first.play();
  const word = b.kept.get(PLAYED);
  first.close();
  assert.notEqual(b.kept.get(PLAYED), word);
});

test('a browser that keeps nothing: no word, and no page that loads again', () => {
  for (const store of [null, { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } }]) {
    const page = new EventTarget(), intro = { hidden: false }; let run;
    page.document = Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true });
    followOtherTabs({ page, intro, store, anew: () => assert.fail('the page loads again'), Watch: class { constructor(go) { run = () => go([], this); } observe() {} disconnect() {} } });
    page.dispatchEvent(new Event('focus'));
    intro.hidden = true; run();
    page.dispatchEvent(new Event('blur'));
  }
});

test('the menu asks before anything else of the page hears a press', async () => {
  const { readFile } = await import('node:fs/promises'), grid = await readFile(new URL('./grid.js', import.meta.url), 'utf8');
  const at = grid.indexOf('followOtherTabs();');
  assert.ok(at > 0 && at < grid.indexOf('prepareOnline($') && at < grid.indexOf('earlyRace({'));
});
