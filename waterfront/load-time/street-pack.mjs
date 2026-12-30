// Reversible filter applied before gzip to the v1 FCWC file. The tile table
// and water mask stay verbatim. No approximations reach the sim.
// The rest of the city (5 MB) comes in while somebody drives, and its 1.8 million
// numbers in one go stopped the picture for 30 ms: so the way back also goes in
// steps (../air-perf/steps.mjs), PART numbers each.
// The facts of the pack's houses may stand behind it (house-facts.mjs): they are not the pack's, and the way back leaves them out.
import { runSteps } from '../air-perf/steps.mjs';
import { packEnd } from './house-facts.mjs';

const PART = 60000;
function layout(bytes, restore) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 64 || bytes.length >= 0x20000000 || dv.getUint32(0) !== (restore ? 0x46435750 : 0x46435743) || dv.getUint16(4, true) !== 1)
    throw Error('Expected an FCWC v1 pack');
  const tiles = dv.getUint32(8, true), buildings = dv.getUint32(12, true);
  const side = dv.getUint16(20, true), cells = side * side;
  const edges = dv.getUint32(16, true) / 4;
  const align = n => Math.ceil(n / 4) * 4;
  const table = dv.getUint16(6, true);
  const ground = align(table + tiles * 12);
  const mask = align(ground + tiles * cells * 2);
  const blocks = align(mask + tiles * Math.ceil(cells / 8));
  const points = blocks + buildings * 20;
  if (!tiles || table < 64 || side < 2 || !Number.isInteger(edges) || edges < 2 * buildings ||
    points + 4 * edges !== bytes.length) throw Error('Inconsistent street pack');
  return { tiles, buildings, side, cells, edges, table, ground, blocks, points };
}

// Group the significant bits of signed residuals for gzip. The top nibble
// gives the exponent, the bottom nibble the leading four mantissa bits.
// Remaining bits are packed without padding, in a separate byte stream.
function writeCodes(bytes, start, values) {
  let bit = (start + values.length) * 8;
  for (let i = 0; i < values.length; i++) {
    const v = values[i], n = (v << 1) ^ (v >> 15);
    const count = Math.max(0, 27 - Math.clz32(n));
    bytes[start + i] = (count << 4) + (n >>> count);
    const data = (n & ((1 << count) - 1)) << (bit & 7);
    const pos = bit >>> 3;
    bytes[pos] |= data;
    bytes[pos + 1] |= data >>> 8;
    bytes[pos + 2] |= data >>> 16;
    bit += count;
  }
  return Math.ceil(bit / 8);
}

/** Reads the values from..to; `bit`: where their remaining bits begin. Returns where the next ones begin. */
function readPart(bytes, start, values, from, to, bit) {
  for (let i = from; i < to; i++) {
    const lead = bytes[start + i];
    if (lead >= 208) throw Error('Bad residual code');
    const shift = Math.max(0, (lead >>> 4) - 1);
    const pos = bit >>> 3;
    const data = bytes[pos] | bytes[pos + 1] << 8 | bytes[pos + 2] << 16;
    const n = ((lead - (shift << 4)) << shift) | (data >>> (bit & 7)) & ((1 << shift) - 1);
    values[i] = (n >>> 1) ^ -(n & 1);
    bit += shift;
  }
  return bit;
}
function* readCodes(bytes, start, values) {
  let bit = (start + values.length) * 8;
  for (let i = 0; i < values.length; i += PART) {
    bit = readPart(bytes, start, values, i, Math.min(values.length, i + PART), bit);
    yield;
  }
  return Math.ceil(bit / 8);
}

function* filter(bytes, restore) {
  const { tiles, buildings, side, cells, edges, table, ground, blocks, points } = layout(bytes, restore);
  const out = new Uint8Array(bytes.length);
  out.set(bytes.subarray(0, ground));
  out.set(bytes.subarray(ground + 2 * tiles * cells, blocks), ground + 2 * tiles * cells);
  const raw = restore ? out : bytes;
  const packed = restore ? bytes : out;
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const heights = new Int16Array(tiles * cells);
  if (restore && (yield* readCodes(packed, ground, heights)) > ground + 2 * heights.length) throw Error('Bad elevation residuals');
  // Height on a plane is the two neighbours minus their shared corner.
  const plane = (t) => {
    for (let z = 0, i = t * cells; z < side; z++) for (let x = 0; x < side; x++, i++) {
      const p = ground + 2 * i;
      const prev = (z ? dv.getInt16(p - 2 * side, true) : 0)
        + (x ? dv.getInt16(p - 2, true) : 0) - (x && z ? dv.getInt16(p - 2 * side - 2, true) : 0);
      if (restore) dv.setInt16(p, heights[i] + prev, true);
      else heights[i] = dv.getInt16(p, true) - prev;
    }
  };
  for (let t = 0, rest = Math.max(1, Math.round(PART / cells)); t < tiles; t++) { plane(t); if (t % rest === rest - 1) yield; }
  if (!restore && writeCodes(packed, ground, heights) > ground + 2 * heights.length) return bytes;

  // Survey IDs run roughly in order. Predict each base elevation from the
  // closest lattice point to the first footprint vertex on its own tile.
  const records = new Uint8Array(20 * buildings), rec = new DataView(records.buffer);
  const column = (k) => { for (let i = 0; i < buildings; i++) records[i * 20 + k] = packed[blocks + k * buildings + i]; };
  if (restore) for (let k = 0; k < 20; k++) { column(k); if (k % 4 === 3) yield; }
  else records.set(raw.subarray(blocks, points));
  const step = dv.getUint16(22, true), tileSize = dv.getUint32(24, true);
  let last = 0, count = 0;
  const recordsOf = (t) => {
    const p = table + 12 * t;
    const x0 = dv.getInt16(p, true) * tileSize, z0 = dv.getInt16(p + 2, true) * tileSize;
    const stop = count + dv.getUint32(p + 8, true);
    if (stop > buildings || !step) throw Error('Bad tile table');
    for (; count < stop; count++) {
      const j = count * 20;
      const id = rec.getUint32(j, true);
      rec.setUint32(j, restore ? id + last : id - last, true);
      last = restore ? (id + last) >>> 0 : id;
      const x = Math.min(side - 1, Math.max(0, ((rec.getInt32(j + 12, true) - x0) / step + 0.5) | 0));
      const z = Math.min(side - 1, Math.max(0, ((rec.getInt32(j + 16, true) - z0) / step + 0.5) | 0));
      const base = dv.getInt16(ground + 2 * (t * cells + z * side + x), true);
      const y = rec.getUint16(j + 8, true);
      const delta = (y - base) << 16 >> 16;
      rec.setUint16(j + 8, restore ? ((y >>> 1) ^ -(y & 1)) + base : (delta << 1) ^ (delta >> 15), true);
    }
  };
  for (let t = 0, seen = 0; t < tiles; t++) { recordsOf(t); if (count - seen > PART / 6) { seen = count; yield; } }
  if (restore) raw.set(records, blocks);
  else for (let k = 0; k < 20; k++)
    for (let i = 0; i < buildings; i++) packed[blocks + k * buildings + i] = records[i * 20 + k];

  // Adjacent footprint edges tend to meet at right angles. Predict one
  // axis from the other along that perpendicular, encoding the exact error.
  const coords = new Int16Array(2 * edges);
  if (restore && (yield* readCodes(packed, points, coords)) > packed.length) throw Error('Bad footprint residuals');
  yield* footprintResiduals(dv, blocks, buildings, points, edges, coords, restore);
  if (!restore && writeCodes(packed, points, coords) > packed.length) return bytes;
  // FCWP identifies filtered bytes. Small or noisy inputs whose residuals
  // would not fit are left as plain FCWC without changing a single byte.
  out[3] = restore ? 0x43 : 0x50;
  return out;
}

function* footprintResiduals(dv, blocks, buildings, points, edges, coords, restore) {
  let index = 0;
  const footprint = (b) => {
    const n = dv.getUint16(blocks + b * 20 + 6, true) - 1;
    if (n < 2 || index + n > edges) throw Error('Bad footprint length');
    let a = 0, c = 0, dx = 0, dz = 0, firstX = 0, firstZ = 0;
    for (let j = 0; j < n; j++, index++) {
      const swap = Math.abs(a) < Math.abs(c);
      const q = points + 4 * index + (swap ? 2 : 0), r = points + 4 * index + (swap ? 0 : 2);
      // Keep the first edge and the last explicit edge separate.
      const col = j === 0 ? b : j === n - 1 ? buildings + b : 2 * buildings + index - b * 2 - 1;
      const previous = swap ? c : a, other = swap ? a : c;
      const end = swap ? firstX : firstZ;
      // On the final segment, predict a closing edge perpendicular to the first.
      const estimate = j === n - 1 && Math.abs(end) > Math.abs(swap ? firstZ : firstX)
        ? (0 - Math.floor((firstX * dx + firstZ * dz) / end + 0.5)) | 0 : 0;
      if (restore) dv.setInt16(r, coords[edges + col] + estimate, true);
      const y = dv.getInt16(r, true), pred = Math.floor(y * other / (previous || 1) + 0.5) | 0;
      if (restore) dv.setInt16(q, coords[col] - pred, true);
      else {
        coords[col] = dv.getInt16(q, true) + pred;
        coords[edges + col] = y - estimate;
      }
      a = dv.getInt16(points + index * 4, true);
      c = dv.getInt16(points + index * 4 + 2, true);
      if (!j) { firstX = a; firstZ = c; }
      dx += a; dz += c;
    }
  };
  for (let b = 0, seen = 0; b < buildings; b++) { footprint(b); if (index - seen > PART / 2) { seen = index; yield; } }
  // ESCAPE extensions add two words each. Their placement doesn't affect
  // reversibility, since the same grouping applies to both directions.
  // (a counter of its own: `index` is read by `footprint`, and a value set after a yield can stay old there in Safari's engine)
  for (let i = index; i < edges; i++) {
    const p = points + 4 * i;
    if (restore) { dv.setInt16(p, coords[i], true); dv.setInt16(p + 2, coords[edges + i], true); }
    else { coords[i] = dv.getInt16(p, true); coords[edges + i] = dv.getInt16(p + 2, true); }
  }
}

export const encodeStreetPack = bytes => runSteps(filter(bytes, false));
/** The way back in steps: a generator that returns the bytes of the FCWC file. */
export function* decodeStreetPackSteps(bytes) {
  bytes = bytes.subarray(0, packEnd(bytes));
  if (bytes[3] === 0x43) {
    layout(bytes, false);
    return bytes;
  }
  return yield* filter(bytes, true);
}
export const decodeStreetPack = bytes => runSteps(decodeStreetPackSteps(bytes));
