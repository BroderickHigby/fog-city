// The leaderboard as a Cloudflare Worker: the same app.mjs as the local Node server, with D1
// behind the store interface. This file only translates: a Worker Request becomes the small
// part of a Node request that app.mjs reads, and what app.mjs writes becomes a Response.
//
// Bindings and variables (wrangler.jsonc): DB (D1), ALLOWED_ORIGINS (comma-separated game page
// origins), PUBLIC_URL (optional: the base of the links in mail; default is this Worker's address).
// There is no secret to set: the run-token key is made inside the database on the first request.
// Mail: with a `send_email` binding named EMAIL (Cloudflare Email Service) or a RESEND_API_KEY secret
// (Resend), the board sends from MAIL_FROM. With neither, update-email sign-ups answer 503 email_off
// and desktop-link requests are stored and mailed by the hourly chore once one is set.
import { createApp } from '../app.mjs';
import { cloudflareMailer, resendMailer } from '../mailer.mjs';
import { DEFAULT_RATES as RATES, createRateLimiter } from '../rate-limit.mjs';
import { openD1Store } from '../store/d1.mjs';
import { randomId } from '../tokens.mjs';

// The hourly limits guard things that last (new players, mail), so every instance counts them
// together in the database. The per-minute limits are a flood brake: each instance counts its own.
const SHARED = new Set(['create', 'email', 'emailLink', 'desktopLink', 'desktopLinkAddress']);
const RUN_MAX_AGE_MS = 30 * 60_000;

/** The parts of a Node IncomingMessage that app.mjs reads. */
function nodeRequest(request, url) {
  const headers = {};
  for (const [k, v] of request.headers) headers[k] = v;
  return {
    method: request.method,
    url: url.pathname + url.search,
    headers,
    socket: { remoteAddress: headers['cf-connecting-ip'] ?? 'unknown' },
    async *[Symbol.asyncIterator]() {
      if (!request.body) return;
      // (chunk by chunk: app.mjs stops reading at its size limit)
      for await (const chunk of request.body) yield Buffer.from(chunk);
    },
  };
}

/** The parts of a Node ServerResponse that app.mjs writes. `done` resolves with the Response. */
function nodeResponse() {
  const headers = new Headers();
  let status = 200, settle;
  const done = new Promise((resolve) => { settle = resolve; });
  const res = {
    headersSent: false,
    setHeader(name, value) { headers.set(name, String(value)); },
    writeHead(code, more = {}) {
      status = code;
      for (const [k, v] of Object.entries(more)) if (k.toLowerCase() !== 'connection') headers.set(k, String(v));
      res.headersSent = true;
      return res;
    },
    end(body) {
      res.headersSent = true;
      settle(new Response(status === 204 || status === 304 ? null : body ?? null, { status, headers }));
    },
    destroy() { settle(new Response(null, { status: 500 })); },
  };
  return { res, done };
}

/** The mailer this Worker is set up for, or null. */
export function mailerOf(env) {
  const from = String(env.MAIL_FROM || 'Fog City <hello@fogcity.fun>');
  if (env.EMAIL?.send) return cloudflareMailer({ binding: env.EMAIL, from });
  if (env.RESEND_API_KEY) return resendMailer({ apiKey: String(env.RESEND_API_KEY), from });
  return null;
}

// One app per instance and database (a Promise, so two first requests share the setup).
const boards = new WeakMap();

async function open(env, origin) {
  const store = openD1Store(env.DB);
  const secret = await store.metaOnce('run_secret', () => randomId(48));
  // (kept for the hourly chore, which has no request to read the address from)
  if (!env.PUBLIC_URL && /^https:/.test(origin)) await store.metaOnce('public_url', () => origin);
  const config = {
    secret,
    origins: String(env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    publicUrl: String(env.PUBLIC_URL || origin).replace(/\/$/, ''),
    gameUrl: String(env.GAME_URL || 'https://fogcity.fun/'),
    clientIpHeader: 'cf-connecting-ip', // set by Cloudflare on every request; a client cannot send its own
    rates: RATES, runMaxAgeMs: RUN_MAX_AGE_MS, clockSlackMs: 3_000,
  };
  const local = createRateLimiter(RATES);
  const limiter = { hit: (bucket, key) => (SHARED.has(bucket) ? store.hitWindow(bucket + ':' + key, RATES[bucket], Date.now()) : local.hit(bucket, key)) };
  return { store, app: createApp({ store, mailer: mailerOf(env), config, limiter }) };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!boards.has(env.DB)) boards.set(env.DB, open(env, url.origin).catch((error) => { boards.delete(env.DB); throw error; }));
    let app;
    try { ({ app } = await boards.get(env.DB)); } catch (error) {
      console.error('leaderboard: could not start: ' + String(error?.message ?? error));
      return Response.json({ error: 'server', message: 'Server error.' }, { status: 500, headers: { 'cache-control': 'no-store' } });
    }
    const { res, done } = nodeResponse();
    app.handle(nodeRequest(request, url), res);
    return done;
  },

  // Hourly (wrangler.jsonc triggers): drop run tokens that can no longer be used and rate windows that are over.
  // It also mails the desktop links that are waiting and deletes the old ones (app.mjs desktopLinkChores).
  async scheduled(_event, env) {
    const store = openD1Store(env.DB);
    await store.pruneRuns(Date.now() - 2 * RUN_MAX_AGE_MS);
    await store.pruneWindows(Date.now());
    // (PUBLIC_URL, else the Worker's own address as the first request saw it: the remove-me link needs a base)
    const publicUrl = String(env.PUBLIC_URL || await store.metaGet('public_url') || '').replace(/\/$/, '');
    if (!publicUrl) return;
    const { app } = await open(env, publicUrl);
    await app.desktopLinkChores();
  },
};
