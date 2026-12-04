// Ghost races (waterfront/ghost): the packed run behind a best time. The board keeps one per
// player and course, the run of the time on the board, and hands it out to race against.
// The format is waterfront/ghost/codec.mjs: base64url of a 16-byte header ('F' 'G', version,
// samples a second, sample count u32, two i32) and 8 bytes a sample. This file checks the shape
// and that the run is as long as the time it claims; it does not replay the drive.
export const GHOST_VERSION = 1;
export const GHOST_RATE = 10;
const HEADER = 16, SAMPLE = 8;
/** The longest run kept: 15 minutes (9,000 samples, 72 KB, 96 KB as text). */
export const GHOST_MAX_SAMPLES = 9000;
export const GHOST_MAX_CHARS = Math.ceil((HEADER + GHOST_MAX_SAMPLES * SAMPLE) * 4 / 3);
/** The largest PUT body: the text and the JSON round it. */
export const GHOST_MAX_BODY = GHOST_MAX_CHARS + 256;
export const GHOST_WHO = Object.freeze(['leader', 'ahead', 'me']);

/** null when `data` is a run of `timeMs`; else why not. */
export function ghostProblem(data, timeMs) {
  if (typeof data !== 'string' || data.length > GHOST_MAX_CHARS || !/^[A-Za-z0-9_-]+$/.test(data)) return 'The ghost is not packed run data.';
  const bytes = Buffer.from(data, 'base64url');
  if (bytes.length < HEADER + SAMPLE) return 'The ghost is too short.';
  if (bytes[0] !== 0x46 || bytes[1] !== 0x47 || bytes[2] !== GHOST_VERSION || bytes[3] !== GHOST_RATE) return 'The ghost is not a version this board reads.';
  const n = bytes.readUInt32LE(4);
  if (n > GHOST_MAX_SAMPLES || bytes.length !== HEADER + n * SAMPLE) return 'The ghost does not hold the samples it counts.';
  // (from the green light to the first sample at or after the line: one sample of slack either way)
  const need = Math.ceil(timeMs / 1000 * GHOST_RATE) + 1;
  if (Math.abs(n - need) > 1) return 'The ghost is not as long as the time.';
  return null;
}
