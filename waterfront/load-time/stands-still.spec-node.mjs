import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { askWhile, createWatch, createWords, LOOK_MS, LOOKS, ofTheStart, onceMore, packsIn, patience } from './stands-still.mjs';

// Issue 897: a visit stood at the loading photo for five minutes. No file was refused, no error came, and the player was told nothing.

/** A page that knows only what these parts ask of it: the start menu and the photo, and the bar, which stands in one of them. */
function aPage() {
  const element = (tag) => ({
    tag, place: null, textContent: '', attributes: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    remove() { this.place?.splice(this.place.indexOf(this), 1); this.place = null; },
    goTo(place) { this.remove(); this.place = place; place.push(this); },
    after(...parts) { for (const part of parts) part.place = this.place; this.place.splice(this.place.indexOf(this) + 1, 0, ...parts); },
  });
  const menu = [], photo = [], bar = element('bar');
  bar.goTo(menu);
  return { doc: { createElement: element }, menu, photo, bar };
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
  const watch = createWatch({ news: () => news, looks: () => 3 });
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

test('a slow line gets more time: nobody hears of the scripts, 3 MB side by side, until each one is whole', () => {
  const at = (mbit) => patience(mbit * 125_000);
  assert.deepEqual([at(100), at(12), at(3)], [LOOKS, LOOKS, LOOKS], 'most lines');
  assert.deepEqual([at(1.2), at(0.8), at(0.1)], [40, 60, 120], 'twice what the scripts need, two minutes at most');
  assert.ok(at(0.8) * LOOK_MS <= 60_000, 'within the minute that the issue asks for, on every line but the very slowest');
  for (const unknown of [0, Infinity, NaN, undefined]) assert.equal(patience(unknown), 40, 'a line that nobody knows yet: a visitor whose files lie in the browser\'s store');
  // The line can show itself slow, or quick, while the watch looks on.
  let looks = 3;
  const watch = createWatch({ news: () => 'the same', looks: () => looks });
  assert.deepEqual([watch.look(), watch.look(), watch.look()], [false, false, false]);
  looks = 5;
  assert.deepEqual([watch.look(), watch.look(), watch.look()], [false, false, true]);
  looks = 2;
  assert.deepEqual([watch.look(), watch.look(), watch.look()], [false, true, false]);
});

test('every part of a pack that comes in is news, a worker\'s too', () => {
  assert.equal(packsIn(undefined), 0);
  assert.equal(packsIn({ got: 5, seen: { 'assets/tables.bin': 30, 'assets/grades.bin': 200 }, away: 1000 }), 1235);
  const build = readFileSync(new URL('../build.mjs', import.meta.url), 'utf8'), late = build.slice(build.indexOf('const late = (file, size) => {'), build.indexOf('const tables = onceMore('));
  assert.match(late, /transform\(p,t\)\{postMessage\(p\.byteLength\);t\.enqueue\(p\)\}/, 'the worker tells of each part');
  assert.match(late, /if \(typeof e\.data === 'number'\) \{ opening\.away = \(opening\.away \?\? 0\) \+ e\.data; return; \}/, 'and the page counts it, with the worker left at work');
});

test('what cannot be read is no news, and never stops the start', () => {
  const watch = createWatch({ news: () => { throw Error('not there yet'); }, looks: () => 2 });
  assert.deepEqual([watch.look(), watch.look(), watch.look()], [false, false, true]);
});

test('the photo says it in one line, with one button that loads the page anew', () => {
  const page = aPage();
  let loaded = 0;
  const words = createWords({ bar: page.bar, doc: page.doc, again: () => { loaded++; } });
  page.bar.goTo(page.photo);
  assert.deepEqual(page.photo, [page.bar], 'nothing is on the photo before it is needed');
  words.show(); words.show();
  const [, line, button] = page.photo;
  assert.deepEqual(page.photo.map((c) => [c.tag, c.textContent]), [['bar', ''], ['p', 'This takes longer than usual.'], ['button', 'Try again']]);
  assert.deepEqual([line.id, line.attributes.role, button.id], ['load-slow', 'status', 'load-retry'], 'read out by a screen reader');
  // (The bar begins in the start menu: a visitor who has looked into Options before Start race never saw the words, 2026-12-30.)
  assert.deepEqual(page.menu, [], 'where the bar stands now, not where it stood when the start began');
  button.onclick();
  assert.equal(loaded, 1);
  // (They stay when something comes after all: a button that goes away under the pointer cannot be pressed.)
  words.remove();
  assert.deepEqual(page.photo, [page.bar], 'the photo goes, or the start has failed');
});

test('the song that plays beside a start that stands is no news, nor is a word with another server', () => {
  // (2026-12-30: the first try of this message never came. The radio read the next part of its song every quarter of a minute)
  const page = 'https://fogcity.example/game/?quality=low', of = (address) => ofTheStart(address, page);
  for (const file of ['https://fogcity.example/game/assets/streets-start-1.br.bin', '/city-assets/models/street/lamp.glb', './assets/game-1.js?again=1']) assert.equal(of(file), true, file);
  for (const file of ['https://fogcity.example/game/assets/there-you-are-1.mp3', '/assets/host/line-3.MP3?x=1', 'https://counts.example/batch/', '/cdn-cgi/rum?', 'blob:https://elsewhere.example/1', 'http://[']) assert.equal(of(file), false, file);
});

test('the bar looks once a second while somebody waits, not on a hidden page, and ends it with itself', () => {
  const bar = readFileSync(new URL('./bar.js', import.meta.url), 'utf8'), close = bar.slice(bar.indexOf('function close(done)'), bar.indexOf('const recovery ='));
  // (Nor while the page says that the game cannot load: one button to try again is enough.)
  assert.match(bar, /setInterval\(\(\) => \{\n    if \(document\.hidden \|\| recovery\?\.open \|\| !watchStart\.look\(\)\) return;\n    words\.show\(\);\n    dispatchEvent\(new Event\('fc-again'\)\);/);
  assert.match(close, /clearInterval\(looker\);/);
  assert.match(close, /words\.remove\(\);/);
  // All that can come counts: bytes, files, steps, rests between the parts, and what the photo waits for once the game draws.
  assert.match(bar, /if \(ofTheStart\(entry\.name, location\.href\)\) files\+\+;/);
  assert.match(bar, /news: \(\) => \[received\(\), packsIn\(plan\), files, loadSignals\.marks\(\)\.length, globalThis\.__fcRests, JSON\.stringify\(loadSignals\.left\(\)\)\]\.join\(\)/);
  assert.match(bar, /looks: \(\) => patience\(lineSeen\(came\.values\(\)\)\)/);
  assert.match(readFileSync(new URL('./early-game.mjs', import.meta.url), 'utf8'), /globalThis\.__fcRests = \(globalThis\.__fcRests \?\? 0\) \+ 1/);
  assert.match(readFileSync(new URL('../main.js', import.meta.url), 'utf8'), /here: arrived\(\)/);
});

test('after the photo nobody sees the bar: what the game still asks for is asked for once more all the same, without a word, until it is in', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let bytes = 0, looking = false, asks = 0, arrive;
  const coming = new Promise((done) => { arrive = done; }), looks = (n) => { for (let i = 0; i < n; i++) t.mock.timers.tick(LOOK_MS); };
  askWhile(coming, { news: () => bytes, looking: () => looking, again: () => { asks++; } });
  looks(200);
  assert.equal(asks, 0, 'the bar looks behind the photo, and nobody at a hidden page');
  looking = true;
  for (let i = 0; i < 30; i++) { bytes++; looks(10); }
  assert.equal(asks, 0, 'a slow line that still moves');
  looks(patience());
  assert.equal(asks, 1);
  looks(patience());
  assert.equal(asks, 2, 'as long as it does not come');
  arrive();
  await coming;
  looks(200);
  assert.equal(asks, 2);
});

/** The files that the first script asks for, with a page that says when nothing comes any more. ends[name + again](what came, or null). */
async function firstFiles(run) {
  const page = new EventTarget(), ends = {}, asked = [], signals = {}, was = { on: globalThis.addEventListener, off: globalThis.removeEventListener };
  let listeners = 0;
  const file = (name) => onceMore((again, signal) => { asked.push(name + again); signals[name + again] = signal; return new Promise((done) => { ends[name + again] = done; }); });
  globalThis.addEventListener = (...a) => { listeners++; page.addEventListener(...a); };
  globalThis.removeEventListener = (...a) => { listeners--; page.removeEventListener(...a); };
  try { await run({ file, ends, asked, signals, quiet: () => page.dispatchEvent(new Event('fc-again')), listeners: () => listeners }); } finally {
    for (const [name, value] of [['addEventListener', was.on], ['removeEventListener', was.off]]) if (value) globalThis[name] = value; else delete globalThis[name];
  }
}
/** What a promise has come to by now. */
const now = (promise) => Promise.race([promise, new Promise((done) => setTimeout(done, 5, 'on its way'))]);

test('a file of the first page that has not come is asked for once more, at another address, each time that nothing comes', () => firstFiles(async ({ file, ends, asked, quiet }) => {
  const pack = file('pack'), tables = file('tables'), grades = file('grades');
  ends.grades('grades');
  assert.equal(await grades, 'grades');
  quiet();
  assert.deepEqual(asked, ['pack', 'tables', 'grades', 'pack?again=1', 'tables?again=1'], 'not what is in');
  ends.tables('first');
  assert.equal(await tables, 'first');
  quiet();
  assert.deepEqual(asked.slice(5), ['pack?again=2']);
  ends['pack?again=2']('third'); ends['pack?again=1']('second'); ends.pack('first');
  assert.equal(await pack, 'third', 'the first that comes counts');
}));

test('a request that fails takes nothing from the other one that is still on its way', () => firstFiles(async ({ file, ends, quiet }) => {
  // (null: refused, cut off or broken. The game then loads the whole city's shapes, 9 MB, in place of a pack of 2 MB)
  const cut = file('cut'), refused = file('refused'), lost = file('lost');
  quiet();
  ends.cut(null);
  assert.equal(await now(cut), 'on its way');
  ends['cut?again=1']('second');
  assert.equal(await cut, 'second', 'the first connection is cut while the second request brings the file');
  ends['refused?again=1'](null);
  assert.equal(await now(refused), 'on its way');
  ends.refused('first');
  assert.equal(await refused, 'first', 'the second is refused, and the first comes after all');
  ends.lost(null); ends['lost?again=1'](null);
  assert.equal(await lost, null, 'none is left');
  const never = file('never');
  quiet(); quiet(); quiet();
  ends['never?again=1'](null); ends['never?again=2'](null);
  assert.equal(await now(never), 'on its way');
  ends['never?again=3'](null);
  assert.equal(await now(never), null, 'refused three times: the game goes on without it, also while the first request is silent');
}));

test('the slower request of the two is let go, and the page keeps nothing of a file that is in', () => firstFiles(async ({ file, ends, signals, quiet, listeners }) => {
  const pack = file('pack'), tables = file('tables');
  ends.tables('tables');
  await tables;
  assert.equal(listeners(), 1, 'a listener that stays keeps the bytes for the whole drive, 40 MB of unpacked streets');
  quiet();
  ends['pack?again=1']('second');
  await pack;
  assert.deepEqual([signals.pack.aborted, signals['pack?again=1'].aborted, signals.tables.aborted], [true, false, false]);
  assert.equal(listeners(), 0);
}));

test('who asks for a file listens: the page\'s first script, its workers and the game\'s own requests', () => {
  const build = readFileSync(new URL('../build.mjs', import.meta.url), 'utf8'), loader = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  // (the text of the function goes into the page. And the page's own fetch, not the one that the game puts in its place: that one held the second request)
  assert.match(build, /const get = window\.fetch\.bind\(window\), onceMore = \$\{onceMore\};/);
  assert.doesNotMatch(String(onceMore), /\b(import|LOOKS|createWatch)\b/);
  // Every file that the first script opens itself goes through it, with the address and the signal of this request.
  const script = build.slice(build.indexOf('window.__fcProgramList = '), build.indexOf("name: 'local-photo-gallery-links'"));
  const count = (what) => script.match(what)?.length;
  assert.equal(count(/\bonceMore\(\(again, signal\) => /g), 7, 'the graphics programs, the first streets, what a worker reads, the tables, the grades, a start\'s own streets, the walkers');
  assert.deepEqual([count(/\bget\(/g), count(/\+ again\b/g), count(/\bsignal\s*\}/g)], [7, 7, 7]);
  assert.equal(count(/\bfetch\(/g), 1, 'a worker opens its file itself');
  assert.match(script, /signal\.onabort = \(\) => worker\.terminate\(\);/, 'and ends when the page has the file from elsewhere');
  assert.match(loader, /addEventListener\('fc-again', \(\) => \{ hand\?\.close\(\); askAgain\(\); \}\);/);
});
