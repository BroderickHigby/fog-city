// Signed run tokens and the other random secrets. A run token is issued when a race starts:
// base64url(JSON {r: run id, p: player id, c: course id, i: issued at ms}) + "." + HMAC-SHA256.
// The run id is also stored, so each token is good for one finish only.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const randomId = (bytes = 16) => randomBytes(bytes).toString('base64url');
export const sha256 = (text) => createHash('sha256').update(text).digest('hex');

export function sameText(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

export function signRun(secret, run) {
  const body = Buffer.from(JSON.stringify({ r: run.id, p: run.playerId, c: run.courseId, i: run.issuedAt })).toString('base64url');
  return body + '.' + createHmac('sha256', secret).update(body).digest('base64url');
}

/** The run inside a token, or null when the token is malformed or its signature is wrong. */
export function readRun(secret, token) {
  if (typeof token !== 'string' || token.length > 512) return null;
  const [body, mac, extra] = token.split('.');
  if (!body || !mac || extra !== undefined) return null;
  if (!sameText(mac, createHmac('sha256', secret).update(body).digest('base64url'))) return null;
  try {
    const { r, p, c, i } = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (typeof r !== 'string' || typeof p !== 'string' || typeof c !== 'string' || !Number.isInteger(i)) return null;
    return { id: r, playerId: p, courseId: c, issuedAt: i };
  } catch { return null; }
}
