// Fog City is desktop-only for now. A phone that opens the game is sent to this folder's page,
// which offers to email the link so the visitor can play on a computer. Tablets go on to the game:
// their screens fit the touch controls. No DOM here, so node tests run it.
//
// The game page (../index.html) carries the same phone test in a small inline script, so a phone
// leaves before the game's own code downloads; gate.spec-node.mjs checks the two match.
import { boardUrl } from '../profile/api.mjs';

/** Phones by their browser name. An iPad or an Android tablet does not match. */
export const PHONE_UA = /iPhone|iPod|Android.+Mobile|Windows Phone/;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '']);

/** Whether this visitor gets the phone page. `?phone=1` forces it and `?phone=0` skips it. */
export function wantsPhonePage({ search = '', userAgent = '' }) {
  const want = new URLSearchParams(search).get('phone');
  return want === '1' || (want !== '0' && PHONE_UA.test(userAgent));
}

// The line under the form and the label of its tick box, by version: a copy of
// server/leaderboard/consent.mjs (server/leaderboard/test checks the two match). Never edit a
// published version: add a new one, so each stored address keeps the words it was given under.
export const LINK_TEXTS = Object.freeze({
  '2026-12-04': {
    line: 'We will send one email with the link. We keep your address for up to 30 days after that, then delete it. Every email has a link that removes it at once.',
    notify: 'Also email me when Fog City comes to phones.',
  },
});
export const CURRENT_LINK_TEXT = '2026-12-04';

const EMAIL = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,63}$/;

/** What is wrong with a typed address, or null. The server checks again with the same rule. */
export function emailProblem(email) {
  const text = String(email ?? '').trim();
  if (!text) return 'Type your email address.';
  if (text.length > 254 || !EMAIL.test(text)) return 'That email address does not look right.';
  return null;
}

/**
 * The server that takes the request: the board the page names when it is hosted; on this machine
 * a local board only (`?boardUrl=`, loopback), so a test never writes to the public one.
 */
export function linkServer(search = '', meta = null, hostname = '') {
  return LOOPBACK.has(hostname) ? boardUrl(search, null) : boardUrl('', meta);
}

/** Asks the server to mail the link: { ok: true, mailing } (mailing false: the mail goes out later) or { ok: false, reason, message }. Never throws. */
export async function requestLink({ base, email, notify = false, fetch = globalThis.fetch, timeoutMs = 10_000 }) {
  const problem = emailProblem(email);
  if (problem) return { ok: false, reason: 'bad_email', message: problem };
  try {
    const res = await fetch(base + '/desktop-link', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: String(email).trim(), consentVersion: CURRENT_LINK_TEXT, notify: Boolean(notify) }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status === 202) return { ok: true, mailing: (await res.json().catch(() => null))?.mailing !== false };
    if (res.status === 422) return { ok: false, reason: 'bad_email', message: 'That email address does not look right.' };
    if (res.status === 429) return { ok: false, reason: 'rate_limited', message: 'Too many requests from this connection. Try again in a while.' };
    return { ok: false, reason: 'server', message: 'That did not go through. Try again in a moment.' };
  } catch {
    return { ok: false, reason: 'offline', message: 'That did not go through. Check your connection and try again.' };
  }
}
