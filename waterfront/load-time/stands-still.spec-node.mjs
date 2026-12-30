import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createWatch, createWords, LOOKS, ofTheStart } from './stands-still.mjs';

// Issue 897: a visit stood at the loading photo for five minutes. No file was refused, no error came, and the player was told nothing.

/** A page that knows only what these parts ask of it. */
function aPage() {
  const element = (tag) => ({ tag, hidden: false, textContent: '', attributes: {}, setAttribute(name, value) { this.attributes[name] = value; }, remove() { box.children = box.children.filter((c) => c !== this); } });
  const box = { children: [], append(...parts) { this.children.push(...parts); } };
  return { doc: { createElement: element }, box, seen: () => box.children.filter((c) => !c.hidden) };
}

test('a start in which nothing new comes stands still after so many looks, and not one look sooner', () => {
  const watch = createWatch({ news: () => 'the same' });
  watch.look(); // (the first look only learns what is there)
  for (let i = 1; i < LOOKS; i++) assert.equal(watch.look(), false, `look ${i}`);
  assert.equal(watch.look(), true);
  assert.equal(watch.look(), true, 'it stays so');
});

test('anything new begins the count anew, also when the start stood still already', () => {
  let news = 0;
  const watch = createWatch({ news: () => news, looks: 3 });
  for (const [now, still] of [[0, false], [0, false], [0, false], [1, false], [1, false], [1, false], [1, true], [2, false], [2, false], [2, false], [2, true]]) {
    news = now;
    assert.equal(watch.look(), still, `${now}`);
  }
});

test('a slow line that still moves never stands still', () => {
  let bytes = 0;
  const watch = createWatch({ news: () => [(bytes += 700), 12, null].join() }); // (0.7 kB a second)
  for (let i = 0; i < 20 * LOOKS; i++) assert.equal(watch.look(), false);
});

test('what cannot be read is no news, and never stops the start', () => {
  const watch = createWatch({ news: () => { throw Error('not there yet'); }, looks: 2 });
  assert.deepEqual([watch.look(), watch.look(), watch.look()], [false, false, true]);
});

test('the photo says it in one line, with one button that loads the page anew', () => {
  const page = aPage();
  let loaded = 0;
  const words = createWords({ box: page.box, doc: page.doc, again: () => { loaded++; } });
  assert.equal(page.box.children.length, 0, 'nothing is on the photo before it is needed');
  words.show(false);
  assert.equal(page.box.children.length, 0);
  words.show(true); words.show(true);
  assert.deepEqual(page.seen().map((c) => [c.tag, c.textContent]), [['p', 'This takes longer than usual.'], ['button', 'Try again']]);
  assert.equal(page.seen()[0].attributes.role, 'status', 'read out by a screen reader');
  page.seen()[1].onclick();
  assert.equal(loaded, 1);
  words.show(false);
  assert.equal(page.seen().length, 0, 'something came after all: the words go');
  words.show(true);
  assert.equal(page.seen().length, 2);
  words.remove();
  assert.equal(page.box.children.length, 0, 'the photo goes, or the start has failed');
});

test('the song that plays beside a start that stands is no news, nor is a word with another server', () => {
  // (2026-12-30: the first try of this message never came. The radio read the next part of its song every quarter of a minute)
  const page = 'https://fogcity.example/game/?quality=low', of = (address) => ofTheStart(address, page);
  for (const file of ['https://fogcity.example/game/assets/streets-start-1.br.bin', '/city-assets/models/street/lamp.glb', './assets/game-1.js?again=1']) assert.equal(of(file), true, file);
  for (const file of ['https://fogcity.example/game/assets/there-you-are-1.mp3', '/assets/host/line-3.MP3?x=1', 'https://counts.example/batch/', 'blob:https://elsewhere.example/1', 'http://[']) assert.equal(of(file), false, file);
});

test('the bar looks once a second while somebody waits, not on a hidden page, and ends it with itself', () => {
  const bar = readFileSync(new URL('./bar.js', import.meta.url), 'utf8'), close = bar.slice(bar.indexOf('function close(done)'), bar.indexOf('const recovery ='));
  assert.match(bar, /setInterval\(\(\) => \{ if \(!document\.hidden\) words\.show\(watchStart\.look\(\)\); \}, LOOK_MS\)/);
  assert.match(close, /clearInterval\(looker\);/);
  assert.match(close, /words\.remove\(\);/);
  // All that can come counts: bytes, files, steps, rests between the parts, and what the photo waits for once the game draws.
  assert.match(bar, /if \(ofTheStart\(entry\.name, location\.href\)\) files\+\+;/);
  assert.match(bar, /news: \(\) => \[received\(\), files, loadSignals\.marks\(\)\.length, globalThis\.__fcRests, JSON\.stringify\(loadSignals\.left\(\)\)\]\.join\(\)/);
  assert.match(readFileSync(new URL('./early-game.mjs', import.meta.url), 'utf8'), /globalThis\.__fcRests = \(globalThis\.__fcRests \?\? 0\) \+ 1/);
  assert.match(readFileSync(new URL('../main.js', import.meta.url), 'utf8'), /here: arrived\(\)/);
});
