#!/usr/bin/env node
// Is what the owner likes still as good as it was? The keep list (GitHub issue 529, keep-list.mjs) for two copies of the game.
//
//   node scripts/qa/waterfront/playthrough/keep.mjs list                     the lines, who measures them, who repairs them
//   node scripts/qa/waterfront/playthrough/keep.mjs robots [quick|looks]     their scenarios, for run.mjs --scenario
//   node scripts/qa/waterfront/playthrough/keep.mjs numbers RUN[,RUN...]     the numbers of a copy, for keep-numbers.json
//   node scripts/qa/waterfront/playthrough/keep.mjs compare BEFORE AFTER [--out DIR]
//
// RUN, BEFORE and AFTER are folders that run.mjs wrote (--out); BEFORE can also be a file of numbers. compare prints one line for
// each number and names the lines that got worse, with the thread that repairs them. With --out it writes keep.md, and a picture
// for each line that is judged by eye: the same places, the copy before on the left. Exit code 1: a line got worse. 2: no answer.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KEEP, LOOKS, QUICK, compare, keep, kept, measure } from './keep-list.mjs';
import { launchBrowser } from './session.mjs';
import { taskLine } from './tasks.mjs';

/** The records of the runs in one or more folders. */
export function records(folders) {
  const out = [];
  for (const folder of folders.split(',').filter(Boolean)) {
    const runs = path.join(folder, 'runs');
    if (!existsSync(runs)) throw new Error(`No runs in ${folder}`);
    for (const file of readdirSync(runs).filter((f) => f.endsWith('.json')).sort()) out.push(JSON.parse(readFileSync(path.join(runs, file), 'utf8')));
  }
  return out;
}
/** What a copy did: from a file of numbers, or from its runs. */
const measured = (where) => (where.endsWith('.json') && existsSync(where) && statSync(where).isFile() ? kept(JSON.parse(readFileSync(where, 'utf8'))) : measure(records(where)));
/** The file of a picture that a robot took, in any of the folders. */
function picture(folders, scenario, name) {
  for (const folder of folders.split(',').filter(Boolean)) {
    const dir = path.join(folder, 'pictures'), file = existsSync(dir) ? readdirSync(dir).find((f) => f.startsWith(`${scenario}-s`) && f.endsWith(`-${name}.jpg`)) : null;
    if (file) return path.join(dir, file);
  }
  return null;
}

const shown = (v) => (v === undefined ? 'none' : +v.toFixed(2));
/** The answer in words: a table, and the lines that got worse. */
export function report(rows, looks = []) {
  const bad = [...new Map(rows.filter((r) => r.bad).map((r) => [r.line, r.what]))];
  const out = ['| Line | What | Before | Now | |', '|---|---|---|---|---|'];
  for (const r of rows) out.push(`| ${r.line} ${r.what} | ${r.name}${r.key ? ` (${r.key})` : ''} | ${r.key === null ? '' : shown(r.was)} | ${r.key === null ? '' : shown(r.now)} | ${r.bad ? `**WORSE**: ${r.bad}` : 'good'} |`);
  for (const l of looks) out.push(`| ${l.line} ${l.what} | ${l.name} | picture | ${l.file ?? 'picture'} | ${l.missing ?? `look at it (${l.changed} of 255 changed)`} |`);
  out.push('', bad.length ? `${bad.length} ${bad.length > 1 ? 'lines' : 'line'} of the keep list got worse:` : 'Every measured line of the keep list is as good as before.');
  for (const [line] of bad) out.push(`- ${taskLine(`keep ${line}`)}`);
  return out.join('\n');
}

/** For each line that is judged by eye: its places side by side in one picture, and how far they are apart (0 to 255). */
async function sideBySide(before, after, out) {
  const browser = await launchBrowser(), looks = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1940, height: 1000 } }), data = (file) => `data:image/jpeg;base64,${readFileSync(file).toString('base64')}`;
    for (const { line, what, scenario, pictured = scenario, pictures = [] } of KEEP) {
      const pairs = pictures.map((name) => ({ name, was: picture(before, pictured, name), now: picture(after, pictured, name) })).filter((p) => p.was || p.now);
      if (!pairs.length) continue;
      const file = `line-${String(line).padStart(2, '0')}.jpg`;
      await page.setContent('<style>body{margin:0;background:#1b1b1b;color:#ffd24a;font:15px sans-serif}div{display:grid;grid-template-columns:960px 960px;gap:4px 20px}img{width:960px;display:block}</style>'
        + `<div>${pairs.map((p) => [['before', p.was], ['now', p.now]].map(([side, f]) => `<figure style="margin:0"><figcaption>${line} ${what}: ${p.name}, ${side}</figcaption>${f ? `<img data-of="${p.name}" src="${data(f)}">` : 'no picture'}</figure>`).join('')).join('')}</div>`);
      await page.waitForFunction(() => [...document.images].every((i) => i.complete));
      for (const p of pairs) {
        const changed = p.was && p.now ? await page.evaluate((name) => {
          // (both at a sixteenth of their size: leaves and people that moved a little count for little)
          const [a, b] = [...document.querySelectorAll(`img[data-of="${name}"]`)].map((img) => {
            const c = document.createElement('canvas'); c.width = 80; c.height = 45;
            const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, 80, 45);
            return g.getImageData(0, 0, 80, 45).data;
          });
          let sum = 0;
          for (let k = 0; k < a.length; k++) if (k % 4 < 3) sum += Math.abs(a[k] - b[k]);
          return +(sum / (a.length * .75)).toFixed(1);
        }, p.name) : null;
        looks.push({ line, what, name: p.name, file, changed, ...(p.was ? {} : { missing: 'new, no picture before' }), ...(p.now ? {} : { missing: 'no picture any more' }) });
      }
      await page.screenshot({ path: path.join(out, file), type: 'jpeg', quality: 85, fullPage: true });
    }
  } finally { await browser.close(); }
  return looks;
}

async function main(argv) {
  const [command, ...rest] = argv, at = rest.indexOf('--out'), out = at < 0 ? null : rest.splice(at, 2)[1];
  if (command === 'list') {
    for (const l of KEEP) console.log(`${l.line}. ${l.what}: ${l.scenario ?? l.test}${l.pictures ? `, ${l.pictures.length} pictures` : ''}; ${taskLine(`keep ${l.line}`)}`);
  } else if (command === 'robots') {
    console.log((rest[0] === 'quick' ? QUICK : rest[0] === 'looks' ? LOOKS : [...QUICK, ...LOOKS]).join(','));
  } else if (command === 'numbers' && rest.length === 1) {
    console.log(JSON.stringify({ made: new Date().toISOString().slice(0, 10), lines: keep(measure(records(rest[0]))) }, null, 2));
  } else if (command === 'compare' && rest.length === 2) {
    const [before, after] = rest, rows = compare(measured(before), measured(after));
    let looks = [];
    if (out) { mkdirSync(out, { recursive: true }); looks = before.endsWith('.json') ? [] : await sideBySide(before, after, out); }
    if (!rows.length && !looks.length) throw new Error(`No robot of the keep list played in ${after}`);
    const text = report(rows, looks);
    console.log(text);
    if (out) writeFileSync(path.join(out, 'keep.md'), text + '\n');
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## The keep list\n\n${text}\n`);
    if (rows.some((r) => r.bad)) process.exitCode = 1;
  } else throw new Error('keep.mjs list | robots [quick|looks] | numbers RUN | compare BEFORE AFTER [--out DIR]');
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 2; });
