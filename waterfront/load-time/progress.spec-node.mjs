// The loading bar's model (progress.mjs) against recorded loads (progress.loads.json), and what the
// bar remembers between visits (bar.js recall and remember).
//
// A recorded load is: when each start-up mark came, how long the task that builds the world took,
// and how many kilobytes of the start had arrived at each moment. The bar is right when it shows
// the share of the wait that is over: a straight line from the page opening to the moment the game shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLoadProgress, HOLD_AT, LISTED, mapReference, REFERENCE, REFERENCE_MAP_S, REFERENCE_NEAR_MAP_S, STAGES, STILL, WEBKIT } from './progress.mjs';
import { endCounts, recall, remember, sameRelease } from './bar.js';
import { lineSeen, watchLine } from './line-seen.mjs';
import { MADE_BY_MS } from '../air-perf/first-stretch.mjs';
import { DRAWN_STARTS } from '../sticky/opening-starts.mjs';

const LOADS = JSON.parse(readFileSync(new URL('./progress.loads.json', import.meta.url), 'utf8'));
// (recorded before the picture stayed until the near city was ready, 2026-12-24: that last part is added as the reference has it)
for (const rec of LOADS) {
  rec.marks.playable = rec.playable;
  rec.shown = rec.playable + 1000 * REFERENCE.shown * (rec.device.webkit ? WEBKIT.shown : 1);
}
const load = (name) => LOADS.find((l) => l.name === name);

/** Bytes of the start in hand at `ms`: straight between the recorded moments. */
function bytesAt(kb, ms) {
  let [t0, v0] = [0, 0];
  for (const [t1, v1] of kb) {
    if (ms < t1) return (v0 + (v1 - v0) * (ms - t0) / (t1 - t0)) * 1000;
    [t0, v0] = [t1, v1];
  }
  return v0 * 1000;
}

/**
 * Play a recorded load through the model the way bar.js does: the bytes every 200 ms, each mark as
 * it comes, the length of the world's task at 'got-world'. Returns the bar against the straight line.
 */
function replay(rec, { plan = 1, cpu = rec.device.cpu, learned = null, profile = rec.device.webkit ? WEBKIT : null } = {}) {
  const model = createLoadProgress({ first: rec.first * 1000 * plan, late: rec.late * 1000 * plan }, { cpu, profile, learned });
  const events = [];
  // (no tick while the task that builds the world runs: bar.js aims on a timer, and the task holds the page)
  const busy = (ms) => rec.prepare > 0 && ms > rec.marks['got-world'] - rec.prepare && ms < rec.marks['got-world'];
  for (let ms = 0; ms < rec.shown; ms += 200) if (!busy(ms)) events.push([ms, 'tick']);
  for (const [name, ms] of Object.entries(rec.marks)) events.push([ms, name]);
  events.sort((a, b) => a[0] - b[0]);
  let next = 0, before = 0, wentBack = 0, worst = 0, worstAt = 0, slowestSecond = Infinity;
  const line = [];
  for (let ms = 0; ms <= rec.shown; ms += 50) {
    while (next < events.length && events[next][0] <= ms) {
      const [at, name] = events[next++];
      if (name === 'got-world' && rec.prepare) model.prepared(rec.prepare / 1000);
      if (name !== 'tick') model.mark(name, at / 1000);
      model.bytes(bytesAt(rec.kb, at), at / 1000);
      model.aim(at / 1000);
    }
    const shown = model.shown(ms / 1000);
    if (shown < before - 1e-9) wentBack++;
    before = shown;
    line.push(shown);
    if (line.length > 20) slowestSecond = Math.min(slowestSecond, shown - line.at(-21));
    const gap = shown - ms / rec.shown;
    if (Math.abs(gap) > Math.abs(worst)) { worst = gap; worstAt = ms; }
  }
  const end = rec.shown / 1000;
  const atFrame = model.shown(end);
  model.finish(end);
  return { model, worst, worstAt, wentBack, slowestSecond, atFrame, result: model.result() };
}

const points = (share) => `${(share * 100).toFixed(1)} points`;

test('on the recorded loads the bar stays near the share of the wait that is over', () => {
  for (const rec of LOADS) {
    const run = replay(rec);
    assert.equal(run.wentBack, 0, `${rec.name}: the bar went back`);
    // (2026-12-14: 8.4 points on the 12 Mbit/s load, where the connection slowed down half way; 7.5 and 7.1 on the fast ones)
    assert.ok(Math.abs(run.worst) <= 0.12, `${rec.name}: ${points(run.worst)} from the line at ${run.worstAt} ms`);
    assert.ok(run.atFrame >= 0.85 && run.atFrame < 1, `${rec.name}: the bar was at ${points(run.atFrame)} when the game showed`);
    assert.ok(run.slowestSecond > 0.001, `${rec.name}: the bar stood still for a second`);
    assert.equal(run.model.shown(rec.shown / 1000 + 0.25), 1, `${rec.name}: the bar ends when the game shows`);
  }
});

test('a wrong plan or a wrong guess of the device bends the line: the bar still moves and never goes back', () => {
  for (const rec of LOADS) {
    for (const change of [{ plan: 0.7 }, { plan: 1.3 }, { cpu: 0.8 }, { cpu: 3 }, { plan: 0 }]) {
      const run = replay(rec, change);
      const what = `${rec.name} with ${JSON.stringify(change)}`;
      assert.equal(run.wentBack, 0, `${what}: the bar went back`);
      assert.ok(run.slowestSecond > 0.0005, `${what}: the bar stood still for a second`);
      assert.ok(run.atFrame < 1, `${what}: the bar was full before the game showed`);
      if (change.plan !== 0) assert.ok(Math.abs(run.worst) <= 0.25, `${what}: ${points(run.worst)} from the line`);
    }
  }
});

test('a last part that is late keeps the bar short of the end; only the game itself fills it', () => {
  const model = createLoadProgress({ first: 2e6, late: 1e6 });
  model.bytes(2e6, 0.5);
  for (const [name, t] of [['world', 1], ['streets', 2], ['city', 3], ['built', 3.5], ['playable', 4]]) { model.mark(name, t); model.aim(t); }
  let before = 0;
  for (let t = 4; t <= 120; t += 0.2) {
    model.bytes(3e6, t);
    model.aim(t);
    const shown = model.shown(t);
    assert.ok(shown >= before && shown < 1, `at ${t.toFixed(1)} s the bar was at ${shown}`);
    before = shown;
  }
  assert.ok(before > HOLD_AT && before <= 0.995);
  assert.equal(model.result(), null, 'no result before the game shows');
  const path = model.finish(120);
  assert.deepEqual(path.at(-1), [0.25, 1]);
  assert.equal(model.shown(120.25), 1);
  assert.equal(model.eta(121), 0);
  // (a second call changes nothing: the first frame comes once)
  model.finish(130, 5);
  assert.equal(model.shown(120.25), 1);
});

test('aim gives the path from now as [seconds, share] steps that only rise', () => {
  const model = createLoadProgress({ first: 10e6, late: 2e6 }, { rate: 1e6 });
  const path = model.aim(0), eta = model.eta(0);
  assert.deepEqual(path[0], [0, 0]);
  assert.ok(path.find(([, share]) => share === HOLD_AT)[0] > eta, 'past the world\'s moment the path is slower');
  for (let i = 1; i < path.length; i++) assert.ok(path[i][0] > path[i - 1][0] && path[i][1] > path[i - 1][1]);
  // The first step ends when the world is due (its files, then its task), on the line to HOLD_AT at eta.
  const [due, share] = path[1];
  assert.ok(due > 10 && due < eta, `ten megabytes at one megabyte a second take more than ten seconds (${due} s)`);
  assert.ok(Math.abs(share - HOLD_AT * due / eta) < 1e-9);
  // Half way, the connection turns out twice as fast: the bar goes on from where it is, sooner to the end.
  model.bytes(0, 0);
  model.bytes(10e6, 5);
  const again = model.aim(5);
  assert.ok(Math.abs(again[0][1] - model.shown(5)) < 1e-12);
  assert.ok(model.eta(5) < eta - 5);
});

test('a long task on a device slower than taken: past the moment the next mark was due, the bar slows down', () => {
  // A fast line and a device 9 times slower than the reference, taken as 2.5 times. The world's task
  // holds the page from 5.8 s to 13 s: nothing aims the bar again meanwhile, and the compositor moves it
  // along the last path. Without the slower part (LATE_PACE) it was at 86 % at 13 s (in the cloud with
  // a 4 times slower processor: 86 % at 12 s of a 49 s wait).
  const model = createLoadProgress({ first: 20e6, late: 6e6 }, { cpu: 2.5 });
  for (let t = 0; t <= 5.81; t += 0.2) { model.bytes(Math.min(26e6, t * 20e6), t); model.aim(t); }
  const from = model.shown(5.8), then = model.shown(13);
  assert.ok(then < 0.7, `at 13 s the bar is at ${points(then)}`);
  assert.ok(then > from + 0.1, `it still moves (${points(from)} at 5.8 s)`);
});

test('with no plan in the page the stages alone drive the bar', () => {
  const k = 1.8, model = createLoadProgress({}, { cpu: k });
  const total = k * (REFERENCE.first + REFERENCE.streets + REFERENCE.city + REFERENCE.built + REFERENCE.playable + REFERENCE.shown);
  assert.ok(Math.abs(model.eta(0) - total) < 1e-9);
  let t = k * REFERENCE.first, worst = 0;
  model.aim(0);
  for (const stage of STAGES) {
    model.mark(stage, t);
    model.aim(t);
    worst = Math.max(worst, Math.abs(model.shown(t) - t / total * HOLD_AT));
    t += k * (REFERENCE[STAGES[STAGES.indexOf(stage) + 1]] ?? 0);
  }
  assert.ok(worst < 0.02, `a device that is exactly ${k} times the reference gets a straight line (${points(worst)})`);
});

test('the speed of the connection is the average since the bar began to watch, not the last burst', () => {
  const model = createLoadProgress({ first: 20e6, late: 0 }, { rate: 5e6 });
  model.bytes(0, 0);
  assert.equal(model.info(0).rate, 5e6, 'the assumed speed until the connection shows its own');
  model.bytes(100e3, 0.2);
  assert.equal(model.info(0.2).rate, 5e6, 'too little, too early to tell');
  for (let t = 0.4; t <= 4.01; t += 0.2) model.bytes(t < 2 ? 100e3 : (t - 1.8) * 3e6 + 100e3, t); // a pause, then a burst
  const rate = model.info(4).rate;
  assert.ok(rate > 1.5e6 && rate < 1.9e6, `6.7 MB in 4 s is about 1.7 MB/s, not the burst's 3 MB/s (${rate})`);
  // What was in hand before the bar began to watch says nothing about the speed.
  const late = createLoadProgress({ first: 20e6, late: 0 });
  late.bytes(6e6, 1);
  late.bytes(7e6, 2);
  assert.equal(late.info(2).rate, 1e6);
});

test('the result of a load gives the stage times, and says if the downloads held the stages up', () => {
  const slow = replay(load('mac-chrome-12mbps')).result;
  assert.deepEqual(
    Object.fromEntries(Object.entries(slow).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 1000) : v])),
    { first: 13578, streets: 1693, city: 2330, built: 732, playable: 729, shown: 2000, fast: false, own: ['built', 'playable', 'shown'] },
  );
  // A device half as fast again as the reference reaches the world at 3 s with every file long in hand.
  const run = (prepare) => {
    const model = createLoadProgress({ first: 10e6, late: 1e6 });
    model.bytes(0, 0.1);
    model.bytes(11e6, 0.7);
    if (prepare) model.prepared(prepare);
    for (const [name, t] of [['world', 3], ['streets', 4], ['city', 5], ['built', 5.5], ['playable', 6.5]]) model.mark(name, t);
    model.finish(8);
    return model.result();
  };
  assert.deepEqual(run(1.2), { first: 3, streets: 1, city: 1, built: 0.5, playable: 1, shown: 1.5, fast: true, own: ['first', ...STAGES.slice(1)] });
  assert.equal(run(0.6).fast, false, 'a faster device would have had the world sooner: it waited for files');
  assert.deepEqual(run(0.6).own, ['built', 'playable', 'shown']);
  assert.equal(run(0).fast, false, 'the speed of the device was not measured');
  for (const name of ['mac-chrome-fast', 'mac-safari-fast']) {
    const { result } = replay(load(name));
    assert.equal(result.fast, true, name);
    assert.deepEqual(result.own, ['first', ...STAGES.slice(1)], `${name}: every file was in before the city stage began`);
  }
});

test('a stage that waited for a download is not taken as the device\'s own time', () => {
  // The world comes when this device would have it, but the street's people and cars come ten seconds
  // after the city stage began: that stage waited for them.
  const model = createLoadProgress({ first: 10e6, late: 4e6 });
  model.bytes(0, 0.1);
  model.bytes(10e6, 0.7);
  model.prepared(1.2);
  for (const [name, t] of [['world', 3], ['streets', 4]]) { model.mark(name, t); model.bytes(10.5e6, t); }
  model.bytes(14e6, 13.6);
  for (const [name, t] of [['city', 14], ['built', 14.5], ['playable', 15.5]]) model.mark(name, t);
  model.finish(17);
  const result = model.result();
  assert.equal(result.fast, true);
  assert.deepEqual(result.own, ['first', 'streets', 'built', 'playable', 'shown']);
  assert.equal(result.city, 10);
  // The next visit keeps the city time it had, or has none (the bar then takes the device's measured speed).
  assert.deepEqual(remember(result, { city: 1.1 }), { v: 1, first: 3, streets: 1, city: 1.1, built: 0.5, playable: 1, shown: 1.5 });
  assert.equal(remember(result, null).city, undefined);
});

test('on the second visit the bar goes by the times this device showed', () => {
  // A slow graphics chip: the first frame takes 9 s where the reference Mac takes 0.9 s.
  const rec = structuredClone(load('mac-chrome-fast'));
  rec.marks.playable = rec.marks.built + 9000;
  rec.shown = rec.marks.playable + 1000 * REFERENCE.shown;
  const firstVisit = replay(rec);
  assert.ok(Math.abs(firstVisit.worst) > 0.3, 'the first visit cannot know (the bar slows down near the end)');
  assert.equal(firstVisit.wentBack, 0);
  const learned = recall(JSON.stringify(remember(firstVisit.result, null)));
  const secondVisit = replay(rec, { learned });
  assert.ok(Math.abs(secondVisit.worst) <= 0.08, `second visit: ${points(secondVisit.worst)} from the line at ${secondVisit.worstAt} ms`);
});

test('what the bar keeps between visits: device times only, half way to each new load', () => {
  const fast = { first: 1.7, streets: 1.1, city: 1, built: 0.6, playable: 0.9, fast: true, own: ['first', ...STAGES.slice(1)] };
  assert.deepEqual(remember(fast, null), { v: 1, first: 1.7, streets: 1.1, city: 1, built: 0.6, playable: 0.9 });
  // On a slow connection the early stages wait for files: only the last two are the device's own.
  const slow = { first: 13.5, streets: 1.7, city: 2.3, built: 0.7, playable: 2.9, fast: false, own: ['built', 'playable'] };
  assert.deepEqual(remember(slow, null), { v: 1, built: 0.7, playable: 2.9 });
  assert.deepEqual(remember(slow, { first: 1.7, streets: 1.1, city: 1, built: 0.6, playable: 0.9 }),
    { v: 1, first: 1.7, streets: 1.1, city: 1, built: 0.65, playable: 1.9 });
  assert.equal(remember(null, { built: 1 }), null);
});

test('a stored value that is not the bar\'s own is ignored', () => {
  assert.deepEqual(recall('{"v":1,"built":0.673,"playable":12.273}'), { built: 0.673, playable: 12.273 });
  for (const text of [null, '', 'x', '[]', '{"v":2,"built":1}', '{"v":1}', '{"v":1,"built":"1"}', '{"v":1,"built":-1,"playable":1e9}']) {
    assert.equal(recall(text), null, String(text));
  }
  assert.deepEqual(recall('{"v":1,"built":0.5,"playable":900,"other":3}'), { built: 0.5 }, 'a time out of range is dropped alone');
});

/** A visit whose picture stays until `end`, for so many files and programs after the first frame. Returns the bar every 0.2 s. */
function longPicture({ rate, first = 9.8e6, late = 1.9e6, marks, end, files, programs, ahead = .6, firstVisit = true, learned = null, makes = null, prepare = 0, mapDone = 0, map = 0 }) {
  const model = createLoadProgress({ first, late }, { cpu: 1.3, firstVisit, learned, mapDone }), line = [], from = marks.playable;
  if (mapDone === 1) model.prepared(map, 1); // (map: how many times slower than the reference Mac the work on the map showed this device to be)
  for (let t = 0; t <= end + 1e-9; t += .2) {
    if ((prepare || map) && marks.world - .1 <= t && marks.world - .1 > t - .2) model.prepared(map || prepare, map ? 1 : undefined);
    for (const [name, at] of Object.entries(marks)) if (at <= t) model.mark(name, at);
    if (makes) { const i = makes.findIndex(([at]) => at > t), left = i < 0 ? makes.at(-1)[1] : i === 0 ? null : makes[i - 1][1]; model.making(left === null ? null : [left, left], t); }
    model.bytes(Math.min(first + late, rate * t), t);
    if (t >= from) {
      const share = (t - from) / (end - from), whole = share >= ahead; // (while the city is still being built, not all of it is counted)
      const here = (all) => Math.round(all * share), left = (all) => Math.max(0, Math.round(all * (whole ? 1 : ahead)) - here(all));
      model.left({ files: left(files), programs: left(programs), done: { files: 60 + here(files), programs: 110 + here(programs) }, whole }, t);
    }
    model.aim(t);
    line.push([t, model.shown(t)]);
  }
  return line;
}

test('a first visit: behind the first frame the bar goes by what is still to come and never stands still', () => {
  const visits = {
    'a quick line': { rate: 12e6, marks: { world: 2.6, streets: 3.9, city: 5, built: 5.7, playable: 7.7 }, end: 26.7, files: 60, programs: 180 }, // (the reference Mac)
    'the usual line': { rate: 1.5e6, marks: { world: 9, streets: 10.2, city: 11.5, built: 12.2, playable: 14 }, end: 33, files: 60, programs: 180 },
    'a slow line': { rate: .8e6, marks: { world: 14, streets: 15.2, city: 17, built: 17.8, playable: 21 }, end: 55, files: 60, programs: 180 },
    'a quicker graphics chip': { rate: 12e6, marks: { world: 2.6, streets: 3.9, city: 5, built: 5.7, playable: 7 }, end: 17, files: 60, programs: 180 },
    'an earlier release was here before': { rate: 12e6, marks: { world: 2.6, streets: 3.9, city: 5, built: 5.7, playable: 7.7 }, end: 26.7, files: 60, programs: 180, learned: { first: 2.6, streets: 1.3, city: 1.1, built: .7, playable: 2 } },
  };
  for (const [name, visit] of Object.entries(visits)) {
    const line = longPicture(visit);
    for (let i = 1; i < line.length; i++) assert.ok(line[i][1] >= line[i - 1][1] - 1e-9, `${name}: the bar never goes back`);
    for (let i = 15; i < line.length; i++) assert.ok(line[i][1] - line[i - 15][1] > .004 || line[i][1] > .96, `${name}: still for 3 s at ${line[i][0].toFixed(1)} s, at ${line[i][1].toFixed(3)}`);
    const off = Math.max(...line.map(([t, share]) => Math.abs(share - t / visit.end)));
    assert.ok(off < .22, `${name}: ${(100 * off).toFixed(0)} points beside the share of the wait that is over`);
    assert.ok(line.at(-1)[1] > .85, `${name}: at ${(100 * line.at(-1)[1]).toFixed(0)} percent when the game shows`);
  }
});

test('a first visit that makes its programs ahead: the bar goes by the page, or by the graphics process if that is behind', () => {
  // (seconds of work that the graphics process still has, from recorded starts by the Ferry Building and at Market Street)
  const visits = {
    'pressed at once': { rate: 12e6, prepare: 1.1, marks: { world: 1.9, streets: 3.6, city: 5, built: 5.6, playable: 6.2 }, end: 10.5, files: 75, programs: 90, makes: [[.4, 8.1], [1.9, 6.6], [3.6, 5], [5, 3.6], [6.3, 2.8], [7.1, 2.2], [8.1, 1.6], [9, .9], [9.8, .5], [10.3, 0]] },
    'four seconds on the first page': { rate: 12e6, prepare: 1.1, marks: { world: 1.6, streets: 2.8, city: 3.8, built: 4.4, playable: 4.8 }, end: 8.8, files: 75, programs: 90, makes: [[0, 3.8], [1.6, 2.2], [3.8, .6], [4.6, 0]] },
    // (the first page has made the map, too: early-city.mjs, recorded at Market Street)
    'the map is ready at the press': { rate: 12e6, first: 3.4e6, mapDone: 1, map: 1.2, marks: { world: .3, streets: 1.4, city: 2.5, built: 3, playable: 3.3 }, end: 7.1, files: 75, programs: 90, makes: [[0, 3], [1.6, 1.6], [3.3, .4], [4, 0]] },
    'half of the map is ready': { rate: 12e6, mapDone: .5, map: 1.27, marks: { world: 1, streets: 2.1, city: 3.2, built: 3.7, playable: 4 }, end: 7.9, files: 75, programs: 90, makes: [[0, 5], [1.6, 3.6], [3.3, 2], [5, .2], [5.4, 0]] },
    'half as quick': { rate: 6e6, prepare: 2.2, marks: { world: 3.7, streets: 7.2, city: 9.9, built: 11.2, playable: 12.3 }, end: 20.5, files: 75, programs: 90, makes: [[.4, 16], [3.8, 13], [7.2, 10], [10, 7.2], [12.6, 5.6], [14, 4.4], [16, 3.2], [18, 1.8], [19.6, 1], [20.4, 0]] },
    'a slow graphics chip': { rate: 12e6, prepare: 1.1, marks: { world: 1.9, streets: 3.6, city: 5, built: 5.6, playable: 6.2 }, end: 25, files: 75, programs: 90, makes: Array.from({ length: 50 }, (_, i) => [.4 + i / 2, 24 - i / 2]) },
    'the usual line': { rate: 1.5e6, prepare: 1.1, marks: { world: 7, streets: 8.7, city: 10, built: 10.6, playable: 11.2 }, end: 16.2, files: 75, programs: 90, makes: [[.4, 8.1], [4, 4], [8, 0]] },
  };
  for (const [name, visit] of Object.entries(visits)) {
    const line = longPicture(visit);
    for (let i = 1; i < line.length; i++) assert.ok(line[i][1] >= line[i - 1][1] - 1e-9, `${name}: the bar never goes back`);
    for (let i = 10; i < line.length; i++) assert.ok(line[i][1] - line[i - 10][1] > .02 || line[i][1] > .96, `${name}: still for 2 s at ${line[i][0].toFixed(1)} s, at ${line[i][1].toFixed(3)}`);
    const [off, when] = line.map(([t, share]) => [Math.abs(share - t / visit.end), t]).reduce((a, b) => (b[0] > a[0] ? b : a));
    assert.ok(off < .15, `${name}: ${(100 * off).toFixed(0)} points beside the share of the wait that is over, at ${when.toFixed(1)} s`);
    assert.ok(line.at(-1)[1] > .85, `${name}: at ${(100 * line.at(-1)[1]).toFixed(0)} percent when the game shows`);
  }
});

/**
 * First visits as the bar saw them (progress.visits.json, played with the speeds of an M5 Max, 2026-12-30; start: its id). A tick: [seconds since the
 * press, kB in, [seconds of work left for the graphics process with the programs that the picture waits for in any case, with all of the list],
 * and from the first frame on: files left, files here, programs left, programs here, whether that is all of it]. A mark before the press
 * is below 0. speed: how many times slower than the reference Mac the map showed the device to be.
 */
const VISITS = JSON.parse(readFileSync(new URL('./progress.visits.json', import.meta.url), 'utf8'));
function relive(visit, { seen = visit.seen, cpu = visit.cpu } = {}) {
  const model = createLoadProgress({ first: visit.first, late: visit.late }, { cpu, rate: 1.4 * 125e3, firstVisit: true, mapDone: visit.mapDone, still: STILL[visit.start] }); // (Chrome took the line for 1.4 Mbit/s)
  if (visit.mapDone === 1) model.prepared(visit.speed, 1);
  // (what the first page had begun before the press is told at the press)
  const moments = [0, ...visit.ticks.map(([t]) => t), ...Object.values(visit.marks).filter((t) => t > 0)].sort((a, b) => a - b);
  let worst = 0, worstAt = 0, before = 0;
  for (let t = 0; t <= visit.end; t += .05) {
    while (moments[0] <= t) {
      const now = moments.shift(), [, kB, making, files, filesHere, programs, programsHere, whole] = visit.ticks.findLast(([at]) => at <= now) ?? visit.ticks[0];
      if (seen) model.line(seen);
      for (const [name, at] of Object.entries(visit.marks)) if (at <= now) { if (name === 'world' && visit.mapDone < 1) model.prepared(visit.speed, 1); model.mark(name, at); }
      model.bytes(kB * 1000, now);
      if (files !== undefined && now >= visit.marks.playable) model.left({ files, programs, done: { files: filesHere, programs: programsHere }, whole: Boolean(whole) }, now);
      model.making(making, now);
      model.aim(now);
    }
    const shown = model.shown(t), off = shown - t / visit.end;
    assert.ok(shown >= before - 1e-9, `${visit.name}: the bar never goes back`);
    before = shown;
    if (Math.abs(off) > Math.abs(worst)) [worst, worstAt] = [off, t];
  }
  return { worst, worstAt };
}

test('each start has a recorded first visit on a slow line, where the starts differ most', () => {
  const slow = VISITS.filter(({ name }) => /pressed at once, 12 Mbps/.test(name)).map(({ start }) => start);
  assert.deepEqual([...new Set(slow)].sort(), [...DRAWN_STARTS].sort());
  for (const id of Object.keys(STILL)) assert.ok(DRAWN_STARTS.includes(id), `${id} is no start`);
});

test('on recorded first visits the bar stays near the share of the wait that is over', () => {
  for (const visit of VISITS) {
    const { worst, worstAt } = relive(visit);
    // (Where the wait is at least 4 s, the worst is 12 points. On a quick line four seconds on the start menu leave 1 to 3.9 s, and 20 points of that
    // are 0.2 to 0.8 s. The same visit does not take the same time twice, and no bar can know that before.)
    assert.ok(Math.abs(worst) <= (visit.end < 4 ? .2 : .13), `${visit.name}: ${points(worst)} from the line at ${worstAt.toFixed(1)} s`);
    // (another guess of the device, until the work on the map has measured it)
    for (const cpu of [.8, 2.5]) {
      const guess = relive(visit, { cpu });
      assert.ok(Math.abs(guess.worst) <= (visit.end < 4 ? .2 : .155), `${visit.name}, taken for a device ${cpu} times as slow: ${points(guess.worst)} from the line at ${guess.worstAt.toFixed(1)} s`);
    }
  }
});

test('the browser tells each file that came, and what lay in its store says nothing about the line', () => {
  let tell;
  const line = watchLine({ Watch: class { constructor(run) { tell = (...files) => run({ getEntries: () => files }); } observe() {} } });
  const file = (responseStart, responseEnd, encodedBodySize, transferSize = encodedBodySize + 300) => ({ responseStart, responseEnd, encodedBodySize, transferSize });
  assert.equal(line.rate(), 0, 'nobody knows yet');
  tell(file(0, 50, 1e6), file(100, 200, 0)); // (another site's file says neither when it began nor how large it is)
  assert.equal(line.rate(), 0);
  tell(file(100, 300, 5e5), file(150, 300, 5e5));
  assert.equal(line.rate(), 5e6);
  tell(file(300, 302, 9e6, 0));
  assert.equal(line.rate(), 5e6, 'one from the store');
  tell(file(1000, 2000, 2e6));
  assert.equal(line.rate(), 2.5e6);
  const again = watchLine({ Watch: class { constructor(run) { tell = (...files) => run({ getEntries: () => files }); } observe() {} } });
  tell(file(300, 302, 9e6, 0));
  assert.equal(again.rate(), Infinity, 'a second visit: everything is here');
  assert.equal(watchLine({ Watch: null }).rate(), 0, 'a browser that does not tell');
});

test('the files that are in show how quick the line is, whatever the browser guesses', () => {
  assert.equal(lineSeen([]), 0);
  assert.equal(lineSeen([[10, 60, 90e3]]), 0, 'too little to tell');
  assert.equal(lineSeen([[100, 300, 1e6]]), 5e6);
  // (two at the same time share the line; a pause between them is nobody's fault; a long one around a short one counts once)
  assert.equal(lineSeen([[100, 300, 5e5], [150, 300, 5e5]]), 5e6);
  assert.equal(lineSeen([[2000, 2100, 5e5], [100, 200, 5e5]]), 5e6);
  assert.equal(lineSeen([[400, 500, 1e5], [100, 1100, 9e5]]), 1e6);
  assert.ok(lineSeen([[0, 0, 2e5]]) <= 1e7, 'all at once: quick, not endless');
  // A line of 100 Mbit/s that the browser takes for one of 1.4: the first files correct it before the first byte of the city.
  const model = createLoadProgress({ first: 8.7e6, late: 1.9e6 }, { cpu: 1.3, rate: 1.4 * 125e3, firstVisit: true });
  model.making([3, 3], 0);
  const guessed = model.eta(0);
  model.line(12e6);
  assert.ok(guessed > 60 && model.eta(0) < 11, `${guessed.toFixed(0)} s, then ${model.eta(0).toFixed(0)} s`);
  model.line(1e6);
  assert.equal(model.info(0).rate, 12e6, 'the most that it has shown');
});

test('the work on the map tells the speed of the device, whichever map it was and whenever it was made', () => {
  assert.equal(mapReference(), REFERENCE_MAP_S);
  assert.equal(mapReference({ near: true, done: 1 }), REFERENCE_NEAR_MAP_S);
  assert.ok(mapReference({ done: 0 }) > 1.4 * REFERENCE_MAP_S, 'beside the game\'s code the same work takes longer');
  assert.ok(mapReference({ done: .5 }) > REFERENCE_MAP_S && mapReference({ done: .5 }) < mapReference({ done: 0 }));
});

test('the picture stays for the way ahead as long as the model takes it', () => assert.equal(LISTED.by, MADE_BY_MS / 1000));

test('the picture stays for all of the list until its limit, for what the drive shows first in any case', () => {
  const at = (t, making, whole = true) => {
    const model = createLoadProgress({ first: 1.5e6, late: 1.9e6 }, { cpu: 1.3, firstVisit: true, mapDone: 1 }), files = { files: 0, done: { files: 560, programs: 300 }, programs: 2, whole };
    for (const [name, when] of Object.entries({ world: -1.6, streets: -.3, city: .4, built: .9, playable: 1.2 })) model.mark(name, when);
    model.left(files, 1.3); model.left(files, t - 1.5); model.left(files, t); model.making(making, t);
    return model.eta(t);
  };
  // (by the Ferry Building, pressed at once: 1.9 s of programs are left after 5.1 s, and the picture goes 2.2 s later: the page asks for them beside its own work)
  assert.ok(Math.abs(at(5.1, [.33, 1.88]) - 2.2) < .5, `${at(5.1, [.33, 1.88]).toFixed(1)} s for all of the list`);
  assert.ok(Math.abs(at(4.6, [.2, 9]) - 4.5) < .3, `${at(4.6, [.2, 9]).toFixed(1)} s: not after its limit`);
  assert.ok(Math.abs(at(8.8, [2, 5]) - (2 * LISTED.found + LISTED.after)) < .1, `${at(8.8, [2, 5]).toFixed(1)} s: for those of the drive it stays`);
  // (while the page still finds more for the picture, its programs take longer than the list says; once it has them all, shorter)
  assert.ok(LISTED.found < LISTED.slower && at(3, [4, 4], false) > 4 * LISTED.slower, `${at(3, [4, 4], false).toFixed(1)} s while more is found`);
  assert.ok(Math.abs(at(3, [4, 4]) - (4 * LISTED.found + LISTED.after)) < .1, `${at(3, [4, 4]).toFixed(1)} s with everything found`);
  assert.ok(at(8.8, [0, 0]) < .8, 'all are made');
});

test('a new release is a first visit for the graphics programs, whatever the device showed before', () => {
  const text = JSON.stringify({ v: 1, first: 2, shown: 3, release: 'a-1.js a-2.css' });
  assert.equal(sameRelease(text, 'a-1.js a-2.css'), true);
  assert.equal(sameRelease(text, 'a-3.js a-2.css'), false);
  assert.equal(sameRelease('{"v":1,"first":2}', 'a-1.js'), false, 'what an older version kept');
  for (const nothing of [null, undefined, '', 'no text of ours']) assert.equal(sameRelease(nothing, 'a-1.js'), false);
  assert.deepEqual(recall(text), { first: 2, shown: 3 });
  assert.equal(remember({ first: 2, shown: 17, own: ['shown'] }, { first: 2 }, true).shown, undefined, 'the end of its first visit is no measure for the next');
  // (the city that loads behind the start menu shows with its first picture: a bar that learned that would stand full in front of the next race)
  assert.deepEqual([endCounts({ firstVisit: true, photo: true }), endCounts({ firstVisit: false, photo: true }), endCounts({ firstVisit: false, photo: false })], [false, true, false]);
});

test('the next visit does not take the end of the first one as its measure', () => {
  const first = { first: 9, streets: 1.2, city: 1.3, built: .7, playable: 3.5, shown: 17, own: ['built', 'playable', 'shown'] };
  const kept = remember(first, null);
  assert.equal(kept.shown, undefined);
  assert.equal(remember({ ...first, shown: 4 }, kept).shown, 4);
});

test('a map that was ready before the press says how quick the device is, and its first part is no measure for the next visit', () => {
  const model = createLoadProgress({ first: 3.4e6, late: 1.9e6 }, { cpu: 2.5, firstVisit: true, mapDone: 1 }), before = model.eta(0);
  model.prepared(1.04); // (1.3 times the reference Mac's)
  assert.ok(before - model.eta(0) > 4, 'the seconds of its work count for all that follows');
  for (const [name, at] of Object.entries({ world: .3, streets: 1.7, city: 3, built: 3.7, playable: 4.2 })) model.mark(name, at);
  model.finish(8);
  assert.ok(!model.result().own.includes('first'), 'the time to the world mark is not what a visit takes that presses at once');
  const [usual, ready] = [0, 1].map((mapDone) => createLoadProgress({ first: 1e6, late: 1e6 }, { cpu: 1.3, learned: { first: 2 }, mapDone }));
  assert.ok(usual.eta(0) - ready.eta(0) > 1.4, 'and what an earlier visit took is shorter by the map');
});

test('the first page has begun to build the game: a part that it began counts from its beginning, and what it built is no measure', () => {
  const at = (marks) => { const model = createLoadProgress({ first: 1.5e6, late: 1.9e6 }, { cpu: 1, firstVisit: true, mapDone: 1 }); for (const [name, t] of Object.entries(marks)) model.mark(name, t); return model; };
  const [begun, justNow] = [at({ world: -1.6, streets: -.6 }), at({ world: -1.1, streets: 0 })];
  assert.ok(justNow.eta(0) - begun.eta(0) > .4, `${begun.eta(0).toFixed(2)} s left where the city was begun 0.6 s before the press, ${justNow.eta(0).toFixed(2)} s where it begins with the press`);
  assert.equal(begun.shown(0), 0, 'the bar itself begins with the press');
  for (const model of [begun, justNow]) {
    model.prepared(REFERENCE_MAP_S, REFERENCE_MAP_S);
    for (const [name, t] of Object.entries({ city: .5, built: 1, playable: 1.2 })) model.mark(name, t);
    let before = 0;
    for (let t = 0; t <= 4.8; t += .2) { model.aim(t); const now = model.shown(t); assert.ok(now >= before); before = now; }
    model.finish(4.8);
  }
  assert.deepEqual(begun.result().own, ['built', 'playable', 'shown'], 'the city was begun with pauses');
  assert.deepEqual(at({}).result(), null);
  const long = at({ world: -6, streets: -4.6, city: -3.2, built: -2 });
  long.mark('playable', .4); long.finish(3);
  assert.deepEqual(long.result().own, ['shown'], 'only what began after the press');
  assert.deepEqual(remember(long.result(), { built: .7 }, false), { v: 1, built: .7, shown: 2.6 });
});
