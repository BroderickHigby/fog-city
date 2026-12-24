// iPadOS can request a desktop site. A pointer or touchscreen alone isn't an iOS signal.
export function appleTouch({ userAgent = '', maxTouchPoints = 0 } = {}) {
  return /iPhone|iPod|iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

export const ios = appleTouch(globalThis.navigator);

/** While jobs are open, the pool is looked at every LOOK_MS. */
const LOOK_MS = 500;
/** So many looks in a row without one answer from any worker: the pool is broken (4 seconds). */
const SILENT_LOOKS = 8;

// Meshopt's worker pool handles replies, but a worker that fails to start leaves a model's promise
// pending forever. Its async API copies the input before the transfer, so the bytes are still here:
// when the pool is silent, the original decoder on the page's own thread does the open jobs and all
// later ones. Only silence counts, not how long one job waits: a healthy but slow phone needs over
// 4 seconds for some answers (a long queue, a busy page), and without the workers every later model
// would stop the game for a moment. A long task on the page's thread or a trip to another app is one look.
export function guardedDecoder(decoder) {
  if (!decoder.decodeGltfBufferAsync) return decoder;
  const open = new Set(); // a way out for each job without an answer
  let broken = false, silent = 0, looking = null;
  function look() {
    if (++silent < SILENT_LOOKS) return;
    broken = true;
    for (const giveUp of open) giveUp();
  }
  /** The worker's answer, or null when the pool is broken. */
  const answerOf = (job) => new Promise((resolve, reject) => {
    const close = () => {
      open.delete(giveUp);
      if (!open.size) { clearInterval(looking); looking = null; }
    };
    const giveUp = () => { close(); resolve(null); };
    if (!open.size) silent = 0;
    open.add(giveUp);
    looking ??= setInterval(look, LOOK_MS);
    job.finally(() => { silent = 0; close(); }).then(resolve, reject);
  });
  return {
    ...decoder,
    async decodeGltfBufferAsync(count, size, bytes, mode, filter) {
      const answer = broken ? null : await answerOf(decoder.decodeGltfBufferAsync(count, size, bytes, mode, filter));
      if (answer) return answer;
      await decoder.ready;
      const target = new Uint8Array(count * size);
      decoder.decodeGltfBuffer(target, count, size, bytes, mode, filter);
      return target;
    },
  };
}
