// Native media requests can sit behind hundreds of city assets. Let just the
// first song stream at high priority, on the gesture that unlocks the radio.
// No support for MP3 MediaSource (or a data saver)? Use normal Audio playback.
// In WebKit, an MP3 MediaSource connected to Web Audio can advance the
// playback clock while producing silence. Feed those players the URL directly.
export function nativeMusic({ vendor = '', userAgent = '' } = {}) {
  return vendor.startsWith('Apple') || /iPhone|iPad|iPod/.test(userAgent) ||
    (/AppleWebKit/.test(userAgent) && !/Chrome|Chromium/.test(userAgent));
}

/**
 * Stream the first song through MediaSource. Returns a cancel function, or null when the native player
 * should play the URL itself (on an early press the game plays it from memory there: memory-song.mjs).
 * `early`: the press came before the street was on screen.
 * `shown()`: is the street on screen (the first frame is in)? `pollMs`: how often an early stream checks.
 */
export function startFirstTrack(player, url, fallback, early = false,
  { shown = () => Boolean(globalThis.document?.body?.classList.contains('city-ready')), pollMs = 500 } = {}) {
  let stream, src, timer;
  const controller = new AbortController();
  const { signal } = controller;
  const cancel = () => {
    clearTimeout(timer);
    controller.abort();
    if (src) URL.revokeObjectURL(src);
  };
  function fail() {
    if (signal.aborted) return;
    cancel();
    if (player.src === src) fallback(player.currentTime);
  }
  // Fall back if sourceopen, the network or the decoder stops making progress.
  function progress() {
    clearTimeout(timer);
    timer = setTimeout(fail, 8000);
  }

  // An early press only needs the opening of the 192 kbps track while the street loads: its first
  // 16 s, then 10.7 s more each time less than AHEAD_S seconds are left in the decoder. Once the
  // street is on screen, the rest in one request. All in the same decoder, byte for byte. (Before
  // 2026-12-23: the first 32 s, then the whole rest 15 s later, which on a phone still loading the city
  // took 2.5 MB of its line.)
  const prefix = 384 * 1024, part = 256 * 1024, AHEAD_S = 6;
  const ahead = buffer => (buffer.buffered.length ? buffer.buffered.end(buffer.buffered.length - 1) - player.currentTime : 0);
  async function feed(opened) {
    const first = await fetch(url, {
      priority: 'high', signal,
      ...(early && { headers: { Range: 'bytes=0-' + (prefix - 1) } }),
    });
    let total;
    if (early && first.status === 206) {
      const range = first.headers.get('Content-Range')?.match(/^bytes 0-(\d+)\/(\d+)$/);
      if (!range || Number(range[1]) !== prefix - 1 || Number(range[2]) <= prefix) throw Error('Invalid radio intro');
      total = Number(range[2]);
    } else if (first.status !== 200) throw Error('Incomplete radio stream');
    await opened;
    if (signal.aborted) return;
    const buffer = stream.addSourceBuffer('audio/mpeg');
    buffer.addEventListener('error', fail, { once: true, signal });

    async function append(response) {
      const reader = response.body.getReader();
      let received = 0;
      while (!signal.aborted) {
        const { value, done } = await reader.read();
        if (done || signal.aborted) break;
        received += value.byteLength;
        progress();
        await new Promise(resolve => {
          buffer.addEventListener('updateend', resolve, { once: true });
          buffer.appendBuffer(value);
        });
      }
      return received;
    }
    const size = await append(first);
    if (signal.aborted) return;
    if (total) {
      if (size !== prefix) throw Error('Truncated radio intro');
      let at = prefix;
      while (at < total) {
        // (no watchdog while it waits on purpose: only a request or the decoder can stall)
        clearTimeout(timer);
        while (!signal.aborted && !shown() && ahead(buffer) >= AHEAD_S) await new Promise(resolve => { timer = setTimeout(resolve, pollMs); });
        if (signal.aborted) return;
        progress();
        const end = shown() ? total - 1 : Math.min(total, at + part) - 1;
        const next = await fetch(url, { headers: { Range: 'bytes=' + at + '-' + (end === total - 1 ? '' : end) }, signal });
        if (next.status !== 206 || next.headers.get('Content-Range') !== 'bytes ' + at + '-' + end + '/' + total ||
            await append(next) !== end + 1 - at) throw Error('Incomplete radio continuation');
        if (signal.aborted) return;
        at = end + 1;
      }
    }
    if (signal.aborted) return;
    if (!buffer.buffered.length) throw Error('Empty radio stream');
    stream.endOfStream();
    clearTimeout(timer);
  }

  try {
    if (nativeMusic(globalThis.navigator) || !globalThis.MediaSource?.isTypeSupported?.('audio/mpeg') || globalThis.navigator?.connection?.saveData) return null;
    stream = new MediaSource();
    src = URL.createObjectURL(stream);
    const opened = new Promise(resolve => stream.addEventListener('sourceopen', resolve, { once: true }));
    player.addEventListener('error', fail, { once: true, signal });
    player.src = src;
    progress();
    feed(opened).catch(fail);
    return cancel;
  } catch {
    cancel();
    return null;
  }
}
