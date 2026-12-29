// The Fog City Strava Worker (see README.md here). The game (waterfront/trainer/strava.mjs) calls it:
//   GET  /health                 ok
//   GET  /config                 { clientId } of the Strava app set on the Worker ('' when none)
//   POST /token                  { grant_type, code | refresh_token[, client_id, client_secret] } → Strava's token answer
//   POST /api/uploads            a ride file (multipart), passed to Strava with the player's bearer token
//   GET  /api/uploads/:id        the upload's status
//   POST /api/activities         a manual entry
//   GET  /api/athlete            who is signed in
// Nothing is stored here. Only these paths reach Strava; only the game's own pages may call it from a browser.

const STRAVA = 'https://www.strava.com';
const API_ROUTES = [
  ['POST', /^\/api\/uploads$/],
  ['GET', /^\/api\/uploads\/\d+$/],
  ['POST', /^\/api\/activities$/],
  ['GET', /^\/api\/athlete$/],
];

/** Pages allowed to call from a browser: fogcity.fun, its test Workers, and a local dev server. */
export function allowedOrigin(origin) {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    if (u.protocol === 'https:' && (u.hostname === 'fogcity.fun' || u.hostname.endsWith('.fogcity.fun'))) return true;
    if (u.protocol === 'https:' && /^fog-city-[a-z0-9-]+\.broderickhigby\.workers\.dev$/.test(u.hostname)) return true;
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true;
  } catch { /* (not a URL) */ }
  return false;
}

function cors(origin) {
  return allowedOrigin(origin)
    ? { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '86400', vary: 'origin' }
    : { vary: 'origin' };
}
const json = (body, status, headers) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

export async function handle(request, env = {}, fetchImpl = fetch) {
  const url = new URL(request.url);
  const origin = request.headers.get('origin');
  const h = cors(origin);
  if (request.method === 'OPTIONS') return new Response(null, { status: allowedOrigin(origin) ? 204 : 403, headers: h });
  if (origin && !allowedOrigin(origin)) return json({ message: 'Not allowed from this page' }, 403, h);
  const path = url.pathname;
  if (request.method === 'GET' && path === '/health') return new Response('ok', { headers: h });
  if (request.method === 'GET' && path === '/config') return json({ clientId: env.STRAVA_CLIENT_ID ?? '' }, 200, h);

  if (request.method === 'POST' && path === '/token') {
    let body;
    try { body = await request.json(); } catch { return json({ message: 'Expected JSON' }, 400, h); }
    const grant = body.grant_type;
    if (grant !== 'authorization_code' && grant !== 'refresh_token') return json({ message: 'Unknown grant_type' }, 400, h);
    const clientId = body.client_id || env.STRAVA_CLIENT_ID, secret = body.client_secret || env.STRAVA_CLIENT_SECRET;
    if (!clientId || !secret) return json({ message: 'The Strava app is not set up yet (no client id and secret)' }, 503, h);
    const form = new URLSearchParams({ client_id: String(clientId), client_secret: String(secret), grant_type: grant });
    if (grant === 'authorization_code') form.set('code', String(body.code ?? ''));
    else form.set('refresh_token', String(body.refresh_token ?? ''));
    const res = await fetchImpl(STRAVA + '/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form.toString() });
    return new Response(res.body, { status: res.status, headers: { 'content-type': res.headers.get('content-type') ?? 'application/json', ...h } });
  }

  if (path.startsWith('/api/')) {
    if (!API_ROUTES.some(([m, re]) => m === request.method && re.test(path))) return json({ message: 'Not found' }, 404, h);
    const auth = request.headers.get('authorization');
    if (!/^Bearer [\w.-]+$/.test(auth ?? '')) return json({ message: 'Missing bearer token' }, 401, h);
    const headers = { authorization: auth };
    const type = request.headers.get('content-type');
    if (type) headers['content-type'] = type;
    const init = { method: request.method, headers };
    if (request.method !== 'GET') init.body = await request.arrayBuffer();
    const res = await fetchImpl(STRAVA + '/api/v3' + path.slice(4) + url.search, init);
    return new Response(res.body, { status: res.status, headers: { 'content-type': res.headers.get('content-type') ?? 'application/json', ...h } });
  }
  return json({ message: 'Not found' }, 404, h);
}

export default { fetch: (request, env) => handle(request, env) };
