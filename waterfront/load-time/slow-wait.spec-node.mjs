// The loading bar on a slow computer (slow-wait.mjs in progress.mjs), against 149 recorded first visits on Windows (progress.slow-visits.json): GitHub's machines with
// two and with four cores, without a graphics chip, at the lowest picture level, at all ten starts. Start race was pressed 1 to 25 seconds after the page opened.
// A visit: seconds from the press to the end of the loading photo (`end`), when each mark came (below 0: before the press), [seconds, kB of the start in hand], and
// `way`: when the way of the first half minute got its turn behind the photo, or false: its line was read as slow, so there was none (without it: the photo never
// waited for that, for the city stood too late, or all of it was ready).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLoadProgress, FIRST_VISIT } from './progress.mjs';
import { createSlowWait, REST, SLOW, SLOW_FROM, SMOOTH_S, TURN_S } from './slow-wait.mjs';
import { MADE_BY_MS } from '../air-perf/first-stretch.mjs';
import { DRAWN_STARTS, FERRY_START } from '../sticky/opening-starts.mjs';

const VISITS = JSON.parse(readFileSync(new URL('./progress.slow-visits.json', import.meta.url), 'utf8'));
const EARLY = VISITS.filter(({ press }) => press < 10), LATE = VISITS.filter(({ press }) => press > 10);

/** Points (of a hundred) between the bar and the share of the wait that is over, where they are farthest apart. pace: the same visit on a computer so many times as slow. */
function worst(visit, { slow = true, pace = 1 } = {}) {
  const model = createLoadProgress({ first: visit.first, late: visit.late }, { cpu: 1.3, rate: 175e3, firstVisit: true, mapDone: 1, place: visit.start }); // (Chrome took the line for 1.4 Mbit/s)
  const end = visit.end * pace, marks = Object.entries(visit.marks).map(([name, at]) => [name, at * pace]);
  model.prepared(visit.speed * pace, 1);
  model.line(visit.seen);
  model.slow(slow);
  // (what main.js says of that way: it may still come, then when its turn ends)
  const way = (t) => (typeof visit.way !== 'number' ? visit.way ?? true : t < visit.way * pace || Math.min(0, visit.way * pace) + TURN_S);
  let most = 0, before = 0, told = -1;
  for (let i = 0; i / 20 <= end; i++) {
    const t = i / 20;
    if (i % 4 === 0 || marks.some(([, at]) => at > told && at <= t)) {
      for (const [name, at] of marks) if (at <= t) model.mark(name, at);
      model.bytes(1000 * (visit.kb.findLast(([at]) => at * pace <= t) ?? visit.kb[0])[1], t);
      model.way(way(t));
      model.aim(t);
      told = t;
    }
    const shown = model.shown(t);
    assert.ok(shown >= before - 1e-9 && shown < 1, `${visit.name}: at ${t} s the bar went from ${before} to ${shown}`);
    before = shown;
    most = Math.max(most, Math.abs(shown - t / end));
  }
  return 100 * most;
}
const sum = (visits, how) => { const all = visits.map((visit) => worst(visit, how)); return { mean: all.reduce((a, b) => a + b, 0) / all.length, most: Math.max(...all), within: (points) => all.filter((off) => off <= points).length / all.length }; };
const words = ({ mean, most, within }) => `${mean.toFixed(1)} points on average, ${most.toFixed(0)} at most, within 15 in ${within(15).toFixed(2)}, within 20 in ${within(20).toFixed(2)}`;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a}, not ${b}`);
const waitWith = (marks, way = false) => { const wait = createSlowWait(); wait.way(way); for (const [name, mark] of Object.entries(marks)) wait.mark(name, mark); return wait; };

test('on a slow computer the bar stays near the share of the wait that is over', () => {
  // (No bar can know the last seconds before: single files and programs come late in one visit and not in the next. The shorter the wait, the more
  // points they are. After a press at 16 s and later 3 to 19 s are left.)
  const early = sum(EARLY), late = sum(LATE);
  assert.ok(early.mean < 8.6 && early.within(15) >= .9 && early.within(20) >= .95 && early.most < 26, `pressed early: ${words(early)}`);
  assert.ok(late.mean < 19 && late.within(20) > .6 && late.most < 50, `pressed late: ${words(late)}`);
  // (After a late press the page's own bar was 24 points off on average in 18 of these visits. It went by the files and programs that it had asked for and that did
  // not come in time; these records do not hold them and say 22, so only the early ones are compared here.)
  assert.ok(early.mean < .5 * sum(EARLY, { slow: false }).mean);
});

test('it does so at every start of the game, each with a last part of its own', () => {
  assert.deepEqual(Object.keys(REST).sort(), [...new Set([FERRY_START, ...DRAWN_STARTS])].sort());
  for (const start of Object.keys(REST)) {
    const off = sum(EARLY.filter((visit) => visit.start === start));
    assert.ok(off.mean < 11 && off.most < 26, `${start}: ${words(off)}`);
  }
  // A start that nobody has measured yet takes the usual rest.
  const at = (place) => {
    const wait = createSlowWait(place); let t = 0;
    wait.way(false);
    for (const [name, seconds] of Object.entries(SLOW).slice(0, -1)) wait.mark(name, t += seconds);
    return wait.eta(t);
  };
  for (const place of [undefined, null, 'a new one', 'constructor']) near(at(place), SLOW.shown);
  near(at('ferry'), REST.ferry);
});

test('on a computer that is twice as slow as those, or a little quicker, it takes the pace from the map and from the parts that are over', () => {
  for (const pace of [.8, 2]) {
    const early = sum(EARLY, { pace });
    assert.ok(early.mean < 13 && early.most < 34, `${pace} times as slow: ${words(early)}`);
  }
});

test('the wait is what is left of the part under way and all parts after it', () => {
  const wait = waitWith({}), all = Object.values(SLOW).reduce((a, b) => a + b, 0);
  near(wait.eta(0), all);
  near(wait.due(0), SLOW.world);
  // Each part takes its usual time: the pace stays.
  let t = 0;
  for (const [name, seconds] of Object.entries(SLOW).slice(0, -1)) { t += seconds; wait.mark(name, t); near(wait.eta(t), all - t); }
  near(wait.eta(t + 1), SLOW.shown - 1);
  near(wait.eta(t + 60), SLOW.shown / 4); // (late: it never says that nothing is left)
  // A mark that comes twice, or one that is no part, changes nothing.
  wait.mark('world', 50); wait.mark('tiles-in', 50);
  near(wait.eta(t), SLOW.shown);
  wait.mark('shown', t + 5);
  assert.deepEqual([wait.eta(t + 5), wait.due(t + 5)], [0, 0]);
});

test('what was over before the press is no part of the wait, and what was under way behind the menu begins with the press', () => {
  const menu = { world: -10.2, streets: -7.9, city: -6.35, built: -4.6, playable: -2 }, rest = SLOW['near-in'] + SLOW.shown;
  near(waitWith(menu).eta(0), rest);
  near(waitWith(menu).eta(1), rest - 1);
  // (20 s for the near street, begun behind the menu where the page rests, do not say that this computer is slow)
  near(waitWith({ ...menu, 'near-in': 18 }).eta(18), SLOW.shown);
});

test('the photo stays until the way of the first half minute has had its turn, which may have begun behind the menu', () => {
  assert.equal(TURN_S, MADE_BY_MS / 1000);
  // The game and the near street stood long before the press, and little is left: that turn ends 9 s after the press all the same, and some smooth pictures follow.
  const stood = { world: -30, streets: -27.7, city: -26.15, built: -24.4, playable: -21.8, 'near-in': -15 }, all = TURN_S + SMOOTH_S;
  for (const way of [true, TURN_S]) for (const t of [0, 4]) { const wait = waitWith(stood, way); near(wait.eta(t), all - t); near(wait.due(t), all - t); }
  // It began 4 s before the press: it is over so much sooner. Then what is left is the last part.
  near(waitWith(stood, TURN_S - 4).eta(0), all - 4);
  near(waitWith(stood, TURN_S - 14).eta(0), SLOW.shown);
  near(waitWith({ ...stood, shown: 7 }, TURN_S - 4).eta(7), 0);
  // All of it was ready 6 s after the press: nothing waits for the rest of the 9 seconds.
  const ready = waitWith(stood, true);
  near(ready.eta(6), all - 6);
  ready.way(undefined); // (nobody has said anything: it may still come)
  near(ready.eta(6), all - 6);
  ready.way(6);
  near(ready.eta(6), SMOOTH_S);
  // It gets no turn there on a slow line, and where the browser has the programs from an earlier visit. A line may prove slow, and then quick again.
  const none = waitWith(stood);
  near(none.eta(0), SLOW.shown); near(none.due(0), SLOW.shown);
  for (const [way, left] of [[TURN_S - 4, all - 5], [false, SLOW.shown - 1], [TURN_S, all - 1]]) { none.way(way); near(none.eta(1), left); }
  // The next mark after an early press is not the end: it does not wait for this.
  near(waitWith({ world: 1 }, true).due(1), SLOW.streets);
});

test('the game tells the bar about that way: when its turn ends or was over, or whether it gets one behind the photo', () => {
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8'), bar = readFileSync(new URL('./bar.js', import.meta.url), 'utf8');
  assert.match(main, /signalLeft\(\(\) => \(!curtain\.closed \? null : \{[^}]*\{[^}]*\}[^}]*way: !slowLine\(\) && \(airPhase\.ahead \? aheadUntil : wayOver \?\? Boolean\(airPhase\.way && airPerf\?\.makesPrograms\?\.\(\)\)\)/);
  // (a turn that a slow line broke off was none: another may come)
  assert.match(main, /if \(airPhase\.ahead && [^{]*\{ airPhase\.ahead = false; wayMade = curtain\.closed && !slow; wayOver = slow \? null : performance\.now\(\); \}/);
  assert.match(bar, /if \(left\) model\.way\(typeof left\.way === 'number' \? \(left\.way - origin\) \/ 1000 : left\.way\);/);
  assert.match(bar, /place: window\.__fcStart,/);
});

test('on a slow line no part is over before its files are here', () => {
  const model = (rate) => { const m = createLoadProgress({ first: 3.4e6, late: 2e6 }, { firstVisit: true, rate, place: 'ferry' }); m.slow(true); m.way(false); return m; };
  const [quick, slow] = [model(12e6), model(4e5)], after = SLOW.built + SLOW.playable + REST.ferry;
  assert.ok(quick.eta(0) < 23);
  assert.ok(slow.eta(0) >= 5.4e6 / 4e5 + after + FIRST_VISIT.bytes / 4e5 - 1e-6, `${slow.eta(0)} s`);
  // After a late press too the files of the near street make it longer, as long as they are not in.
  const wait = waitWith({ world: -30, streets: -27.7, city: -26.15, built: -24.4, playable: -21.8 });
  near(wait.eta(0, { near: 30 }), 30 + SLOW.shown);
  wait.mark('near-in', 4);
  near(wait.eta(4, { near: 30 }), SLOW.shown);
});

test('only a first visit of a slow computer at the lowest picture level goes by these parts, and only without a list of its programs', () => {
  const eta = ({ slow = true, list = null, firstVisit = true, speed = 0 }) => {
    const model = createLoadProgress({ first: 3e6, late: 2e6 }, { firstVisit, rate: 12e6 });
    model.slow(slow); model.making(list, 0); model.prepared(speed, 1);
    for (const [name, at] of [['world', 1], ['streets', 3], ['city', 5], ['built', 7]]) model.mark(name, at);
    return model.eta(7);
  };
  const usual = eta({ slow: false });
  assert.notEqual(eta({}), usual);
  assert.equal(eta({ firstVisit: false }), eta({ firstVisit: false, slow: false }), 'a later visit has the programs');
  assert.equal(eta({ list: [4, 8] }), eta({ list: [4, 8], slow: false }), 'with a list the bar goes by that');
  for (const speed of [.6, SLOW_FROM - .01]) assert.equal(eta({ speed }), eta({ speed, slow: false }), 'a quick computer');
  assert.notEqual(eta({ speed: SLOW_FROM + .01 }), eta({ speed: SLOW_FROM + .01, slow: false }));
  // The page may tell its level after the press: the bar goes on from where it is.
  const model = createLoadProgress({ first: 3e6, late: 2e6 }, { firstVisit: true, rate: 12e6 });
  model.aim(0); model.aim(2);
  const before = model.shown(2);
  model.slow(true); model.aim(2);
  assert.equal(model.shown(2), before);
});

test('the page at the lowest picture level says so in its address as the game begins to load, and the bar reads it there', async (t) => {
  const url = new URL('https://example.test/?gpu=Intel(R) Iris(R) Plus Graphics'), old = {}, keeps = { getItem: () => null, setItem() {}, removeItem() {} };
  const page = { window: {}, location: url, localStorage: keeps, HTMLCanvasElement: class {}, history: { state: null, replaceState(state, _, path) { url.href = new URL(path, url).href; } } };
  for (const [name, value] of Object.entries(page)) { old[name] = Object.getOwnPropertyDescriptor(globalThis, name); Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); }
  t.after(() => { for (const name of Object.keys(page)) if (old[name]) Object.defineProperty(globalThis, name, old[name]); else delete globalThis[name]; });
  await import('./quality.js?slow-wait');
  assert.equal(url.searchParams.get('quality'), 'low');
  // The bar comes with the first small script, long before the level is known: it looks each time. Phones have a start of their own.
  const bar = readFileSync(new URL('./bar.js', import.meta.url), 'utf8');
  assert.match(bar, /const lowest = \(\) => programsBeside && !phone && new URLSearchParams\(location\.search\)\.get\('quality'\) === 'low';/);
  assert.match(bar, /model\.slow\(lowest\(\)\);\n\s+draw\(model\.aim\(t\), t\);/);
});
