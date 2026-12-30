// The frame rate of a change against main, on a real computer: the same robot plays six rides in both built games, main and change
// in turn, in the computer's own Chrome, and a table says whether a ride lost anything.
//
//   node scripts/qa/waterfront/frame-pair.mjs --main BUILT_MAIN --change BUILT_CHANGE [--out DIR] [--rounds 2] [--rides first,wharf,bay,marina,sunset,race]
//        [--seconds 60] [--quality high] [--window 1440x900] [--software]
//
// The two folders come from `pnpm build:waterfront FOLDER`, one in a clone of main and one in a clone of the change. Then
// `node scripts/qa/waterfront/stamp-pages.mjs FOLDER COMMIT` writes the full commit into each, and the table names both. Start the tool from
// the change's clone: the same robot (playthrough/scenarios/frame-rate.mjs) then plays both. It opens Chrome windows: do not touch the
// computer while it runs, about 9 minutes a play, four plays. Nothing else may run beside it.
// The plays go main, change, change, main, so a computer that gets warm favors neither.
// It writes DIR/frame-pair.md (the table for the text of the pull request) and DIR/frame-pair.json, and ends with
// 0 = no loss, 1 = a loss, 2 = not measured or not certain (never read that as "no loss").
// --software: on a machine without a graphics chip, to try the tool itself. Nothing is drawn then, so those numbers say nothing about a player's computer.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** A frame longer than this is a stop that a player sees, ms. */
export const STOP_MS = 100;
/** Two builds that differ by less than this are the same to a player, frames a second. */
const SAME_FPS = 1;
/** Stops of two rides are one stop of the game when they are this near in place or in time. */
const NEAR_M = 60, NEAR_S = 1.5;

/** The numbers of a ride from the milliseconds between its frames, or null without frames. */
export function rideNumbers(times) {
  const n = times.length;
  if (!n) return null;
  const s = [...times].sort((a, b) => a - b), sum = s.reduce((a, b) => a + b, 0), at = (q) => s[Math.min(n - 1, Math.floor(n * q))];
  const slow = s.slice(Math.min(n - 1, Math.floor(n * .99)));
  return { frames: n, seconds: sum / 1000, fps: 1000 * n / sum, median: at(.5), p95: at(.95), p99: at(.99), low: 1000 * slow.length / slow.reduce((a, b) => a + b, 0),
    over50: s.filter((ms) => ms > 50).length, over100: s.filter((ms) => ms > STOP_MS).length, worst: s[n - 1] };
}

/** The plays of `rounds` rounds: each build as often first as last. */
export function order(rounds) {
  const out = [];
  for (let round = 1; round <= rounds; round++) for (const side of round % 2 ? ['main', 'change'] : ['change', 'main']) out.push({ side, round });
  return out;
}

const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) < NEAR_M || Math.abs(a.t - b.t) < NEAR_S;

/**
 * What the plays say about each ride: [{ id, name, main: [fps], change: [fps], numbers, loss, unsure, missing, why }], and a last row
 * for page errors that only the change has. A loss: the change is slower in every round by more than two rides of one build differ (at
 * least one frame a second), or it has a stop in all its rides where main has none.
 * plays: [{ side, round, errors, rides: [{ id, name, numbers, stops: [{ t, ms, x, z }] }] }].
 */
export function compare(plays) {
  const of = (side) => plays.filter((p) => p.side === side).sort((a, b) => a.round - b.round), mains = of('main'), changes = of('change'), names = new Map();
  for (const p of plays) for (const r of p.rides) if (!names.has(r.id)) names.set(r.id, r.name);
  const rows = [...names].map(([id, name]) => {
    const ride = (p) => p.rides.find((r) => r.id === id && r.numbers), a = mains.map(ride), b = changes.map(ride);
    const row = { id, name, main: a.map((r) => r?.numbers.fps ?? null), change: b.map((r) => r?.numbers.fps ?? null), numbers: { main: a.map((r) => r?.numbers ?? null), change: b.map((r) => r?.numbers ?? null) },
      stops: [], loss: false, unsure: false, missing: false, why: 'no loss' };
    if (!a.length || a.length !== b.length || [...a, ...b].some((r) => !r)) return { ...row, missing: true, why: 'not measured on both sides' };
    // (as much as two rides of one build differ: without a second round there is nothing to compare with)
    const spread = (list) => Math.max(...list) - Math.min(...list), room = Math.max(SAME_FPS, spread(row.main), spread(row.change));
    const mean = (list) => list.reduce((x, y) => x + y, 0) / list.length, less = mean(row.main) - mean(row.change);
    // A new stop: one of the change's first ride that all its other rides have near by, and no ride of main.
    row.stops = b[0].stops.filter((s) => b.slice(1).every((r) => r.stops.some((q) => near(s, q))) && !a.some((r) => r.stops.some((q) => near(s, q))));
    if (a.length > 1 && row.stops.length) return { ...row, loss: true, why: `loss: a new stop of ${Math.round(Math.max(...row.stops.map((s) => s.ms)))} ms, ${row.stops.map((s) => `${Math.round(s.t)} s into the ride`).join(', ')}` };
    if (a.length > 1 && row.main.every((fps, k) => fps - row.change[k] > room)) return { ...row, loss: true, why: `loss: slower by ${less.toFixed(1)} frames a second in every round, two rides of one build differ by ${room.toFixed(1)}` };
    if (less > SAME_FPS) return { ...row, unsure: true, why: `not certain: slower by ${less.toFixed(1)}, but two rides of one build differ by ${room.toFixed(1)}. Ride it again.` };
    return row;
  });
  const known = new Set(mains.flatMap((p) => p.errors)), fresh = [...new Set(changes.flatMap((p) => p.errors))].filter((e) => !known.has(e));
  if (fresh.length) rows.push({ id: 'errors', name: 'Errors of the page', main: [], change: [], numbers: { main: [], change: [] }, stops: [], loss: true, unsure: false, missing: false, why: 'loss: ' + fresh.map((e) => e.slice(0, 160)).join(' · ') });
  return rows;
}

/** 1: a loss. 2: something was not measured, or is not certain. 0: no loss in all of it. */
export const exitCode = (rows) => rows.some((r) => r.loss) ? 1 : !rows.length || rows.some((r) => r.missing || r.unsure) ? 2 : 0;

/** The table for the text of the pull request. */
export function table(rows) {
  const n = (list, digits = 1) => list.map((v) => v === null || v === undefined ? 'none' : v.toFixed(digits)).join(', ');
  const all = (row, key, digits) => `${n(row.numbers.main.map((x) => x?.[key]), digits)} | ${n(row.numbers.change.map((x) => x?.[key]), digits)}`;
  return ['| Ride | Frames a second, main | with the change | Slowest 1 percent, main | with the change | Longest frame in ms, main | with the change | Result |', '|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.name} | ${n(r.main)} | ${n(r.change)} | ${all(r, 'low')} | ${all(r, 'worst', 0)} | ${r.why} |`)].join('\n');
}

const HELP = 'node scripts/qa/waterfront/frame-pair.mjs --main BUILT_MAIN --change BUILT_CHANGE [--out DIR] [--rounds 2] [--rides a,b] [--seconds 60] [--quality high] [--window 1440x900] [--software]';
async function main(argv) {
  const o = { rounds: 2, seconds: 60, quality: 'high', window: '1440x900', out: `frame-pair-${Date.now()}` };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '');
    if (key === 'software') o.software = true;
    else if (['main', 'change', 'out', 'rounds', 'rides', 'seconds', 'quality', 'window'].includes(key) && argv[i + 1]) o[key] = argv[++i];
    else throw new Error(`"${argv[i]}" is not a word of this tool.\n${HELP}`);
  }
  for (const side of ['main', 'change']) if (!o[side] || !existsSync(path.join(o[side], 'index.html'))) throw new Error(`--${side} is the folder of a built game, with its index.html.\n${HELP}`);
  const here = path.dirname(fileURLToPath(import.meta.url)), out = path.resolve(o.out), plays = [];
  mkdirSync(out, { recursive: true });
  for (const { side, round } of order(Number(o.rounds))) {
    const dir = path.join(out, `${round}-${side}`), file = path.join(out, `${round}-${side}.json`);
    console.log(`\n${new Date().toISOString().slice(11, 19)} round ${round}, ${side}: ${path.resolve(o[side])}`);
    const words = [path.join(here, 'playthrough/run.mjs'), '--dist', path.resolve(o[side]), '--scenario', 'frame-rate', '--seed', '1', '--workers', '1', '--out', dir, ...(o.software ? [] : ['--draw', '--gpu', '--headed'])];
    const env = { ...process.env, PT_FRAMES_OUT: file, PT_FRAMES_SECONDS: String(o.seconds), PT_FRAMES_QUALITY: o.quality, PT_WINDOW: o.window, ...(o.rides ? { PT_FRAMES_RIDES: o.rides } : {}), ...(o.software ? {} : { PLAYTHROUGH_CHANNEL: 'chrome' }) };
    // (a play that stops early still wrote the rides that it finished: the others count as not measured)
    await new Promise((done, no) => spawn(process.execPath, words, { env, stdio: 'inherit' }).on('error', no).on('exit', done));
    const got = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { rides: [], errors: [] };
    plays.push({ side, round, revision: got.revision ?? null, errors: got.errors, rides: got.rides.map((r) => ({ id: r.id, name: r.name, numbers: rideNumbers(r.times), stops: r.stops, builds: r.builds })) });
  }
  const rows = compare(plays), code = exitCode(rows), revision = (side) => plays.find((p) => p.side === side && p.revision)?.revision ?? 'unknown';
  const text = [`Main ${revision('main')}, change ${revision('change')}, ${o.quality} quality, ${o.window}, ${o.seconds} seconds a ride${o.software ? ', nothing drawn: no number of a real computer' : ''}.`, '', table(rows), '',
    code === 1 ? 'A loss.' : code === 2 ? 'Not certain: see the lines above.' : 'No loss.'].join('\n');
  writeFileSync(path.join(out, 'frame-pair.md'), text + '\n');
  writeFileSync(path.join(out, 'frame-pair.json'), JSON.stringify({ options: { ...o, out: undefined, main: undefined, change: undefined }, plays, rows }, null, 1));
  console.log(`\n${text}\n\n${path.join(out, 'frame-pair.md')}`);
  return code;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => { console.error(error.message); process.exitCode = 2; });
