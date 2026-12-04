// Forwards the game's PostHog analytics from a Fog City address to PostHog's US cloud, so ad
// blockers that block posthog.com do not drop every count. It only passes PostHog's own ingestion
// and asset paths through, strips cookies, and adds nothing. See README.md here.

const API_HOST = 'us.i.posthog.com';
const ASSET_HOST = 'us-assets.i.posthog.com';
// (the paths posthog-js uses: events, batches, flags, remote config and its static files)
const API_PATHS = /^\/(e|i\/v0\/e|batch|capture|track|engage|s|decide|flags|array)(\/|$)/;

/** Where a request to this Worker goes at PostHog, or null for anything else. */
export function upstreamFor(url) {
  const { pathname, search } = new URL(url);
  if (pathname.startsWith('/static/')) return 'https://' + ASSET_HOST + pathname + search;
  if (API_PATHS.test(pathname)) return 'https://' + API_HOST + pathname + search;
  return null;
}

export async function relay(request, fetchImpl = fetch) {
  const target = upstreamFor(request.url);
  if (request.method === 'GET' && new URL(request.url).pathname === '/health') return new Response('ok');
  if (!target) return new Response('Not found', { status: 404 });
  const headers = new Headers(request.headers);
  headers.delete('cookie');
  headers.delete('host');
  // (PostHog reads the visitor's address for geography from this header)
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) headers.set('x-forwarded-for', ip);
  const init = { method: request.method, headers, redirect: 'manual' };
  if (!['GET', 'HEAD'].includes(request.method)) init.body = await request.arrayBuffer();
  return fetchImpl(target, init);
}

export default { fetch: (request) => relay(request) };
