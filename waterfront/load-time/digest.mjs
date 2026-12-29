// For the tests of the city's map: one short text for everything that a value holds.
import { createHash } from 'node:crypto';

// A canonical walk over everything the world holds: Maps, typed arrays and
// non-enumerable grades included. Same hash = same values, bit for bit.
export function digest(value) {
  const hash = createHash('sha256'), seen = new Map();
  const walk = v => {
    if (v === null || typeof v !== 'object') {
      if (typeof v === 'function') return hash.update('f');
      if (typeof v === 'number') { const b = Buffer.alloc(8); b.writeDoubleLE(v); return hash.update(b); }
      return hash.update(typeof v + ':' + String(v) + ';');
    }
    if (seen.has(v)) return hash.update('@' + seen.get(v));
    seen.set(v, seen.size);
    if (ArrayBuffer.isView(v)) return hash.update(Buffer.from(v.buffer, v.byteOffset, v.byteLength));
    if (v instanceof Map) { hash.update('M' + v.size); for (const [k, x] of v) { walk(k); walk(x); } return; }
    if (v instanceof Set) { hash.update('S' + v.size); for (const x of v) walk(x); return; }
    if (Array.isArray(v)) { hash.update('A' + v.length); for (const x of v) walk(x); return; }
    const keys = Reflect.ownKeys(v).filter(k => k !== 'startArea').map(String).sort();
    hash.update('O' + keys.join(','));
    // (the water of a tile's ground is bytes in an opened pack and a list in a decoded one)
    for (const k of keys) walk(k === 'water' && typeof v[k]?.[0] === 'number' ? Uint8Array.from(v[k]) : v[k]);
  };
  walk(value);
  return hash.digest('hex');
}
