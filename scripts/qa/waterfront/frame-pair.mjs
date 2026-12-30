// The frame rate of a change against main, on a real computer: the same robot plays six rides in both built games, main and change
// in turn, in the computer's own Chrome, and a table says whether a ride lost anything.
//
//   node scripts/qa/waterfront/frame-pair.mjs --main BUILT_MAIN --change BUILT_CHANGE [--out NEW_DIR] [--rounds 2] [--most 4] [--rides first,wharf,bay,marina,sunset,race]
//        [--seconds 60] [--quality high] [--window 1440x900] [--ratio 1.5] [--software]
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
// How it judges. A player does not notice less than `same`. "Loss" needs three rounds, a mean over `same`, and a difference that is there
// by chance once in a hundred times. "No loss" needs a mean under `same` and, in 19 of 20 cases, less than `limit`. All between is not certain.
// The chance comes from how much the rounds differ among themselves.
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
/** A frame longer than this is a jerk, and one longer than STOP_MS a stop that a player sees, ms. FRAME_MS: a normal frame. */
const JERK_MS = 50, STOP_MS = 100, FRAME_MS = 1000 / 60;
/** What is compared for a ride (`all`: for the mean of all rides): how much worse the change is, and what `same` and `limit` are (above). */
const MEASURES = Object.freeze([
  { key: 'fps', worse: (main, change) => main - change, same: 1, limit: 3, all: { same: .6, limit: 1.5 }, say: (n) => `${Math.abs(n).toFixed(1)} frames a second ${n < 0 ? 'faster' : 'slower'}`, most: (n) => `${n.toFixed(1)} slower` },
  { key: 'lost', worse: (main, change) => change - main, same: .5, limit: 1.5, all: { same: .3, limit: .8 }, say: (n) => `${Math.abs(n).toFixed(2)} s a minute ${n < 0 ? 'less' : 'more'} in jerks`, most: (n) => `${n.toFixed(2)} s more` },
]);
/** Stops of two rides are one stop of the game when they are this near in place or in time. */
const NEAR_M = 60, NEAR_S = 1.5;
/** A ride that covers less than this in a minute stood still, meters. */
const LEAST_M = 100;
/** Student's t to one side, by degrees of freedom from 1 on: more than this many standard errors come by chance once in 20 and once in 100 times. */
const T20 = [6.314, 2.92, 2.353, 2.132, 2.015, 1.943, 1.895, 1.86, 1.833, 1.812, 1.796, 1.782, 1.771, 1.761, 1.753, 1.746, 1.74, 1.734, 1.729, 1.725];
const T100 = [31.82, 6.965, 4.541, 3.747, 3.365, 3.143, 2.998, 2.896, 2.821, 2.764, 2.718, 2.681, 2.65, 2.624, 2.602, 2.583, 2.567, 2.552, 2.539, 2.528];

/** The numbers of a ride from the milliseconds between its frames, or null without frames. lost: seconds a minute that jerks took. */
export function rideNumbers(times) {
  const n = times.length;
  if (!n) return null;
  const s = [...times].sort((a, b) => a - b), sum = s.reduce((a, b) => a + b, 0), at = (q) => s[Math.min(n - 1, Math.floor(n * q))];
  const slow = s.slice(Math.min(n - 1, Math.floor(n * .99))), jerks = s.filter((ms) => ms > JERK_MS);
  return { frames: n, seconds: sum / 1000, fps: 1000 * n / sum, median: at(.5), p95: at(.95), p99: at(.99), low: 1000 * slow.length / slow.reduce((a, b) => a + b, 0),
    lost: 60 * jerks.reduce((a, ms) => a + ms - FRAME_MS, 0) / sum, over50: jerks.length, over100: s.filter((ms) => ms > STOP_MS).length, worst: s[n - 1] };
}

/** The errors of a play as lines that two plays share: each play has another port, and each build other letters in its files' names. */
export const errorLines = (errors) => errors.filter((e) => e.kind !== 'picture')
  .map((e) => `${e.kind} ${e.text}`.replace(/(127\.0\.0\.1|localhost):\d+/g, '$1').replace(/-[\w-]{8}(?=\.\w+)/g, '').slice(0, 300));

const sides = (round) => round % 2 ? ['main', 'change'] : ['change', 'main'];
/** The plays of `rounds` rounds: each build as often first as last. */
export const order = (rounds) => Array.from({ length: rounds }, (_, k) => sides(k + 1).map((side) => ({ side, round: k + 1 }))).flat();

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
/** What the rounds say about one measure: { rides: [{ mean, most, state }], all }. worse: for each ride, by how much the change was worse in each round. */
function judge(worse, { same, limit, all }) {
  const t = (table, df) => table[Math.min(df, table.length) - 1], off = (a) => a.reduce((sum, x) => sum + (x - mean(a)) ** 2, 0), df = worse.reduce((n, a) => n + a.length - 1, 0);
  const say = (m, error, rounds, rule) => {
    const most = m + t(T20, df) * error;
    return { mean: m, most, state: rounds > 2 && m > rule.same && m - t(T100, df) * error > 0 ? 'loss' : m <= rule.same && most < rule.limit ? 'ok' : 'unsure' };
  };
  if (!df) { const one = (a) => ({ mean: mean(a), most: Infinity, state: 'unsure' }); return { rides: worse.map(one), all: one(worse.map(mean)) }; }
  // (the noise of all rides together, which few rounds show best; a ride that is wilder than the others counts with its own)
  const noise = Math.sqrt(worse.reduce((sum, a) => sum + off(a), 0) / df);
  return {
    rides: worse.map((a) => say(mean(a), Math.max(noise, a.length > 1 ? Math.sqrt(off(a) / (a.length - 1)) : 0) / Math.sqrt(a.length), a.length, { same, limit })),
    all: say(mean(worse.map(mean)), noise * Math.sqrt(worse.reduce((sum, a) => sum + 1 / a.length, 0)) / worse.length, Math.min(...worse.map((a) => a.length)), all),
  };
}

const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) < NEAR_M || Math.abs(a.t - b.t) < NEAR_S;
/** What ran longest in a stop, without its time, where the browser names it. */
const cause = (stop) => stop.why?.[0]?.replace(/ \d+ ms$/, '') ?? null;
const sameCause = (a, b) => cause(a) !== null && cause(a) === cause(b);
/** The stops of the change's first ride that all its other rides have, and no ride of main: neither there nor of the same cause, and half as long at least. */
const newStops = (main, change) => change[0].stops.filter((s) => change.slice(1).every((r) => r.stops.some((q) => near(s, q) && (sameCause(s, q) || cause(s) === null || cause(q) === null)))
  && !main.some((r) => r.stops.some((q) => (near(s, q) || sameCause(s, q)) && q.ms > s.ms / 2)));

/**
 * What the plays say about each ride, one row each: { id, name, main: [ride's numbers, ...], change, loss, unsure, missing, why }, then a row
 * for all rides together, and one for page errors that only the change has.
 * plays: [{ side, round, errors: [line], failed: [step], rides: [{ id, numbers, way, stops: [{ t, ms, x, z, why }] }], asked: [id] }]; `asked`: the rides of that play, else `wanted`.
 */
export function compare(plays, wanted = RIDES.map(([id]) => id)) {
  const rounds = [...new Set(plays.map((p) => p.round))].sort((a, b) => a - b), of = (side, round) => plays.find((p) => p.side === side && p.round === round);
  const names = new Map(RIDES), rows = [];
  for (const id of wanted) {
    const row = { id, name: names.get(id) ?? id, main: [], change: [], loss: false, unsure: false, missing: false, why: '' }, kept = { main: [], change: [] }, gone = [];
    for (const round of rounds) {
      const pair = ['main', 'change'].map((side) => [side, of(side, round)]);
      if (pair.every(([, p]) => p?.asked && !p.asked.includes(id))) continue;
      const rides = pair.map(([side, p]) => {
        const r = p?.rides.find((r) => r.id === id && r.numbers), who = `round ${round}, ${side === 'main' ? 'main' : 'the change'}`;
        if (!r) gone.push(who + (p?.failed?.length ? ` ("${p.failed[0]}" failed)` : ''));
        else if (r.way * 60 / r.numbers.seconds < LEAST_M) gone.push(`${who}: it stood still`);
        else return r;
        return null;
      });
      if (rides.every(Boolean)) { kept.main.push(rides[0]); kept.change.push(rides[1]); }
    }
    const ways = [...kept.main, ...kept.change].map((r) => r.way), longest = Math.max(...ways);
    if (ways.some((way) => way < longest / 2)) gone.push(`the rides went ${ways.map((way) => Math.round(way)).join(', ')} m, not the same way`);
    row.main = kept.main.map((r) => r.numbers); row.change = kept.change.map((r) => r.numbers);
    if (gone.length || !kept.main.length) { row.missing = true; row.why = 'not measured: ' + (gone.join('; ') || 'no play has this ride'); }
    rows.push(Object.assign(row, { kept }));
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
  good.forEach((row, k) => {
    word(row, (m) => m.rides[k]);
    const stops = newStops(row.kept.main, row.kept.change);
    if (!stops.length || row.kept.change.length < 2) return;
    const text = `a new stop of ${Math.round(Math.max(...stops.map((s) => s.ms)))} ms, ${stops.map((s) => `${Math.round(s.t)} s into the ride${cause(s) ? ` (${cause(s)})` : ''}`).join(', ')}`;
    if (row.kept.change.length > 2) { row.why = row.loss ? `${row.why}, ${text}` : 'loss: ' + text; row.loss = true; row.unsure = false; }
    else if (!row.unsure) { row.unsure = true; row.why = `not certain: ${text}. Ride it again.`; }
  });
  if (good.length > 1) {
    const every = (key) => Array.from({ length: Math.min(...good.map((r) => r[key].length)) }, (_, k) => Object.fromEntries([...MEASURES.map((m) => m.key), 'worst'].map((n) => [n, (n === 'worst' ? (l) => Math.max(...l) : mean)(good.map((r) => r[key][k][n]))])));
    rows.push(word({ id: 'all', name: 'All rides together', main: every('main'), change: every('change'), loss: false, unsure: false, missing: false, why: '' }, (m) => m.all));
  }
  const of2 = (side) => plays.filter((p) => p.side === side), known = new Set(of2('main').flatMap((p) => p.errors)), fresh = [...new Set(of2('change').flatMap((p) => p.errors))].filter((e) => !known.has(e));
  if (fresh.length) {
    const every = fresh.filter((e) => of2('change').every((p) => p.errors.includes(e))), loss = every.length > 0;
    rows.push({ id: 'errors', name: 'Errors of the page', main: [], change: [], loss, unsure: !loss, missing: false, why: (loss ? 'loss: ' : 'not certain, in one play only: ') + (loss ? every : fresh).map((e) => e.slice(0, 160)).join(' · ') });
  }
  for (const row of rows) delete row.kept;
  return rows;
}

/** The rides that another round can make certain. */
export function again(rows) {
  const rides = rows.filter((r) => r.id !== 'all' && r.id !== 'errors' && !r.missing);
  return rows.some((r) => r.id === 'all' && r.unsure) ? rides.map((r) => r.id) : rides.filter((r) => r.unsure).map((r) => r.id);
}

/** 1: a loss. 2: something was not measured, or is not certain. 0: no loss in all of it. */
export const exitCode = (rows) => rows.some((r) => r.loss) ? 1 : !rows.length || rows.some((r) => r.missing || r.unsure) ? 2 : 0;

/** How many pixels the two games drew. With different numbers the pair says nothing. */
export function drawn(plays) {
  const of = (side) => [...new Set(plays.filter((p) => p.side === side && p.drawn).map((p) => p.drawn))], main = of('main'), change = of('change'), all = [...new Set([...main, ...change])];
  if (!all.length) return 'pixels drawn: not known';
  return all.length === 1 ? `${all[0]} pixels drawn` : `NOT THE SAME NUMBER OF PIXELS (main ${main.join(', ') || 'not known'}, change ${change.join(', ') || 'not known'}): no fair pair`;
}

/** The table for the text of the pull request. */
export function table(rows) {
  const n = (list, key, digits) => list.map((x) => x[key].toFixed(digits)).join(', ') || 'none', both = (row, key, digits) => `${n(row.main, key, digits)} | ${n(row.change, key, digits)}`;
  return ['| Ride | Frames a second, main | with the change | Lost in jerks, s a minute, main | with the change | Longest frame in ms, main | with the change | Result |', '|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.name} | ${both(r, 'fps', 1)} | ${both(r, 'lost', 2)} | ${both(r, 'worst', 0)} | ${r.why} |`)].join('\n');
}

const HELP = 'node scripts/qa/waterfront/frame-pair.mjs --main BUILT_MAIN --change BUILT_CHANGE [--out NEW_DIR] [--rounds 2] [--most 4] [--rides a,b] [--seconds 60] [--quality high] [--window 1440x900] [--ratio 1.5] [--software]';
function options(argv) {
  const o = { rounds: '2', seconds: '60', quality: 'high', window: '1440x900', ratio: '1.5', out: `frame-pair-${Date.now()}`, rides: RIDES.map(([id]) => id).join(',') };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '');
    if (key === 'software') o.software = true;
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
    const dir = path.join(o.out, `${round}-${side}`), file = `${dir}.json`, minutes = Math.ceil(15 + rides.length * (o.seconds / 60 + 2));
    console.log(`\n${new Date().toISOString().slice(11, 19)} round ${round}, ${side}: ${path.resolve(o[side])}`);
    const words = [path.join(here, 'playthrough/run.mjs'), '--dist', path.resolve(o[side]), '--scenario', 'frame-rate', '--seed', '1', '--workers', '1', '--minutes', String(minutes), '--out', dir, ...(o.software ? [] : ['--draw', '--gpu', '--headed'])];
    const env = { ...process.env, PT_FRAMES_OUT: file, PT_FRAMES_SECONDS: String(o.seconds), PT_FRAMES_QUALITY: o.quality, PT_WINDOW: o.window, PT_FRAMES_RIDES: rides.join(','), PT_FRAMES_RATIO: o.software ? '1' : o.ratio, ...(o.software ? {} : { PLAYTHROUGH_CHANNEL: 'chrome' }) };
    // (a play that stops early still wrote the rides that it finished: the others count as not measured)
    await new Promise((done, no) => spawn(process.execPath, words, { env, stdio: 'inherit' }).on('error', no).on('exit', done));
    const got = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { rides: [], errors: [], failed: ['Open the game'] };
    plays.push({ side, round, asked: rides, revision: got.revision ?? null, drawn: got.drawn ?? null, errors: got.errors, failed: got.failed ?? [], rides: got.rides.map(({ times, ...r }) => ({ ...r, numbers: rideNumbers(times) })) });
  };
  const revision = (side) => plays.find((p) => p.side === side && p.revision)?.revision ?? 'unknown';
  let rows = [], text = '', todo = o.rides, code = 2;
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
