// Whether this page has the microphone button, and where its request server is (server/player-requests). Pure.
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
export const LOCAL_SERVER = 'http://127.0.0.1:8793';

/**
 * - A hosted page: the server that the page names in <meta name="fog-city-requests" content="https://...">.
 * - A page on this machine: only with ?requests=1 (LOCAL_SERVER) or ?requests=http://127.0.0.1:<port>, so a
 *   test never files a request with the owner.
 * - The apps: none. Their rules let the game reach only the two game servers.
 * - ?requests=0 turns it off anywhere.
 * Answers the server's address with no slash at the end, or null.
 */
export function requestServer({ search = '', meta = null, location = {}, app = false } = {}) {
  const want = new URLSearchParams(search).get('requests');
  if (app || want === '0' || !/^https?:$/.test(location.protocol ?? '')) return null;
  const local = LOOPBACK.has(location.hostname);
  if (local && !want) return null;
  try {
    const url = new URL(local ? (want === '1' ? LOCAL_SERVER : want) : String(meta ?? '').trim());
    if (local ? url.protocol === 'http:' && LOOPBACK.has(url.hostname) : url.protocol === 'https:') return url.origin;
  } catch { /* no address: no button */ }
  return null;
}

export const CLIP_MS = 30_000;
/** A recording's clock, "0:07". */
export const clock = (ms) => { const s = Math.min(Math.floor(ms / 1000), CLIP_MS / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
/** New words after the ones that stand in the field. */
export const joined = (before, more) => [before.trim(), more.trim()].filter(Boolean).join(' ').slice(0, 600);
/** Enough to send? The server has the last word (server/player-requests/words.mjs, MIN_WORDS_LENGTH). */
export const canSend = (words) => words.replace(/[^\p{L}]/gu, '').length >= 8;
