// Store values by column and byte plane so gzip sees runs of similar bytes.
// Use only control bytes that cannot occur literally in UTF-8 JSON.
// We also replace digits inside strings (road IDs), but only when the
// original spelling can be recovered exactly, including leading zeroes.

export const STREET_TABLES = [
  'roads.json', 'boundary.json', 'signals.json', 'street-markings.json',
  'street-furniture.json', 'street-trees.json', 'street-signs.json',
  'parking.json', 'street-grass.json', 'districts.json',
  'storefronts.json', 'storefront-names.json', 'hydrants.json',
];

// Codes are column + 1. Keep 9..13 free for JSON whitespace.
const precisions = 8;
const ids = 13;             // node, edge, quoted number, tree
const thousands = ids + 4;  // the first three ID columns often end in 000
const coords = thousands + 3; // x, z, alternating array coordinates, in cm
const columns = coords + 4;
const header = (columns + 1) * 4; // original byte length, then counts by column

/** The text of a pack has pages, with this sign between two of them (JSON has none of its own), each of about so many letters: read in one or two milliseconds. */
const TURN = '\f';
export const PAGE_CHARS = 60_000;
/** An object with this many names is a list with names, each of them a record. One with fewer is looked into. */
const NAMED = 100;

/**
 * The bytes of a pack with these tables. Its first page is the whole value with each long list empty, and where those lists are. Then come their
 * records, page by page: [which list, records].
 */
export function packTables(value) {
  const lists = [], pages = [];
  const short = (part, path) => {
    if (!part || typeof part !== 'object' || JSON.stringify(part).length <= PAGE_CHARS) return part;
    const plain = Array.isArray(part), records = plain ? part : Object.entries(part);
    if (!plain && records.length < NAMED) return Object.fromEntries(records.map(([name, its]) => [name, short(its, [...path, name])]));
    const which = lists.push(path) - 1;
    let page = [], letters = 0;
    const turn = () => { if (page.length) pages.push([which, plain ? page : Object.fromEntries(page)]); page = []; letters = 0; };
    for (const record of records) {
      const its = JSON.stringify(record).length + 1;
      if (letters + its > PAGE_CHARS) turn();
      page.push(record); letters += its;
    }
    turn();
    return plain ? [] : {};
  };
  const first = short(value, []);
  return encodeTables([{ value: first, lists }, ...pages].map((page) => JSON.stringify(page)).join(TURN));
}

export function encodeTables(text) {
  for (const page of text.split(TURN)) JSON.parse(page);
  const encoder = new TextEncoder();
  const bins = Array.from({length: columns}, () => []);
  const previous = new Int32Array(columns);
  let next = -1, axis = 0;
  const template = text.replace(/-?\d+(?:\.\d+)?/g, (token, index) => {
    if (token === '0' || token === '1') return token;
    const dot = token.indexOf('.');
    const places = dot < 0 ? 0 : token.length - dot - 1;
    let value = Number(token.replace('.', ''));
    if (places >= precisions || (value | 0) !== value || String(value / 10 ** places) !== token) return token;

    // Use nearby punctuation to predict related values. The code records the
    // choice, so a false match in a label affects compression only.
    const before = text[index - 1];
    let column = places;
    if (!places && before === 'n') column = ids;
    else if (!places && before === 'c') column = ids + 1;
    else if (!places && before === '"') column = ids + 2;
    else if (!places && before === '[' && text[index - 2] === '\n') {
      column = ids + 3;
      axis = 0;
    } else if (places <= 2) {
      const cm = value * 10 ** (2 - places);
      if ((cm | 0) === cm) {
        if (before === ':' && text[index - 3] === 'x') column = coords;
        else if (before === ':' && text[index - 3] === 'z') column = coords + 1;
        else if (before === '[' || (before === ',' && index === next)) {
          if (before === '[') axis = 0;
          column = coords + 2 + axis;
          axis ^= 1;
        }
        if (column >= coords) value = cm;
      }
    }
    next = index + token.length + 1;
    if (column >= ids) {
      if (column < ids + 3 && value % 1000 === 0) {
        column += thousands - ids;
        value /= 1000;
      }
      // Signed 32-bit wrap in both directions keeps even extreme deltas exact.
      const delta = (value - previous[column]) | 0;
      previous[column] = value;
      value = delta;
    }
    bins[column].push((value << 1) ^ (value >> 31));
    return String.fromCharCode(1 + column);
  });
  const tail = encoder.encode(template);
  const bytes = new Uint8Array(header + bins.reduce((n, bin) => n + bin.length * 4, 0) + tail.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, encoder.encode(text).length, true);
  let offset = header;
  bins.forEach((bin, i) => {
    view.setUint32(4 + i * 4, bin.length, true);
    for (let shift = 0; shift < 32; shift += 8) {
      for (const n of bin) bytes[offset++] = n >>> shift;
    }
  });
  bytes.set(tail, offset);
  return bytes;
}

/** So many bytes of a pack's text are written out in one go: 8,000 to 20,000 numbers. */
const PART = 60_000;

/** The letters of a pack's text, with a pause after each part. */
function* lettersSteps(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = view.getUint32(0, true);
  const starts = [], counts = [], used = new Uint32Array(columns);
  const previous = new Int32Array(columns);
  let offset = header;
  for (let i = 0; i < columns; i++) {
    const count = view.getUint32(4 + i * 4, true);
    starts.push(offset);
    counts.push(count);
    offset += count * 4;
  }
  if (offset > bytes.length || size > 32 * 1024 * 1024) throw Error('Bad street table header');
  const out = new Uint8Array(size);
  // Write directly into a single buffer. Building a JS string for every
  // number would allocate over a million temporary strings during startup.
  // (the part from `at` to `until`, into `out` from `end` on, with variables of its own: the loop runs seven million times)
  const write = (at, until, end) => {
    for (; at < until; at++) {
      const c = bytes[at];
      if (c > columns || (c > precisions && c <= ids)) { out[end++] = c; continue; }
      const column = c - 1, count = counts[column];
      if (!c || used[column] >= count) throw Error('Missing street value');
      const p = starts[column] + used[column]++;
      const v = bytes[p] | bytes[p+count] << 8 | bytes[p+2*count] << 16 | bytes[p+3*count] << 24;
      let n = (v >>> 1) ^ -(v & 1);
      let places = column;
      if (column >= ids) {
        n = previous[column] = (previous[column] + n) | 0;
        places = 0;
        if (column >= coords) {
          places = 2;
          while (places && n % 10 === 0) { n /= 10; places--; }
        } else if (column >= thousands) {
          n *= 1000;
          if ((n | 0) !== n) throw Error('Bad street ID');
        }
      }
      if (n < 0) { out[end++] = 45; n = -n; }
      // Extract digits from the units end, insert the point and reverse.
      let start = end, digits = 0;
      do {
        if (places && digits === places) out[end++] = 46;
        out[end++] = 48 + n % 10;
        n = (n / 10) | 0;
        digits++;
      } while (n || digits <= places);
      for (let j = end - 1; start < j; start++, j--) {
        const digit = out[start]; out[start] = out[j]; out[j] = digit;
      }
    }
    return end;
  };
  let end = 0;
  for (; offset < bytes.length; offset += PART) {
    end = write(offset, Math.min(bytes.length, offset + PART), end);
    yield;
  }
  if (end !== size || counts.some((n, i) => used[i] !== n)) throw Error('Bad street table size');
  return out;
}

const read = (letters) => new TextDecoder('utf-8', { fatal: true }).decode(letters);
/** The tables of a pack (packTables), with a pause (air-perf/steps.mjs) after each page: the game may draw meanwhile. */
export function* readTablesSteps(bytes) {
  const letters = yield* lettersSteps(bytes);
  /** The page that begins here, and where the next one does (0: that was the last). */
  const page = (from) => { const to = letters.indexOf(TURN.charCodeAt(0), from); return [JSON.parse(read(letters.subarray(from, to < 0 ? undefined : to))), to + 1]; };
  const [first, second] = page(0), lists = first.lists.map((path) => path.reduce((its, name) => its[name], first.value));
  for (let from = second; from;) {
    yield;
    const [[which, records], next] = page(from), list = lists[which];
    if (Array.isArray(list)) for (const record of records) list.push(record); else Object.assign(list, records);
    from = next;
  }
  return first.value;
}
