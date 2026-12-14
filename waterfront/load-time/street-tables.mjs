// Store decimal digits by precision and byte plane so gzip sees runs of
// similar coordinates. 1..8 are never literal bytes in valid UTF-8 JSON.
// We also replace digits inside strings (road IDs), but only when the
// original spelling can be recovered exactly, including leading zeroes.
export const STREET_TABLES = [
  'roads.json', 'boundary.json', 'signals.json', 'street-markings.json',
  'street-furniture.json', 'street-trees.json', 'street-signs.json',
  'parking.json', 'street-grass.json', 'districts.json',
];

const columns = 8;
const header = (columns + 1) * 4; // original byte length, then counts by decimal places

export function encodeTables(text) {
  JSON.parse(text);
  const encoder = new TextEncoder();
  const bins = Array.from({length: columns}, () => []);
  const template = text.replace(/-?\d+(?:\.\d+)?/g, token => {
    if (token === '0' || token === '1') return token;
    const dot = token.indexOf('.');
    const places = dot < 0 ? 0 : token.length - dot - 1;
    const value = Number(token.replace('.', ''));
    if (places >= columns || (value | 0) !== value || String(value / 10 ** places) !== token) return token;
    bins[places].push((value << 1) ^ (value >> 31));
    return String.fromCharCode(1 + places);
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

export function decodeTables(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = view.getUint32(0, true);
  const starts = [], counts = [], used = new Uint32Array(columns);
  let offset = header;
  for (let i = 0; i < columns; i++) {
    const count = view.getUint32(4 + i * 4, true);
    starts.push(offset);
    counts.push(count);
    offset += count * 4;
  }
  if (offset > bytes.length || size > 32 * 1024 * 1024) throw Error('Bad street table header');
  const out = new Uint8Array(size);
  let end = 0;
  // Write directly into a single buffer. Building a JS string for every
  // number would allocate over a million temporary strings during startup.
  for (; offset < bytes.length; offset++) {
    const c = bytes[offset];
    if (c > columns) { out[end++] = c; continue; }
    const places = c - 1, count = counts[places];
    if (!c || used[places] >= count) throw Error('Missing street value');
    const p = starts[places] + used[places]++;
    const v = bytes[p] | bytes[p+count] << 8 | bytes[p+2*count] << 16 | bytes[p+3*count] << 24;
    let n = (v >>> 1) ^ -(v & 1);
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
  if (end !== size || counts.some((n, i) => used[i] !== n)) throw Error('Bad street table size');
  return new TextDecoder('utf-8', {fatal:true}).decode(out);
}
