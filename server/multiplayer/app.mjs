// The multiplayer server's HTTP side (everything but the room sockets), on the Fetch API's Request
// and Response so the local Node server and the Cloudflare Worker share it.
//
//   GET    /mp/health            { ok: true }
//   GET    /mp/config            { version, maxPlayers, googleClientId } (the Google button shows when there is an id)
//   POST   /mp/session           { token? , guest?, google? } -> { token, account, guest? }
//   GET    /mp/me                the account and its results (Authorization: Bearer <token>)
//   PATCH  /mp/me { name }       rename
//   DELETE /mp/me                delete the account
//   GET    /mp/quick?not=A,B     { code, count }: an open room with space
import { createRateLimiter } from '../leaderboard/rate-limit.mjs';
import { MP } from '../../waterfront/multiplayer/protocol.mjs';

export const RATES = Object.freeze({
  ip: { limit: 240, windowMs: 60_000 },
  // (new accounts and Google sign-ins; a device coming back with its own account is not counted: many
  // players can share one address, such as a school, an office or a phone carrier)
  session: { limit: 60, windowMs: 60 * 60_000 },
});
const LOOPBACK = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;
const MAX_BODY = 8 * 1024;

/** Whether a page at `origin` may use this server (`origins`: the hosted game pages; loopback always may). */
export function originAllowed(origin, origins = []) {
  return typeof origin === 'string' && (LOOPBACK.test(origin) || origins.includes(origin));
}

export function createApp({ directory, origins = [], limiter = createRateLimiter(RATES), clientIp = () => 'local' }) {
  async function route(request, url) {
    const path = url.pathname.replace(/\/+$/, ''), method = request.method;
    const bearer = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? null;
    if (path === '/mp/health' && method === 'GET') return [200, { ok: true }];
    if (path === '/mp/config' && method === 'GET') return [200, { version: MP.version, maxPlayers: MP.maxPlayers, googleClientId: directory.googleClientId || null }];
    if (path === '/mp/quick' && method === 'GET') return [200, directory.quick((url.searchParams.get('not') ?? '').split(',').filter(Boolean).slice(0, 20))];
    if (path === '/mp/session' && method === 'POST') {
      const body = await readBody(request);
      if (!body) return [400, { error: 'body', message: 'Send a small JSON object.' }];
      const wait = body.google || !await directory.known(body) ? limiter.hit('session', clientIp(request)) : null;
      if (wait) return [429, { error: 'rate', message: 'Too many sign-ins from this address. Try again later.' }, { 'retry-after': String(wait) }];
      const r = await directory.session(body);
      return [r.error ? 401 : 200, r];
    }
    if (path === '/mp/me') {
      if (!bearer) return [401, { error: 'auth', message: 'Sign in again.' }];
      if (method === 'GET') { const account = await directory.me(bearer); return account ? [200, { account }] : [401, { error: 'auth', message: 'Sign in again.' }]; }
      if (method === 'PATCH') {
        const body = await readBody(request);
        const r = await directory.rename(bearer, body?.name);
        return [r.error === 'auth' ? 401 : r.error ? 400 : 200, r];
      }
      if (method === 'DELETE') return await directory.remove(bearer) ? [200, { deleted: true }] : [401, { error: 'auth', message: 'Sign in again.' }];
    }
    return [404, { error: 'not_found', message: 'No such address.' }];
  }

  return {
    /** A Response, or null when the path is not this server's (the host may have other things there). */
    async handle(request) {
      const url = new URL(request.url);
      if (!url.pathname.startsWith('/mp/')) return null;
      const origin = request.headers.get('origin');
      const headers = { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8', vary: 'Origin' };
      // (a page on another site gets no CORS headers, so its browser refuses the answer)
      if (origin && (originAllowed(origin, origins) || origin === url.origin)) {
        Object.assign(headers, { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PATCH, DELETE', 'access-control-max-age': '600' });
      }
      const wait = limiter.hit('ip', clientIp(request));
      if (wait) return new Response(JSON.stringify({ error: 'rate', message: 'Too many requests.' }), { status: 429, headers: { ...headers, 'retry-after': String(wait) } });
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
      try {
        const [status, body, more = {}] = await route(request, url);
        return new Response(JSON.stringify(body), { status, headers: { ...headers, ...more } });
      } catch (error) {
        console.error('multiplayer: ' + String(error?.stack ?? error));
        return new Response(JSON.stringify({ error: 'server', message: 'Server error.' }), { status: 500, headers });
      }
    },
  };
}

async function readBody(request) {
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return null;
    const body = JSON.parse(raw);
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch { return null; }
}
