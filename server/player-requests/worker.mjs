// Player requests: the game's microphone button (waterfront/voice-requests) talks to this Worker.
//   POST /transcribe  a recording (audio/*), answers { words }. The sound is not kept.
//   POST /requests    { words, how, place, x, z, mode, device, revision }, answers { id }.
//   GET  /health
// A stored request waits in D1 until the filing job (scripts/requests/file-issues.mjs, every half hour)
// makes it a GitHub issue. This Worker holds no GitHub token: whoever breaks it cannot write to the repository.
//
// Bindings (wrangler.jsonc): DB (D1), AI (Workers AI), ALLOWED_ORIGINS. No secret to set. See README.md.
import { addressKey } from '../leaderboard/rate-limit.mjs';
import { plainWords, wordsProblem } from './words.mjs';

export const MODEL = '@cf/openai/whisper-large-v3-turbo';
export const LIMITS = Object.freeze({
  audioBytes: 600_000,          // 30 s, also from a browser that ignores the asked bit rate
  jsonBytes: 6_000,
  speech: { limit: 20, windowMs: 60 * 60_000 },     // recordings, per address
  send: { limit: 10, windowMs: 60 * 60_000 },       // requests, per address
  // Speech for everyone together, per UTC day. Workers AI gives about 200 minutes a day free of charge;
  // 120 keeps clear of it, so this can never cost money.
  speechSecondsPerDay: 120 * 60,
  requestsPerDay: 300,
});
const CLIP_S = 30, DAY_MS = 86_400_000, KEEP_FILED_MS = 30 * DAY_MS;
const LOOPBACK = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;

const base64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** The body, or null when it is larger than `most` (read no further than that). */
async function bodyUpTo(request, most) {
  if (Number(request.headers.get('content-length')) > most) return null;
  const parts = [];
  let size = 0;
  for await (const part of request.body ?? []) {
    size += part.byteLength;
    if (size > most) return null;
    parts.push(part);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.byteLength; }
  return all;
}

/** Adds to a count that starts again after windowMs. Answers the new count. */
async function add(db, key, by, until, now) {
  const row = await db.prepare(`INSERT INTO windows (key, count, until) VALUES (?1, ?2, ?3)
    ON CONFLICT(key) DO UPDATE SET count = CASE WHEN until <= ?4 THEN ?2 ELSE count + ?2 END, until = CASE WHEN until <= ?4 THEN ?3 ELSE until END
    RETURNING count`).bind(key, by, until, now).first();
  return row.count;
}

/** The address of the caller, scrambled with a key that only this database has. */
async function caller(db, request) {
  await db.prepare('INSERT OR IGNORE INTO meta (key, value) VALUES (?1, ?2)').bind('salt', crypto.randomUUID() + crypto.randomUUID()).run();
  const { value } = await db.prepare('SELECT value FROM meta WHERE key = ?1').bind('salt').first();
  const text = value + addressKey(request.headers.get('cf-connecting-ip'));
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))).slice(0, 32);
}

const word = (value, most) => (typeof value === 'string' ? plainWords(value).slice(0, most).trim() || null : null);
const metre = (value) => (Number.isFinite(value) && Math.abs(value) < 50_000 ? Math.round(value) : null);

export async function handle(request, env, now = Date.now()) {
  const url = new URL(request.url), origin = request.headers.get('origin');
  if (request.method === 'GET' && url.pathname === '/health') return new Response('ok');
  const allowed = origin && (LOOPBACK.test(origin) || String(env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).includes(origin));
  const headers = { vary: 'origin', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...(allowed ? { 'access-control-allow-origin': origin } : {}) };
  const answer = (status, body) => Response.json(body, { status, headers });
  const no = (status, error, message) => answer(status, { error, message });
  if (!['/transcribe', '/requests'].includes(url.pathname)) return no(404, 'not_found', 'Nothing here.');
  if (!allowed) return no(403, 'origin', 'Only the game can use this.');
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...headers, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } });
  if (request.method !== 'POST') return no(405, 'method', 'Use POST.');

  const db = env.DB, dayEnd = (Math.floor(now / DAY_MS) + 1) * DAY_MS;
  const tooMany = async (bucket) => {
    const rule = LIMITS[bucket];
    return await add(db, bucket + ':' + await caller(db, request), 1, now + rule.windowMs, now) > rule.limit;
  };

  if (url.pathname === '/transcribe') {
    if (!/^(?:audio|video)\/(?:webm|ogg|mp4|mpeg|wav|x-m4a|aac)\b/.test(request.headers.get('content-type') ?? '')) return no(415, 'type', 'That is not a recording.');
    const sound = await bodyUpTo(request, LIMITS.audioBytes);
    if (!sound) return no(413, 'too_long', 'That was too long. Try again in under 30 seconds.');
    if (sound.length < 1000) return no(422, 'silent', 'We heard nothing. Try again, or type it.');
    if (await tooMany('speech')) return no(429, 'slow_down', 'That is a lot of talking. Type it, or try again in an hour.');
    // (a clip counts as 30 s before it is heard; one that turns out longer counts for what it was)
    if (await add(db, 'day:speech', CLIP_S, dayEnd, now) > LIMITS.speechSecondsPerDay) return no(429, 'day_full', 'Voice is used up for today. You can still type it.');
    let heard;
    try {
      heard = await env.AI.run(MODEL, { audio: base64(sound), task: 'transcribe', vad_filter: true });
    } catch (error) {
      console.error('player-requests: speech failed: ' + String(error?.message ?? error));
      return no(502, 'speech', 'We could not make that out. Try again, or type it.');
    }
    const seconds = Math.ceil(Number(heard?.transcription_info?.duration) || 0);
    if (seconds > CLIP_S) await add(db, 'day:speech', seconds - CLIP_S, dayEnd, now);
    const words = plainWords(heard?.text);
    if (!words) return no(422, 'silent', 'We heard nothing. Try again, or type it.');
    return answer(200, { words });
  }

  const raw = await bodyUpTo(request, LIMITS.jsonBytes);
  if (!raw) return no(413, 'too_long', 'That is too long.');
  let body;
  try { body = JSON.parse(new TextDecoder().decode(raw)); } catch { body = null; }
  if (!body || typeof body !== 'object' || typeof body.words !== 'string') return no(400, 'body', 'Send the words of the request.');
  const problem = wordsProblem(body.words);
  if (problem) return no(422, 'words', problem);
  if (await tooMany('send')) return no(429, 'slow_down', 'Thanks! That is enough from you for this hour.');
  if (await add(db, 'day:requests', 1, dayEnd, now) > LIMITS.requestsPerDay) return no(429, 'day_full', 'The box is full for today. Please try again tomorrow.');
  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO requests (id, at, words, how, place, x, z, mode, device, revision) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)').bind(
    id, now, plainWords(body.words), body.how === 'voice' ? 'voice' : 'typed', word(body.place, 60), metre(body.x), metre(body.z), word(body.mode, 20),
    body.device === 'touch' ? 'touch' : 'computer', /^[0-9a-f]{7,40}$/.test(body.revision ?? '') ? body.revision.slice(0, 12) : null,
  ).run();
  return answer(201, { id });
}

/** Every hour: old counts go, and so do requests 30 days after they became an issue. */
export async function tidy(env, now = Date.now()) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM windows WHERE until <= ?1').bind(now),
    env.DB.prepare('DELETE FROM requests WHERE filed_at IS NOT NULL AND filed_at <= ?1').bind(now - KEEP_FILED_MS),
  ]);
}

export default {
  async fetch(request, env) {
    try { return await handle(request, env); } catch (error) {
      console.error('player-requests: ' + String(error?.message ?? error));
      return Response.json({ error: 'server', message: 'That did not work. Please try again.' }, { status: 500, headers: { 'access-control-allow-origin': request.headers.get('origin') ?? '*' } });
    }
  },
  scheduled: (event, env) => tidy(env),
};
