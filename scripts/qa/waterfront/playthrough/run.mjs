#!/usr/bin/env node
// Play the waterfront game through, many players at once, and write down what they hit.
//
//   node scripts/qa/waterfront/playthrough/run.mjs --url http://127.0.0.1:5173/waterfront/ --out /tmp/playthrough
//   node scripts/qa/waterfront/playthrough/run.mjs --dist ./dist-waterfront --scenario golden-path --seeds 6 --workers 3
//
// --url ADDRESS      the game (a dev server's /waterfront/, a built copy, a preview)
// --dist DIR         a built game (pnpm build:waterfront DIR): served from this process on a free port
// --out DIR          the report's directory (default: playthrough-report under the system's temporary directory)
// --scenario A,B     the scenarios to play (default: all but those on request; --list names them)
//                    A scenario with `onRequest: true` plays only when it is named here (the hour-long sessions).
// --seeds N | A,B,C  N seeds from 1, or these seeds (--seed N: one): one player per scenario and seed (default 2)
// --skill NAME       novice | average | expert for every player (default: by turns, from the seed)
// --workers N        browsers at once (default 1: under the software renderer one game takes two processor
//                    cores and 6 to 9 GB of memory; a machine with a GPU and memory to spare takes more)
// --slice SECONDS    game time a drawn frame (default 0.1); --max-speed X: game time at most X times real time (4)
// --film SECONDS     a picture every SECONDS of game time (default: only when something goes wrong), to look at a run by eye
// --draw             draw every frame (slow under the software renderer); --gpu: use the machine's GPU; --headed
// --shard K/N        play every N-th run only, the K-th of them (N machines share one list of runs)
// --merge DIR,DIR    no play: gather the runs of these report directories (or of the folder that holds them) into one report in --out
// Exit code 1 when a step of a scenario failed, 2 when the runner itself did.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Session, browserName, launchBrowser } from './session.mjs';
import { covered, coveredLine, summarize, markdown } from './report.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
/** The bot's skills (bot-core.mjs SKILLS), in the order the seeds take them: seed 1 average, 2 novice, 3 expert, 4 average. */
const SKILLS = ['average', 'novice', 'expert'];

function options(argv) {
  const o = { url: null, dist: null, out: path.join(os.tmpdir(), 'playthrough-report'), scenario: null, seeds: [1, 2], skill: null, workers: 1, slice: .1, maxSpeed: 4, draw: false, gpu: false, headed: false, list: false, json: false,
    minutes: null, shard: null, merge: null };
  for (let i = 0; i < argv.length; i++) {
    // (split at the first '=' only: --url=http://host/?view=marina keeps its own '=')
    const eq = argv[i].indexOf('='), flag = eq < 0 ? argv[i] : argv[i].slice(0, eq), inline = eq < 0 ? undefined : argv[i].slice(eq + 1);
    // (an option given with no value is an error, not the default: `--scenario` at the end, or `--scenario --seed 1`.
    // No option of the runner takes a value that starts with '-')
    const value = () => {
      const v = inline ?? argv[i + 1];
      if (v === undefined || v === '' || (inline === undefined && v.startsWith('-'))) throw new Error(`${flag} needs a value`);
      if (inline === undefined) i++;
      return v;
    };
    if (flag === '--url') o.url = value();
    else if (flag === '--dist') o.dist = value();
    else if (flag === '--out') o.out = value();
    else if (flag === '--scenario' || flag === '--scenarios') o.scenario = value();
    else if (flag === '--seeds') { const v = value(); o.seeds = v.includes(',') ? v.split(',').map((x) => whole(flag, x, 0)) : Array.from({ length: whole(flag, v) }, (_, k) => k + 1); }
    else if (flag === '--seed') o.seeds = [whole(flag, value(), 0)];
    else if (flag === '--skill') {
      // (a name the bot does not know drives as average in the page, page.js setSkill: the record would name a skill
      // the bot did not use. CodeRabbit on PR 249)
      const v = value();
      if (!SKILLS.includes(v)) throw new Error(`--skill takes ${SKILLS.join(', ')}, not "${v}"`);
      o.skill = v;
    }
    else if (flag === '--workers') o.workers = whole(flag, value());
    else if (flag === '--slice') o.slice = above0(flag, value(), 'seconds (the game steps that much a frame)');
    else if (flag === '--max-speed') o.maxSpeed = above0(flag, value(), 'times real time');
    else if (flag === '--minutes') o.minutes = above0(flag, value(), 'minutes');
    else if (flag === '--film') o.film = above0(flag, value(), 'seconds of game time');
    else if (flag === '--draw') o.draw = true;
    else if (flag === '--gpu') o.gpu = true;
    else if (flag === '--headed') o.headed = true;
    else if (flag === '--list') o.list = true;
    else if (flag === '--json') o.json = true;
    else if (flag === '--shard') {
      const parts = value().split('/');
      const [k, n] = parts.map(Number);
      if (parts.length !== 2 || !Number.isInteger(k) || !Number.isInteger(n) || !(k >= 1 && n >= k)) throw new Error('--shard takes K/N, whole numbers, K from 1 to N');
      o.shard = { k, n };
    }
    else if (flag === '--merge') o.merge = value().split(',').filter(Boolean);
    else throw new Error('Unknown option ' + argv[i]);
  }
  return o;
}
/** A whole number from `min` (a count from 1, a seed from 0): '2.5' or 'nope' is an error, not a silent 2 or an empty run. */
function whole(flag, text, min = 1) {
  const n = Number(text);
  if (text.trim() === '' || !Number.isInteger(n) || n < min) throw new Error(`${flag} takes a whole number from ${min}, not "${text}"`);
  return n;
}
/** A finite number above 0. */
function above0(flag, text, unit) {
  const n = Number(text);
  if (!Number.isFinite(n) || !(n > 0)) throw new Error(`${flag} must be a number of ${unit} above 0, not "${text}"`);
  return n;
}
export { options as parseOptions };

/** The scenarios of each file in scenarios/: [[file, [scenario, ...]], ...]; a scenario is { id, title, query, minutes, run(session, { seed, skill }) }. */
export async function scenarioFiles() {
  const files = [];
  for (const file of readdirSync(path.join(here, 'scenarios')).filter((f) => f.endsWith('.mjs') && !f.endsWith('.spec-node.mjs')).sort()) {
    const module = await import(pathToFileURL(path.join(here, 'scenarios', file)).href);
    const own = [module.scenario, ...(module.scenarios ?? [])].filter((s) => s?.id && typeof s.run === 'function');
    if (own.length) files.push([file, own]);
  }
  return files;
}
/** Every scenario in scenarios/. */
export const loadScenarios = async () => (await scenarioFiles()).flatMap(([, own]) => own);

/**
 * The scenarios a run plays when --scenario names none: all but those on request. A session of an hour and more
 * does not fit a machine of the nightly workflow (its job ends after 120 minutes) and would take the runs that
 * share its machine with it.
 */
export const defaultScenarios = (scenarios) => scenarios.filter((s) => !s.onRequest);

/** The skill of a seed when the run names none: by turns from seed 1; seed 0 takes the turn before seed 1 (expert). */
export const skillFor = (seed) => SKILLS[(((seed - 1) % SKILLS.length) + SKILLS.length) % SKILLS.length];
/** A run's name: its record's file name, and the first part of its pictures' names. */
export const runName = (job) => `${job.scenario.id}-s${job.seed}-${job.skill}`;
/**
 * The runs of the scenarios and seeds, in the order the machines share them (--shard takes every N-th). A run
 * asked for twice (a seed or a scenario named twice) is refused: both records would go to one file, and a merge
 * would count fewer runs than the report of the run itself. CodeRabbit on PR 249.
 */
export function planRuns(scenarios, seeds, skill = null) {
  const jobs = [], seen = new Set();
  for (const seed of seeds) for (const scenario of scenarios) {
    const job = { scenario, seed, skill: skill ?? scenario.skill ?? skillFor(seed) };
    const name = runName(job);
    if (seen.has(name)) throw new Error(`The run ${name} is asked for twice (a seed or a scenario named twice): name each once`);
    seen.add(name);
    jobs.push(job);
  }
  return jobs;
}
const stamp = () => new Date().toISOString().slice(11, 19);

async function playOne(job, o, url, log) {
  const name = runName(job);
  let browser = null, session = null, timer = null;
  const started = Date.now();
  try {
    browser = await launchBrowser({ gpu: o.gpu, headless: !o.headed, url });
    session = new Session(browser, { url, out: path.join(o.out, 'pictures'), name, browserName: browserName(browser.version()), scenario: job.scenario.id, seed: job.seed, skill: job.skill, slice: o.slice, maxSpeed: o.maxSpeed, film: o.film, draw: o.draw, gpu: o.gpu, log,
      ...(job.scenario.viewport ? { viewport: job.scenario.viewport } : {}), ...(job.scenario.pictureWait ? { pictureWait: job.scenario.pictureWait } : {}), context: job.scenario.context, pageFiles: job.scenario.page, task: job.scenario.task });
    const minutes = o.minutes ?? job.scenario.minutes ?? 30;
    const timeout = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`The run took more than ${minutes} minutes of real time`)), minutes * 60000); });
    await Promise.race([job.scenario.run(session, { seed: job.seed, skill: job.skill }), timeout]);
  } catch (error) {
    // (a fault of the run itself, outside any step: the browser died, the time ran out)
    const entry = { name: 'The run itself', ok: false, error: String(error.message ?? error).split('\n')[0], stack: String(error.stack ?? '').split('\n').slice(0, 5).join(' | ') };
    // (the entry first: a picture of a hung tab can take its full time, and the fault must be in the record anyway)
    if (session) { session.steps.push(entry); entry.picture = await session.picture('run-fault').catch(() => null); }
    else return { name, scenario: job.scenario.id, seed: job.seed, skill: job.skill, result: 'fail', failedSteps: [entry.name], steps: [entry], findings: [], errors: [], pictures: [], trace: [], simSeconds: 0, wallSeconds: +((Date.now() - started) / 1000).toFixed(1) };
  } finally {
    clearTimeout(timer);
    await session?.close().catch(() => {});
    await browser?.close().catch(() => {});
  }
  return session.report({ title: job.scenario.title });
}

/**
 * The runs/ directory of a report, empty: --merge reads every run file in it, so files of an earlier run in the
 * same --out would come into the next merged report. Such a directory is refused.
 */
export function freshRuns(out) {
  const runs = path.join(out, 'runs');
  if (existsSync(runs) && readdirSync(runs).some((f) => f.endsWith('.json'))) throw new Error(`${runs} already has the run files of an earlier run: give a new --out directory`);
  mkdirSync(runs, { recursive: true });
  return runs;
}

/** A run a plan names that did not come back, or a machine that sent nothing: a failed run of the merged report. */
function lostRun(name, stepName, error, scenario = null) {
  const m = /^(.+)-s(\d+)-([a-z]+)$/.exec(name);
  const step = { name: stepName, ok: false, error };
  return { name, scenario: scenario ?? (m ? m[1] : name), title: scenario === 'machines' ? 'Machines that sent no runs back' : undefined, seed: m ? Number(m[2]) : null, skill: m ? m[3] : null,
    result: 'fail', lost: true, failedSteps: [stepName], steps: [step], findings: [], errors: [], pictures: [], simSeconds: 0, wallSeconds: 0 };
}

/**
 * The report directories in a folder that GitHub's download filled: one for each machine. When one machine was alone, its files
 * lie in the folder itself (download-artifact makes no folder for a single artifact), so then it is the folder.
 */
const holdsReport = (dir) => existsSync(path.join(dir, 'plan.json')) || existsSync(path.join(dir, 'runs'));
function reportDirs(dir) {
  if (holdsReport(dir)) return [dir];
  const inside = existsSync(dir) ? readdirSync(dir).sort().map((name) => path.join(dir, name)).filter(holdsReport) : [];
  if (!inside.length) throw new Error(`${dir} has no runs and no plan: there is nothing to merge`);
  return inside;
}

/**
 * --merge: the runs of several report directories as one report (the pictures are copied beside it). A run that a
 * machine's plan names and that did not come back, and a machine of the workflow that sent no plan, are failed
 * runs of the report: a missing result is not left out of the count. CodeRabbit on PR 249.
 */
export function merge(o) {
  const runs = [], dirs = o.merge.flatMap(reportDirs);
  freshRuns(o.out);
  mkdirSync(path.join(o.out, 'pictures'), { recursive: true });
  // (a run file or picture of the same name in two inputs: the copy would keep one file and count two runs, so it
  // is refused. The names hold the scenario, seed and skill, so two machines of one workflow never share one)
  const seen = new Map();
  const claim = (kind, file, dir) => {
    const key = kind + '/' + file;
    if (seen.has(key)) throw new Error(`${kind}/${file} is in both ${seen.get(key)} and ${dir}: merge each run once`);
    seen.set(key, dir);
  };
  // (the plans, plan.json: the runs each machine owes, and its number of the workflow's machines)
  const owed = new Map(), machines = new Set();
  let of = null;
  for (const dir of dirs) {
    const file = path.join(dir, 'plan.json');
    if (existsSync(file)) {
      const plan = JSON.parse(readFileSync(file, 'utf8'));
      const where = plan.shard ? `Machine ${plan.shard.k} of ${plan.shard.n}` : `The run of ${dir}`;
      for (const name of plan.runs ?? []) { claim('plans', name, dir); owed.set(name, where); }
      // (all plans of one merge must count the same machines: else the machines counted as missing would hang on
      // the order of the inputs. CodeRabbit on PR 249)
      if (plan.shard) {
        if (of !== null && plan.shard.n !== of) throw new Error(`${file} is machine ${plan.shard.k} of ${plan.shard.n}, but another plan counts ${of} machines: merge the machines of one workflow run`);
        machines.add(plan.shard.k); of = plan.shard.n;
      }
    }
    const from = path.join(dir, 'runs');
    if (!existsSync(from)) continue;
    for (const file of readdirSync(from).filter((f) => f.endsWith('.json'))) {
      claim('runs', file, dir);
      runs.push(JSON.parse(readFileSync(path.join(from, file), 'utf8')));
      copyFileSync(path.join(from, file), path.join(o.out, 'runs', file));
    }
    const pictures = path.join(dir, 'pictures');
    if (existsSync(pictures)) for (const file of readdirSync(pictures)) { claim('pictures', file, dir); copyFileSync(path.join(pictures, file), path.join(o.out, 'pictures', file)); }
  }
  const came = new Set(runs.map((r) => r.name)), lost = [];
  for (const [name, where] of owed) {
    if (!came.has(name)) lost.push(lostRun(name, 'The run came back from its machine', `${where} stopped before this run ended and sent no record of it (the job's time limit, the machine out of memory, or a cancel)`));
  }
  if (of) for (let k = 1; k <= of; k++) {
    if (!machines.has(k)) lost.push(lostRun(`machine-${k}-of-${of}`, 'The machine sent its runs back', `Machine ${k} of ${of} sent no plan and no runs: it stopped before it played (a setup step, no runner, the time limit), so its runs are not in this report`, 'machines'));
  }
  // (the lost runs go into runs/ as well, so a merge of this merged report keeps them failed. CodeRabbit on PR 249)
  for (const r of lost) writeFileSync(path.join(o.out, 'runs', r.name + '.json'), JSON.stringify(r));
  runs.push(...lost);
  runs.sort((a, b) => a.name.localeCompare(b.name));
  const summary = summarize(runs, { url: runs.find((r) => r.address)?.address?.split('?')[0] ?? null, options: { slice: runs.find((r) => !r.lost)?.slice ?? null, draw: runs.some((r) => r.draw) } });
  writeFileSync(path.join(o.out, 'report.json'), JSON.stringify(summary, null, 1));
  writeFileSync(path.join(o.out, 'REPORT.md'), markdown(summary));
  console.log(`${summary.passed} of ${summary.runs.length} runs passed; ${summary.findings} findings at ${summary.places.length} places; report: ${path.join(o.out, 'REPORT.md')}`);
  return summary.failed ? 1 : 0;
}

/**
 * The command line. `load` gives the scenarios (a spec passes its own). A merge needs none, and loads none: the
 * scenarios import the game's code, and the workflow's Report job has no packages installed (a scenario that
 * imports a game file which imports three ended that job with ERR_MODULE_NOT_FOUND on Dec 19).
 */
export async function main(argv = process.argv.slice(2), load = loadScenarios) {
  const o = options(argv);
  if (o.merge) return merge(o);
  const scenarios = await load();
  if (o.list) {
    if (o.json) console.log(JSON.stringify(scenarios.map((s) => ({ id: s.id, title: s.title, minutes: s.minutes ?? 30, onRequest: Boolean(s.onRequest) }))));
    else for (const s of scenarios) console.log(`${s.id.padEnd(24)} ${s.title}${s.onRequest ? ' (on request)' : ''}`);
    return 0;
  }
  const wanted = o.scenario ? o.scenario.split(',').map((id) => { const s = scenarios.find((s) => s.id === id.trim()); if (!s) throw new Error(`No scenario "${id}" (--list names them)`); return s; }) : defaultScenarios(scenarios);
  const seeds = o.seeds;
  if (!seeds.length || seeds.some((n) => !Number.isInteger(n) || n < 0)) throw new Error('--seeds takes a count (6) or a list (3,7,11)');
  if (!o.url && !o.dist) throw new Error('Give --url ADDRESS or --dist DIR');
  let jobs = planRuns(wanted, seeds, o.skill);
  if (o.shard) jobs = jobs.filter((_, k) => k % o.shard.n === o.shard.k - 1);
  freshRuns(o.out);
  // (the runs this machine owes, before it plays: --merge counts a run of the plan that did not come back as a failed
  // run, and a machine of the workflow with no plan as one, so a machine that stopped early is not a shorter list
  // of runs that passed. A machine with no runs writes its plan too, so the merge can tell it from a lost one)
  writeFileSync(path.join(o.out, 'plan.json'), JSON.stringify({ shard: o.shard, runs: jobs.map(runName) }));
  if (!jobs.length) { console.log('No runs for this shard.'); return 0; }

  let server = null, url = o.url;
  if (o.dist) {
    const { serveDir } = await import(pathToFileURL(path.join(here, '../../../serve-waterfront.mjs')).href);
    server = await serveDir(path.resolve(o.dist), 0);
    url = `http://127.0.0.1:${server.address().port}/`;
  }

  const log = (...words) => console.log(stamp(), ...words);
  log(`${jobs.length} runs (${wanted.length} scenarios, seeds ${seeds.join(' ')}), ${Math.min(o.workers, jobs.length)} at once, on ${url}`);

  const runs = [], started = Date.now();
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(o.workers, jobs.length)) }, async () => {
    for (;;) {
      const job = jobs[next++];
      if (!job) return;
      const run = await playOne(job, o, url, log);
      runs.push(run);
      writeFileSync(path.join(o.out, 'runs', run.name + '.json'), JSON.stringify(run));
      log(`${run.result === 'pass' ? 'PASS' : 'FAIL'} ${run.name}: ${run.simSeconds} s of game in ${run.wallSeconds} s, ${run.findings.length} findings${run.failedSteps.length ? ', failed: ' + run.failedSteps.join('; ') : ''}`);
      // (in the log too: a machine's report is a file of the workflow, its log is read at once)
      for (const c of covered([run]).slice(0, 5)) log(`COVERED ${run.name}: ${coveredLine(c)}`);
    }
  }));
  server?.close();

  runs.sort((a, b) => a.name.localeCompare(b.name));
  const summary = summarize(runs, { url, wallSeconds: +((Date.now() - started) / 1000).toFixed(0), options: { slice: o.slice, maxSpeed: o.maxSpeed, draw: o.draw, gpu: o.gpu, workers: o.workers } });
  writeFileSync(path.join(o.out, 'report.json'), JSON.stringify(summary, null, 1));
  writeFileSync(path.join(o.out, 'REPORT.md'), markdown(summary));
  log(`${summary.passed} of ${summary.runs.length} runs passed; ${summary.findings} findings at ${summary.places.length} places; report: ${path.join(o.out, 'REPORT.md')}`);
  return summary.failed ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().then((code) => process.exit(code), (error) => { console.error(error.stack ?? error); process.exit(2); });
}
