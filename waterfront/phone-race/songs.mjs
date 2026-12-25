// The race's songs, one after another in one file (build.mjs makes it, sound.js plays it round and round). A player that opens a
// song or begins the next one can hold an iPad for .07 s in the middle of a race. With one file nothing happens there at all.
// The sound itself stays as it is: the frames of the four files in a row, without their tags and their tables of contents.

/** [file in waterfront/assets/radio/, how loud it is played]. (They measure -16.1, -18.5, -18.3 and -18.4 LUFS: with this all four play at -17.5.) */
export const SONGS = Object.freeze([['foolish-game', .85], ['funkorama', 1.12], ['this-beat', 1.1], ['origami', 1.11]]);

/** The number of the song that the radio begins with: by chance, but never the one of the last time (last: its number, or null). */
export function firstSong(count, last = null, chance = Math.random) {
  const others = Array.from({ length: count }, (_, i) => i).filter((i) => i !== last);
  return others[Math.floor(chance() * others.length)] ?? 0;
}

const KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], HZ = [44100, 48000, 32000], SAMPLES = 1152, SIDE = 32; // (MPEG-1 Layer III, two channels)
const word = (bytes, at) => new DataView(bytes.buffer, bytes.byteOffset).getUint32(at), text = (bytes, at) => String.fromCharCode(...bytes.subarray(at, at + 4));

/** The sound of one MP3 file: { hz, frames: [[start, length], ...] }. */
export function framesOf(bytes) {
  const frames = []; let at = text(bytes, 0).startsWith('ID3') ? 10 + [6, 7, 8, 9].reduce((sum, i) => sum * 128 + bytes[i], 0) : 0, hz = 0;
  while (at + 4 <= bytes.length && text(bytes, at).slice(0, 3) !== 'TAG') {
    const head = word(bytes, at), rate = KBPS[(head >>> 12) & 15], own = HZ[(head >>> 10) & 3], length = Math.floor(144000 * rate / own) + ((head >>> 9) & 1);
    if (head >>> 17 !== 0x7ffd || !rate || !own || ((head >>> 6) & 3) === 3 || (hz && own !== hz) || at + length > bytes.length) throw new Error(`no sound that this can join, at byte ${at}`);
    hz = own; if (frames.length || !['Xing', 'Info'].includes(text(bytes, at + 4 + SIDE))) frames.push([at, length]);
    at += length;
  }
  return { hz, frames };
}

/** One file out of several: { bytes, starts: when each of them begins, seconds }. Its first frame is silent and tells a player how long it all is. */
export function joinSongs(files) {
  const songs = files.map((bytes) => ({ bytes, ...framesOf(bytes) })), { hz } = songs[0], head = songs[0].bytes.subarray(songs[0].frames[0][0], songs[0].frames[0][0] + 4);
  if (songs.some((song) => song.hz !== hz)) throw new Error('the songs have different sampling rates');
  const first = Math.floor(144000 * KBPS[head[2] >> 4] / hz), all = songs.flatMap((song) => song.frames.map(([, length]) => length)), size = first + all.reduce((sum, it) => sum + it, 0), bytes = new Uint8Array(size), table = new DataView(bytes.buffer);
  bytes.set(head); bytes[2] &= ~2; // (without the byte that fills a frame up)
  bytes.set([...'Xing'].map((c) => c.charCodeAt(0)), 4 + SIDE); table.setUint32(8 + SIDE, 7); table.setUint32(12 + SIDE, all.length); table.setUint32(16 + SIDE, size);
  let at = first; const places = all.map((length) => { at += length; return at - length; });
  for (let i = 0; i < 100; i++) bytes[20 + SIDE + i] = Math.floor(places[Math.floor(i / 100 * all.length)] / size * 256);
  const starts = []; let done = 0; at = first;
  for (const song of songs) { starts.push(done * SAMPLES / hz); const [from] = song.frames[0], [last, length] = song.frames.at(-1); bytes.set(song.bytes.subarray(from, last + length), at); at += last + length - from; done += song.frames.length; }
  return { bytes, starts };
}
