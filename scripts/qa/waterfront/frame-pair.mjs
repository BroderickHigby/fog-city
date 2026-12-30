// The frame rate of a change against main, on a real computer: the same robot plays six rides in both built games, main and change
// in turn, in the computer's own Chrome, and a table says whether a ride lost anything.
//
//   node scripts/qa/waterfront/frame-pair.mjs --main BUILT_MAIN --change BUILT_CHANGE [--out NEW_DIR] [--rounds 2] [--most 4] [--rides first,wharf,bay,marina,sunset,race]
//        [--seconds 60] [--quality high] [--window 1440x900] [--ratio 1.5] [--no-warm-up] [--software]
//
// The two folders come from `pnpm build:waterfront FOLDER`, one in a clone of main and one in a clone of the change. Then
// `node scripts/qa/waterfront/stamp-pages.mjs FOLDER COMMIT` writes the full commit into each, and the table names both. Start the tool from
// the change's clone: the same robot (playthrough/scenarios/frame-rate.mjs) then plays both. It opens Chrome windows: do not touch the
// computer while it runs, about 10 minutes a play. Nothing else may run beside it. (On a Mac it keeps the display awake: a dark one draws nothing.)
// Two rounds, main, change, change, main, so a computer that gets warm favors neither. The rides that are not certain then are ridden
// again by themselves, up to `--most` rounds.
// It writes DIR/frame-pair.md (the table for the text of the pull request) and DIR/frame-pair.json after every round, and ends with
// 0 = no loss, 1 = a loss, 2 = not measured or not certain (never read that as "no loss").
//
// How it judges. Each round gives one difference between main and the change, in percent of main's frames and in seconds a minute that jerks took.
// A player does not notice less than `same`. "Loss" needs three rounds, a mean over `same`, and a difference that comes by chance in less than one
// of 200 rides. "No loss" needs a mean under `same` and, in 19 of 20 cases, less than `limit`. All between is not certain. The chance comes from how
// much the rounds of that ride differ among themselves.
// A stop of the page proves nothing alone: the browser cleans its memory at another moment each time, and the names that it gives are nearly all the
// same. So new stops are "not certain, look at it", with their place. There again in `--rides THAT_ONE --rounds 4` means a loss.
// Tried with a thousand pairs of made-up rides (many() in the spec): two equal builds are called a loss in 0 to 4 of 100 pairs, the more the wilder the
// rides are. A loss of 7 percent in one ride is found in 97 of 100 when two rides of one build differ by 1 percent, and is "no loss" in fewer than 1 of 100.
// Before the first round both games play once, 10 s a ride, and nobody counts it: the computer keeps the graphics programs that the first one had to make.
// --ratio: a Mac's screen has two pixels for one of the page's, and the game draws 1.5 of them at High; the robot's page has one.
// --software: on a machine without a graphics chip, to try the tool itself. Nothing is drawn then, so those numbers say nothing about a player's computer.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The robot's rides (playthrough/scenarios/frame-rate.mjs). */
export const RIDES = Object.freeze([
  ['first', 'The Embarcadero, first drive after the start'], ['bay', 'Bay Street'], ['marina', 'Marina Boulevard'], ['sunset', 'Irving Street, far from the start'],
  ['wharf', 'Jefferson Street on foot'], ['race', 'Race from the Ferry Building, 24 cars'],
]);
/** A frame longer than JERK_MS is a jerk, and one longer than STOP_MS a stop that a player sees, ms: both lie between the steps of a screen with 60 or
 *  120 pictures a second (50 and 100 are such steps: a hair decided). FRAME_MS: a normal frame. */
const JERK_MS = 46, FRAME_MS = 1000 / 60;
export const STOP_MS = 96;
/** What is compared for a ride (`all`: for the mean of all rides): how much worse the change is, and what `same` and `limit` are (above). */
const MEASURES = Object.freeze([
  { key: 'fps', worse: (main, change) => 100 * (main - change) / main, same: 2, limit: 6, all: { same: 1.2, limit: 3 }, say: (n) => `${round(n)} percent ${n < 0 ? 'more' : 'fewer'} frames`, most: (n) => `${round(n)} percent fewer` },
  { key: 'lost', worse: (main, change) => change - main, same: .5, limit: 1.5, all: { same: .3, limit: .8 }, say: (n) => `${Math.abs(n).toFixed(2)} s a minute ${n < 0 ? 'less' : 'more'} in jerks`, most: (n) => `${n.toFixed(2)} s more` },
]);
const round = (n) => Math.abs(n) >= 3 ? Math.abs(n).toFixed(0) : Math.abs(n).toFixed(1);
/** How rare a loss must be by chance: against the ride's own noise (`ride`), and against that of all calm rides (`calm`). `most`: how rare it is worse than "at most". */
const CHANCE = Object.freeze({ ride: 1 / 200, calm: 1 / 1000, most: 1 / 20 });
/** Two stops are at one place when they are this near, meters. */
const NEAR_M = 60;
/** Rides of the change with more time in stops than any ride of main: from this much more on it is said, ms a minute. */
const STOPS_MS = 150;
/** From this many rounds on, new stops at one place are weighed against chance. Before that the ride goes again. */
const SURE_ROUNDS = 4;
/** A ride that covers less than this in a minute stood still, meters. */
const LEAST_M = 100;

/** How often Student's t with `df` (whole) degrees of freedom is over `t` by chance, to one side. */
export function tail(t, df) {
  const a = Math.atan(t / Math.sqrt(df)), c = Math.cos(a), odd = df % 2;
  let term = odd ? c : 1, sum = df === 1 ? 0 : term;
  for (let k = odd ? 2 : 1; k <= df - 3 + (odd ? 0 : 1) && df > 2; k += 2) { term *= c * c * k / (k + 1); sum += term; }
  const inside = odd ? 2 / Math.PI * (a + Math.sin(a) * sum) : Math.sin(a) * sum;
  return (1 - inside) / 2;
}
const known = new Map();
/** The t that comes by chance this often, or more seldom. */
function student(chance, df) {
  const key = chance + ' ' + df;
  if (!known.has(key)) { let lo = 0, hi = 1e4; for (let k = 0; k < 60; k++) { const t = (lo + hi) / 2; if (tail(t, df) > chance) lo = t; else hi = t; } known.set(key, hi); }
  return known.get(key);
}

/** The numbers of a ride from the milliseconds between its frames, or null without frames. lost: seconds a minute that jerks took. */
export function rideNumbers(times) {
  const n = times.length;
  if (!n) return null;
  const s = [...times].sort((a, b) => a - b), sum = s.reduce((a, b) => a + b, 0), at = (q) => s[Math.min(n - 1, Math.floor(n * q))];
  const slow = s.slice(Math.min(n - 1, Math.floor(n * .99))), jerks = s.filter((ms) => ms > JERK_MS);
  return { frames: n, seconds: sum / 1000, fps: 1000 * n / sum, median: at(.5), p95: at(.95), p99: at(.99), low: 1000 * slow.length / slow.reduce((a, b) => a + b, 0),
    lost: 60 * jerks.reduce((a, ms) => a + ms - FRAME_MS, 0) / sum, jerks: jerks.length, stops: s.filter((ms) => ms > STOP_MS).length, worst: s[n - 1] };
}

/** The errors of a play as lines that two plays share: each play has another port, and each build other letters in its files' names (they hold a digit or a capital: a word stays). */
export const errorLines = (errors) => errors.filter((e) => e.kind !== 'picture')
  .map((e) => `${e.kind} ${e.text}`.replace(/(127\.0\.0\.1|localhost):\d+/g, '$1').replace(/-(?=[\w-]*[A-Z\d])[\w-]{8}(?=\.\w+)/g, '').slice(0, 300));

const sides = (round) => round % 2 ? ['main', 'change'] : ['change', 'main'];
/** The plays of `rounds` rounds: each build as often first as last. `warm`: a round 0 of both before them, which nobody counts. */
export const order = (rounds, warm = false) => [...(warm ? ['main', 'change'].map((side) => ({ side, round: 0 })) : []), ...Array.from({ length: rounds }, (_, k) => sides(k + 1).map((side) => ({ side, round: k + 1 }))).flat()];

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
/** What the rounds say about one measure: { rides: [{ mean, most, state }], all }. worse: for each ride, by how much the change was worse in each round. */
function judge(worse, { same, limit, all }) {
  const rides = worse.map((a) => ({ n: a.length, mean: mean(a), df: a.length - 1, off: a.reduce((sum, x) => sum + (x - mean(a)) ** 2, 0) }));
  const df = (list) => list.reduce((sum, r) => sum + r.df, 0), noise = (list) => Math.sqrt(list.reduce((sum, r) => sum + r.off, 0) / df(list));
  /** noises: [[standard error, degrees of freedom, how rare a loss must be by chance], ...]: the difference must stand against each of them. */
  const say = ({ mean, n }, noises, rule) => {
    if (noises.some(([, free]) => !free)) return { mean, most: Infinity, state: 'unsure' };
    const over = (chance) => Math.max(...noises.map(([error, free, rare]) => student(chance ?? rare, free) * error)), most = mean + over(CHANCE.most);
    return { mean, most, state: n > 2 && mean > rule.same && mean > over() ? 'loss' : mean <= rule.same && most < rule.limit ? 'ok' : 'unsure' };
  };
  // (a ride counts with its own noise: a race differs more from round to round than a street. Two or three rounds can agree by chance, so it
  // is never less than what the calm rides show together: all but those that are more than twice as wild as the rest)
  let calm = rides.filter((r) => r.df);
  for (;;) {
    const worst = calm.toSorted((a, b) => b.off / b.df - a.off / a.df)[0], rest = calm.filter((r) => r !== worst);
    if (!rest.length || noise([worst]) <= 2 * noise(rest)) break;
    calm = rest;
  }
  // (all rides together: the mean of their means, each with its own noise, by Welch and Satterthwaite)
  const parts = rides.map((r) => r.df ? r.off / r.df / r.n : 0), sum = parts.reduce((a, b) => a + b, 0), free = rides.every((r) => r.df) && (sum ? Math.max(1, Math.floor(sum ** 2 / parts.reduce((a, v, k) => a + v * v / rides[k].df, 0))) : df(rides));
  return {
    rides: rides.map((r) => say(r, [[noise([r]) / Math.sqrt(r.n), r.df, CHANCE.ride], [noise(calm) / Math.sqrt(r.n), df(calm), CHANCE.calm]], { same, limit })),
    all: say({ mean: mean(rides.map((r) => r.mean)), n: Math.min(...rides.map((r) => r.n)) }, [[Math.sqrt(sum) / rides.length, free, CHANCE.ride]], all),
  };
}

const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) < NEAR_M;
/** n over k. */
const choose = (n, k) => { let c = 1; for (let i = 0; i < k; i++) c = c * (n - i) / (i + 1); return c; };
/** The time in stops of each ride, ms a minute. */
const inStops = (rides) => rides.map((r) => r.stops.reduce((sum, s) => sum + s.ms, 0) * 60 / r.numbers.seconds);
/**
 * The places where the change stops and main does not: { fresh: [{ t, ms, of }], byLot }. A stop counts when a player would notice it among main's: at least half as long as
 * main's longest usually is. main has it too when it stops there at least half as long. of: in how many rides of the change; one may leave it out.
 * byLot: how many such places would come out if the names main and change were given to the rides by lot.
 */
function newStops(main, change) {
  const n = main.length, worst = main.map((r) => r.numbers.worst).sort((a, b) => a - b)[n >> 1], places = [];
  for (const s of [...change, ...main].flatMap((r) => r.stops).sort((a, b) => b.ms - a.ms)) if (s.ms >= Math.max(STOP_MS, worst / 2) && !places.some((p) => near(p, s))) places.push(s);
  const least = Math.max(2, n - 1), fresh = []; let byLot = 0;
  for (const p of places) {
    const [inMain, inChange] = [main, change].map((rides) => rides.filter((r) => r.stops.some((q) => near(p, q) && q.ms >= p.ms / 2)).length), of = inMain + inChange;
    if (of >= least && of <= n) byLot += choose(n, of) / choose(2 * n, of);
    if (!inMain && inChange >= least) fresh.push({ t: p.t, ms: p.ms, of: inChange });
  }
  return { fresh, byLot };
}
/** How often at least `k` come by chance where `mean` are to be expected (Poisson). */
const atLeast = (k, mean) => { let p = Math.exp(-mean), sum = 0; for (let i = 0; i < k; i++) { sum += p; p *= mean / (i + 1); } return 1 - sum; };

/**
 * What the plays say about each ride, one row each: { id, name, main: [ride's numbers, ...], change, loss, unsure, missing, why }, then a row
 * for all rides together, and one for page errors that only the change has.
 * plays: [{ side, round, errors: [line], failed: [step], rides: [{ id, numbers, way, stops: [{ t, ms, x, z, why }] }], asked: [id] }]; `asked`: the rides of that play, else `wanted`.
 */
export function compare(plays, wanted = RIDES.map(([id]) => id)) {
  const rounds = [...new Set(plays.map((p) => p.round))].sort((a, b) => a - b), of = (side, round) => plays.find((p) => p.side === side && p.round === round);
  const names = new Map(RIDES), rows = [];
  for (const id of wanted) {
    const row = { id, name: names.get(id) ?? id, main: [], change: [], loss: false, unsure: false, missing: false, why: '' }, kept = { main: [], change: [] }, gone = { main: [], change: [] };
    const longest = Math.max(0, ...plays.flatMap((p) => p.rides).filter((r) => r.id === id && r.numbers).map((r) => r.way));
    for (const round of rounds) {
      const pair = ['main', 'change'].map((side) => [side, of(side, round)]);
      if (pair.every(([, p]) => !p || p.asked && !p.asked.includes(id))) continue;
      const rides = pair.map(([side, p]) => {
        const r = p?.rides.find((r) => r.id === id && r.numbers), who = `round ${round}, ${side === 'main' ? 'main' : 'the change'}`;
        if (!r) gone[side].push(who + (p?.failed?.length ? ` ("${p.failed[0]}" failed)` : ''));
        else if (r.way * 60 / r.numbers.seconds < LEAST_M) gone[side].push(`${who}: it stood still`);
        else if (r.way < longest / 2) gone[side].push(`${who}: it went ${Math.round(r.way)} m of ${Math.round(longest)}`);
        else return r;
        return null;
      });
      if (rides.every(Boolean)) { kept.main.push(rides[0]); kept.change.push(rides[1]); }
    }
    const lost = [...gone.main, ...gone.change];
    row.main = kept.main.map((r) => r.numbers); row.change = kept.change.map((r) => r.numbers);
    if (lost.length ? kept.main.length < 2 : !kept.main.length) { row.missing = true; row.why = 'not measured: ' + (lost.join('; ') || 'no play has this ride'); }
    rows.push(Object.assign(row, { kept, gone }));
  }
  const good = rows.filter((r) => !r.missing), said = MEASURES.map((m) => ({ ...m, ...(good.length ? judge(good.map((r) => r.kept.main.map((a, k) => m.worse(a.numbers[m.key], r.kept.change[k].numbers[m.key]))), m) : {}) }));
  /** The row's word from both measures: a loss in one is a loss, "no loss" needs both. */
  const word = (row, of) => {
    const bad = said.filter((m) => of(m).state === 'loss'), open = said.filter((m) => of(m).state === 'unsure');
    if (bad.length) { row.loss = true; row.why = 'loss: ' + bad.map((m) => m.say(of(m).mean)).join(', '); }
    else if (open.length) { row.unsure = true; row.why = 'not certain: ' + open.map((m) => m.say(of(m).mean) + (Number.isFinite(of(m).most) ? `, up to ${m.most(of(m).most)}` : ', in one round')).join('; ') + '. Ride it again.'; }
    else row.why = 'no loss: ' + (of(said[0]).most <= 0 ? said[0].say(of(said[0]).mean) : `${said[0].say(of(said[0]).mean)}, at most ${said[0].most(of(said[0]).most)}`);
    return row;
  };
  /** One more thing that keeps the ride from "no loss". It takes no loss back. */
  const open = (row, text) => { if (row.loss) row.why += `, and ${text}`; else { row.why = `not certain: ${text}. ${row.why.replace(/^not certain: /, 'Also: ')}`; row.unsure = true; } };
  const stops = good.map((r) => newStops(r.kept.main, r.kept.change)), many = stops.flatMap((s) => s.fresh).length;
  // (the places of all rides together: chance brings some in a game that stops often)
  const real = many > 0 && atLeast(many, stops.reduce((sum, s) => sum + s.byLot, 0)) <= 1 / 10;
  good.forEach((row, k) => {
    word(row, (m) => m.rides[k]);
    const { main, change } = row.kept, n = change.length, [a, b] = [inStops(main), inStops(change)], more = mean(b) - mean(a);
    if ([main, change].every((side) => side.every((r) => r.numbers.p95 < 1.15 * r.numbers.median))) row.why += ' (both at the limit of the screen: a smaller cost does not show)';
    if (row.gone.main.length) row.why += ` (did not count: ${row.gone.main.join('; ')})`;
    if (row.gone.change.length) open(row, `the change did not ride it each time: ${row.gone.change.join('; ')}`);
    if (n < 2) return;
    if (stops[k].fresh.length && (real || n < SURE_ROUNDS)) open(row, `${stops[k].fresh.map((s) => `a stop of ${Math.round(s.ms)} ms ${Math.round(s.t)} s into the ride, in ${s.of} of ${n} rides`).join(', ')}, and never in main's: look at it`);
    else if (Math.min(...b) > Math.max(...a) && more >= Math.max(STOPS_MS, mean(a) / 2)) open(row, `${(more / 1000).toFixed(2)} s a minute more in stops, more in each ride than in any of main's: look at it`);
  });
  if (good.length > 1) {
    const every = (key) => Array.from({ length: Math.min(...good.map((r) => r[key].length)) }, (_, k) => Object.fromEntries([...MEASURES.map((m) => m.key), 'worst'].map((n) => [n, (n === 'worst' ? (l) => Math.max(...l) : mean)(good.map((r) => r[key][k][n]))])));
    rows.push(word({ id: 'all', name: 'All rides together', main: every('main'), change: every('change'), loss: false, unsure: false, missing: false, why: '' }, (m) => m.all));
  }
  // (errors: how many plays of the change have one that main never has. Two are a loss, and no later play takes that back)
  const all = (side) => plays.filter((p) => p.side === side), known = new Set(all('main').flatMap((p) => p.errors)), times = (e) => all('change').filter((p) => p.errors.includes(e)).length;
  const fresh = [...new Set(all('change').flatMap((p) => p.errors))].filter((e) => !known.has(e)), twice = fresh.filter((e) => times(e) > 1);
  if (fresh.length) rows.push({ id: 'errors', name: 'Errors of the page', main: [], change: [], loss: twice.length > 0, unsure: !twice.length, missing: false, why: (twice.length ? 'loss: ' : 'not certain, in one play only: ') + (twice.length ? twice : fresh).map((e) => e.slice(0, 160)).join(' · ') });
  for (const row of rows) { delete row.kept; delete row.gone; }
  return rows;
}

/** The rides that another round can make certain, or measure at all. An error in one play, or all rides together: all of them. */
export function again(rows) {
  const rides = rows.filter((r) => r.id !== 'all' && r.id !== 'errors');
  return (rows.some((r) => (r.id === 'all' || r.id === 'errors') && r.unsure) ? rides : rides.filter((r) => r.unsure || r.missing)).map((r) => r.id);
}

/** 1: a loss. 2: something was not measured, or is not certain. 0: no loss in all of it. */
export const exitCode = (rows) => rows.some((r) => r.loss) ? 1 : !rows.length || rows.some((r) => r.missing || r.unsure) ? 2 : 0;

/** How many pixels the two games drew. With different numbers the pair says nothing. */
export function drawn(plays) {
  const [main, change] = ['main', 'change'].map((side) => [...new Set(plays.filter((p) => p.side === side && p.drawn).map((p) => p.drawn))].join(', '));
  if (!main || !change) return `NOT KNOWN HOW MANY PIXELS BOTH DREW (main ${main || 'not known'}, change ${change || 'not known'})`;
  return main === change && !main.includes(',') ? `${main} pixels drawn` : `NOT THE SAME NUMBER OF PIXELS (main ${main}, change ${change}): no fair pair`;
}

/** The table for the text of the pull request. */
export function table(rows) {
  const n = (list, key, digits) => list.map((x) => x[key].toFixed(digits)).join(', ') || 'none', both = (row, key, digits) => `${n(row.main, key, digits)} | ${n(row.change, key, digits)}`;
  return ['| Ride | Frames a second, main | with the change | Lost in jerks, s a minute, main | with the change | Longest frame in ms, main | with the change | Result |', '|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.name} | ${both(r, 'fps', 1)} | ${both(r, 'lost', 2)} | ${both(r, 'worst', 0)} | ${r.why} |`)].join('\n');
}

const HELP = 'node scripts/qa/waterfront/frame-pair.mjs --main BUILT_MAIN --change BUILT_CHANGE [--out NEW_DIR] [--rounds 2] [--most 4] [--rides a,b] [--seconds 60] [--quality high] [--window 1440x900] [--ratio 1.5] [--no-warm-up] [--software]';
function options(argv) {
  const o = { rounds: '2', seconds: '60', quality: 'high', window: '1440x900', ratio: '1.5', out: `frame-pair-${Date.now()}`, rides: RIDES.map(([id]) => id).join(',') };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '');
    if (key === 'software') o.software = true;
    else if (key === 'no-warm-up') o.cold = true;
    else if (['main', 'change', 'out', 'rounds', 'most', 'rides', 'seconds', 'quality', 'window', 'ratio'].includes(key) && argv[i + 1]) o[key] = argv[++i];
    else throw new Error(`"${argv[i]}" is not a word of this tool.\n${HELP}`);
  }
  o.rounds = Number(o.rounds); o.most = Number(o.most ?? Math.max(4, o.rounds)); o.seconds = Number(o.seconds); o.rides = o.rides.split(','); o.out = path.resolve(o.out);
  const unknown = o.rides.filter((id) => !RIDES.some((r) => r[0] === id));
  if (unknown.length) throw new Error(`No ride is called ${unknown.join(', ')}: ${RIDES.map(([id]) => id).join(', ')}.`);
  if (!(o.seconds >= 10 && o.seconds <= 90)) throw new Error('--seconds is 10 to 90: Marina Boulevard ends after that.');
  if (!(o.rounds >= 1 && o.most >= o.rounds)) throw new Error('--rounds is 1 or more, and --most is not less than --rounds.');
  for (const side of ['main', 'change']) if (!o[side] || !existsSync(path.join(o[side], 'index.html'))) throw new Error(`--${side} is the folder of a built game, with its index.html.\n${HELP}`);
  if (existsSync(o.out) && readdirSync(o.out).some((f) => /^\d+-(main|change)/.test(f))) throw new Error(`${o.out} holds older rides: give --out a new folder.`);
  return o;
}

async function main(argv) {
  const o = options(argv), here = path.dirname(fileURLToPath(import.meta.url)), plays = [];
  mkdirSync(o.out, { recursive: true });
  if (process.platform === 'darwin') spawn('caffeinate', ['-d', '-i', '-w', String(process.pid)], { stdio: 'ignore' }).on('error', () => {});
  const play = async (side, round, rides) => {
    const seconds = round ? o.seconds : 10, dir = path.join(o.out, `${round}-${side}`), file = `${dir}.json`, minutes = Math.ceil(15 + rides.length * (seconds / 60 + 2));
    console.log(`\n${new Date().toISOString().slice(11, 19)} ${round ? `round ${round}` : 'warm-up, not counted'}, ${side}: ${path.resolve(o[side])}`);
    const words = [path.join(here, 'playthrough/run.mjs'), '--dist', path.resolve(o[side]), '--scenario', 'frame-rate', '--seed', '1', '--workers', '1', '--minutes', String(minutes), '--out', dir, ...(o.software ? [] : ['--draw', '--gpu', '--headed'])];
    const env = { ...process.env, PT_FRAMES_OUT: file, PT_FRAMES_SECONDS: String(seconds), PT_FRAMES_QUALITY: o.quality, PT_WINDOW: o.window, PT_FRAMES_RIDES: rides.join(','), PT_FRAMES_RATIO: o.software ? '1' : o.ratio, ...(o.software ? {} : { PLAYTHROUGH_CHANNEL: 'chrome' }) };
    // (a play that stops early still wrote the rides that it finished: the others count as not measured)
    await new Promise((done, no) => spawn(process.execPath, words, { env, stdio: 'inherit' }).on('error', no).on('exit', done));
    if (!round) return;
    const got = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { rides: [], errors: [], failed: ['Open the game'] };
    plays.push({ side, round, asked: rides, revision: got.revision ?? null, drawn: got.drawn ?? null, errors: got.errors, failed: got.failed ?? [], rides: got.rides.map(({ times, ...r }) => ({ ...r, numbers: rideNumbers(times) })) });
  };
  const revision = (side) => plays.find((p) => p.side === side && p.revision)?.revision ?? 'unknown';
  let rows = [], text = '', todo = o.rides, code = 2;
  if (!o.software && !o.cold) for (const { side } of order(0, true)) await play(side, 0, o.rides);
  for (let round = 1; round <= o.most && todo.length; round++) {
    for (const side of sides(round)) await play(side, round, todo);
    rows = compare(plays, o.rides);
    const pixels = drawn(plays);
    code = pixels.startsWith('NOT') ? 2 : exitCode(rows);
    text = [`Main ${revision('main')}, change ${revision('change')}, ${o.quality} quality, ${o.window}${o.software ? ', nothing drawn: no number of a real computer' : ` with ${o.ratio} pixels for one of the page's`}, ${pixels}, ${o.seconds} seconds a ride, one number for each round.`, '', table(rows), '',
      code === 1 ? 'A loss.' : code === 2 ? 'Not certain or not measured: see the lines above. That is not "no loss".' : 'No loss.'].join('\n');
    writeFileSync(path.join(o.out, 'frame-pair.md'), text + '\n');
    writeFileSync(path.join(o.out, 'frame-pair.json'), JSON.stringify({ options: { ...o, out: undefined, main: undefined, change: undefined }, plays, rows }, null, 1));
    console.log(`\nAfter round ${round}:\n${text}`);
    if (!plays.some((p) => p.rides.length)) break; // (no ride at all: another round would not help. The reports in the folder say why)
    if (round >= o.rounds) todo = again(rows);
  }
  console.log(`\n${path.join(o.out, 'frame-pair.md')}`);
  return code;
}
if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => { console.error(error.message); process.exitCode = 2; });
