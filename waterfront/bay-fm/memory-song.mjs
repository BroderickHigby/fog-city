// The first song in Safari. Safari's player takes a song only by its address, and it then downloads all of it (3.3 MB) at
// full speed, next to the files that the city waits for: about 2 s more at 12 Mbps. So the game plays this song itself: it
// asks for a few seconds of the file at a time (24 kB a second), decodes them, and puts them one behind the other on its
// own sound output, to the sample. The result has the parts of an <audio> element that the radio uses.
// (Tried on 2026-12-23 and 24 and left: giving the player a new source while it plays hung or crashed WebKit in 7 of 32
// starts; a hand-over from memory to the player in mid-song had to wait 40 s behind the city's late files.)

export const MEMORY_SONG = Object.freeze({
  firstBytes: 128 * 1024, // 5.4 s of a 192 kbps song, 8.2 s at 128 kbps: enough to start with
  nextBytes: 256 * 1024, // 10.9 s (16.4 s) more than the seconds below, each time that less than those are here (so the first time at once)
  lowS: 8, // (the page can stand still for a second or two while it builds the city)
  // A slow computer keeps more from the start: its page stands still for 4 to 8 s at a time, twice in a row, and takes no
  // music in meanwhile. It has few processor cores, or its page stood still for `slowS` seconds already.
  lowSlowS: 30,
  fewCores: 4,
  slowS: 3,
  // Once the start's own files are in, the line is idle for 2 to 3 s. Then the city's late files fill it for most of a
  // minute, and one request can wait 17 s, and a slow computer's decoder 13 s more. So from then on this much is kept.
  lowIdleS: 45,
  lookMs: 250,
});
// An MP3 frame needs data from the frame before it, and its first half sounds together with the end of that one. So each
// part begins this many frames early, and takes over this many before the end of the last part.
const SPARE = 4;
// The sound thread is ahead of the page. A sound that shall begin at an exact time must be asked for a little before it.
const SOON_S = .1;

/**
 * What the start of an MP3 file says about it: the first byte of its music, the bytes and seconds of a frame, the seconds of
 * the whole song, and what the second and third byte of each frame say (without the bit for padding). The tag in front is no
 * music, and neither is a first frame with a table about the file (Info, Xing).
 * A 44.1 kHz song has frames of, say, 417 and 418 bytes, 417.96 on average: `frameBytes` is that average, and each frame
 * lies less than a byte beside its place. Null when there is no music at all.
 */
export function mp3File(bytes, total) {
  let at = 0;
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) // ID3v2: a 10-byte header and a syncsafe size
    at = 10 + ((bytes[6] & 0x7f) << 21 | (bytes[7] & 0x7f) << 14 | (bytes[8] & 0x7f) << 7 | (bytes[9] & 0x7f));
  for (; at + 40 < bytes.length && at < 65536; at++) {
    if (bytes[at] !== 0xff || (bytes[at + 1] & 0xe0) !== 0xe0) continue;
    const version = (bytes[at + 1] >> 3) & 3, layer = (bytes[at + 1] >> 1) & 3;
    const index = bytes[at + 2] >> 4, rate = (bytes[at + 2] >> 2) & 3;
    if (layer !== 1 || version === 1 || rate === 3 || index === 0 || index === 15) continue; // (Layer III only)
    const first = version === 3, mono = bytes[at + 3] >> 6 === 3;
    const kbps = (first ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
      : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160])[index];
    const hertz = [44100, 48000, 32000][rate] / (first ? 1 : version === 2 ? 2 : 4);
    const frameBytes = (first ? 144000 : 72000) * kbps / hertz, frameS = (first ? 1152 : 576) / hertz;
    const table = at + 4 + (first ? (mono ? 17 : 32) : mono ? 9 : 17), name = String.fromCharCode(...bytes.subarray(table, table + 4));
    const kind = [bytes[at + 1], bytes[at + 2] & ~2], file = { start: at, frameBytes, frameS, kind };
    if (name === 'Info' || name === 'Xing') file.start += frameSize(bytes, at, file);
    return { ...file, seconds: Math.floor((total - file.start + 1) / frameBytes) * frameS };
  }
  return null;
}
const isFrame = (bytes, at, { kind }) => bytes[at] === 0xff && bytes[at + 1] === kind[0] && (bytes[at + 2] & ~2) === kind[1];
const frameSize = (bytes, at, { frameBytes }) => Math.floor(frameBytes) + (bytes[at + 2] >> 1 & 1);

/** The first byte to ask for when the music shall come from frame `n` on (a frame can lie a byte before its place). */
export const frameByte = ({ start, frameBytes }, n) => start + Math.floor(n * frameBytes) - (n && frameBytes % 1 ? 1 : 0);
/** The whole frames at the start of `bytes`, which came from `frameByte`: from which byte to which, and how many. */
export function wholeFrames(bytes, file) {
  const size = at => frameSize(bytes, at, file), known = at => at >= bytes.length || isFrame(bytes, at, file);
  let from = 0, count = 0;
  while (from < 3 && !(isFrame(bytes, from, file) && known(from + size(from)))) from++;
  let to = from;
  for (; isFrame(bytes, to, file) && to + size(to) <= bytes.length; count++) to += size(to);
  return { from, to, count };
}

/**
 * How many seconds beside its place the music of a new part lies: a decoder may leave out the first frames, whose data
 * begins before the part. Compares the two parts at the second `at`, where both have music. Null: they do not fit.
 */
export function besidePlace(last, next, at, frameS) {
  const rate = next.buffer.sampleRate, size = Math.round(rate / 50);
  const there = (part, seconds) => { const from = Math.round((seconds - part.first) * rate); return part.buffer.getChannelData(0).subarray(Math.max(0, from), Math.max(0, from) + size); };
  const known = there(last, at), loud = known.reduce((sum, v) => sum + v * v, 1e-6);
  for (let n = 0; n <= 2 * SPARE; n++) {
    const beside = (n & 1 ? -1 : 1) * Math.ceil(n / 2) * frameS, tried = there(next, at + beside);
    if (tried.length === known.length && known.reduce((sum, v, i) => sum + (v - tried[i]) ** 2, 0) < loud / 4) return beside;
  }
  return null;
}

/**
 * Plays a song from memory. It says `playing`, `waiting`, `pause` and `ended` as an <audio> element does, and `error` when
 * it cannot go on (somebody else must play the song, from `currentTime` on).
 * @param to where the sound goes
 * @param idle has the line brought all that the first picture needs?
 * @param cores how many processor cores the computer has
 */
export function songFromMemory({ context, to, url, idle, cores = globalThis.navigator?.hardwareConcurrency ?? 8 }) {
  const { firstBytes, nextBytes, lowS, lowSlowS, fewCores, slowS, lowIdleS, lookMs } = MEMORY_SONG;
  const controller = new AbortController(), { signal } = controller, { sampleRate } = context;
  const song = new EventTarget(), say = name => song.dispatchEvent(new Event(name));
  let file = null; // (mp3File)
  let parts = []; // the music that is here, in order: { buffer, first, from, to, source }. The buffer begins at the song's second `first`; it plays from `from` to `to`.
  let onAir = null; // { from, at }: since the output's time `at` the song plays, from its second `from`
  let place = 0, paused = true; // where the song is while nothing sounds; and does it stand still on purpose?
  let slow = cores <= fewCores;

  const end = () => parts.at(-1)?.to ?? place;
  const now = () => (onAir ? Math.min(end(), onAir.from + Math.max(0, context.currentTime - onAir.at)) : place);
  const whole = () => Boolean(file && parts.length) && end() > file.seconds - .001;
  const missing = () => (whole() ? 0 : (idle() ? lowIdleS : slow ? lowSlowS : lowS) - (end() - now())); // (seconds of music that ought to be here)
  const toSample = seconds => Math.round(seconds * sampleRate) / sampleRate;
  // A part begins only at a frame that is a whole number of samples from the start (each fifth one for a 48 kHz song on a
  // 44.1 kHz output, each 49th the other way round). Then the decoder makes the same samples for it as for the part before.
  const step = () => { for (let n = 1; n < 50; n++) if (Math.abs(n * file.frameS * sampleRate % 1 - .5) > .499) return n; return 1; };

  /** The part sounds from the song's second `from` on, at the time when the song is there. */
  function sound(part, from) {
    const source = part.source = context.createBufferSource();
    source.buffer = part.buffer;
    source.connect(to);
    source.onended = () => {
      source.disconnect();
      if (part.source !== source || part !== parts.at(-1)) return;
      const over = whole();
      silence(end());
      if (over) paused = true;
      say(over ? 'ended' : 'waiting');
    };
    source.start(toSample(onAir.at + from - onAir.from), toSample(from - part.first));
  }
  /** The song plays on from its second `from`. */
  function air(from) {
    onAir = { from, at: context.currentTime + SOON_S };
    parts.forEach((part, i) => {
      const next = parts[i + 1], start = Math.max(from, part.from);
      if (start >= (next?.from ?? part.to)) return;
      sound(part, start);
      if (next) part.source.stop(toSample(onAir.at + next.from - from));
    });
    say('playing');
  }
  function silence(at) {
    for (const part of parts) { part.source?.stop(); part.source = null; }
    onAir = null;
    place = at;
  }

  /** Asks for the next seconds of the song, decodes them and puts them behind what is here. */
  async function more() {
    const takeOver = parts.length ? end() - SPARE * file.frameS : place;
    const frame = file ? Math.max(0, Math.floor((Math.round(takeOver / file.frameS) - SPARE) / step()) * step()) : 0;
    const byte = file ? frameByte(file, frame) : 0;
    const size = file ? nextBytes + Math.ceil(Math.max(0, missing()) / file.frameS * file.frameBytes) : firstBytes;
    const answer = await fetch(url, { priority: 'high', signal, headers: { Range: `bytes=${byte}-${byte + size - 1}` } });
    const range = answer.status === 206 && answer.headers.get('Content-Range')?.match(/^bytes (\d+)-(\d+)\/(\d+)$/)?.map(Number);
    if (!range || range[1] !== byte) throw Error('No part of the song');
    let bytes = new Uint8Array(await answer.arrayBuffer());
    if (bytes.length !== range[2] + 1 - byte) throw Error('The part of the song is not whole');
    if (!file) {
      file = mp3File(bytes, range[3]);
      if (!file) throw Error('Not a song');
      bytes = bytes.subarray(file.start);
    }
    const music = wholeFrames(bytes, file), to = (frame + music.count) * file.frameS;
    if (to <= takeOver) throw Error('The frames of the song are not all of one kind'); // (a place in it is no place in the file)
    const buffer = await context.decodeAudioData(bytes.slice(music.from, music.to).buffer);
    if (signal.aborted) return;
    const next = { buffer, first: frame * file.frameS, from: takeOver, to, source: null };
    const here = now(), last = parts.at(-1);
    if (last) {
      const beside = besidePlace(last, next, next.from, file.frameS);
      if (beside === null) throw Error('The parts of the song do not fit');
      next.first -= beside;
    } else if (here < next.from || here >= next.to) return; // (the song went to another place meanwhile)
    parts = [...parts.filter((part, i) => (parts[i + 1]?.from ?? Infinity) > here), next];
    if (paused) return;
    if (onAir && here < next.from - SOON_S) { // it is not there yet: the two change places at one sample
      last.source.stop(toSample(onAir.at + next.from - onAir.from));
      sound(next, next.from);
    } else { silence(here); air(here); } // it starts, or it stood still for want of music
  }
  async function run() {
    while (!signal.aborted) {
      if (missing() > 0) { await more(); continue; }
      const before = context.currentTime;
      await new Promise(resolve => setTimeout(resolve, lookMs));
      slow ||= context.currentTime - before > slowS;
    }
  }
  function close() {
    controller.abort();
    paused = true;
    silence(now());
  }

  Object.defineProperties(song, Object.getOwnPropertyDescriptors({
    src: url,
    get currentTime() { return now(); },
    set currentTime(seconds) {
      silence(seconds);
      if (!parts.some(part => seconds >= part.from && seconds < part.to)) parts = []; // (the next part comes from there)
      else if (!paused) air(seconds);
    },
    get duration() { return file?.seconds ?? NaN; },
    get paused() { return paused; },
    get ended() { return whole() && now() >= end(); },
    get readyState() { return end() > now() ? 4 : 1; },
    async play() {
      if (!paused || signal.aborted) return;
      paused = false;
      if (end() > place) air(place);
    },
    pause() {
      if (paused) return;
      paused = true;
      silence(now());
      say('pause');
    },
    close,
  }));
  run().catch(() => {
    if (signal.aborted) return;
    close();
    say('error');
  });
  return song;
}
