#!/usr/bin/env node
// The highest memory a build of the game reaches in Safari's engine (Playwright's WebKit on Linux).
//   node scripts/qa/waterfront/webkit-memory.mjs visit <built dir> <result.json> <name>    one visit (needs a screen: xvfb-run)
//   node scripts/qa/waterfront/webkit-memory.mjs verdict <dir with the results>             the change against main
// WebKit looks at a page's memory every 30 s and ends the page when it is over 8,192 MB on a computer with 16 GB.
// A visit can therefore pass by luck with a page over the limit: read the highest memory, not the color of the visit.
// Run by .github/workflows/waterfront-memory.yml; the rule is in docs/quality.md.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export const LIMIT_MB = 8192;
/** Two visits to one build differ by about this much (measured on GitHub's machines, December 2026). */
export const SPREAD_MB = 200;

/** Memory in MB of the largest page process in the output of `ps -eo rss=,comm=`. */
export function largestPage(ps) {
  const sizes = ps.split('\n').map(line => /^\s*(\d+)\s+(?:WebKit|WPE)WebProces/.exec(line)).filter(Boolean).map(m => +m[1]);
  return Math.floor(Math.max(0, ...sizes) / 1024);
}

/** WebKit's own message when it ends a page for its memory (the spelling is WebKit's). */
export const endedForMemory = line => /Unable to shrink memory footprint.*kill thres/.test(line);

const middle = list => { const s = [...list].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

/**
 * results: [{ build: 'change' | 'main', peakMB, ended, finished }]. A visit counts when it finished, or when WebKit
 * ended its page: a visit that stopped early for another reason says nothing about the highest memory.
 */
export function verdict(results) {
  const of = build => results.filter(r => r.build === build);
  const counts = build => of(build).filter(r => r.finished || r.ended);
  const change = counts('change'), main = counts('main');
  const enough = build => counts(build).length * 2 > of(build).length;
  if (!enough('change') || !enough('main')) return { ok: false, text: 'Not enough visits reached the end. Start the measurement again.' };
  const over = list => list.some(r => r.ended || r.peakMB > LIMIT_MB);
  if (!over(change)) return { ok: true, text: `The change stays under ${LIMIT_MB} MB.` };
  const more = Math.round(middle(change.map(r => r.peakMB)) - middle(main.map(r => r.peakMB)));
  if (!over(main)) return { ok: false, text: `The change goes over ${LIMIT_MB} MB and main does not.` };
  if (more > SPREAD_MB) return { ok: false, text: `Main is already over ${LIMIT_MB} MB, and the change adds ${more} MB to it.` };
  return { ok: true, text: `Main is already over ${LIMIT_MB} MB, and the change does not add to it (difference ${more} MB; two visits to one build differ by about ${SPREAD_MB} MB).` };
}

export function table(results) {
  const rows = [...results].sort((a, b) => a.build.localeCompare(b.build) || a.visit - b.visit)
    .map(r => `| ${r.build} | ${r.commit ?? ''} | ${r.peakMB} | ${r.ended ? 'WebKit ended the page' : r.finished ? 'finished' : 'stopped early, does not count'} |`);
  return ['| Build | Commit | Highest memory (MB) | Visit |', '|---|---|---|---|', ...rows].join('\n');
}

async function visit(dir, out, name) {
  const { serveDir } = await import('../../serve-waterfront.mjs');
  // (.glb and .bin go compressed too, as on the public host)
  const server = await serveDir(dir, 5200, { compress: /\.(html|js|mjs|css|json|map|svg|txt|glb|bin)$/ });
  let peakMB = 0, ended = false;
  // MEASUREMENT ONLY: which kind of memory grows, every 10 s (from /proc/<page>/smaps)
  const began = Date.now(); let looks = 0;
  const kinds = () => {
    const line = execFileSync('ps', ['-eo', 'pid=,rss=,comm='], { encoding: 'utf8' }).split('\n').map(l => /^\s*(\d+)\s+(\d+)\s+(?:WebKit|WPE)WebProces/.exec(l)).filter(Boolean).sort((a, b) => b[2] - a[2])[0];
    if (!line) return;
    const sum = {}; let kind = '', size = 0, name = '', perms = '', at = 0n;
    for (const l of readFileSync('/proc/' + line[1] + '/smaps', 'utf8').split('\n')) {
      const h = /^([0-9a-f]+)-([0-9a-f]+) (\S+) \S+ \S+ \S+\s*(.*)$/.exec(l);
      if (h) { at = BigInt('0x' + h[1]); size = Number(BigInt('0x' + h[2]) - at) / 1048576; perms = h[3]; name = h[4]; continue; }
      const r = /^Rss:\s+(\d+)/.exec(l); if (!r || +r[1] === 0) continue;
      kind = name.startsWith('[heap') ? 'heap' : name.startsWith('[anon:') ? name : name && !name.startsWith('[') ? (/llvm|gallium|dri|GL/i.test(name) ? 'file-gl' : /memfd|shm|dev/.test(name) ? 'shared' : 'file')
        : perms.includes('x') ? 'anon-code' : size > 4096 ? 'anon-huge-region' : at % 67108864n === 0n && size <= 64 ? 'anon-arena' : size >= 32 ? 'anon-32M+' : size >= 1 ? 'anon-1-32M' : 'anon-small';
      sum[kind] = (sum[kind] ?? 0) + +r[1];
    }
    console.log('KINDS ' + Math.round((Date.now() - began) / 1000) + ' ' + Math.round(line[2] / 1024) + ' ' + JSON.stringify(Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, Math.round(v / 1024)]).filter(e => e[1] > 4).sort((a, b) => b[1] - a[1]))));
  };
  const look = () => { peakMB = Math.max(peakMB, largestPage(execFileSync('ps', ['-eo', 'rss=,comm='], { encoding: 'utf8' }))); if (looks++ % 2 === 0) try { kinds(); } catch (error) { console.log('KINDS failed ' + error.message); } };
  const timer = setInterval(look, 5000);
  const smoke = fileURLToPath(new URL('smoke.mjs', import.meta.url));
  // DEBUG: Playwright passes on WebKit's own messages only then. Else a page ended for its memory looks like a page
  // that gives no answer.
  // bgLoad=0: the city loads at the press of Play, not behind the menu. A copy on the same machine loads so fast that the
  // visit could not tell the menu from the game. The city and its memory are the same.
  const child = spawn(process.execPath, [smoke, 'http://127.0.0.1:5200/?bgLoad=0', path.join(path.dirname(out), 'pictures'), 'webkit'], {
    env: { ...process.env, DEBUG: 'pw:browser', SMOKE_HEADED: '1', SMOKE_PLAYERS: '1', SMOKE_VIEWPORT: '960x600', SMOKE_REST_MS: '420000' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const stream of [child.stdout, child.stderr]) createInterface({ input: stream }).on('line', line => {
    if (endedForMemory(line)) ended = true;
    console.log(line.slice(0, 400));
  });
  const code = await new Promise(done => child.on('close', done));
  clearInterval(timer);
  server.close(); server.closeAllConnections?.();
  const [build, number, commit] = name.split(':');
  const result = { build, visit: +number, commit, peakMB, ended, finished: code === 0 };
  writeFileSync(out, JSON.stringify(result));
  console.log(`HIGHEST MEMORY ${JSON.stringify(result)}`);
  if (!peakMB) { console.error('No WebKit page was seen: nothing was measured.'); process.exitCode = 1; }
}

function report(dir) {
  const results = readdirSync(dir, { recursive: true }).filter(f => f.endsWith('.json')).map(f => JSON.parse(readFileSync(path.join(dir, f), 'utf8')));
  const { ok, text } = verdict(results);
  const page = `${table(results)}\n\n**${text}**\n`;
  console.log(page);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, page);
  if (!ok) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [what, ...rest] = process.argv.slice(2);
  if (what === 'visit') await visit(...rest);
  else if (what === 'verdict') report(...rest);
  else { console.error('Say "visit" or "verdict" (see the top of this file).'); process.exitCode = 2; }
}
