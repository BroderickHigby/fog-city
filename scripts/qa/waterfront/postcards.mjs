#!/usr/bin/env node
// Postcard regression check: about 30 fixed cameras across the city, captured after a change and
// compared with the accepted baseline, so a change shows at once in a place nobody looked at.
// Guide: docs/postcards.md.
//
//   node scripts/qa/waterfront/postcards.mjs capture --url http://127.0.0.1:<port>/waterfront/ --out <dir>
//   node scripts/qa/waterfront/postcards.mjs compare --baseline <dir> --candidate <dir> --out <dir>
//   node scripts/qa/waterfront/postcards.mjs accept  --candidate <dir>
//   node scripts/qa/waterfront/postcards.mjs run     --url <game url> --out <dir>   (capture to <out>/candidate, compare to <out>/compare)
//
// Options:
//   --views <file>     the camera list (default: postcards.json beside this script)
//   --only id,id       capture only these views
//   --jobs <n>         pages loading at once in the one browser (default 2)
//   --per-page <n>     views shot in one page load, moved with the game's reviewPose() hook (default 8; 1 = a fresh page for each view)
//   --baseline <dir>   default ~/workspace/ai-output/fog-city-postcards/baseline
//   --game <dir>       accept: the game folder whose change list goes into baseline.json (default: the current folder)
//   --changes <file>   accept: a saved change list (for example `git status --porcelain` of the game at capture time)
//   --note <text>      accept: a note kept in baseline.json
//   --no-hold          capture without the postcard hold (to see what moves)
// compare (and run) exit 1 when a view is "much changed" or "missing content", or a view is over the
// triangle budget (3,000,000), so that the check can gate an apply. Exit 2: wrong arguments or a failed step.
import path from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { capture } from './postcards/capture.mjs';
import { compareDirs } from './postcards/compare.mjs';
import { accept } from './postcards/accept.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_BASELINE = path.join(homedir(), 'workspace', 'ai-output', 'fog-city-postcards', 'baseline');
const [command, ...rest] = process.argv.slice(2);
const opt = (name, fallback) => { const i = rest.indexOf('--' + name); return i >= 0 ? rest[i + 1] : fallback; };
const flag = (name) => rest.includes('--' + name);
const fail = (message) => { console.error(`postcards ${command ?? ''}: ${message}`); process.exit(2); };
const need = (name) => { const v = opt(name); if (!v) fail(`--${name} is required`); return path.resolve(v); };

async function doCapture(out) {
  const url = opt('url') ?? fail('--url is required');
  const m = await capture({ url, out, views: path.resolve(opt('views', path.join(HERE, 'postcards.json'))),
    only: opt('only')?.split(','), jobs: Number(opt('jobs', 2)), perPage: Number(opt('per-page', 8)), hold: !flag('no-hold') });
  const failed = Object.entries(m.views).filter(([, v]) => v.error).map(([id]) => id);
  console.log(`captured ${Object.keys(m.views).length - failed.length} of ${Object.keys(m.views).length} views in ${m.seconds} s -> ${out}${failed.length ? '; failed: ' + failed.join(', ') : ''}`);
  return m;
}

function doCompare(baseline, candidate, out) {
  const t0 = Date.now();
  const { results, exitCode, counts, sheet, all } = compareDirs({ baseline, candidate, out });
  for (const r of results) {
    const share = Number.isFinite(r.share) ? (100 * r.share).toFixed(3).padStart(7) + ' %' : '      -  ';
    console.log(`${r.id.padEnd(26)} ${r.verdict.padEnd(16)} ${share}  ${(r.reasons ?? []).join('; ')}`);
  }
  console.log(`${exitCode ? 'FAIL' : 'PASS'}: ` + Object.entries(counts).filter(([, n]) => n).map(([v, n]) => `${n} ${v}`).join(', ')
    + ` (${((Date.now() - t0) / 1000).toFixed(1)} s). Report: ${path.join(out, 'report.md')}  Sheets: ${sheet}  ${all}`);
  return exitCode;
}

try {
  if (command === 'capture') await doCapture(need('out'));
  else if (command === 'compare') process.exitCode = doCompare(need('baseline'), need('candidate'), need('out'));
  else if (command === 'accept') {
    const baseline = path.resolve(opt('baseline', DEFAULT_BASELINE));
    const r = accept({ candidate: need('candidate'), baseline, game: path.resolve(opt('game', process.cwd())), changes: opt('changes') ? path.resolve(opt('changes')) : null, note: opt('note') ?? null });
    console.log(`accepted ${r.views} views as the baseline in ${baseline} (${r.acceptedAt}; game ${r.game.commit ? r.game.commit.slice(0, 8) + ', ' + (r.game.changes?.length ?? 0) + ' changed files' : r.game.fingerprint ? 'fingerprint ' + r.game.fingerprint.sha256.slice(0, 12) : 'unknown'})`);
  } else if (command === 'run') {
    const out = need('out'), t0 = Date.now();
    await doCapture(path.join(out, 'candidate'));
    process.exitCode = doCompare(path.resolve(opt('baseline', DEFAULT_BASELINE)), path.join(out, 'candidate'), path.join(out, 'compare'));
    console.log(`run: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  } else fail('usage: postcards.mjs capture|compare|accept|run (see the header of this file)');
} catch (error) {
  console.error(error.stack ?? error);
  process.exit(2);
}
