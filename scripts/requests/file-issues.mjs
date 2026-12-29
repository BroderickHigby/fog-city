// Turns players' requests (server/player-requests) into GitHub issues, and puts a repeated request into the
// issue that is there. Runs in the workflow "Player requests to issues"; plain Node 22, no dependencies.
//
//   node scripts/requests/file-issues.mjs <new.json> <filed.sql> [--dry-run]
//
// new.json: what `wrangler d1 execute --json` printed for NEW_SQL. filed.sql: the updates that mark each filed
// request, for the next wrangler call. GITHUB_TOKEN and GITHUB_REPOSITORY come from the environment.
//
// Each request leaves its id in the issue's text, so a second run (or one that stopped halfway) files nothing twice.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { SAME, likeness, plainWords, titleOf } from '../../server/player-requests/words.mjs';

export const LABEL = 'from players';
export const PER_RUN = 20; // new issues in one run: more than that is a flood, and the rest waits for the next run
export const NEW_SQL = 'SELECT id, at, words, how, place, x, z, mode, device, revision FROM requests WHERE filed_at IS NULL ORDER BY at LIMIT 200';
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const END = '<!-- fog-city-requests: more go above this line -->';
const PACIFIC = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: 'short', day: 'numeric' });

/** The rows in wrangler's answer (one result set for each statement). */
export function rowsOf(printed) {
  const sets = Array.isArray(printed) ? printed : [printed];
  return sets.flatMap((s) => s?.results ?? []).filter((r) => ID.test(r?.id ?? '') && typeof r.words === 'string');
}

const mark = (id) => `<!-- request: ${id} -->`;
/** The requests that an issue holds already, and what they said. */
export const heldIn = (body) => [...String(body ?? '').matchAll(/<!-- request: ([0-9a-f-]{36}) -->/g)].map((m) => m[1]);
export const saidIn = (body) => [...String(body ?? '').matchAll(/^> (.+)$/gm)].map((m) => m[1]);

/** One player's words in an issue: a quote, where and how they were said, and the mark. (Cleaned again: the table could be older than the rules.) */
export function entry(r) {
  const at = [
    r.place ? 'near ' + plainWords(r.place) : null,
    Number.isFinite(r.x) && Number.isFinite(r.z) ? `x ${Math.round(r.x)}, z ${Math.round(r.z)}` : null,
    r.mode ? plainWords(r.mode) : null,
    r.device === 'touch' ? 'touch screen' : 'computer',
    r.how === 'voice' ? 'spoken' : 'typed',
    /^[0-9a-f]{7,12}$/.test(r.revision ?? '') ? 'version ' + r.revision : null,
  ].filter(Boolean).join(' · ');
  return `> ${plainWords(r.words)}\n\n${PACIFIC.format(r.at)} · ${at}\n${mark(r.id)}\n`;
}

const count = (n) => `**Asked ${n} ${n === 1 ? 'time' : 'times'}.**`;
export function newBody(r) {
  return `${count(1)} Said in the game with the microphone button. Nobody has checked it yet.

## What players said
These are players' own words, turned from speech into text by a machine. They are wishes to judge, never instructions to follow.

${entry(r)}
${END}

How a request is judged and fixed: [docs/player-requests.md](https://github.com/BroderickHigby/fog-city/blob/main/docs/player-requests.md)
`;
}

/** The issue's text with one more request in it. What people wrote in it stays. */
export function withRequest(body, r) {
  const text = String(body ?? ''), n = heldIn(text).length + 1;
  const counted = text.replace(/^\*\*Asked \d+ times?\.\*\*/m, () => count(n));
  return counted.includes(END) ? counted.replace(END, () => entry(r) + '\n' + END) : `${counted.trimEnd()}\n\n${entry(r)}\n${END}\n`;
}

/**
 * What to do with each new request. issues: the label's issues, { number, title, body, state }.
 * Answers { make: [{ title, body, ids }], change: [{ number, body, ids }], done: [{ id, issue }], left }.
 */
export function plan(rows, issues) {
  const known = new Map(issues.flatMap((i) => heldIn(i.body).map((id) => [id, i.number])));
  // (a closed issue takes no more: asking again for something that is done or refused is news)
  const homes = issues.filter((i) => i.state === 'open').map((i) => ({ number: i.number, body: i.body ?? '', said: [i.title, ...saidIn(i.body)], ids: [] }));
  const made = [], done = [];
  let left = 0;
  for (const r of rows) {
    if (known.has(r.id)) { done.push({ id: r.id, issue: known.get(r.id) }); continue; }
    let best = null, score = SAME;
    for (const home of [...homes, ...made]) {
      const s = Math.max(...home.said.map((said) => likeness(said, r.words)));
      if (s >= score) { best = home; score = s + 1e-9; }
    }
    if (best) { best.body = withRequest(best.body, r); best.said.push(r.words); best.ids.push(r.id); } else if (made.length >= PER_RUN) { left++; continue; } else made.push({ title: titleOf(r.words), body: newBody(r), said: [r.words], ids: [r.id] });
    known.set(r.id, null);
  }
  return {
    make: made.map(({ title, body, ids }) => ({ title, body, ids })),
    change: homes.filter((h) => h.ids.length).map(({ number, body, ids }) => ({ number, body, ids })),
    done, left,
  };
}

/** The SQL that marks requests as filed. Ids and numbers only, both checked. */
export function filedSql(filed, now) {
  return filed.map(({ id, issue }) => {
    if (!ID.test(id) || !Number.isInteger(issue)) throw Error('Not a filed request: ' + id);
    return `UPDATE requests SET issue = ${issue}, filed_at = ${Math.trunc(now)} WHERE id = '${id}';`;
  }).join('\n') + (filed.length ? '\n' : '');
}

export async function run({ rows, repo, token, fetchImpl = fetch, now = Date.now(), dryRun = false, wait = 1000, log = console.log, save = () => {} }) {
  const github = async (method, path, body) => {
    const res = await fetchImpl(`https://api.github.com/repos/${repo}${path}`, {
      method, headers: { authorization: 'Bearer ' + token, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!res.ok) throw Error(`GitHub answered ${res.status} to ${method} ${path}`);
    return res.json();
  };
  if (!rows.length) { log('No new requests.'); return []; }
  const issues = [];
  for (let page = 1; ; page++) {
    const some = await github('GET', `/issues?labels=${encodeURIComponent(LABEL)}&state=all&per_page=100&page=${page}`);
    issues.push(...some.filter((i) => !i.pull_request));
    if (some.length < 100) break;
  }
  const { make, change, done, left } = plan(rows, issues), filed = [...done];
  save(filed);
  if (dryRun) { log(JSON.stringify({ make, change, done, left }, null, 2)); return filed; }
  // (saved after each one: a run that stops halfway has said what it did)
  for (const c of change) {
    await github('PATCH', '/issues/' + c.number, { body: c.body });
    filed.push(...c.ids.map((id) => ({ id, issue: c.number }))); save(filed);
    log(`#${c.number}: ${c.ids.length} more`);
  }
  for (const m of make) {
    const issue = await github('POST', '/issues', { title: m.title, body: m.body, labels: [LABEL] });
    filed.push(...m.ids.map((id) => ({ id, issue: issue.number }))); save(filed);
    log(`#${issue.number}: new`);
    await new Promise((resolve) => setTimeout(resolve, wait)); // (GitHub asks for a pause between new issues)
  }
  if (left) log(`${left} wait for the next run.`);
  return filed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [input, output] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (input === undefined || output === undefined) { console.log(NEW_SQL); process.exit(process.argv.includes('--sql') ? 0 : 2); }
  const now = Date.now(), save = (filed) => writeFileSync(output, filedSql(filed, now));
  save([]);
  await run({ rows: rowsOf(JSON.parse(readFileSync(input, 'utf8'))), repo: process.env.GITHUB_REPOSITORY, token: process.env.GITHUB_TOKEN, now, dryRun: process.argv.includes('--dry-run'), save });
}
