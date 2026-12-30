// What the survey says of a house beside its place and its height: the use, the year, the homes in it, the tower on it. The drawn
// city asks for that (roofs, bays, shop windows, garages), the driven one never does, so the collider pack (src/sim/pack.ts) does
// not have it. For its sake every tile that was drawn, and its eight neighbors, came as a file of their own: 142 KB of text each,
// with all the corners and heights that the page holds already.
//
// The build puts these facts behind each street pack, in the order of the pack's houses. Three bytes a house: 22 KB more on the
// way at the start, 170 KB with the rest of the city. A pack without them is as good as before: its tiles come as files.
//
//   <street pack> <facts> <length of the facts: 4 bytes> 'FCHF'
//   facts: the number of uses, each use (its length, its letters), the number of houses (4 bytes);
//          then three columns with one byte a house: use and marks, year, homes;
//          then the houses with more homes than a byte can say: the house and its homes, 4 bytes each.
import { openColliderPack } from '../../src/sim/pack.ts';

/** The whole Army post of the Presidio is one lot (city-air/hip-roof.mjs). No other lot's number is asked for. */
export const POST_PARCEL = '1300001';
const USE = 15, HAS_TOWER = 16, IS_TOWER = 32, ON_POST = 64;
const YEAR_0 = 1799, MANY = 255, TOWER = '-tower';
const TAIL = 8, MARK = 0x46434846; // 'FCHF'

const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** The facts of houses ({ id, meta }) as bytes. Throws when a house says something that the bytes cannot hold. */
export function encodeHouseFacts(houses) {
  const uses = [], many = [], n = houses.length;
  const kinds = new Uint8Array(n), years = new Uint8Array(n), homes = new Uint8Array(n);
  houses.forEach(({ id, meta = {} }, i) => {
    const wrong = what => { throw Error('House facts: ' + what + ' of ' + id); };
    const { use, year, units, tower, towerOf, parcel, kind } = meta;
    if (kind !== undefined) wrong('the kind ' + kind);
    if (use !== undefined) {
      if (!uses.includes(use) && uses.push(use) > USE) wrong('one use too many, ' + use + ',');
      kinds[i] = uses.indexOf(use) + 1;
    }
    if (tower !== undefined) tower === id + TOWER ? kinds[i] |= HAS_TOWER : wrong('the tower ' + tower);
    if (towerOf !== undefined) towerOf + TOWER === id ? kinds[i] |= IS_TOWER : wrong('the podium ' + towerOf);
    if (parcel === POST_PARCEL) kinds[i] |= ON_POST;
    if (year !== undefined) Number.isInteger(year) && year > YEAR_0 && year <= YEAR_0 + 255 ? years[i] = year - YEAR_0 : wrong('the year ' + year);
    if (units !== undefined) {
      if (!Number.isInteger(units) || units < 1) wrong('the ' + units + ' homes');
      homes[i] = Math.min(units, MANY);
      if (units >= MANY) many.push(i, units);
    }
  });
  const names = uses.map(use => new TextEncoder().encode(use));
  const head = 1 + names.reduce((sum, name) => sum + 1 + name.length, 0);
  const out = new Uint8Array(head + 4 + 3 * n + 4 * many.length), dv = view(out);
  let at = 0;
  out[at++] = names.length;
  for (const name of names) { out[at++] = name.length; out.set(name, at); at += name.length; }
  dv.setUint32(at, n, true);
  at += 4;
  for (const column of [kinds, years, homes]) { out.set(column, at); at += n; }
  for (const number of many) { dv.setUint32(at, number, true); at += 4; }
  return out;
}

/** The facts for a collider pack from the tiles' own files: read(tileId) gives one. Their houses must be the pack's, in its order. */
export async function factsForPack(pack, read) {
  const houses = [];
  for (const { tileId, buildings } of openColliderPack(pack).tiles) {
    if (!buildings.length) continue; // (in another part of the city)
    const told = (await read(tileId)).buildings;
    if (told.length !== buildings.length || told.some((house, i) => house.id !== buildings[i].id)) throw Error('House facts: ' + tileId + ' has other houses than the pack');
    houses.push(...told);
  }
  return encodeHouseFacts(houses);
}

/** A street pack with the facts of its houses behind it. */
export function withFacts(pack, facts) {
  const out = new Uint8Array(pack.length + facts.length + TAIL), dv = view(out);
  out.set(pack);
  out.set(facts, pack.length);
  dv.setUint32(pack.length + facts.length, facts.length, true);
  dv.setUint32(out.length - 4, MARK);
  return out;
}

/** Where the street pack ends, and the facts behind it begin. */
export function packEnd(bytes) {
  if (bytes.length < TAIL || view(bytes).getUint32(bytes.length - 4) !== MARK) return bytes.length;
  const end = bytes.length - TAIL - view(bytes).getUint32(bytes.length - TAIL, true);
  if (end < 0) throw Error('House facts: longer than their pack');
  return end;
}

/**
 * Reads the facts behind a street pack, for openColliderPack in src/sim/pack.ts: a function that gives those of house `record`
 * of the pack, whose id is `id`. Null when the pack has none.
 */
export function houseFacts(bytes) {
  const from = packEnd(bytes);
  return from === bytes.length ? null : readFacts(bytes.slice(from, bytes.length - TAIL)); // (a copy: the pack's bytes go)
}

function readFacts(bytes) {
  const dv = view(bytes), uses = [undefined];
  let at = 1;
  for (let i = 0; i < bytes[0]; i++) { uses.push(new TextDecoder().decode(bytes.subarray(at + 1, at + 1 + bytes[at]))); at += 1 + bytes[at]; }
  const n = dv.getUint32(at, true), kinds = at + 4, years = kinds + n, homes = years + n, many = new Map();
  at = homes + n;
  if (at > bytes.length || (bytes.length - at) % 8) throw Error('House facts: cut short');
  for (; at < bytes.length; at += 8) many.set(dv.getUint32(at, true), dv.getUint32(at + 4, true));
  return (record, id) => {
    if (record >= n) throw Error('House facts: none for ' + id);
    const kind = bytes[kinds + record], year = bytes[years + record], units = bytes[homes + record];
    return {
      use: uses[kind & USE],
      year: year ? YEAR_0 + year : undefined,
      units: units === MANY ? many.get(record) : units || undefined,
      parcel: kind & ON_POST ? POST_PARCEL : undefined,
      tower: kind & HAS_TOWER ? id + TOWER : undefined,
      towerOf: kind & IS_TOWER ? id.slice(0, -TOWER.length) : undefined,
    };
  };
}
