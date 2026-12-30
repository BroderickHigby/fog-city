import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createWatch, createWords, LOOKS, ofTheStart, onceMore } from './stands-still.mjs';

// Issue 897: a visit stood at the loading photo for five minutes. No file was refused, no error came, and the player was told nothing.

/** A page that knows only what these parts ask of it. */
function aPage() {
  const element = (tag) => ({ tag, hidden: false, textContent: '', attributes: {}, setAttribute(name, value) { this.attributes[name] = value; }, remove() { box.children = box.children.filter((c) => c !== this); } });
  const box = { children: [], append(...parts) { this.children.push(...parts); } };
  return { doc: { createElement: element }, box, seen: () => box.children.filter((c) => !c.hidden) };
}

test('a start in which nothing new comes stands still after so many looks, not one look sooner, and again after as many', () => {
  const watch = createWatch({ news: () => 'the same' });
  watch.look(); // (the first look only learns what is there)
  for (let round = 0; round < 3; round++) {
    for (let i = 1; i < LOOKS; i++) assert.equal(watch.look(), false, `look ${i}`);
    assert.equal(watch.look(), true);
  }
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
  words.show(); words.show();
  assert.deepEqual(page.seen().map((c) => [c.tag, c.textContent]), [['p', 'This takes longer than usual.'], ['button', 'Try again']]);
  assert.equal(page.seen()[0].attributes.role, 'status', 'read out by a screen reader');
  page.seen()[1].onclick();
  assert.equal(loaded, 1);
  // (They stay when something comes after all: a button that goes away under the pointer cannot be pressed.)
  words.remove();
  assert.equal(page.box.children.length, 0, 'the photo goes, or the start has failed');
});

test('the song that plays beside a start that stands is no news, nor is a word with another server', () => {
  // (2026-12-30: the first try of this message never came. The radio read the next part of its song every quarter of a minute)
  const page = 'https://fogcity.example/game/?quality=low', of = (address) => ofTheStart(address, page);
  for (const file of ['https://fogcity.example/game/assets/streets-start-1.br.bin', '/city-assets/models/street/lamp.glb', './assets/game-1.js?again=1']) assert.equal(of(file), true, file);
  for (const file of ['https://fogcity.example/game/assets/there-you-are-1.mp3', '/assets/host/line-3.MP3?x=1', 'https://counts.example/batch/', '/cdn-cgi/rum?', 'blob:https://elsewhere.example/1', 'http://[']) assert.equal(of(file), false, file);
});

test('the bar looks once a second while somebody waits, not on a hidden page, and ends it with itself', () => {
  const bar = readFileSync(new URL('./bar.js', import.meta.url), 'utf8'), close = bar.slice(bar.indexOf('function close(done)'), bar.indexOf('const recovery ='));
  assert.match(bar, /setInterval\(\(\) => \{\n    if \(document\.hidden \|\| !watchStart\.look\(\)\) return;\n    words\.show\(\);\n    dispatchEvent\(new Event\('fc-again'\)\);/);
  assert.match(close, /clearInterval\(looker\);/);
  assert.match(close, /words\.remove\(\);/);
  // All that can come counts: bytes, files, steps, rests between the parts, and what the photo waits for once the game draws.
  assert.match(bar, /if \(ofTheStart\(entry\.name, location\.href\)\) files\+\+;/);
  assert.match(bar, /news: \(\) => \[received\(\), files, loadSignals\.marks\(\)\.length, globalThis\.__fcRests, JSON\.stringify\(loadSignals\.left\(\)\)\]\.join\(\)/);
  assert.match(readFileSync(new URL('./early-game.mjs', import.meta.url), 'utf8'), /globalThis\.__fcRests = \(globalThis\.__fcRests \?\? 0\) \+ 1/);
  assert.match(readFileSync(new URL('../main.js', import.meta.url), 'utf8'), /here: arrived\(\)/);
});

test('a file of the first page that has not come is asked for once more, at another address, and the first that comes counts', async () => {
  const page = new EventTarget(), ends = {}, asked = [];
  const job = (name) => (again) => { asked.push(name + again); return new Promise((done) => { ends[name + again] = done; }); };
  const listen = globalThis.addEventListener;
  globalThis.addEventListener = page.addEventListener.bind(page);
  try {
    const pack = onceMore(job('pack')), tables = onceMore(job('tables')), grades = onceMore(job('grades'));
    ends.grades('grades');
    assert.equal(await grades, 'grades');
    page.dispatchEvent(new Event('fc-again')); page.dispatchEvent(new Event('fc-again'));
    assert.deepEqual(asked, ['pack', 'tables', 'grades', 'pack?again=1', 'tables?again=1'], 'once, and not what is in');
    ends['pack?again=1']('second'); ends.pack('first');
    assert.equal(await pack, 'second');
    ends.tables('first');
    assert.equal(await tables, 'first');
  } finally { if (listen) globalThis.addEventListener = listen; else delete globalThis.addEventListener; }
});

test('who asks for a file listens: the page\'s first script, its workers and the game\'s own requests', () => {
  const build = readFileSync(new URL('../build.mjs', import.meta.url), 'utf8'), loader = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  // (the text of the function goes into the page. And the page's own fetch, not the one that the game puts in its place: that one held the second request)
  assert.match(build, /const get = window\.fetch\.bind\(window\), onceMore = \$\{onceMore\};/);
  assert.doesNotMatch(String(onceMore), /\b(import|LOOKS|createWatch)\b/);
  // Every file that the first script opens itself goes through it.
  const script = build.slice(build.indexOf('window.__fcAskPacks = () => {'), build.indexOf('// \'detailed\' (the first race'));
  assert.equal(script.match(/inflate\(get\(/g)?.length, script.match(/again => inflate\(get\(|resolve\(inflate\(get\(url \+ again/g)?.length);
  assert.doesNotMatch(script, /inflate\(fetch\(/);
  assert.match(loader, /addEventListener\('fc-again', askAgain\)/);
});
