// Sidewalk patio plan: picks real shops (public/tiles/sf/storefronts.json) on the played streets and
// puts one patio kit group (public/models/patio/patio.json) beside each door, against the building line.
// Pure: no three.js, no DOM. patio-layer.js draws the result; patio-placements.spec-node.mjs tests it.
//
// Storefront anchor: 0.3 m outside the shop wall; heading = the way the shop faces, out = (sin h, -cos h).
// Kit frame: street side is -Z, so yaw = -heading turns the seating to face along the building front.
// Every placement carries `probes`: points that must be on sidewalk stone (patio-layer checks them
// against the curb strips at run time). The street-side probe sits past the patio by the clear walking
// path plus the kerb zone, so a placement only shows where 1.5 m stays clear to the kerb.

export const PATIO_STREETS = Object.freeze(['Marina Blvd', 'Chestnut St', 'The Embarcadero', '3rd St']);
export const PATIO_CAP = 40;
/** The shopping streets of the other districts. They come after the plan of the streets above, whose sets keep their places. */
export const TOWN_STREETS = Object.freeze(['Columbus Ave', 'Grant Ave', 'Polk St', 'Union St', 'Fillmore St', 'Divisadero St', 'Hayes St', 'Haight St',
  'Cole St', 'Castro St', '18th St', 'Church St', 'Valencia St', 'Mission St', '16th St', '20th St', '24th St', 'Cortland Ave', 'Clement St', 'Sacramento St',
  'Balboa St', '9th Ave', 'Irving St', 'Judah St', 'Noriega St', 'Taraval St', 'West Portal Ave', 'Ocean Ave', 'San Bruno Ave', 'Folsom St', '2nd St']);
const TOWN_PER_STREET = 40, TOWN_SPACING_M = 13, SPARE = 'bistro-set'; // sets stand closer here than on the race's own streets
/** What stands on the other side of a door, by turns. No parklets here: these streets have no spare lane for one. */
const DOOR_PIECES = Object.freeze(['planter-trough', 'menu-easel', null]);
export const PATIO_LOD_M = 45;
export const PATIO_HIDE_M = 160;
/** Items the kit offers that the game does not use. */
export const PATIO_SKIP = Object.freeze(['scooter-pile', 'awning-arm', 'robot-kennel', 'pigeon-croissant', 'bar-set']);
const RULES = { kerbZoneM: 0.6, wallGapM: 0.1, minClearPathM: 1.5, doorClearM: 1.4, crossingClearM: 3.0, drivewayClearM: 1.0 };
const ANCHOR_OUT_M = 0.3;     // storefront anchor stands this far outside the wall
const STREET_NEAR_M = 30;     // a shop belongs to a street when its anchor is this close to the centreline
const SPACING_M = 24;         // patios at least this far apart
const JUNCTION_M = 9;         // plus road half width and crossingClearM: keep off the corner and crossing landing
const STOP_M = 12;            // keep off a bus stop
const PER_STREET = 10;

/** Category to kit ids, first choice first. The kit lists categories per item in patio.json. */
export const PATIO_BY_CATEGORY = Object.freeze({
  cafe: ['group-cafe-pair', 'bistro-set'],
  'specialty-food': ['group-cafe-pair', 'bistro-set'],   // bakeries are specialty-food in storefronts.json
  restaurant: ['group-restaurant-row'],
  bar: ['group-bar-corner'],
});

export function hash01(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 100000) / 100000;
}

function nearestOnPolyline(points, x, z) {
  let best = { d2: Infinity, x: 0, z: 0 };
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), px = ax + dx * t, pz = az + dz * t;
    const d2 = (x - px) ** 2 + (z - pz) ** 2;
    if (d2 < best.d2) best = { d2, x: px, z: pz };
  }
  return best;
}

/** Junctions = road graph nodes with three or more edges. */
export function junctionsOf(roads) {
  const degree = new Map(), at = new Map();
  for (const e of roads?.edges ?? []) for (const [id, p] of [[e.a, e.points[0]], [e.b, e.points[e.points.length - 1]]]) {
    degree.set(id, (degree.get(id) ?? 0) + 1); at.set(id, p);
  }
  return [...degree].filter(([, n]) => n >= 3).map(([id]) => ({ x: at.get(id)[0], z: at.get(id)[1] }));
}

/** Kit entry by id from patio.json (items and groups). */
export function kitIndex(kit) {
  return new Map([...(kit?.items ?? []), ...(kit?.groups ?? [])].filter((e) => !PATIO_SKIP.includes(e.id)).map((e) => [e.id, e]));
}

function place(shop, entry, side, along, street, { out: outM = null, clear = RULES.minClearPathM + RULES.kerbZoneM - 0.1 } = {}) {
  const h = shop.heading, ox = Math.sin(h), oz = -Math.cos(h), tx = Math.cos(h), tz = Math.sin(h);
  const { width, depth } = entry.footprintM;
  const out = outM ?? -ANCHOR_OUT_M + RULES.wallGapM + depth / 2;    // centre, measured out from the anchor
  const s = side * along;
  const x = shop.x + ox * out + tx * s, z = shop.z + oz * out + tz * s;
  const kerbOut = depth / 2 + clear;  // street-side probe past the patio
  const probes = [[0, 0], [-width / 2, 0], [width / 2, 0], [-width / 2, kerbOut], [0, kerbOut], [width / 2, kerbOut]]
    .map(([a, b]) => ({ x: x + tx * a + ox * b, z: z + tz * a + oz * b }));
  return { kind: entry.id, x, z, yaw: -h, shop: shop.id, category: shop.category, street, width, depth, probes, key: 'patio:' + shop.id + ':' + entry.id };
}

function clearOfDoors(p, shops, self) {
  // No other shop door inside the patio plus doorClearM (its own door is beside the patio by construction).
  const tx = Math.cos(-p.yaw), tz = Math.sin(-p.yaw), ox = Math.sin(-p.yaw), oz = -Math.cos(-p.yaw);
  for (const d of shops) {
    if (d === self) continue;
    const dx = d.x - p.x, dz = d.z - p.z;
    if (dx * dx + dz * dz > 100) continue;
    const a = dx * tx + dz * tz, b = dx * ox + dz * oz;
    if (Math.abs(a) < p.width / 2 + RULES.doorClearM && Math.abs(b) < p.depth / 2 + 2) return false;
  }
  return true;
}

/**
 * Plan the patios. storefronts: [{id,x,z,heading,category}]; roads: roads.json; kit: patio.json;
 * stops: muni.json stops [{x,z}]. Returns at most PATIO_CAP placements, deterministic.
 */
export function planPatios({ storefronts = [], roads = null, kit = null, stops = [], streets = PATIO_STREETS, cap = PATIO_CAP, junctions = junctionsOf(roads) } = {}) {
  const byId = kitIndex(kit);
  const lines = (roads?.edges ?? []).filter((e) => streets.includes(e.name));
  const shops = storefronts.filter((s) => PATIO_BY_CATEGORY[s.category]);
  const candidates = [];
  for (const shop of shops) {
    let best = null;
    for (const e of lines) {
      const n = nearestOnPolyline(e.points, shop.x, shop.z);
      if (n.d2 < STREET_NEAR_M ** 2 && (!best || n.d2 < best.d2)) best = { ...n, name: e.name, half: (e.widthM ?? 12) / 2 };
    }
    if (!best) continue;
    // Only shops that face this street (corner shops facing the cross street stay out).
    const d = Math.sqrt(best.d2) || 1, facing = (Math.sin(shop.heading) * (best.x - shop.x) - Math.cos(shop.heading) * (best.z - shop.z)) / d;
    if (facing > 0.8) candidates.push({ shop, street: best.name, half: best.half, kerb: best });
  }
  candidates.sort((a, b) => hash01(a.shop.id) - hash01(b.shop.id));
  const out = [], perStreet = new Map();
  const parklets = [];
  for (const { shop, street, half, kerb } of candidates) {
    if (out.length >= cap) break;
    if ((perStreet.get(street) ?? 0) >= PER_STREET) continue;
    const ids = PATIO_BY_CATEGORY[shop.category].filter((id) => byId.has(id));
    if (!ids.length) continue;
    const entry = byId.get(ids[Math.floor(hash01(shop.id + ':pick') * ids.length)]);
    const side = hash01(shop.id + ':side') < 0.5 ? -1 : 1;
    const p = place(shop, entry, side, entry.footprintM.width / 2 + RULES.doorClearM, street);
    if (out.some((q) => (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < SPACING_M ** 2)) continue;
    if (junctions.some((j) => (j.x - p.x) ** 2 + (j.z - p.z) ** 2 < (half + JUNCTION_M + RULES.crossingClearM + p.width / 2) ** 2)) continue;
    if (stops.some((st) => (st.x - p.x) ** 2 + (st.z - p.z) ** 2 < STOP_M ** 2)) continue;
    if (!clearOfDoors(p, shops, shop)) continue;
    out.push(p);
    perStreet.set(street, (perStreet.get(street) ?? 0) + 1);
    if (street === 'Chestnut St' && parklets.length < 2 && byId.has('group-parklet-umbrellas')) parklets.push({ shop, half, kerb, host: p });
  }
  // Parklets: in the parking lane at the kerb in front of two Chestnut St patios (kit rule: not on the sidewalk).
  // `level` is a sidewalk point beside it: the layer sets the deck one kerb height below that stone top.
  for (const { shop, half, kerb, host } of parklets) {
    if (out.length >= cap) break;
    const entry = byId.get('group-parklet-umbrellas'), { depth, width } = entry.footprintM;
    const ox = Math.sin(shop.heading), oz = -Math.cos(shop.heading), back = half - depth / 2 - 0.15;  // from the centreline, toward the shop
    const x = kerb.x - ox * back, z = kerb.z - oz * back;
    out.push({ kind: entry.id, x, z, yaw: -shop.heading, shop: shop.id, category: shop.category, street: 'Chestnut St', width, depth, lane: true, probes: [], level: host.probes[0], key: 'patio:' + shop.id + ':parklet' });
  }
  // Character: an AI barista kiosk at the first cafe, a flamingo at the first bar, a chess table at the
  // second cafe, each on the other side of that shop's door. They count toward the cap.
  const extras = [['cafe', 'ai-barista-kiosk', 0], ['bar', 'flamingo-shades', 0], ['cafe', 'chess-table', 1]];
  for (const [category, id, nth] of extras) {
    const host = out.filter((p) => p.category === category && p.kind !== id)[nth], entry = byId.get(id);
    if (!host || !entry || out.length >= cap) continue;
    const shop = storefronts.find((s) => s.id === host.shop);
    const hostSide = Math.sign((host.x - shop.x) * Math.cos(shop.heading) + (host.z - shop.z) * Math.sin(shop.heading)) || 1;
    const p = place(shop, entry, -hostSide, entry.footprintM.width / 2 + RULES.doorClearM, host.street);
    if (clearOfDoors(p, shops, shop)) out.push(p);
  }
  return out;
}

/** The points of a long list near a place, looked up by cell: there are 9,000 junctions, 3,500 stops and 4,000 shops. */
function nearAny(points, reachMax) {
  const cells = new Map(), key = (i, j) => i * 100003 + j, at = (v) => Math.floor(v / reachMax);
  for (const p of points) { const k = key(at(p.x), at(p.z)); if (cells.has(k)) cells.get(k).push(p); else cells.set(k, [p]); }
  return {
    around(x, z) {
      const out = [];
      for (let i = at(x) - 1; i <= at(x) + 1; i++) for (let j = at(z) - 1; j <= at(z) + 1; j++) out.push(...(cells.get(key(i, j)) ?? []));
      return out;
    },
  };
}

/**
 * Where a set stands between the shop and the curb. The curb's stone strip is 2.35 m wide (curbs.mjs), but the
 * walls stand 2 to 9 m behind the curb. So the set's back is at the wall, or at the back of the sidewalk where
 * the wall stands farther off, and a walker keeps 5 feet to the curb. Null where that does not fit.
 */
const SET_BACK_MAX_M = 9, WALK_M = 3;
function between(shop, kerb, depth) {
  const wall = Math.sqrt(kerb.d2) + ANCHOR_OUT_M - kerb.half, back = Math.min(wall - RULES.wallGapM, WALK_M - 0.05);
  if (wall > SET_BACK_MAX_M || back - depth < RULES.minClearPathM + 0.05) return null;
  return wall - ANCHOR_OUT_M - back + depth / 2;
}

/** The sets of the other districts' shopping streets, clear of `before` (planPatios). Same rules, same kit. */
export function planTownPatios({ storefronts = [], roads = null, kit = null, stops = [], streets = TOWN_STREETS, before = [], junctions: corner = junctionsOf(roads) } = {}) {
  const byId = kitIndex(kit), names = new Set(streets), legs = [];
  for (const e of roads?.edges ?? []) if (names.has(e.name)) for (let i = 1; i < e.points.length; i++) legs.push({ name: e.name, half: (e.widthM ?? 12) / 2, points: [e.points[i - 1], e.points[i]] });
  // (a leg stands in every cell it passes, 60 m wide: a shop looks at nine cells)
  const spots = [];
  for (const leg of legs) {
    const [[ax, az], [bx, bz]] = leg.points, n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 30));
    for (let i = 0; i <= n; i++) spots.push({ x: ax + (bx - ax) * i / n, z: az + (bz - az) * i / n, leg });
  }
  const streetsBy = nearAny(spots, 60), junctions = nearAny(corner, 60), stopsBy = nearAny(stops, 60), shopsBy = nearAny(storefronts.filter((s) => PATIO_BY_CATEGORY[s.category]), 60);
  const candidates = [];
  for (const shop of storefronts) {
    if (!PATIO_BY_CATEGORY[shop.category]) continue;
    let best = null;
    for (const leg of new Set(streetsBy.around(shop.x, shop.z).map((s) => s.leg))) {
      const n = nearestOnPolyline(leg.points, shop.x, shop.z);
      if (n.d2 < STREET_NEAR_M ** 2 && (!best || n.d2 < best.d2)) best = { ...n, name: leg.name, half: leg.half };
    }
    if (!best) continue;
    const d = Math.sqrt(best.d2) || 1, facing = (Math.sin(shop.heading) * (best.x - shop.x) - Math.cos(shop.heading) * (best.z - shop.z)) / d;
    if (facing > 0.8) candidates.push({ shop, street: best.name, half: best.half, kerb: best, rank: hash01(shop.id) });
  }
  candidates.sort((a, b) => a.rank - b.rank);
  const out = [], perStreet = new Map();
  for (const { shop, street, half, kerb } of candidates) {
    if ((perStreet.get(street) ?? 0) >= TOWN_PER_STREET) continue;
    const ids = PATIO_BY_CATEGORY[shop.category].filter((id) => byId.has(id));
    if (!ids.length) continue;
    const near = shopsBy.around(shop.x, shop.z), corners = junctions.around(shop.x, shop.z), halts = stopsBy.around(shop.x, shop.z);
    const stands = (p) => !corners.some((j) => (j.x - p.x) ** 2 + (j.z - p.z) ** 2 < (half + JUNCTION_M + RULES.crossingClearM + p.width / 2) ** 2)
      && !halts.some((st) => (st.x - p.x) ** 2 + (st.z - p.z) ** 2 < STOP_M ** 2) && clearOfDoors(p, near, shop);
    const entry = byId.get(ids[Math.floor(hash01(shop.id + ':pick') * ids.length)]), first = hash01(shop.id + ':side') < 0.5 ? -1 : 1;
    // (the door's other side when the first is taken: in a row of narrow shops one of them often is)
    const at = (side, e) => {
      const out = between(shop, kerb, e.footprintM.depth);
      return out == null ? null : place(shop, e, side, e.footprintM.width / 2 + RULES.doorClearM, street, { out, clear: RULES.minClearPathM });
    };
    if (!at(first, entry)) continue;
    const side = [first, -first].find((s) => {
      const p = at(s, entry);
      return stands(p) && ![...before, ...out].some((q) => (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < TOWN_SPACING_M ** 2);
    });
    if (!side) continue;
    // (`or`: a small set beside the door, for the layer to draw where the next house stands proud of the row's far end)
    const spare = entry.id !== SPARE && byId.get(SPARE);
    out.push(spare ? { ...at(side, entry), or: at(side, spare) } : at(side, entry));
    perStreet.set(street, (perStreet.get(street) ?? 0) + 1);
    const small = byId.get(DOOR_PIECES[Math.floor(hash01(shop.id + ':door') * DOOR_PIECES.length)]), beside = small && at(-side, small);
    if (beside && stands(beside)) out.push(beside);
  }
  return out;
}
