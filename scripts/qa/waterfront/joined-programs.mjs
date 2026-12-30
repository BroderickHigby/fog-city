// The joined pixel texts of the starts (waterfront/load-time/joined-pixels.mjs) give the same pictures. Pass or fail (issue 421, test 21):
// each program of the lists that has its pixel text together with others is drawn beside its own one, with the same random shapes, numbers and
// pictures, in a real browser. Every pixel has to be the same (at most 0.001 apart), nobody may complain, and the texts have to be as few as promised.
// Each switch of a joined text is turned as well, in its programs one after the other until one shows it: most of them have to be seen, or this test
// would not see a wrong one.
//
//   node scripts/qa/waterfront/joined-programs.mjs [ferry,market]     without names all starts (some 7 minutes on 4 cores; ferry alone 2)
//   JOBS=3       pages at once
//   CHIP=metal   on the graphics chip of this computer, not on the software renderer: on a Mac, when the lists or the joining have changed, because the
//                game joins texts on Apple chips only (not yet: ON_APPLE in load-time/early-programs.mjs waits for this run on a Mac, and a pair of first visits)
//   COST=own     says only how long this computer takes to make the programs that the loading photo waits for, one after the other: own or joined
//
// After programs.json was recorded again (program-list.mjs), or when the joining changes.
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { joinPrograms } from '../../../waterfront/load-time/joined-pixels.mjs';
import { listOf } from '../../../waterfront/load-time/program-files.mjs';
import { readPrograms, SWITCH } from '../../../waterfront/load-time/program-list.mjs';

/** Different pixel texts among the programs that the loading photo waits for, at most. */
const MOST = { ferry: 110 }, MOST_ELSEWHERE = 95;
const APART = 1e-3, NOTICED = 0.9, DRAWN = 0.05, { CHIP, COST } = process.env, JOBS = COST ? 1 : Number(process.env.JOBS) || 3;

const all = JSON.parse(readFileSync(new URL('../../../waterfront/load-time/programs.json', import.meta.url), 'utf8')), starts = process.argv[2]?.split(',') ?? Object.keys(all.starts);
const page = readFileSync(new URL('./joined-programs.page.js', import.meta.url), 'utf8').replace(/^(\/\/.*\n)+/, '');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--ignore-gpu-blocklist', ...(CHIP ? [`--use-angle=${CHIP}`] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])] });
let failed = false;
try {
  const said = [], pages = await Promise.all(Array.from({ length: JOBS }, async () => {
    const tab = await browser.newPage();
    tab.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall/.test(m.text())) said.push(m.text().slice(0, 200)); });
    await tab.evaluate(`(${page})(${JSON.stringify(SWITCH)})`);
    return tab;
  }));
  const chip = await pages[0].evaluate(() => window.__graphicsChip);
  console.log(`${browser.version()}, ${chip}`);
  if (CHIP && /swiftshader|llvmpipe|software/i.test(chip)) throw new Error('no graphics chip draws here');
  for (const start of starts) {
    const from = Date.now(), list = listOf(all, start), programs = joinPrograms(readPrograms(list), { photo: list.photo }), its = programs.filter((p) => p.made), results = [];
    if (COST) {
      const made = programs.slice(0, list.photo).map(({ vertex, pixel, first, made }) => (made && COST === 'joined' ? { ...made, first } : { vertex, pixel, first }));
      const times = await pages[0].evaluate((made) => window.__makePrograms(made), made), slow = [...times].sort((a, b) => b - a);
      console.log(`${start}, ${COST} texts: ${made.length} programs with ${new Set(made.map(({ pixel }) => pixel)).size} pixel texts in ${(times.reduce((a, b) => a + b, 0) / 1000).toFixed(2)} s, the slowest ${slow.slice(0, 5).map((ms) => Math.round(ms)).join(', ')} ms`);
      continue;
    }
    const met = new Map(); // (joined pixel text -> the switches it has, and those that were seen)
    const texts = new Set(programs.slice(0, list.photo).map((p) => (p.made ?? p).pixel)).size, most = MOST[start] ?? MOST_ELSEWHERE;
    let next = 0;
    await Promise.all(pages.map(async (tab) => {
      while (next < its.length) {
        const i = next++, { vertex, pixel, first, made } = its[i];
        if (!met.has(made.pixel)) met.set(made.pixel, { has: new Set(), seen: new Set() });
        const switches = met.get(made.pixel);
        results[i] = await tab.evaluate((pair) => window.__comparePrograms(pair), { vertex, pixel, first, made, met: [...switches.seen] });
        for (const n of results[i].turned) switches.has.add(n);
        for (const n of results[i].noticed) switches.seen.add(n);
      }
    }));
    const wrong = results.map((r, i) => [i, r]).filter(([, r]) => r.why || r.most > APART), sum = (what) => [...met.values()].reduce((n, switches) => n + switches[what].size, 0), empty = results.filter((r) => !r.why && r.drawn < DRAWN).length;
    const bad = [...wrong.slice(0, 5).map(([i, r]) => `program ${programs.indexOf(its[i])} of the list: ${r.why ?? `${r.most} apart`}`), ...(texts > most ? [`${texts} pixel texts for the loading photo, ${most} at most`] : []),
      ...(sum('seen') < NOTICED * sum('has') ? ['a turned switch is seen too seldom'] : []), ...(empty > its.length / 10 ? [`${empty} programs drew nothing`] : []), ...said.splice(0).slice(0, 5)];
    failed ||= bad.length > 0;
    console.log(`${bad.length ? 'FAIL' : 'pass'} ${start}: ${its.length} of ${programs.length} programs in ${met.size} joined texts, ${wrong.length} differ from their own ones (at most ${Math.max(0, ...results.filter((r) => !r.why).map((r) => r.most))} apart); the photo waits for ${texts} pixel texts; ${sum('seen')} of ${sum('has')} turned switches were seen; ${Math.round((Date.now() - from) / 1000)} s`);
    for (const line of bad) console.log(`     ${line}`);
  }
} finally { await browser.close(); }
process.exitCode = failed ? 1 : 0;
