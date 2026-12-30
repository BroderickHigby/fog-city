// The numbers and the verdict of a pair of rides (frame-pair.mjs). The rides themselves need a real computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RIDES, rideNumbers, order, compare, again, table, exitCode, errorLines, drawn } from './frame-pair.mjs';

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
const at = (x, t, ms = 160, why = []) => ({ t, ms, x, z: -1200, why });

test('the numbers of a ride: frames a second, the longest frame, and the time lost in jerks', () => {
  const even = rideNumbers(steady(20));
  assert.deepEqual([even.frames, even.seconds, even.fps, even.median, even.worst, even.over50, even.over100, even.lost], [3000, 60, 50, 20, 20, 0, 0, 0]);
  const one = rideNumbers([...steady(10, 10), 250]);
  assert.equal(one.worst, 250);
  assert.deepEqual([one.over50, one.over100], [1, 1]);
  assert.ok(one.fps < 100 && one.fps > 97, 'a stop takes its time out of the count: ' + one.fps);
  // (250 ms in place of the 16.7 of a normal frame, once in 10.25 s)
  assert.ok(Math.abs(one.lost - (.25 - 1 / 60) * 60 / 10.25) < 1e-9, 'seconds a minute: ' + one.lost);
  assert.equal(rideNumbers([]), null, 'no frames: not measured');
});

test('the plays: each build as often at the start as at the end, so that a computer that gets warm favors none', () => {
  assert.deepEqual(order(2).map((p) => p.side + p.round), ['main1', 'change1', 'change2', 'main2']);
  assert.deepEqual(order(4).map((p) => p.side + p.round), ['main1', 'change1', 'change2', 'main2', 'main3', 'change3', 'change4', 'main4']);
});

test('slower in every round: after two rounds it rides again, after three it is a loss', () => {
  const two = first([60, 61], [55, 56]);
  assert.deepEqual([two.loss, two.unsure], [false, true], 'a part of the game goes out after a loss: two rounds are too few');
  assert.deepEqual(again([two]), ['marina']);
  const three = first([60, 61, 60.5], [55, 56, 55.2]);
  assert.equal(three.loss, true);
  assert.match(three.why, /^loss: 5\.1 frames a second slower/);
  assert.equal(exitCode([three]), 1);
  assert.deepEqual(again([three]), [], 'certain');
});

test('a loss stays a loss while the computer gets warm: each round is compared for itself', () => {
  assert.equal(first([60, 58.2, 57, 56], [57, 55, 54, 53.1]).loss, true);
});

test('no loss: slower by less than a frame a second in each round, or faster; it says how much it can be at most', () => {
  for (const [main, change] of [[[60, 60.1], [59.6, 59.7]], [[60, 60], [66, 66.3]], [[60, 60], [60, 60]]]) {
    const r = first(main, change);
    assert.deepEqual([r.loss, r.unsure, r.missing], [false, false, false], r.why);
    assert.match(r.why, /^no loss/);
    assert.equal(exitCode([r]), 0);
  }
  assert.match(first([60, 60.1], [59.6, 59.7]).why, /0\.4 frames a second slower, at most/);
  assert.match(first([60, 60], [66, 66.3]).why, /faster/);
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

test('jerks count for themselves: the mean hides them', () => {
  // (95 ms every five seconds: 60 frames a second become 59.1)
  const jerky = { long: Array(12).fill(95) }, none = {};
  const r = first([60, 60, 60], [60, 60, 60], { change: [jerky, jerky, jerky] });
  assert.equal(r.loss, true, r.why);
  assert.match(r.why, /jerks/);
  assert.equal(first([60, 60, 60], [60, 60, 60], { main: [jerky, jerky, jerky], change: [none, none, none] }).loss, false, 'fewer than main');
  // Three stops in each ride, each time at other places.
  const spread = (...x) => ({ stops: x.map((x, k) => at(x, 5 + 17 * k + x / -1000, 300)) });
  const wild = first([60, 60, 60], [60, 60, 60], { change: [spread(-3800, -4200, -4700), spread(-4000, -4450, -4950), spread(-3900, -4330, -4840)] });
  assert.equal(wild.loss, true, wild.why);
});

test('a stop that is new: at the same place in every ride of the change and in none of main', () => {
  const one = (...a) => ({ stops: [at(...a)] }), change = [one(-4000, 12), one(-4030, 14), one(-4010, 13)];
  const fresh = first([60, 60, 60], [60, 60, 60], { change });
  assert.equal(fresh.loss, true);
  assert.match(fresh.why, /new stop of 160 ms, 12 s into the ride/);
  assert.equal(first([60, 60], [60, 60], { change: change.slice(0, 2) }).unsure, true, 'two rounds: it rides again');
  assert.equal(first([60, 60, 60], [60, 60, 60], { main: [one(-4010, 12.5)], change }).loss, false, 'main has it too');
  assert.equal(first([60, 60, 60], [60, 60, 60], { change: change.slice(0, 1) }).loss, false, 'a stop of one ride: the browser cleans its memory at another moment each time');
  const apart = first([60, 60], [60, 60], { change: [one(-4000, 12), one(-4900, 55)] });
  assert.equal(exitCode([apart]), 0, 'two stops at two places are not one stop: ' + apart.why);
});

test('a short stop of main does not hide a long one of the change at the same place', () => {
  const r = first([60, 60, 60], [60, 60, 60], { main: [{ stops: [at(-4010, 12.5, 110)] }], change: [900, 880, 910].map((ms) => ({ stops: [at(-4000, 12, ms)] })) });
  assert.equal(r.loss, true, r.why);
});

test('the browser names what ran in a stop: another cause is another stop, and a cause that main has too is not new', () => {
  const by = (name, x = -4000) => ({ stops: [at(x, 12, 160, [`${name} assets/index-Ab12.js:10 140 ms`])] });
  assert.equal(first([60, 60, 60], [60, 60, 60], { change: [by('buildPier'), by('gc'), by('buildPier')] }).loss, false, 'two causes near each other by chance');
  assert.equal(first([60, 60, 60], [60, 60, 60], { change: [by('buildPier'), by('buildPier'), by('buildPier')] }).loss, true);
  assert.equal(first([60, 60, 60], [60, 60, 60], { main: [by('buildPier', -3000)], change: [by('buildPier'), by('buildPier'), by('buildPier')] }).loss, false, 'the same work, elsewhere on the way');
});

test('a page error that only the change has: a loss when every play has it, not certain when one has it', () => {
  const e = ['page-error x is not a function'], of = (main, change) => compare(plays([60, 60], [60, 60], { main: main.map((errors) => ({ errors })), change: change.map((errors) => ({ errors })) }), ['marina']);
  assert.equal(exitCode(of([[], []], [e, e])), 1);
  assert.match(of([[], []], [e, e]).at(-1).why, /x is not a function/);
  assert.equal(exitCode(of([[], []], [[], e])), 2);
  assert.equal(exitCode(of([e, []], [[], e])), 0, 'main has it too');
});

test("the errors of a play become lines that two plays share: without the port and the letters in a file's name, and without failed pictures", () => {
  const lines = errorLines([{ kind: 'http-404', text: '/assets/pier-C3dF_9aZ.glb', at: 4 }, { kind: 'console-error', text: 'GET http://127.0.0.1:41233/assets/a-Zz91kQ2b.js failed', at: null }, { kind: 'picture', text: 'too slow' }, { kind: 'page-error', text: 'x is not a function' }]);
  assert.deepEqual(lines, ['http-404 /assets/pier.glb', 'console-error GET http://127.0.0.1/assets/a.js failed', 'page-error x is not a function']);
});

test('a ride that nobody measured keeps its line, and is never "no loss"', () => {
  const rows = compare(plays([60, 60], [60, 60]), ['marina', 'race']);
  assert.deepEqual(rows.map((r) => [r.id, r.missing]).slice(0, 2), [['marina', false], ['race', true]]);
  assert.equal(exitCode(rows), 2);
  const once = first([60, 60, 60], [60, null, 60]);
  assert.equal(once.missing, true);
  assert.match(once.why, /round 2, the change/);
  assert.equal(exitCode([]), 2, 'nothing measured');
});

test('a play whose step failed says so', () => {
  const rows = compare(plays([60, 60], [60, null], { change: [{}, { failed: ['The rest of the city'] }] }), ['marina']);
  assert.match(rows[0].why, /The rest of the city/);
});

test('a ride that stood still, or that went half the way of the others, does not count', () => {
  const stood = first([60, 60], [60, 60], { change: [{ way: 12 }, {}] });
  assert.equal(stood.missing, true);
  assert.match(stood.why, /stood still/);
  const half = first([60, 60], [60, 60], { main: [{ way: 900 }, { way: 880 }], change: [{ way: 900 }, { way: 300 }] });
  assert.equal(half.missing, true);
  assert.match(half.why, /300/);
});

test('all rides together: a little slower on every street is a loss that no single ride shows', () => {
  const ids = ['first', 'bay', 'marina', 'sunset', 'wharf', 'race'], wobble = [.2, -.3, .1, -.1, .3, -.2];
  const all = (rounds, less) => Array.from({ length: rounds }, (_, k) => ['main', 'change'].map((side) => ({ side, round: k + 1, errors: [], failed: [], rides: ids.map((id, i) => ride(id, 50 + i + (side === 'main' ? wobble[(i + k) % 6] : wobble[(i + k + 3) % 6] - less))) }))).flat();
  const rows = compare(all(3, .75), ids), total = rows.find((r) => r.id === 'all');
  assert.equal(total.loss, true, total.why);
  assert.ok(rows.filter((r) => r.id !== 'all').every((r) => !r.loss));
  assert.equal(exitCode(compare(all(3, 0), ids)), 0);
  assert.deepEqual(again(compare(all(2, .75), ids)), ids, 'after two rounds: all of them again');
});

test('many pairs by chance: equal builds are rarely a loss, and a real loss is hardly ever "no loss"', () => {
  let seed = 7;
  const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const wobble = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const ids = RIDES.map(([id]) => id);
  /** One run of the tool: up to four rounds, `less` frames a second lost in the race, two rides of one build differ by `noise` (standard deviation). */
  const run = (noise, less) => {
    const done = []; let todo = ids, rows;
    for (let round = 1; round <= 4 && todo.length; round++) {
      for (const side of ['main', 'change']) done.push({ side, round, asked: todo, errors: [], failed: [], rides: todo.map((id) => ({ id, name: id, stops: [], way: 800, numbers: { ...rideNumbers([20]), fps: 50 + noise * wobble() - (side === 'change' && id === 'race' ? less : 0), lost: 2 + .3 * wobble(), worst: 100 } })) });
      rows = compare(done, ids);
      if (round > 1) todo = again(rows);
    }
    return exitCode(rows);
  };
  const share = (code, noise, less, n = 300) => Array.from({ length: n }, () => run(noise, less)).filter((c) => c === code).length / n;
  assert.ok(share(1, .5, 0) < .06, 'equal builds, called a loss');
  assert.ok(share(0, .5, 0) > .85, 'equal builds, called "no loss"');
  assert.ok(share(1, .5, 3) > .95, 'a loss of 3 frames a second, found');
  for (const noise of [.5, 1, 2]) assert.ok(share(0, noise, 3) < .06, 'a loss of 3 frames a second, called "no loss" with noise ' + noise);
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

test('the head of the table says how many pixels both games drew, and says so when they did not draw the same', () => {
  const play = (side, size) => ({ side, drawn: size });
  assert.equal(drawn([play('main', '2160 x 1350'), play('change', '2160 x 1350'), play('change', null)]), '2160 x 1350 pixels drawn');
  assert.equal(drawn([play('main', '2160 x 1350'), play('change', '1440 x 900')]), 'NOT THE SAME NUMBER OF PIXELS (main 2160 x 1350, change 1440 x 900): no fair pair');
  assert.equal(drawn([play('main', null)]), 'pixels drawn: not known');
});
