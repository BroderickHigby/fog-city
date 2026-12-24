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
 * should play the URL itself. `early`: the press came before the street was on screen.
 * `shown()`: is the street on screen (the first frame is in)? `pollMs`: how often an early stream checks.
 * Players that take the URL (`nativeMusic`) get `startNativeOpening` on an early press, unless `nativeOpening`
 * is false; `fade(level, seconds)` ramps the player's own gain for its one move there.
 */
export function startFirstTrack(player, url, fallback, early = false,
  { shown = () => Boolean(globalThis.document?.body?.classList.contains('city-ready')), pollMs = 500,
    nativeOpening = true, fade } = {}) {
  if (nativeMusic(globalThis.navigator) && !globalThis.navigator?.connection?.saveData)
    return early && nativeOpening ? startNativeOpening(player, url, fallback, { shown, pollMs, fade }) : null;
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

// The native path's sizes: the opening held in memory (21.8 s of the 192 kbps track), when to ask for the rest
// before the street is on screen, when the URL takes over rather than let the opening end (an `ended` would
// skip the song), the fade around the one move, and the silence before the opening is here (480 kB in memory for
// its short life; a line that needs longer for the opening gives the URL to the player).
export const NATIVE_OPENING = Object.freeze({ prefix: 512 * 1024, aheadS: 6, stopS: 0.5, fadeS: 0.03, silenceS: 30 });

/**
 * How long the opening plays: the bytes after the first MPEG audio frame header at that frame's bit rate (the
 * radio's tracks are constant bit rate). Not the player's duration: an Info frame makes it the whole song's.
 * Without a readable header, the shortest it can be (320 kbps).
 */
export function mp3Seconds(bytes) {
  let at = 0;
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) // ID3v2: a 10-byte header and a syncsafe size
    at = 10 + ((bytes[6] & 0x7f) << 21 | (bytes[7] & 0x7f) << 14 | (bytes[8] & 0x7f) << 7 | (bytes[9] & 0x7f));
  for (; at + 3 < bytes.length && at < 65536; at++) {
    if (bytes[at] !== 0xff || (bytes[at + 1] & 0xe0) !== 0xe0) continue;
    const version = (bytes[at + 1] >> 3) & 3, layer = (bytes[at + 1] >> 1) & 3, index = bytes[at + 2] >> 4;
    if (layer !== 1 || version === 1 || index === 0 || index === 15) continue; // (Layer III only)
    const kbps = (version === 3 ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
      : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160])[index];
    return (bytes.length - at) * 8 / (kbps * 1000);
  }
  return bytes.length * 8 / 320000;
}

// Silence while the opening downloads: the press's own play() call then has a source, so the player is unlocked
// for the moves that follow (iOS allows play() only in a gesture). Long enough never to loop: a looped quarter
// second made WebKit on Linux seek back without end, up to several times a millisecond, until the page hung or
// its sound thread crashed (2026-12-24, 7 of 32 starts; none of 24 without the opening).
function silence(seconds = NATIVE_OPENING.silenceS, rate = 8000) {
  const samples = Math.round(seconds * rate), view = new DataView(new ArrayBuffer(44 + 2 * samples));
  const text = (at, value) => { for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i)); };
  text(0, 'RIFF'); view.setUint32(4, 36 + 2 * samples, true); text(8, 'WAVE'); text(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, 2 * rate, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, 2 * samples, true);
  return new Blob([view.buffer], { type: 'audio/wav' });
}

/**
 * Players that take the URL (WebKit): Safari's player downloads the whole song (3.3 MB) once it plays, next
 * to the start's own files. On an early press, play the opening from memory instead, ask for the rest once
 * the street is on screen (or when the opening runs low), and move the player to the whole song, also from
 * memory, where it is: one short stop, faded. Each move is a `radio move` performance measure. Returns a
 * cancel function (with `ended()`, for the player's `ended` handler); `fallback(position)` takes over with the
 * URL if a request or the player fails.
 */
export function startNativeOpening(player, url, fallback,
  { shown = () => Boolean(globalThis.document?.body?.classList.contains('city-ready')), pollMs = 500,
    fade = async () => {} } = {}) {
  const { prefix, aheadS, stopS, fadeS } = NATIVE_OPENING;
  const controller = new AbortController();
  const { signal } = controller;
  const ours = new Set();
  let timer;
  const blob = (parts, type = 'audio/mpeg') => {
    const at = URL.createObjectURL(new Blob(parts, { type }));
    ours.add(at);
    return at;
  };
  const release = keep => {
    for (const at of ours) if (at !== keep) { URL.revokeObjectURL(at); ours.delete(at); }
  };
  const cancel = () => {
    clearTimeout(timer);
    controller.abort();
    release(null);
  };
  let quiet = null, opening = null, openingS = 0, movingTo = 0;
  function fail() {
    if (signal.aborted) return;
    // At the opening's end the player's clock can jump to the whole song's length (its Info frame); in a move
    // the new source starts at 0 until it has seeked.
    const on = ours.has(player.src), at = !on || player.src === quiet ? 0
      : player.src === opening ? Math.min(player.currentTime, openingS) : Math.max(player.currentTime, movingTo);
    cancel();
    if (on) fallback(at);
  }
  const sleep = ms => new Promise(resolve => { timer = setTimeout(resolve, ms); });
  const ahead = () => openingS - player.currentTime;
  const event = name => new Promise((resolve, reject) => {
    player.addEventListener(name, resolve, { once: true, signal });
    signal.addEventListener('abort', () => reject(Error('Radio opening cancelled')), { once: true });
  });
  async function move(target, position, unheard) {
    const resume = !player.paused;
    if (resume && !unheard) await fade(0, fadeS);
    if (signal.aborted) return;
    const at = position ?? player.currentTime, start = performance.now();
    movingTo = at;
    player.src = target;
    if (at > 0) {
      await event('loadedmetadata');
      player.currentTime = at;
      await event('seeked');
    }
    if (resume) await player.play();
    try { performance.measure('radio move', { start, end: performance.now(), detail: { at } }); } catch { /* (timing only) */ }
    if (resume && !unheard) await fade(1, fadeS);
  }
  async function run() {
    const head = await fetch(url, { priority: 'high', signal, headers: { Range: 'bytes=0-' + (prefix - 1) } });
    const range = head.status === 206 && head.headers.get('Content-Range')?.match(/^bytes 0-(\d+)\/(\d+)$/);
    const end = range ? Number(range[1]) : -1, total = range ? Number(range[2]) : 0;
    if (!range || end !== Math.min(prefix, total) - 1) throw Error('Invalid radio intro');
    const first = await head.arrayBuffer();
    if (first.byteLength !== end + 1) throw Error('Truncated radio intro');
    if (signal.aborted) return;
    openingS = mp3Seconds(new Uint8Array(first));
    opening = blob([first]);
    await move(opening, 0, true);
    if (signal.aborted) return;
    release(opening);
    if (end + 1 === total) return;
    // Never let the opening end while the rest downloads: just before its end, the URL takes over from there.
    player.addEventListener('timeupdate', () => {
      if (player.src === opening && !player.paused && ahead() < stopS) fail();
    }, { signal });
    while (!signal.aborted && !shown() && ahead() >= aheadS) await sleep(pollMs);
    if (signal.aborted) return;
    const tail = await fetch(url, { signal, headers: { Range: 'bytes=' + (end + 1) + '-' } });
    if (tail.status !== 206 || tail.headers.get('Content-Range') !== 'bytes ' + (end + 1) + '-' + (total - 1) + '/' + total)
      throw Error('Incomplete radio continuation');
    const rest = await tail.arrayBuffer();
    if (rest.byteLength !== total - end - 1) throw Error('Incomplete radio continuation');
    if (signal.aborted) return;
    const whole = blob([first, rest]);
    await move(whole, null, false);
    if (signal.aborted) return;
    // Done: stop listening, and keep the whole song's address until the player leaves it.
    clearTimeout(timer);
    controller.abort();
    release(whole);
    player.addEventListener('emptied', function leave() {
      if (player.src === whole) return;
      player.removeEventListener('emptied', leave);
      URL.revokeObjectURL(whole);
    });
  }
  player.addEventListener('error', fail, { signal });
  player.src = quiet = blob([silence()], 'audio/wav');
  run().catch(fail);
  // The opening can still end first, while a long task holds the page's timers (and the silence, on a very slow
  // line): the player's `ended` handler asks this, and the URL takes over from there (true) instead of the next song.
  cancel.ended = () => {
    if (signal.aborted || !ours.has(player.src)) return false;
    fail();
    return true;
  };
  return cancel;
}
