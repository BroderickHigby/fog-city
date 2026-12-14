// The owner's review of player reports on the two game servers (the multiplayer rooms and the
// leaderboard): list the open reports, newest first, and act on one. Plain Node 22, no dependencies.
//
//   node scripts/moderation/reports.mjs                        open reports on both servers (pnpm moderation)
//   node scripts/moderation/reports.mjs mp | board             one server's reports
//   node scripts/moderation/reports.mjs mp ban <id or pid>     also unban, reset-name, unlock, dismiss
//   node scripts/moderation/reports.mjs board delete <player id>   also reset-name, dismiss; --name <name> for the id
//   --json prints the servers' raw answers; --limit <n> (1 to 500, default 100) asks for more.
//
// The admin tokens come from the environment only: MP_ADMIN_TOKEN and BOARD_ADMIN_TOKEN, each the
// server's ADMIN_TOKEN secret. They are never read from arguments, never printed (any copy in an
// answer or an error is masked) and never written to a file. MP_URL and BOARD_URL point the tool
// at other servers; a token goes over https only, or plain http to this machine.
import { pathToFileURL } from 'node:url';

export const DEFAULT_URLS = Object.freeze({
  mp: 'https://fog-city-mp.broderickhigby.workers.dev',
  board: 'https://fog-city-board.broderickhigby.workers.dev',
});

const SERVERS = Object.freeze({
  mp: { key: 'mp', label: 'Multiplayer', tokenVar: 'MP_ADMIN_TOKEN', urlVar: 'MP_URL', list: '/mp/admin/reports', moderate: '/mp/admin/moderate',
    actions: ['ban', 'unban', 'reset-name', 'unlock', 'dismiss'], handle: '<pid>' },
  board: { key: 'board', label: 'Board', tokenVar: 'BOARD_ADMIN_TOKEN', urlVar: 'BOARD_URL', list: '/admin/reports', moderate: '/admin/moderate',
    actions: ['reset-name', 'delete', 'dismiss'], handle: '<player id>' },
});
const MIN_TOKEN = 24; // both servers refuse a shorter admin token
const TIMEOUT_MS = 20_000;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

export const HELP = `Fog City player reports: list the open reports on the game servers and act on them.

  pnpm moderation                           open reports on both servers, newest first
  pnpm moderation mp                        only the multiplayer server (or: board)
  pnpm moderation mp ban <pid>              also unban, reset-name, unlock, dismiss
  pnpm moderation board delete <player id>  also reset-name, dismiss; --name <name> for the id

dismiss closes the reports about that player, so they leave the list. The other actions keep them.
unlock lets a multiplayer driver whose name is locked (three automatic resets) choose a name again.

Options: --json prints the servers' raw answers. --limit <n> asks for up to n (1 to 500, default 100).
Environment: MP_ADMIN_TOKEN and BOARD_ADMIN_TOKEN, each server's ADMIN_TOKEN secret (a server with
no token is skipped). MP_URL and BOARD_URL default to the hosted servers.
`;

// ------------------------------------------------------------------------------------ formatting
const PACIFIC = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: 'short', day: 'numeric',
  hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });

/** A time (epoch ms) in Pacific time, such as "Dec 14, 2026, 3:04 PM PST". */
export function pacific(ms) {
  return Number.isFinite(ms) ? PACIFIC.format(ms).replace(/[\u00a0\u202f]/g, ' ') : 'unknown';
}

/**
 * Text from a server, safe to print in a terminal: control characters, line breaks and direction
 * overrides become "?" (a reporter types some of it, such as the name they say they saw).
 */
export function clean(value) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, '?');
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const byCount = ([a, m], [b, n]) => n - m || (a < b ? -1 : a > b ? 1 : 0);

/** Counts as text, the most first: { name: 4, driving: 1 } -> "name 4, driving 1". */
export function tally(counts) {
  return Object.entries(counts ?? {}).sort(byCount).map(([k, n]) => `${clean(k)} ${n}`).join(', ') || 'none';
}

/** Lines under a label, the label column 9 wide: "  Names    first", "           second". */
const labelled = (label, items) => items.map((item, i) => (i ? ' '.repeat(11) : `  ${label.padEnd(9)}`) + item);

/** The multiplayer server's reported accounts (GET /mp/admin/reports), one block each, newest first. */
export function formatMpReports(reports) {
  return [...reports].sort((a, b) => (b.last ?? 0) - (a.last ?? 0)).map((r) => {
    const status = r.gone ? 'account deleted' : [r.banned ? 'banned' : 'not banned', ...(r.nameLocked ? ['name locked'] : [])].join(', ');
    const names = [...(r.names ?? [])].sort((a, b) => b.count - a.count).map((n) =>
      // (reporters: the different drivers, not counting any who have deleted their accounts since)
      `"${clean(n.name)}" ${plural(n.count, 'report')} from ${n.reporters > 0 ? plural(n.reporters, 'driver') : 'deleted accounts'}`
        + (n.reset ? ', reset automatically ' + pacific(n.reset) : r.name !== null && !r.gone && n.name !== r.name ? ' (not the name now)' : ''));
    return [
      `${r.gone || r.name === null ? '(deleted account)' : clean(r.name)}   ${r.pid ? 'pid ' + clean(r.pid) : 'id ' + clean(r.id)}`,
      `  Reports  ${r.count}: ${tally(r.why)}`,
      ...labelled('Names', names),
      `  Status   ${status}`,
      `  First    ${pacific(r.first)}`,
      `  Last     ${pacific(r.last)}`,
    ].join('\n') + '\n';
  }).join('\n');
}

/**
 * The leaderboard's report rows (GET /admin/reports: { playerId, name, reported, why, place, at }, name
 * being the player's name now) grouped by player, newest first:
 * [{ playerId, name, count, reported: { name: n }, why: { reason: n }, places: { place: n }, first, last }].
 */
export function groupBoardReports(rows) {
  const players = new Map();
  for (const row of rows ?? []) {
    let p = players.get(row.playerId);
    if (!p) players.set(row.playerId, p = { playerId: row.playerId, name: row.name ?? null, count: 0, reported: new Map(), why: new Map(), places: new Map(), first: row.at, last: row.at });
    p.count++;
    for (const [counts, key] of [[p.reported, row.reported], [p.why, row.why], [p.places, row.place]]) counts.set(key, (counts.get(key) ?? 0) + 1);
    if (row.at < p.first) p.first = row.at;
    if (row.at > p.last) p.last = row.at;
  }
  // (Maps while counting, so no name can land on an object's prototype)
  return [...players.values()].map((p) => ({ ...p, reported: Object.fromEntries(p.reported), why: Object.fromEntries(p.why), places: Object.fromEntries(p.places) }))
    .sort((a, b) => (b.last ?? 0) - (a.last ?? 0));
}

/** groupBoardReports' players, one block each. */
export function formatBoardReports(players) {
  return players.map((p) => {
    const names = Object.entries(p.reported).sort(byCount).map(([name, n]) =>
      `"${clean(name)}" ${plural(n, 'report')}${p.name !== null && name !== p.name ? ' (not the name now)' : ''}`);
    return [
      `${p.name === null ? '(deleted player)' : clean(p.name)}   player ${clean(p.playerId)}`,
      `  Reports  ${p.count}: ${tally(p.why)}`,
      ...labelled('Names', names),
      `  Places   ${tally(p.places)}`,
      `  First    ${pacific(p.first)}`,
      `  Last     ${pacific(p.last)}`,
    ].join('\n') + '\n';
  }).join('\n');
}

/** A whole server's listing: a header line, the blocks and how to act. */
function section(s, reports, limit) {
  const head = `${s.label} (${s.host})`;
  if (!reports.length) return `${head}: no open reports.\n`;
  let text;
  if (s.key === 'mp') text = `${head}: ${plural(reports.length, 'reported account')}, newest first.\n\n${formatMpReports(reports)}`;
  else {
    const players = groupBoardReports(reports);
    text = `${head}: ${plural(reports.length, 'report')} about ${plural(players.length, 'player')}, newest first.\n\n${formatBoardReports(players)}`;
  }
  if (reports.length >= limit) text += `\nOnly the latest ${limit} are shown here${limit < 500 ? '; --limit 500 shows more' : ''}.\n`;
  return text + `\nAct: pnpm moderation ${s.key} ${s.actions.join('|')} ${s.handle}\n`;
}

/** The server's answer to an action, in one line, or null when the action did not happen. */
function summary(s, action, a) {
  if (s.key === 'mp') {
    const who = `${clean(a.name)} (${a.pid ? 'pid ' + clean(a.pid) : 'id ' + clean(a.id)})`;
    if (action === 'ban') return a.banned ? `Multiplayer: banned ${who}. They can no longer play online.` : null;
    if (action === 'unban') return a.banned ? null : `Multiplayer: unbanned ${who}.`;
    if (action === 'reset-name') return `Multiplayer: name reset. The driver is now ${who}.`;
    if (action === 'unlock') return a.nameLocked ? null : `Multiplayer: ${who} can change their name again.`;
    return `Multiplayer: closed the reports about ${who}.`;
  }
  const who = `player ${clean(a.id)}`;
  if (action === 'reset-name') return a.name ? `Board: reset the name of ${who}. It is now ${clean(a.name)}.` : null;
  if (action === 'delete') return a.deleted ? `Board: deleted ${who}, with their times and the reports about them.` : null;
  return `Board: closed ${plural(Number(a.dismissed) || 0, 'report')} about ${who}.`;
}

// ------------------------------------------------------------------------------------ the command
const usage = (message) => Error(message + '\nRun with --help for the commands.');

/** argv -> { help, json, limit, server: 'mp' | 'board' | null, action, id, name }; throws a usage error. */
export function parseArgs(argv) {
  const out = { help: false, json: false, limit: 100, server: null, action: null, id: null, name: null };
  const words = [];
  let options = true;
  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i]);
    const value = (flag) => (a === flag ? argv[++i] : a.slice(flag.length + 1));
    if (!options || !a.startsWith('-') || (a.length > 1 && !a.startsWith('--') && a !== '-h')) { words.push(a); continue; }
    if (a === '--') options = false;
    else if (a === '--json') out.json = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--name' || a.startsWith('--name=')) {
      out.name = value('--name');
      if (typeof out.name !== 'string' || !out.name) throw usage('--name needs a name.');
    } else if (a === '--limit' || a.startsWith('--limit=')) {
      out.limit = Number(value('--limit'));
      if (!Number.isInteger(out.limit) || out.limit < 1 || out.limit > 500) throw usage('--limit takes a whole number from 1 to 500.');
    } else if (/token/i.test(a)) throw usage('Tokens come only from the environment: MP_ADMIN_TOKEN and BOARD_ADMIN_TOKEN.');
    // (only the option's name: what follows "=" is not repeated back)
    else throw usage(`Unknown option ${a.split('=')[0]}. (An id that starts with - goes after a --.)`);
  }
  if (words[0] === 'help') return { ...out, help: true };
  const [server = null, action = null, id = null, ...extra] = words;
  if (server !== null && !Object.hasOwn(SERVERS, server)) throw usage('Say mp (the multiplayer server) or board (the leaderboard).');
  const s = server && SERVERS[server];
  if (action !== null && !s.actions.includes(action)) throw usage(`${s.label} actions: ${s.actions.join(', ')}.`);
  if (extra.length) throw usage('Too many words: an action takes one id.');
  if (out.name !== null && server === 'mp') throw usage('mp takes an account id or pid, not --name.');
  if (out.name !== null && action === null) throw usage('--name goes with a board action: board reset-name|delete|dismiss --name <name>.');
  if (action !== null && (id === null) === (out.name === null)) throw usage(server === 'board' ? 'Say which player: an id or --name <name>.' : 'Say which account: its pid or id.');
  return { ...out, server, action, id };
}

/** The server's base address, or { error }: https, or plain http to this machine (a token must not cross a network in the clear). */
export function baseUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { return { error: 'is not an address' }; }
  if (url.username || url.password) return { error: 'must not hold a user name or password' };
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOOPBACK.has(url.hostname))) return { error: 'must start with https:// (http:// only for this machine)' };
  return { base: url.origin + url.pathname.replace(/\/+$/, '') };
}

/** One server's settings from the environment: { ...SERVERS[key], token, base, host }, or { ..., skip: what to set } or { ..., fail }. */
function serverFrom(key, env) {
  const s = SERVERS[key];
  const token = String(env[s.tokenVar] ?? '').trim();
  if (!token) return { ...s, skip: `Set ${s.tokenVar} to the server's admin token (its ADMIN_TOKEN secret).` };
  if (token.length < MIN_TOKEN) return { ...s, skip: `${s.tokenVar} is shorter than ${MIN_TOKEN} characters, so the server would refuse it.` };
  const at = baseUrl(env[s.urlVar] || DEFAULT_URLS[key]);
  if (at.error) return { ...s, fail: `${s.label}: ${s.urlVar} ${at.error}.` };
  return { ...s, token, base: at.base, host: new URL(at.base).host };
}

/** One request with the admin token: { ok, status, data, text } or { error } when no answer came. */
async function request(fetchImpl, s, method, path, body) {
  try {
    const res = await fetchImpl(s.base + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { authorization: 'Bearer ' + s.token, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = undefined; }
    return { ok: res.ok, status: res.status, data, text };
  } catch (error) {
    const why = error?.cause?.code ?? error?.cause?.message;
    return { error: String(error?.message ?? error) + (why ? ` (${why})` : '') };
  }
}

/** Why a request did not work, in a line or two. */
function failure(s, answer) {
  if (answer.error) return `${s.label}: could not reach ${s.host}: ${clean(answer.error)}\n`;
  if (answer.ok) return `${s.label}: the answer from ${s.host} was not what this tool expects. Is ${s.urlVar} right?\n`;
  const said = answer.data && typeof answer.data === 'object' ? [answer.data.error, answer.data.message].filter(Boolean).map(clean).join(': ') : clean(answer.text.slice(0, 120));
  let line = `${s.label}: ${s.host} answered ${answer.status} (${said})\n`;
  // (the review routes answer any other token as if they were not there)
  if (answer.status === 404 && answer.data?.error === 'not_found') line += `  Check that ${s.tokenVar} is the server's ADMIN_TOKEN secret: with any other token, or no secret on the server, the review routes answer 404.\n`;
  return line;
}

/** JSON for the terminal: C1 controls and direction overrides escaped too (JSON.stringify escapes the rest). */
const json = (value) => JSON.stringify(value, null, 2).replace(/[\u007f-\u009f\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) + '\n';

/**
 * Runs the command. argv: the arguments after the script; env: where the tokens and addresses come from;
 * fetchImpl: the fetch to use (a test passes its own). Prints nothing: returns { code, out, err } (the
 * text for stdout and stderr, with every token masked) and the exit code: 0 done, 1 a request failed or
 * no server could be asked, 2 the command was not understood.
 */
export async function main(argv, env = {}, fetchImpl = globalThis.fetch) {
  const out = [], err = [];
  const tokens = [env.MP_ADMIN_TOKEN, env.BOARD_ADMIN_TOKEN].map((t) => String(t ?? '').trim()).filter((t) => t.length >= MIN_TOKEN);
  const mask = (text) => tokens.reduce((t, token) => t.split(token).join('[token]'), text);
  const done = (code) => ({ code, out: mask(out.join('')), err: mask(err.join('')) });
  let args;
  try { args = parseArgs(argv); } catch (error) { err.push(error.message + '\n'); return done(2); }
  if (args.help) { out.push(HELP); return done(0); }

  if (args.action) {
    const s = serverFrom(args.server, env);
    if (s.skip || s.fail) { err.push((s.fail ?? `${s.label}: not done. ${s.skip}`) + '\n'); return done(1); }
    const answer = await request(fetchImpl, s, 'POST', s.moderate, { action: args.action, ...(args.name !== null ? { name: args.name } : { id: args.id }) });
    if (args.json && answer.data !== undefined) out.push(json(answer.data));
    if (answer.error || !answer.ok || !answer.data || typeof answer.data !== 'object') { err.push(failure(s, answer)); return done(1); }
    const line = summary(s, args.action, answer.data);
    if (!line) { err.push(`${s.label}: the server did not ${args.action} that player: ${clean(JSON.stringify(answer.data))}\n`); return done(1); }
    if (!args.json) out.push(line + '\n');
    return done(0);
  }

  const servers = (args.server ? [args.server] : ['mp', 'board']).map((key) => serverFrom(key, env));
  const answers = await Promise.all(servers.map((s) => (s.token ? request(fetchImpl, s, 'GET', `${s.list}?limit=${args.limit}`) : null)));
  let code = servers.some((s) => s.token) ? 0 : 1;
  const raw = {}, sections = [];
  servers.forEach((s, i) => {
    const answer = answers[i];
    if (s.skip || s.fail) { err.push((s.fail ?? `${s.label}: skipped. ${s.skip}`) + '\n'); if (s.fail) code = 1; raw[s.key] = null; return; }
    raw[s.key] = answer.data ?? null;
    if (answer.error || !answer.ok || !Array.isArray(answer.data?.reports)) { err.push(failure(s, answer)); code = 1; return; }
    sections.push(section(s, answer.data.reports, args.limit));
  });
  if (args.json) out.push(json(raw));
  else out.push(sections.join('\n'));
  return done(code);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { code, out, err } = await main(process.argv.slice(2), process.env, globalThis.fetch);
  process.stdout.write(out);
  process.stderr.write(err);
  process.exitCode = code;
}
