// Native media requests can sit behind hundreds of city assets. Let just the
// first song stream at high priority, on the gesture that unlocks the radio.
// No support for MP3 MediaSource (or a data saver)? Use normal Audio playback.
// In WebKit, an MP3 MediaSource connected to Web Audio can advance the
// playback clock while producing silence. Feed those players the URL directly.
export function nativeMusic({ vendor = '', userAgent = '' } = {}) {
  return vendor.startsWith('Apple') || /iPhone|iPad|iPod/.test(userAgent) ||
    (/AppleWebKit/.test(userAgent) && !/Chrome|Chromium/.test(userAgent));
}

export function startFirstTrack(player, url, fallback, early = false) {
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

  // An early press only needs the opening 32 seconds of the 192 kbps
  // track. Leave bandwidth for the road, then continue in the same decoder.
  const prefix = 768 * 1024;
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
      clearTimeout(timer);
      await new Promise(resolve => { timer = setTimeout(resolve, 15000); });
      if (signal.aborted) return;
      progress();
      const rest = await fetch(url, { headers: { Range: 'bytes=' + prefix + '-' }, signal });
      if (rest.status !== 206 || rest.headers.get('Content-Range') !== 'bytes ' + prefix + '-' + (total-1) + '/' + total ||
          await append(rest) !== total - prefix) throw Error('Incomplete radio continuation');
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
