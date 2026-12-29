// The leaderboard HTTP app, with no framework: one request handler over a store and a mailer.
// Routes (JSON unless noted; "auth" = Authorization: Bearer <player id>.<player secret>):
//   GET    /health
//   POST   /players                    new player with a friendly name -> { id, name, token }
//   GET    /players/me                 auth: name and email status
//   PATCH  /players/me                 auth: { name } rename (unique, profanity filter)
//   DELETE /players/me                 auth: delete the player, their times and their email
//   PUT    /players/me/email           auth: { email, consent: true, consentVersion, consentText } -> confirm mail
//   DELETE /players/me/email           auth: withdraw the email
//   POST   /runs                       auth: { courseId } -> { runToken, issuedAt } at race start
//   POST   /runs/finish                auth: { runToken, courseId, timeMs } -> best and rank
//   GET    /courses/:id/top            top 20
//   GET    /courses/:id/me             auth: this player's best and rank
//   PUT    /courses/:id/ghost          auth: { timeMs, data } the packed run of this player's best time (ghosts.mjs)
//   GET    /courses/:id/ghost?who=     a run to race: leader, ahead (auth: the next time faster than mine) or me (auth)
//   GET    /daily                      { day, dataVersion, endsAt }: the server's San Francisco day
//   POST   /daily/runs                 auth: { day } -> { runToken, issuedAt, day } at shift start
//   POST   /daily/finish               auth: { runToken, day, totalCents, parts } -> best, rank, players, top
//   GET    /daily/:day/top             top 20 of that day (names and totals only; cached for 2 s)
//   GET    /daily/:day/me              auth: this player's best and rank that day
//   GET    /players/me/history         auth: the last 30 days and the streak
//   GET    /email/confirm?token=       HTML page with a Confirm button (POST does the confirming,
//   POST   /email/confirm              so a mail scanner that opens links cannot opt someone in)
//   GET    /email/unsubscribe?token=   HTML: one click unsubscribes
//   POST   /email/unsubscribe?token=   RFC 8058 one-click (List-Unsubscribe-Post)
//   POST   /reports                    auth: { name, why, courseId? } report another player's name on a list
// The owner's review, only when the board has an admin token (config.adminToken; Authorization: Bearer <it>):
//   GET    /admin/reports?limit=100    the latest reports
//   POST   /admin/moderate             { id | name, action: reset-name | delete | dismiss }
import { COURSES, MAX_TIME_MS } from './courses.mjs';
import { CONSENT_TEXTS } from './consent.mjs';
import { DAILY_DATA_VERSION, DAILY_GRACE_MS, DAILY_MIN_SHIFT_MS, DAILY_TOP, HISTORY_DAYS, addDays, cleanParts, countStreak,
  dailyRunKey, dayEnd, dayOf, isDay, totalProblem } from './daily.mjs';
import { GHOST_MAX_BODY, GHOST_WHO, ghostProblem } from './ghosts.mjs';
import { friendlyName, nameKey, nameProblem } from './names.mjs';
import { addressKey, createRateLimiter } from './rate-limit.mjs';
import { randomId, readRun, sameText, sha256, signRun } from './tokens.mjs';

const MAX_BODY = 4096;
const SETTINGS_MAX = 3800; // (the JSON of the settings alone: with { "settings": } around it the body stays under MAX_BODY)
const TOP = 20;
const HISTORY_PAGE = 64; // rows per store call: more than HISTORY_DAYS, so one call covers the history
const DAILY_RUN = dailyRunKey('');
const EMAIL_IN_TEXT = /[^\s@<>()",;:]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const EMAIL = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,63}$/;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
/** Why a player reports another player's name on a list: the name is offensive, the time is a cheat, anything else. */
export const REPORT_WHY = Object.freeze(['name', 'cheating', 'other']);
/** A name this many different players report as offensive goes back to a friendly one at once. */
export const REPORTS_TO_RESET = 3;
/** Only reports from players at least this old count toward that, so new players made to gang up on a name do nothing. */
export const REPORTER_AGE_MS = 24 * 60 * 60_000;

class HttpError extends Error {
  constructor(status, code, message, extra = {}) { super(message); this.status = status; this.code = code; this.extra = extra; }
}
const fail = (status, code, message, extra) => { throw new HttpError(status, code, message, extra); };

export function maskEmail(email) {
  const [user, domain] = email.split('@');
  return user.slice(0, 1) + '***@' + domain;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * `mailer` may be null: the board then refuses email sign-ups (503 email_off) and does the rest.
 * `limiter` replaces the in-memory rate limiter: { hit(bucket, key) -> null | seconds to wait, or a Promise of it }.
 */
export function createApp({ store, mailer, config, now = Date.now, log = console.error, limiter = null }) {
  const limits = createRateLimiter(config.rates, now);
  limiter ??= limits;
  const origins = new Set(config.origins);

  /** One log line for an unexpected error: never the error object, and no address or secret in the text. */
  function logError(error) {
    let text = String(error?.stack ?? error).replace(EMAIL_IN_TEXT, '[email]');
    if (config.secret) text = text.replaceAll(config.secret, '[secret]');
    log('leaderboard: request failed: ' + text);
  }

  function originAllowed(origin) {
    if (!origin) return true; // not a browser cross-origin request (curl, tests, mail links)
    if (origins.has(origin)) return true;
    try { return LOOPBACK.has(new URL(origin).hostname); } catch { return false; }
  }

  /** The rate-limit key of the client's address (rate-limit.mjs addressKey: an IPv6 address counts by its /64). */
  function clientIp(req) {
    const h = config.clientIpHeader && req.headers[config.clientIpHeader];
    if (typeof h === 'string' && h) return addressKey(h.split(',').at(-1));
    return addressKey(req.socket.remoteAddress);
  }

  // (a limiter may answer at once or with a Promise: the hosted board counts some buckets in its database)
  async function limit(bucket, key) {
    const wait = await limiter.hit(bucket, key);
    if (wait !== null) fail(429, 'rate_limited', 'Too many requests. Try again soon.', { retryAfter: wait });
  }

  async function readBody(req, kind = 'json', max = MAX_BODY) {
    const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    // (a body that says it is too large is refused before any of it is read)
    if (Number(req.headers['content-length']) > max) fail(413, 'too_large', 'Request body is too large.');
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > max) fail(413, 'too_large', 'Request body is too large.');
      chunks.push(chunk);
    }
    const text = Buffer.concat(chunks).toString('utf8');
    if (kind === 'form') return new URLSearchParams(text);
    if (type !== 'application/json') fail(415, 'json_only', 'Send application/json.');
    try {
      const body = JSON.parse(text);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error();
      return body;
    } catch { return fail(400, 'bad_json', 'The body is not a JSON object.'); }
  }

  async function auth(req) {
    const m = /^Bearer ([A-Za-z0-9_-]{10,64})\.([A-Za-z0-9_-]{20,128})$/.exec(String(req.headers.authorization ?? ''));
    if (!m) fail(401, 'unauthorized', 'Sign-in token missing or malformed.');
    const player = await store.getPlayer(m[1]);
    if (!player || !sameText(player.secretHash, sha256(m[2]))) fail(401, 'unauthorized', 'Unknown player.');
    await limit('player', player.id);
    return player;
  }

  const course = (id) => (typeof id === 'string' && Object.hasOwn(COURSES, id) ? COURSES[id] : fail(404, 'unknown_course', 'Unknown course.'));
  const dayParam = (day) => (isDay(day) ? day : fail(404, 'unknown_day', 'A day is written YYYY-MM-DD.'));
  const dailyView = (best) => ({ totalCents: best.totalCents, parts: best.parts, at: best.at });

  async function sendConfirm(email, confirmToken, unsubscribeToken) {
    const confirm = `${config.publicUrl}/email/confirm?token=${confirmToken}`;
    const unsubscribe = `${config.publicUrl}/email/unsubscribe?token=${unsubscribeToken}`;
    await mailer.send({
      to: email,
      subject: 'Confirm Fog City update emails',
      text: `Someone (we hope you) asked for Fog City update emails at this address.\n\nConfirm: ${confirm}\n\n`
        + `If this was not you, ignore this email and nothing more will arrive.\nUnsubscribe at any time: ${unsubscribe}\n`,
      headers: { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    });
  }

  async function newPlayer() {
    const secret = randomId(32);
    for (let i = 0; i < 20; i++) {
      const name = friendlyName();
      const player = { id: randomId(16), name, nameKey: nameKey(name), secretHash: sha256(secret), createdAt: now() };
      try { await store.createPlayer(player); return { id: player.id, name, token: player.id + '.' + secret }; }
      catch (e) { if (e.code !== 'name_taken') throw e; }
    }
    return fail(503, 'busy', 'Could not pick a free name. Try again.');
  }

  /** A reported name goes back to a friendly one (the owner, or enough reports). Returns the new name. */
  async function resetName(player) {
    for (let i = 0; i < 20; i++) {
      const name = friendlyName();
      try { await store.renamePlayer(player.id, name, nameKey(name)); return name; }
      catch (e) { if (e.code !== 'name_taken') throw e; }
    }
    return null;
  }

  /** Whether the request carries the owner's admin token (compared as hashes, in constant time). */
  function isAdmin(req) {
    const token = /^Bearer (\S{24,200})$/.exec(String(req.headers.authorization ?? ''))?.[1];
    return Boolean(token && typeof config.adminToken === 'string' && config.adminToken.length >= 24 && sameText(sha256(token), sha256(config.adminToken)));
  }

  async function profile(player) {
    const e = await store.getEmail(player.id);
    return { id: player.id, name: player.name,
      email: e && { address: maskEmail(e.email), status: e.status, consentVersion: e.consentVersion, consentAt: e.consentAt } };
  }

  function page(res, status, title, body) {
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; form-action 'self'; base-uri 'none'", 'referrer-policy': 'no-referrer' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(title)}</title>`
      + `<h1>${escapeHtml(title)}</h1>${body}`);
  }

  async function route(req, res, url, ip) {
    const parts = url.pathname.split('/').filter(Boolean);
    const at = (method, ...path) => req.method === method && parts.length === path.length && path.every((p, i) => p === '*' || p === parts[i]);

    if (at('GET', 'health')) return { ok: true };

    if (at('POST', 'players')) { await limit('create', ip); return [201, await newPlayer()]; }
    if (at('GET', 'players', 'me')) return profile(await auth(req));
    if (at('PATCH', 'players', 'me')) {
      const player = await auth(req);
      const { name } = await readBody(req);
      const problem = nameProblem(name);
      if (problem) fail(422, 'bad_name', problem);
      if (name === player.name) return profile(player);
      try { await store.renamePlayer(player.id, name, nameKey(name)); }
      catch (e) { if (e.code === 'name_taken') fail(409, 'name_taken', 'That name is taken.'); throw e; }
      return profile({ ...player, name });
    }
    // The game's menu settings (waterfront/menu-layers/sync.mjs): one JSON object of at most 4 KB, kept as the
    // player sent it and given back only to that player. The board reads nothing in it.
    if (at('GET', 'players', 'me', 'settings')) {
      const player = await auth(req);
      const row = await store.getSettings(player.id);
      return { settings: row ? JSON.parse(row.data) : null, at: row?.at ?? null };
    }
    if (at('PUT', 'players', 'me', 'settings')) {
      const player = await auth(req);
      await limit('settings', player.id);
      const { settings } = await readBody(req);
      if (!settings || typeof settings !== 'object' || Array.isArray(settings)) fail(422, 'bad_settings', 'Send { settings: { ... } }.');
      const data = JSON.stringify(settings);
      if (data.length > SETTINGS_MAX) fail(413, 'too_large', 'Settings are at most 4 KB.');
      const stamp = now();
      await store.saveSettings(player.id, data, stamp);
      return { saved: true, at: stamp };
    }
    if (at('DELETE', 'players', 'me')) {
      const player = await auth(req);
      await store.deletePlayer(player.id);
      return { deleted: true };
    }

    if (at('POST', 'reports')) {
      const player = await auth(req);
      await limit('report', player.id);
      const { name, why, courseId } = await readBody(req);
      if (typeof name !== 'string' || !name || name.length > 40) fail(422, 'bad_name', 'Say which name: { name }.');
      const target = await store.playerByName(nameKey(name));
      if (!target) fail(404, 'unknown_player', 'No player has that name now.');
      if (target.id === player.id) fail(422, 'own_name', 'That is your own name.');
      const reason = REPORT_WHY.includes(why) ? why : 'other';
      const place = courseId === 'daily' ? 'daily' : typeof courseId === 'string' && Object.hasOwn(COURSES, courseId) ? 'course:' + courseId : 'board';
      await store.addReport({ playerId: target.id, name: target.name, reporter: player.id, why: reason, place, at: now() });
      // (a name several players find offensive goes back to a friendly one at once; the owner still sees the reports)
      if (reason === 'name' && await store.reportersOf(target.id, target.name, 'name', REPORTER_AGE_MS) >= REPORTS_TO_RESET) await resetName(target);
      return { reported: true };
    }
    if (parts[0] === 'admin') {
      if (!isAdmin(req)) fail(404, 'not_found', 'No such route.');
      if (at('GET', 'admin', 'reports')) return { reports: await store.reports(Math.max(1, Math.min(500, Number(url.searchParams.get('limit')) || 100))) };
      if (at('POST', 'admin', 'moderate')) {
        const { id, name, action } = await readBody(req);
        const target = typeof id === 'string' ? await store.getPlayer(id) : typeof name === 'string' ? await store.playerByName(nameKey(name)) : null;
        if (!target) fail(404, 'unknown_player', 'No such player.');
        if (action === 'reset-name') return { id: target.id, name: await resetName(target) };
        if (action === 'delete') { await store.deletePlayer(target.id); return { id: target.id, deleted: true }; }
        if (action === 'dismiss') return { id: target.id, dismissed: await store.dismissReports(target.id) };
        fail(422, 'bad_action', 'Use reset-name, delete or dismiss.');
      }
      fail(404, 'not_found', 'No such route.');
    }
    if (at('GET', 'players', 'me', 'history')) {
      const player = await auth(req);
      const today = dayOf(now()), first = addDays(today, 1 - HISTORY_DAYS);
      const days = [];
      let count = null, before = addDays(today, 1);
      for (;;) {
        const page = await store.dailyHistory(player.id, before, HISTORY_PAGE);
        for (const best of page) if (best.day >= first) days.push({ day: best.day, best: dailyView(best), ...(await store.dailyRankOf(best)) });
        count = countStreak(page.map((best) => best.day), today, count);
        // (a streak longer than one page: read on until it breaks)
        if (!count.open || page.length < HISTORY_PAGE) break;
        before = page.at(-1).day;
      }
      return { today, streak: count.streak, days };
    }

    if (at('PUT', 'players', 'me', 'email')) {
      const player = await auth(req);
      if (!mailer) fail(503, 'email_off', 'Update emails are not available yet.');
      await limit('email', player.id);
      const { email, consent, consentVersion, consentText } = await readBody(req);
      if (consent !== true) fail(422, 'no_consent', 'Tick the consent box to get update emails.');
      if (typeof consentVersion !== 'string' || !Object.hasOwn(CONSENT_TEXTS, consentVersion))
        fail(422, 'bad_consent', 'Unknown consent version. Reload the game.');
      if (consentText !== CONSENT_TEXTS[consentVersion]) fail(422, 'bad_consent', 'The consent text does not match. Reload the game.');
      if (typeof email !== 'string' || email.length > 254 || !EMAIL.test(email.trim())) fail(422, 'bad_email', 'That email address does not look right.');
      const address = email.trim().replace(/@(.*)$/, (_, d) => '@' + d.toLowerCase());
      const confirmToken = randomId(24), unsubscribeToken = randomId(24);
      await store.putEmail({ playerId: player.id, email: address, status: 'pending', consentAt: now(), consentVersion,
        confirmHash: sha256(confirmToken), unsubscribeHash: sha256(unsubscribeToken), confirmedAt: null });
      await sendConfirm(address, confirmToken, unsubscribeToken);
      return [202, await profile(player)];
    }
    if (at('DELETE', 'players', 'me', 'email')) {
      const player = await auth(req);
      return { deleted: await store.deleteEmail(player.id) };
    }

    if (at('POST', 'runs')) {
      const player = await auth(req);
      const { courseId } = await readBody(req);
      course(courseId);
      const run = { id: randomId(16), playerId: player.id, courseId, issuedAt: now() };
      await store.issueRun(run);
      return [201, { runToken: signRun(config.secret, run), issuedAt: run.issuedAt }];
    }
    if (at('POST', 'runs', 'finish')) {
      const player = await auth(req);
      const { runToken, courseId, timeMs } = await readBody(req);
      const c = course(courseId);
      if (!Number.isInteger(timeMs) || timeMs <= 0 || timeMs > MAX_TIME_MS) fail(422, 'bad_time', 'The time is not a whole number of milliseconds in range.');
      const run = readRun(config.secret, runToken);
      if (!run || run.playerId !== player.id || run.courseId !== courseId) fail(400, 'bad_token', 'The run token is not valid for this race.');
      const t = now();
      if (t - run.issuedAt > config.runMaxAgeMs) fail(400, 'token_expired', 'The run token has expired.');
      if (!(await store.claimRun(run.id, t))) fail(409, 'token_used', 'This run was already submitted.');
      if (timeMs < c.floorMs) fail(422, 'too_fast', 'That time is faster than the course allows.');
      if (timeMs > t - run.issuedAt + config.clockSlackMs) fail(422, 'too_fast', 'That time is shorter than the race took.');
      const { improved, best } = await store.saveBest({ playerId: player.id, courseId, ms: timeMs, at: t });
      return { accepted: true, timeMs, improved, best: { ms: best.ms, at: best.at }, ...(await store.rankOf(courseId, best.ms)) };
    }

    if (at('GET', 'courses', '*', 'top')) {
      course(parts[1]);
      return { courseId: parts[1], entries: await store.top(parts[1], TOP) };
    }
    if (at('GET', 'courses', '*', 'me')) {
      const player = await auth(req);
      course(parts[1]);
      const best = await store.getBest(player.id, parts[1]);
      return { courseId: parts[1], best: best && { ms: best.ms, at: best.at }, ...(best ? await store.rankOf(parts[1], best.ms) : { rank: null, of: null }) };
    }

    if (at('PUT', 'courses', '*', 'ghost')) {
      const player = await auth(req);
      course(parts[1]);
      await limit('ghost', player.id);
      const { timeMs, data } = await readBody(req, 'json', GHOST_MAX_BODY);
      // (only the run of the time on the board: the finish checks have passed for that time)
      const best = await store.getBest(player.id, parts[1]);
      if (!best || best.ms !== timeMs) fail(409, 'not_best', 'That is not your best time on this course.');
      const problem = ghostProblem(data, timeMs);
      if (problem) fail(422, 'bad_ghost', problem);
      await store.saveGhost({ playerId: player.id, courseId: parts[1], ms: timeMs, data, at: now() });
      return { saved: true, courseId: parts[1], timeMs };
    }
    if (at('GET', 'courses', '*', 'ghost')) {
      course(parts[1]);
      const who = url.searchParams.get('who') ?? 'leader';
      if (!GHOST_WHO.includes(who)) fail(422, 'bad_who', 'who is leader, ahead or me.');
      // (a device with no player yet may still race the leader, and "ahead" of nobody is the leader)
      const player = req.headers.authorization || who === 'me' ? await auth(req) : null;
      const best = player && await store.getBest(player.id, parts[1]);
      let found = null;
      if (who === 'me') found = player && await store.getGhost(player.id, parts[1]);
      else if (who === 'ahead' && best) found = await store.ghostAhead(parts[1], best.ms, player.id) ?? await store.getGhost(player.id, parts[1]);
      else found = await store.leaderGhost(parts[1]);
      return { courseId: parts[1], who, ghost: found && { name: found.name, ms: found.ms, data: found.data, me: Boolean(player && found.playerId === player.id) } };
    }

    if (at('GET', 'daily')) {
      const day = dayOf(now());
      return { day, dataVersion: DAILY_DATA_VERSION, endsAt: dayEnd(day) };
    }
    if (at('POST', 'daily', 'runs')) {
      const player = await auth(req);
      await limit('dailyRun', player.id);
      const { day } = await readBody(req);
      const t = now();
      if (day !== dayOf(t)) fail(422, 'wrong_day', 'That is not the day of the shift now. GET /daily names it.');
      const run = { id: randomId(16), playerId: player.id, courseId: dailyRunKey(day), issuedAt: t };
      await store.issueRun(run);
      return [201, { runToken: signRun(config.secret, run), issuedAt: run.issuedAt, day }];
    }
    if (at('POST', 'daily', 'finish')) {
      const player = await auth(req);
      const { runToken, day, totalCents, parts: sent } = await readBody(req);
      const run = readRun(config.secret, runToken);
      // (forged, another player's, or a race token: this player has no token here to spend)
      if (!run || run.playerId !== player.id || !run.courseId.startsWith(DAILY_RUN)) fail(400, 'bad_token', 'The run token is not valid for a daily shift.');
      const t = now(), runDay = run.courseId.slice(DAILY_RUN.length);
      // (an expired token is dead whether or not it is marked used)
      if (t - run.issuedAt > config.runMaxAgeMs) fail(400, 'token_expired', 'The run token has expired.');
      // The token is spent here. Every refusal below costs the token, so a client cannot try other numbers on it.
      if (!(await store.claimRun(run.id, t))) fail(409, 'token_used', 'This shift was already submitted.');
      if (day !== runDay) fail(422, 'wrong_day', 'The run token is for another day.');
      // (the day is the server's day; a shift that started before midnight may finish within the grace after it)
      if (runDay !== dayOf(t) && runDay !== dayOf(t - DAILY_GRACE_MS)) fail(422, 'wrong_day', 'That day is over.');
      const problem = totalProblem(totalCents, sent);
      if (problem) fail(422, problem[0], problem[1]);
      if (t - run.issuedAt < DAILY_MIN_SHIFT_MS) fail(422, 'too_fast', 'That shift is shorter than a shift can be.');
      const { improved, best } = await store.saveDailyBest({ playerId: player.id, day: runDay, totalCents, parts: cleanParts(sent), at: t });
      return { accepted: true, day: runDay, totalCents, improved, best: dailyView(best), ...(await store.dailyRankOf(best)),
        top: await store.dailyTop(runDay, DAILY_TOP) };
    }
    if (at('GET', 'daily', '*', 'top')) {
      const day = dayParam(parts[1]);
      return [200, { day, entries: await store.dailyTop(day, DAILY_TOP) }, { 'cache-control': 'public, max-age=2' }];
    }
    if (at('GET', 'daily', '*', 'me')) {
      const player = await auth(req);
      const day = dayParam(parts[1]);
      const best = await store.getDailyBest(player.id, day);
      return { day, best: best && dailyView(best), ...(best ? await store.dailyRankOf(best) : { rank: null, players: null }) };
    }

    if (parts[0] === 'email' && parts.length === 2) {
      await limit('emailLink', ip);
      if (parts[1] === 'confirm' && req.method === 'GET') {
        const token = url.searchParams.get('token') ?? '';
        return page(res, 200, 'Confirm update emails', `<p>Press the button to get Fog City update emails.</p>`
          + `<form method="post" action="/email/confirm"><input type="hidden" name="token" value="${escapeHtml(token)}"><button>Confirm</button></form>`);
      }
      if (parts[1] === 'confirm' && req.method === 'POST') {
        const token = (await readBody(req, 'form')).get('token') ?? '';
        const ok = token.length > 0 && token.length < 128 && await store.confirmEmail(sha256(token), now());
        return ok ? page(res, 200, 'Email confirmed', '<p>You will get Fog City update emails. Each one has an unsubscribe link.</p>')
          : page(res, 400, 'Link not valid', '<p>This link was already used or is not valid.</p>');
      }
      if (parts[1] === 'unsubscribe' && (req.method === 'GET' || req.method === 'POST')) {
        const token = url.searchParams.get('token') ?? '';
        if (req.method === 'POST') await readBody(req, 'form');
        if (token.length > 0 && token.length < 128) await store.unsubscribe(sha256(token));
        // (the same answer either way: the page does not say whether an address was on the list)
        return page(res, 200, 'Unsubscribed', '<p>You will get no more Fog City update emails. Your address is deleted.</p>');
      }
    }
    return fail(404, 'not_found', 'No such route.');
  }

  async function answer(req, res) {
    // (every answer may differ by Origin, so a shared cache must key on it: the day's top list is cacheable)
    res.setHeader('vary', 'Origin');
    res.setHeader('x-content-type-options', 'nosniff');
    try {
      // (inside the try: a request target that is not a URL gets a 400, not an unhandled rejection)
      let url;
      try { url = new URL(req.url ?? '/', 'http://board.local'); } catch { fail(400, 'bad_url', 'The request address is not valid.'); }
      const origin = req.headers.origin;
      const email = url.pathname.startsWith('/email/');
      const ip = clientIp(req);
      await limit('ip', ip);
      if (origin && !email && originAllowed(origin)) res.setHeader('access-control-allow-origin', origin);
      if (req.method === 'OPTIONS') {
        if (!originAllowed(origin) || email) { res.writeHead(403).end(); return; }
        res.writeHead(204, { 'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE',
          'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '600' }).end();
        return;
      }
      if (!email && !originAllowed(origin)) fail(403, 'origin', 'This page may not use the leaderboard.');
      const out = await route(req, res, url, ip);
      if (res.headersSent) return;
      const [status, body, headers = {}] = Array.isArray(out) ? out : [200, out];
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
      res.end(JSON.stringify(body));
    } catch (error) {
      if (res.headersSent) { res.end(); return; }
      const known = error instanceof HttpError;
      if (!known) logError(error);
      const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
      if (known && error.extra.retryAfter) headers['retry-after'] = String(error.extra.retryAfter);
      // (an oversized body is not read to its end: the connection closes after the answer)
      if (known && error.status === 413) headers.connection = 'close';
      res.writeHead(known ? error.status : 500, headers);
      res.end(JSON.stringify(known ? { error: error.code, message: error.message } : { error: 'server', message: 'Server error.' }));
    }
  }

  /** The request listener. Nothing may reject out of it: an unhandled rejection would stop the process. */
  const handle = (req, res) => answer(req, res).catch((error) => { logError(error); res.destroy(); });

  return { handle, limits };
}
