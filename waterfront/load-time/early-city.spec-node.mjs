// The first page makes the map of the city ready while somebody looks at it (early-city.mjs).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createEarlyCity, createPace, LOOKING_MS, mayAhead, ownMap, PRESSED_MS } from './early-city.mjs';

const settle = () => new Promise((resolve) => setImmediate(resolve));

/** A page with a clock of its own. Its pauses come when run() gives them. */
function aPage() {
  let clock = 0;
  const turns = [], page = {
    pressed: false, asked: 0, links: [], work: (ms) => { clock += ms; }, now: () => clock,
    idle: (turn) => turns.push(['idle', turn]), soon: (turn) => turns.push(['soon', turn]), turns,
    /** The next pause of the browser, `free` ms long. Returns [kind, ms of work done in it]. */
    run(free = 50) { const [kind, turn] = turns.shift(), from = clock; turn(kind === 'idle' ? free : undefined); return [kind, clock - from]; },
  };
  return page;
}
const paceOf = (page, spent) => createPace({ pressed: () => page.pressed, hidden: () => Boolean(page.hidden), now: page.now, idle: page.idle, soon: page.soon, spent });
function* steps(page, n, ms) { for (let i = 0; i < n; i++) { page.work(ms); yield; } return n; }

test('beside the first page a long build runs in short pieces, inside the pauses that the browser has', async () => {
  const page = aPage(), pieces = [], result = paceOf(page, (ms) => pieces.push(ms))(steps(page, 100, 3));
  assert.equal(page.now(), 0, 'nothing runs before the browser has a pause');
  let done = null; result.then((n) => { done = n; });
  while (page.turns.length) {
    const free = pieces.length % 2 ? 6 : 50, [kind, ms] = page.run(free);
    assert.equal(kind, 'idle');
    assert.ok(ms <= Math.min(free, LOOKING_MS) + 3, `${ms} ms in a pause of ${free}`); // (it ends with the step that it is in)
  }
  await settle();
  assert.equal(done, 100);
  assert.equal(pieces.reduce((a, b) => a + b), 300, 'and it tells how long the work was');
});

test('from the press on it does not wait for pauses, and still lets the page draw in between', async () => {
  const page = aPage(), result = paceOf(page)(steps(page, 100, 3));
  page.run(); page.pressed = true; page.run();
  let turns = 0;
  while (page.turns.length) { const [kind, ms] = page.run(); assert.equal(kind, 'soon'); assert.ok(ms <= PRESSED_MS + 3); turns++; }
  assert.ok(turns >= 3 && turns <= 8, `${turns} pieces`);
  assert.equal(await result, 100);
});

test('pressed, and then another tab in front: the rest comes in one piece, for a timer runs there once a second', async () => {
  const page = aPage(), result = paceOf(page)(steps(page, 100, 3));
  page.run(); page.pressed = true; page.run(); page.hidden = true;
  page.run();
  assert.equal(page.turns.length, 0);
  assert.equal(await result, 100);
  // (somebody who only looks, and goes to another tab, asked for nothing)
  const looks = aPage();
  paceOf(looks)(steps(looks, 100, 3));
  looks.hidden = true;
  assert.ok(looks.run()[1] <= LOOKING_MS + 3);
});

test('a build that fails says so, and a finished value comes back as it is', async () => {
  const page = aPage(), pace = paceOf(page);
  const failed = pace((function* () { yield; throw Error('a bad pack'); })());
  page.run();
  await assert.rejects(failed, /a bad pack/);
  assert.equal(pace(7), 7);
});

const packs = () => { const page = Object.assign(new EventTarget(), { asked: 0, __fcAskPacks() { page.asked++; page.__fcOpeningPack = 'pack'; page.__fcOpeningExtras = () => ({ tables: 'tables', rest: () => 'rest' }); } }); return page; };
const parts = (page, more = {}) => ({ doc: {}, page, params: new URLSearchParams(), quality: { level: 'high' }, pressed: () => false, may: () => true, code() { page.code = (page.code ?? 0) + 1; }, pace: () => 'pace', ...more });

test('the first page asks for the packs and the code once, and the game goes on with the map', async () => {
  const early = createEarlyCity(), page = packs(), asked = [];
  const load = async () => ({ openWorld: (with_) => { asked.push(with_); return Promise.resolve('the map'); }, nearFirst: (extras) => Boolean(extras.rest) });
  assert.equal(early.begin(parts(page, { load })), true);
  assert.equal(early.begin(parts(page, { load })), false, 'a second time begins nothing');
  assert.equal(globalThis.__fcMap().ready, false);
  await settle();
  assert.deepEqual([page.asked, page.code, asked.length], [1, 1, 1]);
  assert.deepEqual([asked[0].openingPack, asked[0].extras.tables, asked[0].pace], ['pack', 'tables', 'pace']);
  assert.equal(page.__fcOpeningExtras, undefined, 'nobody else opens the packs');
  assert.equal(globalThis.__fcMap().ready, true, 'the loading bar can ask');
  assert.equal(globalThis.__fcMap().near, true, 'and which map it is: the near streets take less time than the whole city');
  const its = early.take();
  assert.equal(await its.world, 'the map');
  assert.equal(its.extras.tables, 'tables');
  // (the rest of the city comes while the game runs: the game says how)
  its.run = (steps_) => ['run', steps_];
  assert.deepEqual(asked[0].run('the rest'), ['run', 'the rest']);
  assert.equal(early.take(), null);
  assert.equal(early.begin(parts(page, { load })), false, 'after the game has begun, the first page begins nothing');
  delete globalThis.__fcMap;
});

test('the game\'s own code runs when the map is ready, or could not be made, and not after a press', async () => {
  const fails = () => Promise.reject(Error('a bad pack')), stands = () => Promise.resolve('the map');
  for (const [world, press, runs] of [[stands, false, 1], [fails, false, 1], [stands, true, 0], [fails, true, 0]]) {
    const early = createEarlyCity();
    let pressed = false, ran = 0;
    assert.ok(early.begin(parts(packs(), { pressed: () => pressed, next: () => { ran++; }, load: async () => ({ openWorld: world }) })));
    assert.equal(ran, 0);
    pressed = press;
    await settle();
    assert.equal(ran, runs, `${world === fails ? 'no map' : 'a map'}, ${press ? 'pressed: the press runs it' : 'nobody has pressed'}`);
    early.take()?.world.catch(() => {});
  }
  delete globalThis.__fcMap;
});

test('who goes on to another page leaves no map behind in this one, and back on it the game makes its own from the same packs', async () => {
  const early = createEarlyCity(), page = packs();
  early.begin(parts(page, { load: async () => ({ openWorld: () => Promise.resolve('the map') }) }));
  await settle();
  page.dispatchEvent(new Event('pagehide'));
  assert.equal(globalThis.__fcMap, undefined, 'the loading bar counts no map');
  assert.equal(early.take(), null);
  assert.deepEqual([page.__fcOpeningPack, page.__fcOpeningExtras().tables], ['pack', 'tables']);
  // (left while the map was made, and back: the game still loads behind the start menu, once)
  const back = createEarlyCity(), same = packs();
  let made, ran = 0;
  back.begin(parts(same, { next: () => { ran++; }, load: async () => ({ openWorld: () => new Promise((resolve) => { made = resolve; }) }) }));
  await settle();
  same.dispatchEvent(new Event('pagehide'));
  made('the map');
  await settle();
  assert.deepEqual([ran, back.take()], [1, null]);
  // (in the game the map is the game's)
  const played = createEarlyCity(), its = packs();
  played.begin(parts(its, { load: async () => ({ openWorld: () => Promise.resolve('the map') }) }));
  const has = played.take();
  its.dispatchEvent(new Event('pagehide'));
  assert.deepEqual([await has.world, its.__fcOpeningExtras], ['the map', undefined]);
  delete globalThis.__fcMap;
});

test('Low has no forest in the Presidio: the map is made for the level of the game, and for another level it is made again', async () => {
  const asked = [], load = async () => ({ openWorld: (with_) => { asked.push(with_); return Promise.resolve('the map'); } });
  const low = createEarlyCity(), page = packs(), params = new URLSearchParams('quality=low');
  low.begin(parts(page, { load, params, quality: { level: 'low' } }));
  await settle();
  assert.equal(asked[0].params, params);
  assert.ok(low.take({ level: 'low' }));
  const other = createEarlyCity(), its = packs();
  other.begin(parts(its, { load, params, quality: { level: 'low' } }));
  assert.equal(other.take({ level: 'high' }), null);
  assert.equal(its.__fcOpeningExtras().tables, 'tables');
  delete globalThis.__fcMap;
});

test('nothing begins after the press, on a phone, with data saving on, on a slow line, or where the packs cannot be opened', () => {
  const never = { load: () => assert.fail('no code of the map') };
  for (const more of [{ pressed: () => true }, { may: () => false }]) {
    const page = packs();
    assert.equal(createEarlyCity().begin(parts(page, { ...never, ...more })), false);
    assert.equal(page.asked, 0);
  }
  assert.equal(createEarlyCity().begin(parts({ __fcAskPacks() {} }, never)), false, 'no DecompressionStream');
  const quality = { handheld: false }, may = (more) => mayAhead({ quality, line: undefined, coarse: false, ...more });
  assert.equal(may({}), true, 'a browser that tells nothing of its line (Safari)');
  assert.equal(may({ line: { effectiveType: '4g', saveData: false } }), true);
  assert.equal(may({ line: { effectiveType: '3g' } }), false);
  assert.equal(may({ line: { effectiveType: 'slow-2g' } }), false);
  assert.equal(may({ line: { effectiveType: '4g', saveData: true } }), false);
  assert.equal(may({ coarse: true }), false);
  assert.equal(may({ quality: { handheld: true } }), false);
});

test('a map that cannot be made leaves the game to make its own', async () => {
  const early = createEarlyCity();
  early.begin(parts(packs(), { load: async () => ({ openWorld: () => Promise.reject(Error('no such file')) }) }));
  await settle();
  assert.equal(globalThis.__fcMap, undefined, 'the loading bar counts no map');
  await assert.rejects(early.take().world, /no such file/);
  // (main.js then opens the plain files: openWorld without packs)
  assert.match(readFileSync(new URL('../main.js', import.meta.url), 'utf8'), /ahead\?\.world\.catch\(\(\) => openWorld\(\{ params \}\)\)/);
});

test('a map that the game makes itself, on a phone, comes in pieces too while nobody has pressed, and the loading bar can ask for it', async () => {
  const page = aPage(), own = ownMap({ near: false, pressed: () => page.pressed, now: page.now, idle: page.idle, soon: page.soon }), result = own.pace(steps(page, 100, 3));
  while (page.turns.length > 0 && page.now() < 150) assert.ok(page.run()[1] <= LOOKING_MS + 3, 'the menu answers between two pieces');
  const half = globalThis.__fcMap();
  assert.ok(half.seconds > 0.14 && half.seconds < 0.18 && !half.ready && !half.near, JSON.stringify(half));
  page.pressed = true; page.run();
  while (page.turns.length) { const [kind, ms] = page.run(); assert.equal(kind, 'soon'); assert.ok(ms <= PRESSED_MS + 3, 'after the press the photo still comes in between'); }
  assert.equal(await result, 100);
  own.done();
  assert.equal(globalThis.__fcMap().ready, true);
  delete globalThis.__fcMap;
  // (a page that asks for the game as it opens: in one go, and nothing is told)
  assert.equal(ownMap({ pressed: () => true }).pace, undefined);
  assert.equal(globalThis.__fcMap, undefined);
  assert.match(readFileSync(new URL('../main.js', import.meta.url), 'utf8'), /ahead \? null : ownMap\(\{ near: stagedStart \}\)[^]{0,400}run: wholeCity, pace: own\.pace \}\)\.finally\(own\.done\)/);
});
