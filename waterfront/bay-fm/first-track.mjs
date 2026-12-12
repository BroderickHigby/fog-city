// Native media requests can sit behind hundreds of city assets. Let just the
// first song stream at high priority, on the gesture that unlocks the radio.
// No support for MP3 MediaSource (or a data saver)? Use normal Audio playback.
export function startFirstTrack(player, url, fallback) {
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

  async function feed(opened) {
    // Start the request synchronously, ahead of the less urgent street samples.
    const response = await fetch(url, { priority: 'high', signal });
    // A 206 response would make the end of a byte range sound like the end of the song.
    if (response.status !== 200 || !response.body) throw Error('Incomplete radio stream');
    await opened;
    if (signal.aborted) return;
    const buffer = stream.addSourceBuffer('audio/mpeg');
    buffer.addEventListener('error', fail, { once: true, signal });
    const reader = response.body.getReader();
    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (signal.aborted) return;
      if (done) {
        if (!buffer.buffered.length) throw Error('Empty radio stream');
        stream.endOfStream();
        clearTimeout(timer);
        return;
      }
      // SourceBuffer allows only one append at a time.
      progress();
      await new Promise(resolve => {
        buffer.addEventListener('updateend', resolve, { once: true });
        buffer.appendBuffer(value);
      });
    }
  }

  try {
    if (!globalThis.MediaSource?.isTypeSupported?.('audio/mpeg') || globalThis.navigator?.connection?.saveData) return null;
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
