// Grant Avenue from the Dragon Gate (Bush St) to Broadway, and Waverly Place: the shop signs, balconies and
// tiled eaves that make the blocks past the gate read as San Francisco's Chinatown. Data and plain geometry
// only (no three.js), so the node tests can check every placement against the shipped city files.
// Sources are in SOURCES.md. Real business names stay (the owner's standing rule, Dec 4 2026).
import { streetFront, frontEdges, hashString } from '../haight-street/sites.mjs';
import { houseAt, housesBoxes, housesPacked, housesReach } from '../../src/sim/pack.ts';

export { streetFront, frontEdges, hashString };

/** The streets this module dresses, and the stretch of each (world z: south is +). */
export const STREETS = Object.freeze([
  Object.freeze({ name: 'Grant Ave', z0: -258, z1: 540 }), // Broadway to the Dragon Gate at Bush St
  Object.freeze({ name: 'Waverly Pl', z0: 47, z1: 243 }), // Washington St to Sacramento St
]);

/** Where the queued build stands (main.js LATE_SITES uses the same point): Grant Ave at Clay St. */
export const CHINATOWN_SITE = Object.freeze([-1105, 140]);

/** The block that the build looks at: minX, minZ, maxX, maxZ. */
export const NEAR = Object.freeze([-1240, -300, -1000, 580]);

/** The houses whose first corner stands in NEAR (only those are unpacked; see haight-street/sites.mjs). */
export function housesNear(tiles) {
  const [minX, minZ, maxX, maxZ] = NEAR, near = [];
  for (const tile of tiles) {
    if (!housesPacked(tile) && !tile.buildings) continue;
    const reach = housesReach(tile);
    if (!reach || reach[0] > maxX || reach[1] > maxZ || reach[2] < minX || reach[3] < minZ) continue;
    const boxes = housesBoxes(tile);
    for (let i = 0, k = 0; k < boxes.length; i++, k += 4) {
      if (boxes[k] > maxX || boxes[k + 1] > maxZ || boxes[k + 2] < minX || boxes[k + 3] < minZ) continue;
      const house = houseAt(tile, i), [x, z] = house.footprint[0];
      if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) near.push(house);
    }
  }
  return near;
}

/** Buildings another module draws in full: the Sing Chong and Sing Fat pagodas (district-landmarks), the photo
 * frontages of the Chinese Six Companies and Tosca Cafe (city-facades). */
export const LEAVE_ALONE = Object.freeze(new Set(['201006.0007662', '201006.0004867', '201006.0009407', '201006.0003640']));

/** The street's centre line inside its stretch, as [a, b] segments from roads.json edges. */
export function streetSegments(edges, street) {
  const out = [];
  for (const e of edges) {
    if (e.name !== street.name) continue;
    for (let i = 1; i < e.points.length; i++) {
      const a = e.points[i - 1], b = e.points[i], mid = (a[1] + b[1]) / 2;
      if (mid >= street.z0 - 12 && mid <= street.z1 + 12 && Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.5) out.push([a, b]);
    }
  }
  return out;
}

/** Street-front buildings of each stretch: [{ id, street, front, height, stories, topY, shops }]. */
export function dressedFronts(buildings, edges, storefronts = [], names = {}) {
  const out = [];
  for (const street of STREETS) {
    const segs = streetSegments(edges, street);
    for (const b of buildings) {
      if (LEAVE_ALONE.has(b.id) || b.id.endsWith('-tower') || !b.footprint) continue;
      const front = streetFront(b.footprint, segs);
      if (!front || front.setback > 12.5 || front.width < 3.5) continue;
      const [, mz] = front.point(front.width / 2);
      if (mz < street.z0 || mz > street.z1) continue;
      const shops = storefronts.filter((s) => s.buildingId === b.id).map((s) => onFront(s, front, names[s.id]?.name ?? s.name ?? null)).filter(Boolean);
      out.push({
        id: b.id, street: street.name, front, height: b.topY - b.baseY, topY: b.topY, baseY: b.baseY,
        stories: b.meta?.stories ?? Math.max(1, Math.round((b.topY - b.baseY) / 3.6)), shops,
      });
    }
  }
  return out.sort((p, q) => p.street.localeCompare(q.street) || p.front.origin[1] - q.front.origin[1]);
}

/**
 * The shop as it stands on this front, or null. An anchor that faces the street and stands on the front is kept
 * as it is. A named shop of the same building mapped on its corner face (Eastern Bakery, Sweetheart Cafe and Far
 * East Cafe all have Grant Ave addresses, but their points sit on the side-street wall) is moved onto the front.
 */
function onFront(s, front, name) {
  if (facesFront(s, front)) return { ...s, name };
  if (!name) return null;
  const [ox, oz] = front.origin, u = (s.x - ox) * front.along[0] + (s.z - oz) * front.along[1];
  const d = (s.x - ox) * front.out[0] + (s.z - oz) * front.out[1];
  if (u < -2 || u > front.width + 2 || Math.abs(d) > 15) return null;
  const at = Math.min(Math.max(u, 1.2), front.width - 1.2);
  return { ...s, name, x: ox + front.along[0] * at, z: oz + front.along[1] * at, heading: Math.atan2(front.out[0], -front.out[1]), moved: true };
}

/** A storefront anchor on this front: it faces the street (its heading points out of the front) and stands on it. */
function facesFront(s, front) {
  const fx = Math.sin(s.heading), fz = -Math.cos(s.heading);
  if (fx * front.out[0] + fz * front.out[1] < 0.7) return false;
  const [ox, oz] = front.origin, u = (s.x - ox) * front.along[0] + (s.z - oz) * front.along[1];
  const d = (s.x - ox) * front.out[0] + (s.z - oz) * front.out[1];
  return u > -1 && u < front.width + 1 && Math.abs(d) < 3.5;
}

// ---- the words on the signs ------------------------------------------------------------------
// Chinatown's shops are Cantonese: traditional characters. A shop whose own Chinese name we could not check
// carries the plain word for its trade (酒家 "restaurant", 珠寶 "jewellery", ...), as most signs here do beside
// the name. Only names with a source in SOURCES.md are written as the shop's own.

/** Chinese names we have a source for (SOURCES.md), by the English name in storefront-names.json. */
export const OWN_CHINESE = Object.freeze({
  'Eastern Bakery': '東亞餅食公司',
});

/** The word for a shop's trade, from its name first, then its storefronts.json category. */
export function tradeWord(name, category) {
  const n = (name ?? '').toLowerCase();
  if (/jewel|jade/.test(n)) return '珠寶金行';
  if (/bakery|bing/.test(n)) return '餅家';
  if (/tea/.test(n)) return '茶莊';
  if (/dim sum|wun-tun|wonton|noodle|dumpling/.test(n)) return '點心麵家';
  if (/gift|bazaar|trading|magnet|souvenir|hello/.test(n)) return '禮品';
  if (/wok|kitchen/.test(n)) return '廚具';
  if (/flower/.test(n)) return '花店';
  if (/herb|nature|ginseng/.test(n)) return '參茸藥材';
  if (/printing/.test(n)) return '印務';
  return ({
    restaurant: '酒家', 'fast-food': '小食', cafe: '茶餐廳', bar: '酒吧', grocery: '雜貨', 'specialty-food': '海味雜貨',
    retail: '禮品', general: '百貨', hobby: '禮品', clothing: '時裝', hardware: '五金', salon: '髮型屋', barber: '理髮',
    pharmacy: '藥行', 'personal-care': '美容', electronics: '電器',
  })[category] ?? '禮品';
}

/** The words of a shop's board: big Chinese, smaller English. */
export function boardWords(shop) {
  const zh = OWN_CHINESE[shop.name] ?? tradeWord(shop.name, shop.category);
  return { zh, en: shop.name ?? null };
}

/** Upright signs hung off the upper floors: the trade words people see from down the street. */
export const BLADE_WORDS = Object.freeze(['酒家', '茶樓', '珠寶', '禮品', '海味', '藥材', '點心', '燒臘', '麵家', '金行', '雜貨', '旅店']);

/** The colour schemes of the boards and blades: [ground, letters, border]. */
export const SIGN_COLORS = Object.freeze([
  ['#a8191f', '#f6d36b', '#e3b347'], // red and gold
  ['#141414', '#f2c94c', '#c9a13a'], // black and gold
  ['#f2c230', '#a8191f', '#7a1014'], // yellow and red
  ['#1f5a45', '#f6e3a1', '#d4b05a'], // jade and cream
  ['#f4efe2', '#9c1a1f', '#9c1a1f'], // white and red
]);

/** Balcony railings: Grant's red and jade, and Waverly's brighter painted fronts. */
export const RAILINGS = Object.freeze({
  grant: ['#9e1b1f', '#1e6b4f', '#9e1b1f', '#2a2a2a'],
  waverly: ['#b8231f', '#1f7a55', '#e0a72b', '#2b5fa8', '#b8231f'],
});

/** Glazed roof tile and its trim: green tile, yellow ridge, red frieze (the pagoda eaves along Grant). */
export const EAVE = Object.freeze({ tile: '#2f6a4a', ridge: '#e1b43c', frieze: '#a8191f', bracket: '#7a1014' });

/** Tin How Temple, on the top floor of 125 Waverly Place (Sue Hing Benevolent Association): its balcony of red
 * lanterns over the street. The footprint is the four-storey building just north of Clay St on Waverly's east
 * side, the best match in the city's data for no. 125 (SOURCES.md). */
export const TIN_HOW = Object.freeze({ building: '201006.0022321', zh: '天后古廟', en: 'Tin How Temple' });

/** The shops that put produce and dried goods out on the sidewalk: grocery and specialty-food storefronts. */
export const STALL_CATEGORIES = Object.freeze(new Set(['grocery', 'specialty-food']));
