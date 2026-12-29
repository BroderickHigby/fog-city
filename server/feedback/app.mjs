// Players' requests from the game's mic button (issue 721). Fetch-native: a Request in, a Response
// out, so the Cloudflare Worker and the tests run the same code.
//
//   POST /feedback              { text, spoken, kind }  a request into the queue (kind: bug | feature | question)
//   POST /feedback/transcribe   audio body              speech to text, only when a transcriber is set
//   GET  /admin/feedback        ?status=open            the queue, grouped, newest first  (Bearer ADMIN_TOKEN)
//   POST /admin/feedback        { group, action }       approve | reject | reopen          (Bearer ADMIN_TOKEN)
//   POST /admin/feedback/work   {}                      the owner's Mac takes the next step (Bearer ADMIN_TOKEN):
//                                                       publish (allowed + built) > eval (new) > fix (accepted)
//   POST /admin/feedback/done   { id, step, ... }       and reports it (see finishWork)
//   GET/POST /allow             ?r=&a=allow|reject&s=   the owner's Allow / Reject buttons from the email (signed links)
//
// No AI runs on this server and nothing here costs money per request: the owner's Mac evaluates and
// fixes with Claude Code, paid from the API credit included in the owner's Claude plan. A request goes: new -> (Mac eval) accepted ->
// email to the owner with Allow / Reject -> (Mac builds locally meanwhile) built -> after Allow, the Mac
// pushes a draft pull request -> fixed. Nothing goes public before the owner presses Allow.
//
// What a player sends is untrusted. The server checks it again (the game can be bypassed), strips
// personal details, keeps no audio, no IP address (only a salted hash for the limits) and no
// player identity.
import { checkRequest, LIMITS, pickGroup, scrubPersonal, tidy, topicWords } from '../../waterfront/feedback/text.mjs';
import { issueBody, issueTitle, moreComment } from './github.mjs';
import { quickScreen } from './screen.mjs';

export const KINDS = Object.freeze(['bug', 'feature', 'question']);
const LEASE_MS = { eval: 20 * 60_000, fix: 2 * 60 * 60_000, publish: 20 * 60_000 }; // a step the Mac took and never reported comes back after this
const FIXER_SEEN_MS = 15 * 60_000; // the Mac asked for work this recently: it is running, so players are told a time

export const RATES = Object.freeze({
  hour: { limit: 5, windowMs: 60 * 60_000 },        // requests per address
  day: { limit: 20, windowMs: 24 * 60 * 60_000 },   // requests per address
  all: { limit: 500, windowMs: 24 * 60 * 60_000 },  // requests from everyone
  listen: { limit: 12, windowMs: 60 * 60_000 },     // transcriptions per address
  evals: { limit: 30, windowMs: 24 * 60 * 60_000 }, // evaluations per day (the included API credit)
  fixes: { limit: 6, windowMs: 24 * 60 * 60_000 },  // fixes per day (the included API credit)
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
 * @param {Function} [o.notify]  async ({ subject, text }) -> void: tells the owner (the Worker emails them), or null
 * @param {object} [o.fixer]     { minutesPerFix: number }: for the time shown to players while the Mac is running
 * @param {string} [o.publicUrl] this server's address, for the links in the owner's email
 * @param {Function} [o.now]
 */
export function createFeedbackApp({ store, config, github = null, transcribe = null, notify = null, fixer = { minutesPerFix: 60 }, publicUrl = '', now = Date.now }) {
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
    // The rules here; the owner's Mac evaluates the rest (state 'new') with Claude Code.
    const blocked = quickScreen(text);
    const state = blocked ? 'rejected' : 'new';
    const group = pickGroup(words, await store.recentGroups(GROUP_LOOKBACK)) ?? await store.newGroup({ words, at: now() });
    await store.addRequest({ group: group.id, text, words, spoken: body.spoken === true, removed, who, at: now(), kind, state,
      summary: '', reason: blocked ?? '' });
    // (a new request in a group already on GitHub opens it again for a "+N more" comment; a rejected group stays rejected)
    if (group.status === 'posted') await store.setGroup(group.id, { status: 'open' });
    return json(request, 201, { ok: true, removed, kind, reply: await playerReply(kind, state) });
  }

  /**
   * What the card types out to the player. A time is told only while the owner's Mac is running (it asked
   * for work in the last 15 minutes); it counts the requests ahead of this one. A request the rules turned
   * away gets the same plain thanks as any other (the rules are not shown to someone probing them).
   */
  async function playerReply(kind, state) {
    const macOn = await store.windowCount('fixer', FIXER_SEEN_MS, now()) > 0;
    if (state === 'new' && macOn && kind !== 'question') {
      const ahead = await store.countState(['new', 'evaluating', 'accepted', 'fixing']);
      const minutes = Math.max(1, ahead) * (fixer.minutesPerFix || 60);
      const when = minutes < 90 ? 'about an hour' : minutes < 60 * 20 ? `about ${Math.round(minutes / 60)} hours` : 'a day or two';
      const what = kind === 'bug' ? 'this bug' : 'your idea';
      return { text: `We're on it! We're checking ${what} right now. If it's a good fit for Fog City, a fix could be ready in ${when}.`, eta: when };
    }
    if (kind === 'question') return { text: 'Thanks for asking! We read every question.', eta: null };
    return { text: kind === 'bug' ? 'Thanks for the report! We check every one, and real bugs get fixed.' : 'Thanks for the idea! We check every one, and good ones get built.', eta: null };
  }

  /** The owner's Mac asks for its next step: publish an allowed fix, evaluate a new request, or build an accepted one. */
  async function takeWork(request) {
    const t = now();
    await store.windowHit('fixer', FIXER_SEEN_MS, t);
    let job = await store.claim('publish', t, LEASE_MS.publish);
    if (!job && await store.windowCount('evals', RATES.evals.windowMs, t) < RATES.evals.limit) {
      job = await store.claim('eval', t, LEASE_MS.eval);
      if (job) await store.windowHit('evals', RATES.evals.windowMs, t);
    }
    if (!job && await store.windowCount('fixes', RATES.fixes.windowMs, t) < RATES.fixes.limit) {
      job = await store.claim('fix', t, LEASE_MS.fix);
      if (job) await store.windowHit('fixes', RATES.fixes.windowMs, t);
    }
    if (!job) return json(request, 200, { job: null });
    const group = await store.group(job.group);
    return json(request, 200, { job: { id: job.id, step: job.step, kind: job.kind, text: job.text, summary: job.summary, branch: job.branch ?? null,
      asked: group?.count ?? 1, issue: group?.issue ?? null } });
  }

  /**
   * The Mac reports a step:
   *   eval     { verdict: work_on_it | answer_only | reject, summary, reason }  (accepted ones email the owner)
   *   fix      { outcome: built | not_real | failed, branch, reason }
   *   publish  { outcome: fixed | failed, pr }
   */
  async function finishWork(request) {
    let body;
    try { body = JSON.parse(new TextDecoder().decode(await readBody(request, MAX_BODY) ?? new Uint8Array())); } catch { body = null; }
    const r = Number.isInteger(body?.id) ? await store.request(body.id) : null;
    if (!r) return refuse(request, 404, 'no_request', 'No such request.');
    const reason = String(body.reason ?? '').slice(0, 300);
    if (body.step === 'eval') {
      const states = { work_on_it: 'accepted', answer_only: 'answer', reject: 'rejected' };
      if (r.state !== 'evaluating' || !states[body.verdict]) return refuse(request, 400, 'bad', 'verdict: work_on_it, answer_only or reject');
      await store.setRequest(r.id, { state: states[body.verdict], summary: String(body.summary ?? '').slice(0, 300), reason, leaseUntil: 0 });
      if (states[body.verdict] === 'accepted') await tellOwner({ ...r, summary: String(body.summary ?? ''), reason });
      return json(request, 200, { ok: true });
    }
    if (body.step === 'fix') {
      const states = { built: 'built', not_real: 'rejected', failed: 'accepted' };
      if (r.state !== 'fixing' || !states[body.outcome]) return refuse(request, 400, 'bad', 'outcome: built, not_real or failed');
      const branch = typeof body.branch === 'string' && /^[\w./-]{1,80}$/.test(body.branch) ? body.branch : null;
      await store.setRequest(r.id, { state: states[body.outcome], branch, reason, leaseUntil: 0 });
      return json(request, 200, { ok: true });
    }
    if (body.step === 'publish') {
      if (r.state !== 'publishing' || !['fixed', 'failed'].includes(body.outcome)) return refuse(request, 400, 'bad', 'outcome: fixed or failed');
      const pr = typeof body.pr === 'string' && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(body.pr) ? body.pr : null;
      // (a failed publish, such as a lost local copy, goes back to be built again; it stays allowed)
      await store.setRequest(r.id, body.outcome === 'fixed' && pr ? { state: 'fixed', pr, leaseUntil: 0 } : { state: 'accepted', reason, leaseUntil: 0 });
      return json(request, 200, { ok: true });
    }
    return refuse(request, 400, 'bad', 'step: eval, fix or publish');
  }

  // ---- the owner's Allow / Reject buttons: signed links in the email, a page with one button (a POST, so
  // a mail app that opens links to preview them cannot press it).
  async function sign(id, action) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('allow|' + config.adminToken), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}|${action}`)));
    return [...mac.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const sameText = (a, b) => a.length === b.length && [...a].reduce((d, c, i) => d | (c.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;
  const link = async (id, action) => `${publicUrl.replace(/\/$/, '')}/allow?r=${id}&a=${action}&s=${await sign(id, action)}`;

  async function tellOwner(r) {
    if (!notify || String(config.adminToken ?? '').length < 24) return;
    const what = { bug: 'Bug', feature: 'Idea', question: 'Question' }[r.kind] ?? 'Request';
    const text = [`A player sent a ${r.kind} request and your Mac's check passed it.`, '',
      `What they said (personal details removed): ${r.text}`, `Summary: ${r.summary || '(none)'}`, `Why it passed: ${r.reason || '(none)'}`, '',
      'Your Mac may start building it now, on your Mac only. Nothing is pushed or posted until you press Allow.', '',
      `Allow: ${await link(r.id, 'allow')}`, `Reject: ${await link(r.id, 'reject')}`].join('\n');
    try { await notify({ subject: `Fog City player request #${r.id} (${what}): Allow?`, text }); }
    catch (error) { console.error('feedback notify', error?.message ?? error); }
  }

  const page = (status, title, body) => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>
<body style="font:16px/1.5 system-ui;max-width:36rem;margin:2rem auto;padding:0 1rem"><h1 style="font-size:1.3rem">${title}</h1>${body}</body>`,
  { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' } });
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  async function decide(request, url) {
    let q = url.searchParams;
    if (request.method === 'POST') q = new URLSearchParams(new TextDecoder().decode(await readBody(request, MAX_BODY) ?? new Uint8Array()));
    const id = Number(q.get('r')), action = q.get('a'), s = String(q.get('s') ?? '');
    if (!Number.isInteger(id) || !['allow', 'reject'].includes(action) || String(config.adminToken ?? '').length < 24 || !sameText(s, await sign(id, action)))
      return page(403, 'That link does not work', '<p>It may have been changed or cut off.</p>');
    const r = await store.request(id);
    if (!r) return page(404, 'No such request', '');
    const verb = action === 'allow' ? 'Allow' : 'Reject';
    if (request.method !== 'POST') return page(200, `${verb} player request #${id}?`, `<p><b>${esc(r.kind)}</b>: ${esc(r.text)}</p><p>${esc(r.summary)}</p>
<form method="post"><input type="hidden" name="r" value="${id}"><input type="hidden" name="a" value="${action}"><input type="hidden" name="s" value="${esc(s)}">
<button style="font-size:1.1rem;padding:.6rem 1.4rem">${verb}</button></form>`);
    if (action === 'reject') { await store.setRequest(id, { state: 'rejected', allowed: 0 }); return page(200, `Rejected #${id}`, '<p>Your Mac will not build it.</p>'); }
    if (['rejected', 'answer'].includes(r.state)) await store.setRequest(id, { state: 'accepted' });
    await store.setRequest(id, { allowed: 1 });
    let note = '';
    if (github) {
      try { const g = await store.group(r.group); if (g && g.status !== 'posted') await approveGroup(g); note = ' Its public issue is posted.'; }
      catch (error) { console.error('feedback issue', error?.message ?? error); note = ' (The public issue could not be posted.)'; }
    }
    return page(200, `Allowed #${id}`, `<p>Your Mac will open a draft pull request for it as soon as the fix is built.${note}</p>`);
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
    const issue = await approveGroup(group);
    if (!issue) return refuse(request, 409, 'nothing_new', 'Every request in this group is already on its issue.');
    return json(request, 200, { ok: true, issue });
  }

  /** Posts a group's unposted requests: a new issue, or a "+N more" comment on its issue. null when nothing is new. */
  async function approveGroup(group) {
    const unposted = (await store.requests(group.id)).filter((r) => !r.posted && !['rejected', 'answer'].includes(r.state ?? 'new'));
    if (!unposted.length) return null;
    let issue = group.issue ? { number: group.issue, url: group.issueUrl } : null;
    if (issue) await github.comment(issue.number, moreComment(unposted));
    else issue = await github.createIssue(issueTitle(unposted), issueBody(unposted));
    await store.markPosted(unposted.map((r) => r.id));
    await store.setGroup(group.id, { status: 'posted', issue: issue.number, issueUrl: issue.url });
    return issue;
  }

  return async function handle(request) {
    const url = new URL(request.url);
    try {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request) });
      if (url.pathname === '/feedback' && request.method === 'POST') return await submit(request);
      if (url.pathname === '/feedback/transcribe' && request.method === 'POST') return await listen(request);
      if (url.pathname === '/allow' && (request.method === 'GET' || request.method === 'POST')) return await decide(request, url);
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
