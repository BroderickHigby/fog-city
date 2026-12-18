// Ghost races: a race run as data. A run is the car's place 10 times a second from the green light
// to the line, packed into 8 bytes a sample (a four-minute race is about 19 KB, 26 KB as text).
// The same text is kept on this device, sent to the leaderboard and played back as a ghost car.
// Pure: no three.js, no DOM, no clock.
//
// Layout (little endian), then base64url:
//   header, 16 bytes: 'F' 'G', version (1), samples a second (10), sample count u32,
//                     the first sample's x and z in centimetres (i32 each)
//   a sample, 8 bytes: dx, dz from the sample before (i16 centimetres; the first is 0, 0),
//                     y (i16 centimetres), heading (u16: 65536 to the turn)
// A step too long for 16 bits (a reset to the course) is cut to the limit; the packed place then
// catches up over the next samples, so nothing drifts.

export const GHOST = Object.freeze({
  version: 1,
  /** Samples a second. */
  rate: 10,
  header: 16, sample: 8,
  /** The longest run kept: 15 minutes. A longer race has no ghost. */
  maxSamples: 9000,
  /** A step longer than this (m) between two samples is a reset: the ghost jumps, it does not slide. */
  jump: 30,
});

const TURN = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrap = (a) => a - TURN * Math.round(a / TURN);

function toText(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
function toBytes(text) {
  const s = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}

/** samples: [{ x, z, y, heading }] at GHOST.rate a second. Returns the packed text, or null for no run or one too long. */
export function encodeGhost(samples) {
  const n = samples.length;
  if (!n || n > GHOST.maxSamples) return null;
  const bytes = new Uint8Array(GHOST.header + n * GHOST.sample), v = new DataView(bytes.buffer);
  let px = Math.round(samples[0].x * 100), pz = Math.round(samples[0].z * 100);
  v.setUint8(0, 0x46); v.setUint8(1, 0x47); v.setUint8(2, GHOST.version); v.setUint8(3, GHOST.rate);
  v.setUint32(4, n, true); v.setInt32(8, px, true); v.setInt32(12, pz, true);
  for (let i = 0; i < n; i++) {
    const s = samples[i], at = GHOST.header + i * GHOST.sample;
    const dx = clamp(Math.round(s.x * 100) - px, -32768, 32767), dz = clamp(Math.round(s.z * 100) - pz, -32768, 32767);
    px += dx; pz += dz;
    v.setInt16(at, dx, true); v.setInt16(at + 2, dz, true);
    v.setInt16(at + 4, clamp(Math.round((s.y ?? 0) * 100), -32768, 32767), true);
    v.setUint16(at + 6, Math.round((((s.heading % TURN) + TURN) % TURN) / TURN * 65536) & 0xffff, true);
  }
  return toText(bytes);
}

/**
 * The run behind a packed text: { rate, count, seconds, x, z, y, heading } (typed arrays, metres and
 * radians), or null when the text is not a run this version reads.
 */
export function decodeGhost(text) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]+$/.test(text)) return null;
  let bytes;
  try { bytes = toBytes(text); } catch { return null; }
  if (bytes.length < GHOST.header + GHOST.sample) return null;
  const v = new DataView(bytes.buffer);
  if (v.getUint8(0) !== 0x46 || v.getUint8(1) !== 0x47 || v.getUint8(2) !== GHOST.version || v.getUint8(3) !== GHOST.rate) return null;
  const n = v.getUint32(4, true);
  if (n < 1 || n > GHOST.maxSamples || bytes.length !== GHOST.header + n * GHOST.sample) return null;
  const x = new Float64Array(n), z = new Float64Array(n), y = new Float32Array(n), heading = new Float32Array(n);
  let px = v.getInt32(8, true), pz = v.getInt32(12, true);
  for (let i = 0; i < n; i++) {
    const at = GHOST.header + i * GHOST.sample;
    px += v.getInt16(at, true); pz += v.getInt16(at + 2, true);
    x[i] = px / 100; z[i] = pz / 100;
    y[i] = v.getInt16(at + 4, true) / 100;
    heading[i] = v.getUint16(at + 6, true) / 65536 * TURN;
  }
  return { rate: GHOST.rate, count: n, seconds: (n - 1) / GHOST.rate, x, z, y, heading };
}

/**
 * Where the ghost is `seconds` after the green light, written into `out`:
 * { x, y, z, heading, pitch, done }. Between two samples it is a straight blend; over a reset it
 * jumps. Before the start it waits on its first sample; `done` is true past its last.
 */
export function ghostPoseAt(ghost, seconds, out = {}) {
  const last = ghost.count - 1, f = clamp(seconds * ghost.rate, 0, last);
  const i = Math.min(Math.floor(f), Math.max(0, last - 1)), j = Math.min(i + 1, last);
  let t = f - i;
  const dx = ghost.x[j] - ghost.x[i], dz = ghost.z[j] - ghost.z[i], run = Math.hypot(dx, dz);
  if (run > GHOST.jump) t = t < .5 ? 0 : 1;
  out.x = ghost.x[i] + dx * t;
  out.z = ghost.z[i] + dz * t;
  out.y = ghost.y[i] + (ghost.y[j] - ghost.y[i]) * t;
  out.heading = ghost.heading[i] + wrap(ghost.heading[j] - ghost.heading[i]) * t;
  // (nose up on a climb: the road's grade between the two samples, none at a standstill or over a jump)
  out.pitch = run > .5 && run <= GHOST.jump ? Math.atan2(ghost.y[j] - ghost.y[i], run) : 0;
  out.done = seconds * ghost.rate >= last;
  return out;
}

/**
 * The gap to the ghost at the player's place: the seconds since the ghost was here (over 0: the
 * player is behind it), or null when the player is not near the ghost's line. `cursor` is
 * { i } and is moved along: the search only looks a little behind and some way ahead of where the
 * player last was, so a course that crosses itself or runs two laps reads the right pass.
 */
export function ghostGap(ghost, cursor, x, z, seconds, { back = 10, ahead = 60, near = 45 } = {}) {
  const from = Math.max(0, cursor.i - back), to = Math.min(ghost.count - 1, cursor.i + ahead);
  let best = -1, bestD = Infinity;
  for (let i = from; i <= to; i++) {
    const d = Math.hypot(ghost.x[i] - x, ghost.z[i] - z);
    if (d < bestD) { bestD = d; best = i; }
  }
  if (best < 0 || bestD > near) return null;
  cursor.i = best;
  // (between the two samples round the nearest one, by the player's place along that piece)
  let at = best;
  const a = Math.max(0, best - 1), b = Math.min(ghost.count - 1, best + 1);
  for (const [p, q] of [[a, best], [best, b]]) {
    const sx = ghost.x[q] - ghost.x[p], sz = ghost.z[q] - ghost.z[p], len2 = sx * sx + sz * sz;
    if (p === q || len2 < 1e-6 || len2 > GHOST.jump * GHOST.jump) continue;
    const u = ((x - ghost.x[p]) * sx + (z - ghost.z[p]) * sz) / len2;
    if (u >= 0 && u <= 1) { at = p + u; break; }
  }
  return seconds - at / ghost.rate;
}
