// Players' requests from the game's mic button (issue 721). Fetch-native: a Request in, a Response
// out, so the Cloudflare Worker and the tests run the same code.
//
//   POST /feedback              { text, spoken, kind }  a request into the queue (kind: bug | feature | question)
//   POST /feedback/transcribe   audio body              speech to text, only when a transcriber is set
//   GET  /admin/feedback        ?status=open            the queue, grouped, newest first  (Bearer ADMIN_TOKEN)
//   POST /admin/feedback        { group, action }       approve | reject | reopen          (Bearer ADMIN_TOKEN)
//   POST /admin/feedback/work   {}                      the Mac fixer takes the next accepted request (Bearer ADMIN_TOKEN)
//   POST /admin/feedback/done   { id, outcome, pr }     and says how it went: fixed | not_real | failed
//
// What a player sends is untrusted. The server checks it again (the game can be bypassed), strips
// personal details, keeps no audio, no IP address (only a salted hash for the limits) and no
// player identity. Nothing goes to GitHub until the owner approves a group.
import { checkRequest, LIMITS, pickGroup, scrubPersonal, tidy, topicWords } from '../../waterfront/feedback/text.mjs';
import { issueBody, issueTitle, moreComment } from './github.mjs';
import { quickScreen } from './screen.mjs';

export const KINDS = Object.freeze(['bug', 'feature', 'question']);
const FIX_LEASE_MS = 2 * 60 * 60_000; // a fix the Mac took and never reported goes back in the queue after this

export const RATES = Object.freeze({
  hour: { limit: 5, windowMs: 60 * 60_000 },        // requests per address
  day: { limit: 20, windowMs: 24 * 60 * 60_000 },   // requests per address
  all: { limit: 500, windowMs: 24 * 60 * 60_000 },  // requests from everyone
  listen: { limit: 12, windowMs: 60 * 60_000 },     // transcriptions per address
});
const MAX_BODY = 4_000;
const MAX_AUDIO = 1_500_000; // 30 s of compressed speech is far below this
const GROUP_LOOKBACK = 1_000;

/**
 * @param {object} o
 * @param {object} o.store      see store-memory.mjs
 * @param {object} o.config     { origins: string[], adminToken: string, salt: string }
 * @param {object} [o.github]   { createIssue(title, body) -> {number,url}, comment(number, body) } or null
 * @param {Function} [o.transcribe]  async (bytes, type) -> text, or null
 * @param {Function} [o.screen]  async (text, kind) -> verdict (screen.mjs claudeScreen), or null: the owner reviews by hand
 * @param {object} [o.fixer]     { on: boolean, minutesPerFix: number }: whether a Mac fixer works the queue, for the time shown to players
 * @param {Function} [o.now]
 */
export function createFeedbackApp({ store, config, github = null, transcribe = null, screen = null, fixer = { on: false, minutesPerFix: 60 }, now = Date.now }) {
  const origins = new Set(config.origins ?? []);

  function cors(request) {
    const origin = request.headers.get('origin');
    const h = { 'vary': 'origin', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
    if (origin && origins.has(origin)) Object.assign(h, {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '600',
    });
    return h;
  }
  const json = (request, status, body) => new Response(JSON.stringify(body), { status, headers: { ...cors(request), 'content-type': 'application/json' } });
  const refuse = (request, status, error, message, more = {}) => json(request, status, { error, message, ...more });

  async function addressHash(request) {
    const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
    const data = new TextEncoder().encode(String(config.salt) + '|' + ip);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    return [...digest.slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  /** null when allowed, else a refusal. Counts only when every limit allows it. */
  async function limit(request, who, buckets) {
    const t = now();
    for (const b of buckets) {
      const key = b === 'all' ? 'all' : b + ':' + who;
      if (await store.windowCount(key, RATES[b].windowMs, t) >= RATES[b].limit) {
        const message = b === 'all' ? 'Lots of players are sending requests today. Please try again tomorrow.'
          : 'Thanks! You have sent a lot of requests. Please try again later.';
        return refuse(request, 429, 'too_many', message);
      }
    }
    for (const b of buckets) await store.windowHit(b === 'all' ? 'all' : b + ':' + who, RATES[b].windowMs, t);
    return null;
  }

  async function readBody(request, max) {
    const len = Number(request.headers.get('content-length') ?? 0);
    if (len > max) return null;
    const buf = new Uint8Array(await request.arrayBuffer());
    return buf.byteLength > max ? null : buf;
  }

  async function submit(request) {
    if (!origins.has(request.headers.get('origin') ?? '')) return refuse(request, 403, 'origin', 'Requests come from the game only.');
    const bytes = await readBody(request, MAX_BODY);
    if (!bytes) return refuse(request, 413, 'too_long', `Please keep it under ${LIMITS.maxChars} characters.`);
    let body;
    try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return refuse(request, 400, 'bad_json', 'That could not be read.'); }
    const said = tidy(typeof body?.text === 'string' ? body.text : '');
    const { text, removed } = scrubPersonal(said);
    const problem = checkRequest(text);
    if (problem) return refuse(request, 422, 'not_sent', problem);
    const who = await addressHash(request);
    const words = topicWords(text);
    if (await store.isRepeat(who, text.toLowerCase(), now() - RATES.day.windowMs)) return refuse(request, 409, 'repeat', 'You already sent that one. Thanks!');
    const limited = await limit(request, who, ['hour', 'day', 'all']);
    if (limited) return limited;
    const kind = KINDS.includes(body.kind) ? body.kind : 'feature';
    // Screening: the rules first, then Claude (no tools) when it is set up. A failed screen leaves it for the owner.
    let state = 'new', verdict = null;
    const blocked = quickScreen(text);
    if (blocked) { state = 'rejected'; verdict = { verdict: 'reject', reason: blocked }; }
    else if (screen) {
      try {
        verdict = await screen(text, kind);
        state = verdict.verdict === 'work_on_it' ? 'accepted' : verdict.verdict === 'answer_only' ? 'answer' : 'rejected';
      } catch (error) { console.error('feedback screen', error?.message ?? error); }
    }
    const group = pickGroup(words, await store.recentGroups(GROUP_LOOKBACK)) ?? await store.newGroup({ words, at: now() });
    await store.addRequest({ group: group.id, text, words, spoken: body.spoken === true, removed, who, at: now(), kind, state,
      summary: verdict?.summary ?? '', reason: verdict?.reason ?? '' });
    // (a new request in a group already on GitHub opens it again for a "+N more" comment; a rejected group stays rejected)
    if (group.status === 'posted') await store.setGroup(group.id, { status: 'open' });
    return json(request, 201, { ok: true, removed, kind, reply: await playerReply(kind, state) });
  }

  /**
   * What the card types out to the player. A time is promised only when a fixer works the queue and
   * the request was accepted; it counts the accepted requests ahead of this one. A turned-away request
   * gets the same thanks as any other (the rules are not shown to someone probing them).
   */
  async function playerReply(kind, state) {
    if (state === 'accepted' && fixer.on) {
      const ahead = await store.countState(['accepted', 'fixing']);
      const minutes = Math.max(1, ahead) * (fixer.minutesPerFix || 60);
      const when = minutes < 90 ? 'about an hour' : minutes < 60 * 20 ? `about ${Math.round(minutes / 60)} hours` : 'a day or two';
      const what = kind === 'bug' ? 'this bug' : 'your idea';
      return { text: `We're on it! We're looking at ${what} now. If it checks out, expect it in the game in ${when}.`, eta: when };
    }
    if (kind === 'question') return { text: 'Thanks for asking! We read every question.', eta: null };
    return { text: kind === 'bug' ? 'Thanks for the report! We read every one.' : 'Thanks for the idea! We read every one, and popular ones get built.', eta: null };
  }

  async function takeWork(request) {
    const job = await store.nextWork(now(), FIX_LEASE_MS);
    if (!job) return json(request, 200, { job: null });
    const group = await store.group(job.group);
    return json(request, 200, { job: { id: job.id, kind: job.kind, text: job.text, summary: job.summary, asked: group?.count ?? 1, issue: group?.issue ?? null } });
  }

  async function finishWork(request) {
    let body;
    try { body = JSON.parse(new TextDecoder().decode(await readBody(request, MAX_BODY) ?? new Uint8Array())); } catch { body = null; }
    const states = { fixed: 'fixed', not_real: 'rejected', failed: 'accepted' };
    if (!body || !states[body.outcome] || !Number.isInteger(body.id)) return refuse(request, 400, 'bad', 'id and outcome (fixed, not_real, failed)');
    const pr = typeof body.pr === 'string' && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(body.pr) ? body.pr : null;
    await store.setRequest(body.id, { state: states[body.outcome], pr, reason: String(body.reason ?? '').slice(0, 300), leaseUntil: 0 });
    return json(request, 200, { ok: true });
  }

  async function listen(request) {
    if (!transcribe) return refuse(request, 503, 'no_transcriber', 'Speech to text is not on. Type your request instead.');
    if (!origins.has(request.headers.get('origin') ?? '')) return refuse(request, 403, 'origin', 'Requests come from the game only.');
    const who = await addressHash(request);
    const limited = await limit(request, who, ['listen']);
    if (limited) return limited;
    const bytes = await readBody(request, MAX_AUDIO);
    if (!bytes) return refuse(request, 413, 'too_long', `Please keep it under ${LIMITS.maxSeconds} seconds.`);
    let text = '';
    try { text = tidy(await transcribe(bytes, request.headers.get('content-type') ?? 'audio/webm')).slice(0, LIMITS.maxChars); }
    catch { return refuse(request, 502, 'not_heard', 'That could not be heard. Try again or type it.'); }
    // (the audio is not kept: it lives only in this request)
    return json(request, 200, { text });
  }

  function admin(request) {
    const token = String(config.adminToken ?? '');
    const got = request.headers.get('authorization') ?? '';
    if (token.length < 24 || got !== 'Bearer ' + token) return refuse(request, 401, 'admin', 'Not allowed.');
    return null;
  }

  async function list(request, url) {
    const status = url.searchParams.get('status') ?? 'open';
    const groups = await store.groups(status, Math.min(500, Number(url.searchParams.get('limit')) || 100));
    return json(request, 200, { groups });
  }

  async function moderate(request) {
    let body;
    try { body = JSON.parse(new TextDecoder().decode(await readBody(request, MAX_BODY) ?? new Uint8Array())); } catch { body = null; }
    const group = await store.group(Number(body?.group));
    if (!group) return refuse(request, 404, 'no_group', 'No such group.');
    if (body.action === 'reject') { await store.setGroup(group.id, { status: 'rejected' }); return json(request, 200, { ok: true }); }
    if (body.action === 'reopen') { await store.setGroup(group.id, { status: 'open' }); return json(request, 200, { ok: true }); }
    if (body.action !== 'approve') return refuse(request, 400, 'action', 'approve, reject or reopen');
    if (!github) return refuse(request, 503, 'no_github', 'No GitHub token is set, so nothing can be posted.');
    const requests = await store.requests(group.id);
    const unposted = requests.filter((r) => !r.posted);
    if (!unposted.length) return refuse(request, 409, 'nothing_new', 'Every request in this group is already on its issue.');
    let issue = group.issue ? { number: group.issue, url: group.issueUrl } : null;
    if (issue) await github.comment(issue.number, moreComment(unposted));
    else issue = await github.createIssue(issueTitle(unposted), issueBody(unposted));
    await store.markPosted(unposted.map((r) => r.id));
    await store.setGroup(group.id, { status: 'posted', issue: issue.number, issueUrl: issue.url });
    return json(request, 200, { ok: true, issue });
  }

  return async function handle(request) {
    const url = new URL(request.url);
    try {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request) });
      if (url.pathname === '/feedback' && request.method === 'POST') return await submit(request);
      if (url.pathname === '/feedback/transcribe' && request.method === 'POST') return await listen(request);
      if (url.pathname === '/admin/feedback') {
        const no = admin(request);
        if (no) return no;
        if (request.method === 'GET') return await list(request, url);
        if (request.method === 'POST') return await moderate(request);
      }
      if (url.pathname === '/admin/feedback/work' || url.pathname === '/admin/feedback/done') {
        const no = admin(request);
        if (no) return no;
        if (request.method === 'POST') return await (url.pathname.endsWith('work') ? takeWork(request) : finishWork(request));
      }
      return refuse(request, 404, 'not_found', 'Not found.');
    } catch (error) {
      console.error('feedback', error?.stack ?? error);
      return refuse(request, 500, 'server', 'Something went wrong. Please try again later.');
    }
  };
}
