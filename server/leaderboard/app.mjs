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
//   GET    /email/confirm?token=       HTML page with a Confirm button (POST does the confirming,
//   POST   /email/confirm              so a mail scanner that opens links cannot opt someone in)
//   GET    /email/unsubscribe?token=   HTML: one click unsubscribes
//   POST   /email/unsubscribe?token=   RFC 8058 one-click (List-Unsubscribe-Post)
import { COURSES, MAX_TIME_MS } from './courses.mjs';
import { CONSENT_TEXTS } from './consent.mjs';
import { friendlyName, nameKey, nameProblem } from './names.mjs';
import { createRateLimiter } from './rate-limit.mjs';
import { randomId, readRun, sameText, sha256, signRun } from './tokens.mjs';

const MAX_BODY = 4096;
const TOP = 20;
const EMAIL = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,63}$/;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

class HttpError extends Error {
  constructor(status, code, message, extra = {}) { super(message); this.status = status; this.code = code; this.extra = extra; }
}
const fail = (status, code, message, extra) => { throw new HttpError(status, code, message, extra); };

export function maskEmail(email) {
  const [user, domain] = email.split('@');
  return user.slice(0, 1) + '***@' + domain;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function createApp({ store, mailer, config, now = Date.now }) {
  const limits = createRateLimiter(config.rates, now);
  const origins = new Set(config.origins);

  function originAllowed(origin) {
    if (!origin) return true; // not a browser cross-origin request (curl, tests, mail links)
    if (origins.has(origin)) return true;
    try { return LOOPBACK.has(new URL(origin).hostname); } catch { return false; }
  }

  function clientIp(req) {
    const h = config.clientIpHeader && req.headers[config.clientIpHeader];
    if (typeof h === 'string' && h) return h.split(',').at(-1).trim();
    return req.socket.remoteAddress ?? 'unknown';
  }

  function limit(bucket, key) {
    const wait = limits.hit(bucket, key);
    if (wait !== null) fail(429, 'rate_limited', 'Too many requests. Try again soon.', { retryAfter: wait });
  }

  async function readBody(req, kind = 'json') {
    const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) fail(413, 'too_large', 'Request body is too large.');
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
    limit('player', player.id);
    return player;
  }

  const course = (id) => (typeof id === 'string' && Object.hasOwn(COURSES, id) ? COURSES[id] : fail(404, 'unknown_course', 'Unknown course.'));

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

    if (at('POST', 'players')) { limit('create', ip); return [201, await newPlayer()]; }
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
    if (at('DELETE', 'players', 'me')) {
      const player = await auth(req);
      await store.deletePlayer(player.id);
      return { deleted: true };
    }

    if (at('PUT', 'players', 'me', 'email')) {
      const player = await auth(req);
      limit('email', player.id);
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

    if (parts[0] === 'email' && parts.length === 2) {
      limit('emailLink', ip);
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

  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://board.local');
    const origin = req.headers.origin;
    const email = url.pathname.startsWith('/email/');
    if (origin && !email && originAllowed(origin)) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      if (!originAllowed(origin) || email) { res.writeHead(403).end(); return; }
      res.writeHead(204, { 'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE',
        'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '600' }).end();
      return;
    }
    try {
      if (!email && !originAllowed(origin)) fail(403, 'origin', 'This page may not use the leaderboard.');
      const ip = clientIp(req);
      limit('ip', ip);
      const out = await route(req, res, url, ip);
      if (res.headersSent) return;
      const [status, body] = Array.isArray(out) ? out : [200, out];
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    } catch (error) {
      if (res.headersSent) { res.end(); return; }
      const known = error instanceof HttpError;
      if (!known) console.error(error);
      const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
      if (known && error.extra.retryAfter) headers['retry-after'] = String(error.extra.retryAfter);
      res.writeHead(known ? error.status : 500, headers);
      res.end(JSON.stringify(known ? { error: error.code, message: error.message } : { error: 'server', message: 'Server error.' }));
    }
  }

  return { handle, limits };
}
