// Lists of numbers that nobody needs for now, packed without any loss (issue 600; geometry-release.js says which and when).
//
// The shapes of the whole city wait in the page for their first draw: on a phone or tablet 166 MB of corners, directions,
// colors and corner numbers, most of them of places that a drive never sees. Packed they take a quarter of that, and every
// bit comes back. Two steps do it:
//   - Most walls are triangles that share no corner numbers, so four of six corners are written and two are said again. A row
//     that is the same as one of the REPEATS rows before it is left out, and one byte says which it was.
//   - The other rows go through meshoptimizer's vertex coder, which is made for such lists.
// How a list is cut:
//   - in pieces of PIECE_BYTES. One piece takes about half a millisecond, so the work can stop after each one, and the
//     coder's own memory, which grows and never shrinks, stays that small.
//   - in rows of what repeats: a corner, and of corner numbers one or two triangles. The coder takes rows of 4 to 256 bytes,
//     a multiple of 4. What fills no row at the end of a list is kept as it is.
// Packing one list may take several frames, and its owner may write to it meanwhile. So each piece has a check number, and
// all of them are counted again when the last piece is done: a list that changed is not taken.

export const PIECE_BYTES = 65536;
export const REPEATS = 16;
/** A list that keeps more than this part of its size when it is packed stays as it is. */
export const WORTH = 0.85;
/** The memory that openOnce() uses again and again: a longer list gets its own. */
export const ONCE_BYTES = 4 << 20;
/** The most bytes in a row, and how many rows' bytes ("which was it") the coder takes as one: walls repeat after 6 corners. */
const MOST = 256, TELLS = 12;

/** How many bytes of a list repeat: `item` numbers of `size` bytes. */
export function rowBytes(size, item) {
  let row = size * item;
  while (row % 4) row *= 2;
  return row > MOST ? Math.max(4, size) : row;
}

/** A check number of some words of a list: any one word that differs gives another one. */
function check(words, from, to) {
  let h = 0x811c9dc5 | 0;
  for (let i = from; i < to; i++) h = Math.imul(h ^ words[i], 0x01000193);
  return h;
}
const wordsOf = (list, whole) => new Int32Array(list.buffer, list.byteOffset, whole / 4);
function unchanged(list, { whole, step, sums }) {
  const words = wordsOf(list, whole);
  for (let i = 0, at = 0; at < whole; i++, at += step) if (check(words, at / 4, Math.min(whole, at + step) / 4) !== sums[i]) return false;
  return true;
}

/** Writes the rows that are new to `rows`, and for every row how many rows before it the same one stands (0: it is new). Returns how many are new. */
function leaveOut(words, from, count, width, rows, tells) {
  let kept = 0;
  for (let i = 0, a = from; i < count; i++, a += width) {
    const first = words[a], most = i < REPEATS ? i : REPEATS;
    let same = 0;
    for (let k = 1, b = a - width; k <= most; k++, b -= width) {
      if (words[b] !== first) continue;
      let j = 1;
      while (j < width && words[b + j] === words[a + j]) j++;
      if (j === width) { same = k; break; }
    }
    tells[i] = same;
    if (same === 0) { for (let j = 0; j < width; j++) rows[kept + j] = words[a + j]; kept += width; }
  }
  return kept / width;
}
// (written out for rows of one, two and three words: they are nearly all there is, and it takes half the time)
function putBack(words, from, count, width, rows, tells) {
  let next = 0, a = from;
  if (width === 1) for (let i = 0; i < count; i++, a++) { const same = tells[i]; words[a] = same === 0 ? rows[next++] : words[a - same]; }
  else if (width === 2) for (let i = 0; i < count; i++, a += 2) {
    const same = tells[i];
    if (same === 0) { words[a] = rows[next]; words[a + 1] = rows[next + 1]; next += 2; }
    else { const b = a - same * 2; words[a] = words[b]; words[a + 1] = words[b + 1]; }
  }
  else if (width === 3) for (let i = 0; i < count; i++, a += 3) {
    const same = tells[i];
    if (same === 0) { words[a] = rows[next]; words[a + 1] = rows[next + 1]; words[a + 2] = rows[next + 2]; next += 3; }
    else { const b = a - same * 3; words[a] = words[b]; words[a + 1] = words[b + 1]; words[a + 2] = words[b + 2]; }
  }
  else for (let i = 0; i < count; i++, a += width) {
    const same = tells[i];
    if (same === 0) { for (let j = 0; j < width; j++) words[a + j] = rows[next + j]; next += width; }
    else { const b = a - same * width; for (let j = 0; j < width; j++) words[a + j] = words[b + j]; }
  }
}

/** Calls step() until about `ms` are over, or until it says that nothing is left. Returns what that took and its longest step (ms). */
export function workFor(ms, step, now) {
  const start = now();
  let t = start, last = 0, longest = 0;
  while (t - start + last <= ms && step()) {
    const end = now();
    last = end - t; t = end;
    if (last > longest) longest = last;
  }
  return { took: t - start, longest };
}

/** encoder, decoder: meshoptimizer's, both ready. */
export function createListPacker({ encoder, decoder, level = 1, pieceBytes = PIECE_BYTES }) {
  const rows = new Int32Array(pieceBytes / 4), rowsBytes = new Uint8Array(rows.buffer), tells = new Uint8Array(pieceBytes / 4 + TELLS);
  const pack = (bytes, row) => encoder.encodeVertexBufferLevel(bytes, bytes.byteLength / row, row, level);
  const tellBytes = (count) => Math.ceil(count / TELLS) * TELLS;
  let once = null;
  /** The numbers of a packed list in the memory `all`, which begins at 0 and has room for them. */
  function fill({ Type, length, row, whole, step, pieces, tail }, all) {
    const words = new Int32Array(all.buffer, 0, whole / 4);
    for (let i = 0, at = 0; at < whole; i++, at += step) {
      const size = Math.min(step, whole - at), count = size / row, piece = pieces[i];
      if (piece.tells) {
        decoder.decodeVertexBuffer(rowsBytes.subarray(0, piece.kept * row), piece.kept, row, piece.rows);
        decoder.decodeVertexBuffer(tells.subarray(0, tellBytes(count)), tellBytes(count) / TELLS, TELLS, piece.tells);
        putBack(words, at / 4, count, row / 4, rows, tells);
      } else decoder.decodeVertexBuffer(all.subarray(at, at + size), count, row, piece.rows);
    }
    if (tail) all.set(tail, whole);
    return new Type(all.buffer, 0, length);
  }
  return {
    /** Begins to pack a list with `item` numbers in a row; null when the coder cannot take it. step() does the work. */
    begin(list, item) {
      if (list.byteOffset % 4) return null;
      const row = rowBytes(list.BYTES_PER_ELEMENT, item), whole = list.byteLength - list.byteLength % row;
      return { list, row, whole, step: Math.floor(pieceBytes / row) * row, at: 0, pieces: [], sums: [], bytes: list.byteLength - whole };
    },
    /** Packs the next piece. True when that was the last one. */
    step(job) {
      const { list, row, whole, at } = job, end = Math.min(whole, at + job.step);
      if (end > at) {
        const words = wordsOf(list, whole), count = (end - at) / row, kept = leaveOut(words, at / 4, count, row / 4, rows, tells);
        const piece = { kept, rows: null, tells: null };
        if (kept < count) {
          piece.rows = pack(rowsBytes.subarray(0, kept * row), row);
          tells.fill(0, count, tellBytes(count));
          piece.tells = pack(tells.subarray(0, tellBytes(count)), TELLS);
        } else piece.rows = pack(new Uint8Array(list.buffer, list.byteOffset + at, end - at), row);
        job.pieces.push(piece); job.bytes += piece.rows.byteLength + (piece.tells?.byteLength ?? 0);
        job.sums.push(check(words, at / 4, end / 4));
        job.at = end;
      }
      return job.at >= whole;
    },
    /** The packed list, or null when the list has changed meanwhile or packing it is not worth it. */
    finish(job, { worth = WORTH } = {}) {
      const { list, row, whole, step, pieces, sums, bytes } = job;
      if (bytes > list.byteLength * worth || !unchanged(list, job)) return null;
      const tail = whole < list.byteLength ? new Uint8Array(list.buffer, list.byteOffset + whole, list.byteLength - whole).slice() : null;
      return { Type: list.constructor, length: list.length, row, whole, step, pieces, sums, tail, bytes };
    },
    /** The list again, in memory of its own. */
    open: (packed) => fill(packed, new Uint8Array(packed.length * packed.Type.BYTES_PER_ELEMENT)),
    /** The list for somebody who copies it at once: its numbers are there until the next one is opened this way. */
    openOnce(packed) {
      const size = packed.length * packed.Type.BYTES_PER_ELEMENT;
      if (size > ONCE_BYTES) return this.open(packed);
      if (!once || once.byteLength < size) once = new Uint8Array(Math.max(size, ONCE_BYTES / 4));
      return fill(packed, once);
    },
    /** Whether a list has the numbers that were packed. */
    same: (packed, list) => list.length === packed.length && unchanged(list, packed),
  };
}

/** The packer with meshoptimizer's coder, which comes in a file of its own (24 KB), and the decoder that the page reads its models with. */
export async function loadListPacker() {
  const [{ MeshoptEncoder: encoder }, { MeshoptDecoder: decoder }] = await Promise.all([import('meshoptimizer/encoder'), import('three/addons/libs/meshopt_decoder.module.js')]);
  await Promise.all([encoder.ready, decoder.ready]);
  return createListPacker({ encoder, decoder });
}
