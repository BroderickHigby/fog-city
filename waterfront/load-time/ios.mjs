// iPadOS can request a desktop site. A pointer or touchscreen alone isn't an iOS signal.
export function appleTouch({ userAgent = '', maxTouchPoints = 0 } = {}) {
  return /iPhone|iPod|iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

export const ios = appleTouch(globalThis.navigator);

// Meshopt's worker pool handles replies, but a worker that fails to start can leave a
// model's promise pending forever. Its async API copies the input before transfer.
// On the first missed deadline, let the original WASM decoder finish outstanding
// requests with their original bytes. Subsequent buffers bypass the broken pool.
export function guardedDecoder(decoder, deadlineMs = 4000) {
  if (!decoder.decodeGltfBufferAsync) return decoder;
  let inline = false;
  return {
    ...decoder,
    async decodeGltfBufferAsync(count, size, bytes, mode, filter) {
      if (!inline) {
        let timer;
        try {
          const timedOut = new Promise(resolve => { timer = setTimeout(resolve, deadlineMs); });
          const result = await Promise.race([decoder.decodeGltfBufferAsync(count, size, bytes, mode, filter), timedOut]);
          if (result !== undefined) return result;
          inline = true;
        } finally {
          clearTimeout(timer);
        }
      }
      await decoder.ready;
      const target = new Uint8Array(count * size);
      decoder.decodeGltfBuffer(target, count, size, bytes, mode, filter);
      return target;
    },
  };
}
