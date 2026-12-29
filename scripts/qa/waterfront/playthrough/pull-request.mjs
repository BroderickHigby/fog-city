#!/usr/bin/env node
// The scenarios a pull request plays (.github/workflows/waterfront-playthrough.yml):
//
//   git diff --name-only HEAD^1 HEAD | node scripts/qa/waterfront/playthrough/pull-request.mjs
//
// prints their ids, comma separated, for run.mjs --scenario. The whole list is 17 hours of machine time. On
// 2026-12-24 two of them (one for a pull request that changed two lines of a scenario) held 11 of GitHub's 40
// machines for hours, and the checks of every other pull request waited behind them. So a pull request plays
// some runs of each scenario file it changes and one run of each kind of play; the night plays the whole list on main.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultScenarios, scenarioFiles } from './run.mjs';

/** The runs of a pull request: 8 for each of its 3 machines, which is about an hour. */
export const PULL_REQUEST_RUNS = 24;
/** One of each kind of play: a change to the driver, the runner or the game shows here first. */
export const EACH_KIND = ['golden-path', 'fares-marina', 'ride-ferry', 'shift-last-fare', 'race-north', 'race-pad', 'race-dax', 'presidio-run',
  'touch-presidio-run-phone-landscape', 'touch-fares-north-beach', 'keys-fares-mission', 'menu-pause-keys', 'foot-fare-aboard',
  'water-marina-fast-rider', 'recover-ferry', 'starts-1-of-6', 'whole-game', 'first-visit'];

/**
 * The ids for a pull request that changes the files `changed` (paths in the repository). `files`: scenarioFiles().
 * The changed scenario files (a page script `x.page.js` counts as `x.mjs`) come by turns, one run of each and then
 * the next one of each, up to the runs that EACH_KIND leaves; EACH_KIND fills the rest. A scenario that plays only
 * on request is never in the list.
 */
export function pullRequestScenarios(changed, files) {
  const names = new Set(changed.map((f) => /(?:^|\/)playthrough\/scenarios\/([\w-]+)\.(?:page\.js|mjs)$/.exec(f.trim())?.[1]).filter(Boolean));
  const own = files.filter(([file]) => names.has(file.replace(/\.mjs$/, ''))).map(([, list]) => defaultScenarios(list).map((s) => s.id));
  const ids = new Set();
  for (let k = 0; k < Math.max(0, ...own.map((list) => list.length)); k++) for (const list of own) {
    if (k < list.length && ids.size < PULL_REQUEST_RUNS - EACH_KIND.length) ids.add(list[k]);
  }
  for (const id of EACH_KIND) ids.add(id);
  // (a run of EACH_KIND that was picked already leaves room for one more of the changed files)
  for (let k = 0; k < Math.max(0, ...own.map((list) => list.length)); k++) for (const list of own) {
    if (k < list.length && ids.size < PULL_REQUEST_RUNS) ids.add(list[k]);
  }
  return [...ids];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  let text = '';
  for await (const part of process.stdin) text += part;
  console.log(pullRequestScenarios(text.split('\n'), await scenarioFiles()).join(','));
}
