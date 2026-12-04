// Multiplayer sign-in: the session token the room server signs, and the check of a Google ID token
// ("Sign in with Google"). Web Crypto only, so the same code runs in Node and in a Cloudflare Worker.
const text = new TextEncoder();

export function toBase64Url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function fromBase64Url(value) {
  const s = atob(String(value).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
export const randomToken = (bytes = 24) => toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
export async function sha256(value) {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', text.encode(value))));
}

const hmacKey = (secret) => crypto.subtle.importKey('raw', text.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

/** A signed token carrying `payload` (a small object; `exp` is its end, epoch ms). */
export async function signToken(secret, payload) {
  const body = toBase64Url(text.encode(JSON.stringify(payload)));
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), text.encode(body)));
  return body + '.' + toBase64Url(mac);
}
/** The payload of a token this server signed that has not run out, or null. */
export async function readToken(secret, token, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 600) return null;
  const [body, mac, more] = token.split('.');
  if (!body || !mac || more !== undefined) return null;
  try {
    if (!await crypto.subtle.verify('HMAC', await hmacKey(secret), fromBase64Url(mac), text.encode(body))) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(body)));
    return payload && typeof payload === 'object' && Number.isFinite(payload.exp) && payload.exp > now ? payload : null;
  } catch { return null; }
}

export const GOOGLE_KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

/** Google's public signing keys, kept for an hour. */
export function googleKeySource(fetchImpl = globalThis.fetch, now = Date.now) {
  let kept = null, until = 0;
  return async () => {
    if (kept && now() < until) return kept;
    const res = await fetchImpl(GOOGLE_KEYS_URL);
    if (!res.ok) throw Error('Google keys: ' + res.status);
    kept = (await res.json()).keys ?? [];
    until = now() + 60 * 60_000;
    return kept;
  };
}

/**
 * Checks the ID token Google's sign-in button hands the page (a JWT signed RS256): the signature
 * against Google's keys, that it was made for this game (`aud` is our client id), by Google, and has
 * not run out. Returns { sub, name } (Google's id for the person and their first name), or null.
 */
export async function verifyGoogleIdToken(jwt, { clientId, keys, now = Date.now() }) {
  if (!clientId || typeof jwt !== 'string' || jwt.length > 4096) return null;
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  try {
    const decoder = new TextDecoder();
    const header = JSON.parse(decoder.decode(fromBase64Url(parts[0])));
    const claims = JSON.parse(decoder.decode(fromBase64Url(parts[1])));
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;
    const jwk = (await keys()).find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromBase64Url(parts[2]), text.encode(parts[0] + '.' + parts[1]))) return null;
    if (claims.aud !== clientId || !GOOGLE_ISSUERS.has(claims.iss)) return null;
    if (!Number.isFinite(claims.exp) || claims.exp * 1000 <= now) return null;
    if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 64) return null;
    return { sub: claims.sub, name: typeof claims.given_name === 'string' ? claims.given_name : typeof claims.name === 'string' ? claims.name : '' };
  } catch { return null; }
}
