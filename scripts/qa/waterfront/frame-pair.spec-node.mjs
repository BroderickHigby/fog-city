// The numbers and the verdict of a pair of rides (frame-pair.mjs). The rides themselves need a real computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RIDES, rideNumbers, order, compare, again, table, exitCode, errorLines, drawn, tail } from './frame-pair.mjs';

const steady = (ms, seconds = 60) => Array(Math.round(seconds * 1000 / ms)).fill(ms);
/** Sixty seconds at `fps` with these single long frames in them, ms. */
const frames = (fps, long = []) => [...steady(1000 / fps, 60 - long.reduce((a, b) => a + b, 0) / 1000), ...long];
const ride = (id, fps, { stops = [], way = 800, long = stops.map((s) => s.ms) } = {}) => ({ id, name: id, numbers: rideNumbers(frames(fps, long)), stops, way });
/** The plays of one ride: main's and the change's frames a second, round by round. `more`: { main: [options, ...], change: [...] } for each round. */
const plays = (main, change, more = {}) => main.flatMap((fps, k) => [['main', fps], ['change', change[k]]].map(([side, n]) => {
  const { errors = [], failed = [], ...o } = more[side]?.[k] ?? {};
  return { side, round: k + 1, errors, failed, rides: n === null ? [] : [ride('marina', n, o)] };
}));
const first = (...all) => compare(plays(...all), ['marina'])[0];
const at = (x, t, ms = 160) => ({ t, ms, x, z: -1200, why: ['FrameRequestCallback :-1 90 ms'] });
/** The same options for `n` rounds; `sixty`: as many rides at 60 frames a second. */
const same = (n, stops) => Array.from({ length: n }, () => ({ stops })), sixty = (n) => Array(n).fill(60);
const words = (r) => [r.loss, r.unsure, r.missing];

test('the numbers of a ride: frames a second, the longest frame, and the time lost in jerks', () => {
  const even = rideNumbers(steady(20));
  assert.deepEqual([even.frames, even.seconds, even.fps, even.median, even.worst, even.jerks, even.stops, even.lost], [3000, 60, 50, 20, 20, 0, 0, 0]);
  const one = rideNumbers([...steady(10, 10), 250]);
  assert.equal(one.worst, 250);
  assert.deepEqual([one.jerks, one.stops], [1, 1]);
  assert.ok(one.fps < 100 && one.fps > 97, 'a stop takes its time out of the count: ' + one.fps);
  // (250 ms in place of the 16.7 of a normal frame, once in 10.25 s)
  assert.ok(Math.abs(one.lost - (.25 - 1 / 60) * 60 / 10.25) < 1e-9, 'seconds a minute: ' + one.lost);
  assert.equal(rideNumbers([]), null, 'no frames: not measured');
});

test('a frame that waited for two or five more pictures of the screen counts the same each time, a little early or a little late', () => {
  for (const hz of [60, 120]) for (const off of [-.4, 0, .4]) {
    const n = rideNumbers([...steady(1000 / hz, 10), ...[50, 50, 50, 100, 100].map((ms) => ms + off)]);
    assert.deepEqual([n.jerks, n.stops], [5, 2], `${hz} Hz, ${off} ms`);
  }
});

test('the plays: each build as often at the start as at the end, after a round of both that nobody counts', () => {
  assert.deepEqual(order(2).map((p) => p.side + p.round), ['main1', 'change1', 'change2', 'main2']);
  assert.deepEqual(order(4).map((p) => p.side + p.round), ['main1', 'change1', 'change2', 'main2', 'main3', 'change3', 'change4', 'main4']);
  assert.deepEqual(order(1, true).map((p) => p.side + p.round), ['main0', 'change0', 'main1', 'change1'], 'the first one pays for programs that the computer then keeps');
});

test('the chance: Student\'s t to one side, as in the tables', () => {
  for (const [t, df, p] of [[6.314, 1, .05], [2.92, 2, .05], [22.327, 2, .001], [10.215, 3, .001], [4.604, 4, .005], [2.764, 10, .01], [3.93, 12, .001], [2.845, 20, .005], [0, 5, .5]]) assert.ok(Math.abs(tail(t, df) - p) < p * .002, `${t}, ${df}: ${tail(t, df)}`);
});

test('slower in every round: after two rounds it rides again, after three it is a loss', () => {
  const two = first([60, 61], [55, 56]);
  assert.deepEqual(words(two), [false, true, false], 'a part of the game goes out after a loss: two rounds are too few');
  assert.deepEqual(again([two]), ['marina']);
  const three = first([60, 61, 60.5], [55, 56, 55.2]);
  assert.equal(three.loss, true);
  assert.match(three.why, /^loss: 8 percent fewer frames/);
  assert.equal(exitCode([three]), 1);
  assert.deepEqual(again([three]), [], 'certain');
});

test('a loss stays a loss while the computer gets warm: each round is compared for itself', () => {
  assert.equal(first([60, 58.2, 57, 56], [57, 55, 54, 53.1]).loss, true);
});

test('no loss: less than 2 percent slower in each round, or faster; it says how much it can be at most', () => {
  for (const [main, change] of [[[60, 60.1], [59.6, 59.7]], [[60, 60], [66, 66.3]], [[60, 60], [60, 60]]]) {
    const r = first(main, change);
    assert.deepEqual(words(r), [false, false, false], r.why);
    assert.match(r.why, /^no loss/);
    assert.equal(exitCode([r]), 0);
  }
  assert.match(first([60, 60.1], [59.6, 59.7]).why, /0\.7 percent fewer frames, at most/);
  assert.match(first([60, 60], [66, 66.3]).why, /more frames/);
});

test('a share of the frames counts, not their number: one frame less is a lot at 25 and nothing at 120', () => {
  assert.equal(first([120, 119.8, 120], [118.4, 118.3, 118.5]).loss, false);
  assert.equal(first([25, 25.1, 25], [24, 24.1, 24]).loss, true);
});

test('rides of one build that differ as much as the two builds: not certain, and never "no loss"', () => {
  for (const [main, change] of [[[60, 50], [55, 55]], [[70, 60], [57, 53]], [[60, 60], [55, 61]], [[60, 50], [60.5, 47]]]) {
    const r = first(main, change);
    assert.deepEqual([r.loss, r.unsure], [false, true], main + ' / ' + change + ': ' + r.why);
    assert.match(r.why, /^not certain/);
    assert.equal(exitCode([r]), 2);
  }
});

test('one round is never "no loss"', () => {
  for (const change of [[60], [66], [40]]) assert.equal(exitCode([first([60], change)]), 2);
});

test('both at the limit of the screen: the row says that a smaller cost does not show there', () => {
  assert.match(first([60, 60], [60, 60]).why, /limit of the screen/);
  const free = { long: Array(600).fill(22) };
  assert.doesNotMatch(first([60, 60], [60, 60], { main: [free, free], change: [free, free] }).why, /limit of the screen/);
});

test('jerks count for themselves: the mean hides them', () => {
  // (95 ms every five seconds: 60 frames a second become 59.1)
  const jerky = { long: Array(12).fill(95) }, none = {};
  const r = first(sixty(3), sixty(3), { change: [jerky, jerky, jerky] });
  assert.equal(r.loss, true, r.why);
  assert.match(r.why, /jerks/);
  assert.equal(first(sixty(3), sixty(3), { main: [jerky, jerky, jerky], change: [none, none, none] }).loss, false, 'fewer than main');
  // Three stops in each ride, each time at other places.
  const spread = (...x) => ({ stops: x.map((x, k) => at(x, 5 + 17 * k + x / -1000, 300)) });
  const wild = first(sixty(3), sixty(3), { change: [spread(-3800, -4200, -4700), spread(-4000, -4450, -4950), spread(-3900, -4330, -4840)] });
  assert.equal(wild.loss, true, wild.why);
});

test('a new stop is never a loss by itself and never hidden: the ride is not certain, and the row says where to look', () => {
  const change = [[at(-4000, 12)], [at(-4030, 14)], [at(-4010, 13)], [at(-4020, 12)]].map((stops) => ({ stops }));
  for (const n of [2, 3, 4]) {
    const r = first(sixty(n), sixty(n), { change: change.slice(0, n) });
    assert.deepEqual(words(r), [false, true, false], `${n} rounds: ${r.why}`);
    assert.match(r.why, /160 ms.*12 s into the ride/);
    assert.deepEqual(again([r]), ['marina']);
  }
  assert.equal(exitCode([first(sixty(4), sixty(4), { main: change, change })]), 0, 'main has it too');
  assert.equal(exitCode([first(sixty(3), sixty(3), { change: change.slice(0, 1) })]), 0, 'a stop of one ride: the browser cleans its memory at another moment each time');
  assert.equal(exitCode([first(sixty(4), sixty(4), { main: [{ stops: [at(-9000, 40)] }], change: change.slice(1, 4) })]), 2, 'one stop of main somewhere else does not hide it');
});

test('new stops that one ride of the change leaves out, or that lie at other places each time, are not hidden', () => {
  const place = { stops: [at(-2000, 12, 450)] }, none = {};
  for (const change of [[place, place, none], [none, place, place], [place, none, place]]) assert.equal(exitCode([first(sixty(3), sixty(3), { change })]), 2);
  assert.equal(exitCode([first(sixty(4), sixty(4), { change: [place, place, none, place] })]), 2);
  const elsewhere = [-1500, -2600, -3300, -2000].map((x, k) => ({ stops: [at(x, 10 + 11 * k, 400)] }));
  for (const n of [2, 3, 4]) {
    const r = first(sixty(n), sixty(n), { change: elsewhere.slice(0, n) });
    assert.equal(r.unsure, true, `${n}: ${r.why}`);
    assert.match(r.why, /in stops/);
  }
});

test('a stop that grew: 400 ms at the place where main stops for 210 or 110', () => {
  for (const ms of [210, 110]) assert.equal(exitCode([first(sixty(4), sixty(4), { main: same(4, [at(-2000, 12, ms)]), change: same(4, [at(-2000, 12, 400)]) })]), 2, String(ms));
  assert.equal(exitCode([first(sixty(4), sixty(4), { main: same(4, [at(-2000, 12, 210)]), change: same(4, [at(-2000, 12, 240)]) })]), 0);
});

test('a page error that only the change has: a loss from two plays on, whatever is ridden after it; not certain in one', () => {
  const e = ['page-error x is not a function'], of = (main, change) => compare(plays(main.map(() => 60), main.map(() => 60), { main: main.map((errors) => ({ errors })), change: change.map((errors) => ({ errors })) }), ['marina']);
  assert.equal(exitCode(of([[], []], [e, e])), 1);
  assert.match(of([[], []], [e, e]).at(-1).why, /x is not a function/);
  assert.equal(exitCode(of([[], [], [], []], [e, e, [], []])), 1, 'two later rounds without it take nothing back');
  const once = of([[], []], [[], e]);
  assert.equal(exitCode(once), 2);
  assert.deepEqual(again(once), ['marina'], 'it rides again: does it come again?');
  assert.equal(exitCode(of([e, []], [[], e])), 0, 'main has it too');
});

test("the errors of a play become lines that two plays share: without the port and the letters in a file's name, and without failed pictures", () => {
  const lines = errorLines([{ kind: 'http-404', text: '/assets/pier-C3dF_9aZ.glb', at: 4 }, { kind: 'console-error', text: 'GET http://127.0.0.1:41233/assets/a-Zz91kQ2b.js failed', at: null }, { kind: 'picture', text: 'too slow' }, { kind: 'page-error', text: 'x is not a function' },
    { kind: 'http-404', text: '/assets/ferry-building.glb' }, { kind: 'http-404', text: '/assets/ferry-carriage.glb' }]);
  assert.deepEqual(lines, ['http-404 /assets/pier.glb', 'console-error GET http://127.0.0.1/assets/a.js failed', 'page-error x is not a function', 'http-404 /assets/ferry-building.glb', 'http-404 /assets/ferry-carriage.glb']);
});

test('a ride that nobody measured keeps its line, is never "no loss", and rides again', () => {
  const rows = compare(plays([60, 60], [60, 60]), ['marina', 'race']);
  assert.deepEqual(rows.map((r) => [r.id, r.missing]).slice(0, 2), [['marina', false], ['race', true]]);
  assert.equal(exitCode(rows), 2);
  assert.deepEqual(again(rows), ['race']);
  const once = first([60, 60], [60, null]);
  assert.equal(once.missing, true, 'one round is left');
  assert.match(once.why, /round 2, the change/);
  assert.equal(exitCode([]), 2, 'nothing measured');
});

test('a play that failed: the rounds that both rode count, main may ride again, and a failure of the change is never "no loss"', () => {
  const failed = ['The rest of the city'], main = first([60, null, 60, 60], [60, 60, 60, 60], { main: [{}, { failed }] });
  assert.deepEqual(words(main), [false, false, false], main.why);
  assert.match(main.why, /round 2, main.*The rest of the city/);
  const change = first(sixty(4), [60, null, 60, 60], { change: [{}, { failed }] });
  assert.deepEqual(words(change), [false, true, false]);
  assert.match(change.why, /round 2, the change.*The rest of the city/);
  assert.equal(first([60, 60, 60, 61], [55, null, 55, 56], { change: [{}, { failed }] }).loss, true, 'three rounds are left, and slower in each');
});

test('a ride that stood still, or that went half the way of the others, does not count', () => {
  const stood = first(sixty(2), sixty(2), { change: [{ way: 12 }, {}] });
  assert.equal(stood.missing, true);
  assert.match(stood.why, /stood still/);
  const half = first(sixty(2), sixty(2), { main: [{ way: 900 }, { way: 880 }], change: [{ way: 900 }, { way: 300 }] });
  assert.equal(half.missing, true);
  assert.match(half.why, /300 m/);
});

test('all rides together: a little slower on every street is a loss that no single ride shows', () => {
  const ids = ['first', 'bay', 'marina', 'sunset', 'wharf', 'race'], wobble = [.2, -.3, .1, -.1, .3, -.2];
  const all = (rounds, less) => Array.from({ length: rounds }, (_, k) => ['main', 'change'].map((side) => ({ side, round: k + 1, errors: [], failed: [], rides: ids.map((id, i) => ride(id, 50 + i + (side === 'main' ? wobble[(i + k) % 6] : wobble[(i + k + 3) % 6] - less))) }))).flat();
  const rows = compare(all(3, .9), ids), total = rows.find((r) => r.id === 'all');
  assert.equal(total.loss, true, total.why);
  assert.ok(rows.filter((r) => r.id !== 'all').every((r) => !r.loss));
  assert.equal(exitCode(compare(all(3, 0), ids)), 0);
  assert.deepEqual(again(compare(all(2, .9), ids)), ids, 'after two rounds: all of them again');
});

/** Runs of the whole tool with equal or unequal builds, up to four rounds. noise(id): how much two rides of one build differ, frames a second; less: how many the
 *  change loses in the race; stops(random): the stops of one ride. Gives the share of each answer: { ok, loss, open }. */
function many({ noise = () => .5, less = 0, stops = () => () => [], runs = 400, seed = 7 }) {
  const random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const wobble = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random()), ids = RIDES.map(([id]) => id), n = [0, 0, 0];
  for (let k = 0; k < runs; k++) {
    const done = [], city = Object.fromEntries(ids.map((id) => [id, stops(random)])); let todo = ids, rows;
    for (let round = 1; round <= 4 && todo.length; round++) {
      for (const side of ['main', 'change']) done.push({ side, round, asked: todo, errors: [], failed: [], rides: todo.map((id) => {
        const s = city[id](random), long = s.reduce((a, q) => a + q.ms, 0) / 1000;
        return { id, name: id, stops: s, way: 800, numbers: { ...rideNumbers([20, 20, 30]), seconds: 60, fps: 50 + noise(id) * wobble() - (side === 'change' && id === 'race' ? less : 0), lost: 1 + .2 * wobble() + long, worst: Math.max(60, ...s.map((q) => q.ms)) } };
      }) });
      rows = compare(done, ids);
      if (round > 1) todo = again(rows);
    }
    n[exitCode(rows)]++;
  }
  return { ok: n[0] / runs, loss: n[1] / runs, open: n[2] / runs };
}
/** A ride with stops: about `anywhere` at random moments, and `places` where the game stops in most rides, each with its own chance. */
const busy = (anywhere, places) => (random) => {
  const often = Array.from({ length: places }, () => ({ t: random() * 60, p: 1 - random() ** 3, ms: 100 + 200 * random() }));
  const stop = (t, ms) => ({ t, ms, x: -1200 - 13 * t, z: -1200, why: ['FrameRequestCallback :-1 90 ms'] });
  return () => [...Array.from({ length: 10 * anywhere }).filter(() => random() < .1).map(() => stop(random() * 60, 100 + 200 * random() ** 2)), ...often.filter((q) => random() < q.p).map((q) => stop(q.t, q.ms * (.9 + .2 * random())))];
};

test('many pairs by chance, equal builds: hardly ever a loss, whatever the computer does', () => {
  const wild = (id) => id === 'race' ? 4 : id === 'wharf' ? 2 : .5;
  // (ok: the least share of "no loss"; a wild ride stays open more often than not, and that is right: it says nothing)
  for (const [name, how, ok] of [['calm', {}, .9], ['a wild race', { noise: wild }, 0], ['a few stops', { stops: busy(1, 1) }, .7], ['many stops', { stops: busy(3, 15) }, .5], ['wild, with many stops', { noise: wild, stops: busy(3, 15) }, 0]]) {
    const n = many(how);
    assert.ok(n.loss <= .05, `${name}: called a loss in ${n.loss}`);
    assert.ok(n.ok >= ok, `${name}: called "no loss" in ${n.ok}`);
  }
});

test('many pairs by chance, a real loss: found, and hardly ever called "no loss"', () => {
  assert.ok(many({ less: 4 }).loss > .9, '4 of 50 frames');
  for (const noise of [.5, 1, 2]) { const n = many({ less: 3.5, noise: () => noise }); assert.ok(n.ok < .06, `7 percent less, called "no loss" with noise ${noise}: ${n.ok}`); }
});

test('the table for the text of the pull request: a line for each ride with its numbers', () => {
  const text = table(compare(plays([60, 61, 60], [55, 56, 55]), ['marina']));
  const line = text.split('\n').find((l) => l.includes('Marina Boulevard'));
  assert.match(line, /60\.0, 61\.0, 60\.0/);
  assert.match(line, /55\.0, 56\.0, 55\.0/);
  assert.match(line, /loss/i);
});

test('the command: wrong words, a used folder and a folder that is no game stop it before a window opens', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'frame-pair-')), tool = fileURLToPath(new URL('./frame-pair.mjs', import.meta.url)), game = path.join(dir, 'game');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(game); writeFileSync(path.join(game, 'index.html'), '');
  mkdirSync(path.join(dir, 'used')); writeFileSync(path.join(dir, 'used/1-main.json'), '{"rides":[]}');
  symlinkSync(tool, path.join(dir, 'link.mjs'));
  const say = (file, ...words) => { const r = spawnSync(process.execPath, [file, '--main', game, '--change', game, ...words], { encoding: 'utf8' }); return [r.status, r.stderr]; };
  for (const [words, told] of [[['--rides', 'bay,rase'], /rase/], [['--seconds', '300'], /90/], [['--rounds', '4', '--most', '3'], /most/], [['--out', path.join(dir, 'used')], /new folder/], [['--change', dir], /index\.html/]]) {
    const [code, text] = say(tool, ...words);
    assert.equal(code, 2, words.join(' '));
    assert.match(text, told);
  }
  assert.match(say(path.join(dir, 'link.mjs'), '--seconds', '300')[1], /90/, 'called through a link');
});

test('the head of the table says how many pixels both games drew, and says so when they did not draw the same or nobody knows', () => {
  const play = (side, size) => ({ side, drawn: size });
  assert.equal(drawn([play('main', '2160 x 1350'), play('change', '2160 x 1350'), play('change', null)]), '2160 x 1350 pixels drawn');
  assert.equal(drawn([play('main', '2160 x 1350'), play('change', '1440 x 900')]), 'NOT THE SAME NUMBER OF PIXELS (main 2160 x 1350, change 1440 x 900): no fair pair');
  assert.equal(drawn([play('main', '2160 x 1350'), play('change', null)]), 'NOT KNOWN HOW MANY PIXELS BOTH DREW (main 2160 x 1350, change not known)');
  assert.equal(drawn([play('main', null)]), 'NOT KNOWN HOW MANY PIXELS BOTH DREW (main not known, change not known)');
});
