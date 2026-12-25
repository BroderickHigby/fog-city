// Where the street-life kit goes. Pure: plain arrays in, plain placements out (node specs run it).
//
//  - planBuilding: a generic footprint building's street faces get the pieces of its district's
//    style (bays, cornice, garage, door and stairs, tile pent roof, shopfronts and awnings at the
//    surveyed storefronts). Hand-built fronts, landmarks and hero houses never get a piece.
//  - planKerb: parked cars along kerbs with a parking lane, with gaps at driveways (the garages
//    planned here), hydrants, corners, no-parking and tow signs; trees on the sidewalk where the
//    district's streets have them and the street-tree survey has none.
//
// A placement: { piece, far, x, y, z, angle, pitch, sx, sy, sz, color: [r, g, b] (linear), r, id }.
// `angle` turns the piece's +z (out of the wall, or a car's nose) to the world: +z -> (sin a, cos a).
import { inPresidio } from '../city-air/hip-roof.mjs';
import { carFree } from '../car-free.mjs';
import { carLook, CURB_SHARE, OPEN_APART_M, OPEN_END_M, OPEN_GAP_M, OPEN_SHARE, OPEN_SHIFT_M, OPEN_STEP_M, OPEN_STREETS } from '../parked-share.mjs';
import { BAY, bayHeight, CORNICE, GARAGE, STAIRS, AWNING, SHOP, TILE_ROOF, CAR_TYPES, lin } from './kit.mjs';
import { cleanRing, edgePaint, inside, rand, roofPlan, ringArea } from '../city-air/roof-detail.mjs';
import { AIR_TREE_CLASSES } from '../city-air/trees.mjs';
import { NB_EMBARCADERO, SB_BIKE_LANE } from '../street-repairs/sites.mjs';
import { STREET_COLORS } from '../fleet-colors.mjs';
import { POSTCARD_CAMERAS } from './postcard-cameras.mjs';
import { createTreeClearance } from '../street-canopy/clearance.mjs';
import { clearStreetTree } from '../street-canopy/trunks.mjs';

// ------------------------------------------------------------------ roads
/** A 40 m grid of road segments: [ax, az, bx, bz, halfWidth, edgeIndex]. */
export function roadIndex(roads, cell = 40) {
  const grid = new Map(), edges = roads?.edges ?? [];
  const add = (k, s) => { let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(s); };
  edges.forEach((e, ei) => {
    if (!Array.isArray(e.points) || !(e.widthM > 0) || e.kind === 'freeway' || e.kind === 'ramp') return;
    for (let i = 0; i + 1 < e.points.length; i++) {
      const [ax, az] = e.points[i], [bx, bz] = e.points[i + 1];
      const s = [ax, az, bx, bz, e.widthM / 2, ei];
      const x0 = Math.floor((Math.min(ax, bx) - 12) / cell), x1 = Math.floor((Math.max(ax, bx) + 12) / cell);
      const z0 = Math.floor((Math.min(az, bz) - 12) / cell), z1 = Math.floor((Math.max(az, bz) + 12) / cell);
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) add(x + ',' + z, s);
    }
  });
  return { cell, grid, edges };
}

/** How far behind the road's edge a house's front may stand (m): a front yard, and a wall the wide road of the map reaches. */
export const FRONT_YARD_M = 17, FRONT_TIGHT_M = -1;
/**
 * The street a wall faces: the nearest parallel road on its outward side, 0.8 to 9 m past its kerb. With
 * `clear(x, z)` (no other building there) also a house behind its front yard, or one that stands close to the
 * road, as long as nothing is built between: they had bare walls without a door.
 */
export function streetFacing(index, mx, mz, ux, uz, nx, nz, clear = null) {
  const usual = clear && streetFacing(index, mx, mz, ux, uz, nx, nz);
  if (usual) return usual;
  const from = clear ? FRONT_TIGHT_M : 0.8, to = clear ? FRONT_YARD_M : 9;
  let best = null;
  const seen = new Set();
  for (const reach of clear ? [0, 13, 26] : [0]) {
    const k = Math.floor((mx + nx * reach) / index.cell) + ',' + Math.floor((mz + nz * reach) / index.cell);
    if (seen.has(k)) continue;
    seen.add(k);
    for (const s of index.grid.get(k) ?? []) {
      const [ax, az, bx, bz, hw, ei] = s;
      const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
      if (len < 1) continue;
      if (Math.abs((dx * ux + dz * uz) / len) < 0.9) continue;
      const t = ((mx - ax) * dx + (mz - az) * dz) / (len * len);
      if (t < -0.15 || t > 1.15) continue;
      const px = ax + dx * t, pz = az + dz * t;
      const out = (px - mx) * nx + (pz - mz) * nz; // the road's distance out of the wall
      if (out < hw + from || out > hw + to) continue;
      if (!best || out < best.d) best = { d: out, hw, edge: ei, sidewalk: out - hw };
    }
  }
  if (best && clear) {
    for (let d = 0.8; d < best.d - best.hw + 0.8; d += 1.6) if (!clear(mx + nx * d, mz + nz * d)) return null;
  }
  return best;
}

// ------------------------------------------------------------------ districts
/** districts.json -> a point lookup returning the district name (bbox first, then the rings). */
export function districtLookup(doc) {
  const list = (doc?.districts ?? []).map((d) => {
    const polys = (d.polygons ?? []).filter((p) => Array.isArray(p) && Array.isArray(p[0]));
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of polys) for (const [x, z] of p[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    return { name: d.name, polys, box: [x0, x1, z0, z1] };
  });
  return (x, z) => {
    for (const d of list) {
      if (x < d.box[0] || x > d.box[1] || z < d.box[2] || z > d.box[3]) continue;
      for (const p of d.polys) if (inside(p[0], x, z) && !p.slice(1).some((h) => inside(h, x, z))) return d.name;
    }
    return null;
  };
}

/** The house style a district's ordinary blocks are mostly built in (before the year refines it). */
export const DISTRICT_STYLE = Object.freeze({
  'Marina': 'marina', 'Seacliff': 'marina', 'Pacific Heights': 'victorian', 'Presidio Heights': 'edwardian',
  'Western Addition': 'victorian', 'Haight Ashbury': 'victorian', 'Hayes Valley': 'victorian', 'Japantown': 'edwardian',
  'Lone Mountain/USF': 'edwardian', 'Castro/Upper Market': 'victorian', 'Noe Valley': 'victorian', 'Mission': 'victorian',
  'Bernal Heights': 'edwardian', 'Potrero Hill': 'edwardian', 'Glen Park': 'edwardian', 'Russian Hill': 'edwardian',
  'Nob Hill': 'edwardian', 'North Beach': 'edwardian', 'Chinatown': 'commercial', 'Tenderloin': 'edwardian',
  'Inner Richmond': 'edwardian', 'Outer Richmond': 'marina', 'Sunset/Parkside': 'marina', 'Inner Sunset': 'edwardian',
  'Excelsior': 'marina', 'Outer Mission': 'marina', 'Oceanview/Merced/Ingleside': 'marina', 'Portola': 'marina',
  'Visitacion Valley': 'marina', 'West of Twin Peaks': 'marina', 'Twin Peaks': 'marina', 'Bayview Hunters Point': 'marina',
  'Lakeshore': 'marina', 'South of Market': 'edwardian', 'Financial District/South Beach': 'commercial',
  'Mission Bay': 'modern', 'Treasure Island': 'modern',
});
/** Share of a district's streets with a tree row (street-tree infill), from the photographs. */
export const TREE_SHARE = Object.freeze({
  'Pacific Heights': 0.5, 'Presidio Heights': 0.55, 'Marina': 0.22, 'Western Addition': 0.45, 'Haight Ashbury': 0.45,
  'Hayes Valley': 0.5, 'Japantown': 0.4, 'Castro/Upper Market': 0.5, 'Noe Valley': 0.5, 'Mission': 0.42,
  'Bernal Heights': 0.35, 'Potrero Hill': 0.38, 'Glen Park': 0.4, 'Russian Hill': 0.32, 'Nob Hill': 0.28,
  'Tenderloin': 0.3, 'Inner Richmond': 0.3, 'Outer Richmond': 0.22, 'Inner Sunset': 0.3, 'Sunset/Parkside': 0.16,
  'South of Market': 0.3, 'Financial District/South Beach': 0.3, 'Lone Mountain/USF': 0.4, 'Chinatown': 0.08, 'Mission Bay': 0.6,
});
/** The same for the flat south-east, where the survey has long bare stretches: there the wide streets (King, 3rd,
 * 4th and Townsend Street) have rows as well, but not on the middle strip of a divided street. */
export const WIDE_TREE_SHARE = Object.freeze({ 'Mission Bay': 0.96, 'South of Market': 0.9, 'Financial District/South Beach': 0.9 });
/** Wide streets whose trees are placed one by one elsewhere (palms, stops, the cycle lane). */
const OWN_TREES = new Set(['The Embarcadero', 'Market St']);

/** Victorian (to 1905), Edwardian (to 1924), the Marina's and the avenues' stucco (to 1950), modern. */
/** The industrial waterfront east of Illinois Street, from 19th to 23rd Street: Pier 70 and the old power plant. */
export const inShipyard = (x, z) => z > 3640 && z < 4450 && x > 555 + (z - 3879) * 0.078 && x < 1200;

export function styleOf(b, district) {
  const meta = b.meta ?? {}, use = String(meta.use ?? '').toLowerCase(), year = Number.isFinite(meta.year) ? meta.year : null;
  const residential = use.includes('residential') || use.includes('mixed') || use === '';
  if (!residential) return 'commercial';
  const base = DISTRICT_STYLE[district] ?? 'edwardian';
  if (year === null || year < 1850) return base === 'commercial' ? 'edwardian' : base;
  if (year < 1906) return 'victorian';
  if (year <= 1924) return 'edwardian';
  if (year <= 1952) return base === 'marina' ? 'marina' : 'stucco';
  return 'modern';
}

// Body paint: muted painted-lady colours, Edwardian whites and greys, Marina stucco.
const PALETTE = {
  victorian: [0x8fa3a6, 0xc9b98f, 0x9aa58a, 0xd8cbb2, 0x7f8f9c, 0xb89a8c, 0xe6dcc6, 0x6f7f74, 0xc7a77a].map(lin),
  edwardian: [0xe7e1d4, 0xd9d2c2, 0xc8c6bd, 0xbfc5c3, 0xe2d6bd, 0xa9b1ae, 0xd5c7ae].map(lin),
  marina: [0xefe6d3, 0xe9dcc4, 0xf0e2d6, 0xe4d3bd, 0xdcd6c8, 0xf2ece0, 0xe8d0bc].map(lin),
  stucco: [0xe4ddcf, 0xd8d0bf, 0xcfc9bc, 0xe8e0cc].map(lin),
  modern: [0xc9c7c0, 0xb5b3ad, 0xdedbd3].map(lin),
  commercial: [0xd8d1c2, 0xc2bba9, 0xb7b1a6].map(lin),
};
const DOORS = [0x23412f, 0x5c1f1b, 0x1d1f22, 0x1f2c44, 0x6a4a2e, 0x7a6a3a].map(lin);
const GARAGES = [0xe9e5dc, 0xcfc9bd, 0x7d6a55, 0x9a9a94, 0x56606a].map(lin);
const CLOTH = [0x2f5a3c, 0x6e2424, 0x1f2c48, 0x1c1c1e, 0xa58c62, 0x9b2f22, 0x3a6b6a].map(lin);
const pick = (list, r) => list[Math.floor(r * list.length) % list.length];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Share of the homes whose bay windows have the paint of the walls. */
export const BAY_IN_HOUSE_PAINT = 0.68;

/** The parapet roof-detail.mjs gives the parcel (its cap is where a cornice goes). */
export function parapetTop(b) {
  const plan = roofPlan(b);
  if (!plan || plan.shed || plan.H < 4.5 || rand(String(b.id), 2) <= 0.08) return b.topY;
  return b.topY + (plan.tower ? 1.0 + rand(String(b.id), 3) * 0.6 : 0.4 + rand(String(b.id), 3) * 0.7);
}

/** Chinatown's shops stand side by side under awnings in blue, green and dark red that reach over the sidewalk (photos of Grant Avenue). */
export const DEEP_AWNING = Object.freeze({ share: 0.86, reachM: 1.95, curbM: 1.3, cloth: [0x24457c, 0x2a6647, 0x7a2222, 0x8a2a20, 0x1f3a66].map(lin) });
/** How far such an awning is stretched, on a sidewalk this wide: lamp posts and street signs keep `curbM` by the curb. */
const deepAwning = (sidewalk) => Math.max(1, Math.min(DEEP_AWNING.reachM, sidewalk - DEEP_AWNING.curbM) / AWNING.depth);

/** What stands at street level, by the assessor's use of the parcel: the width of a bay (m) and the share of each piece. */
export const GROUND_FLOOR = Object.freeze({
  'commercial retail': { bay: 5.4, shop: 0.86, awning: 0.4 },
  'miscellaneous/mixed-use': { bay: 5.4, shop: 0.7, awning: 0.4 },
  'commercial hotel': { bay: 5.8, shop: 0.5, awning: 0.6 },
  'commercial office': { bay: 6.4, shop: 0.45, awning: 0 },
  'commercial misc': { bay: 6, shop: 0.5, awning: 0.2 },
  'industrial': { bay: 6.4, shop: 0.08, awning: 0, roller: 0.5 },
});
/** Grant Avenue from the Dragon Gate to Broadway (the lamps' stretch, city-lamps/chinatown.js): a shop in every bay whatever the parcel is listed as, flats above, no garages. */
const SHOP_ROW = Object.freeze({ street: 'Grant Ave', z0: -258, z1: 535, bay: 4.6, shop: 0.95, awning: DEEP_AWNING.share });
/** Fronts that another module dresses: the food stalls at Taylor and Jefferson stand along this one (wharf-west). */
const DRESSED_FRONTS = new Set(['201006.0000607']);
const SHOP_PAINT = [0x24302c, 0x3a2320, 0x20242c, 0x4a4a46, 0x6b5a45, 0x2d3f4a, 0xcfc9bc].map(lin);
const ROLLERS = [0x8b8d8a, 0x6f7a80, 0x9a8f7c, 0x55605f].map(lin);

/** Shopfronts, or an industrial building's roller doors, along one street face of `len` meters: it had none but the
 * surveyed storefronts, so whole blocks met the sidewalk with a blank wall. Surveyed storefronts keep their place. */
function groundFloor(b, face, len, at, ground, shops, deep = 0, row = null) {
  const kind = row ?? GROUND_FLOOR[String(b.meta?.use ?? '').toLowerCase()];
  if (!kind || len < 5 || DRESSED_FRONTS.has(String(b.id))) return [];
  const out = [], n = Math.max(1, Math.floor((len - 0.8) / kind.bay)), w = (len - 0.8) / n, id = String(b.id);
  const paint = pick(SHOP_PAINT, rand(id, 71));
  let door = false;
  for (let k = 0; k < n; k++) {
    const u = 0.4 + (k + 0.5) * w, half = Math.min(w * 0.42, 2.7), lr = (m) => rand(`${id}:g${face}:${k}`, m);
    const [x, z] = at(u, 0);
    if (shops.some((s) => Math.hypot(s.x - x, s.z - z) < half + 2.8)) continue;
    const heights = [-half, 0, half].map((d) => ground(...at(u + d, 0.5)));
    const low = Math.min(...heights), high = Math.max(...heights), room = b.topY - high;
    // On a hill the sill would hang in the air at one end: those bays keep their wall.
    if (!(room > 3.7) || !(high - low < 0.45)) continue;
    const roll = lr(1);
    if (roll < kind.shop) {
      out.push({ piece: 'shopfront', x, y: low - 0.02, z, sx: half * 2 / (SHOP.width + 0.5), sy: Math.min(1.12, (room - 0.35) / (SHOP.height + 0.18)), color: paint });
      if (lr(2) < (deep ? DEEP_AWNING.share : kind.awning) && room > 4.2) {
        const color = deep ? pick(DEEP_AWNING.cloth, lr(3)) : pick(CLOTH, rand(id, 72));
        out.push({ piece: 'awning', x, y: low + 2.62, z, sx: half * 1.9 / AWNING.width, sy: 1, sz: deep || 1, color });
      }
    } else if (roll < kind.shop + (kind.roller ?? 0)) {
      out.push({ piece: 'garage', x, y: low - 0.02, z, sx: 1.15, sy: Math.min(1.2, (room - 0.3) / 2.6), color: pick(ROLLERS, rand(id, 73)) });
    } else if (!door) {
      door = true;
      out.push({ piece: 'door', x, y: low, z, sx: 1.15, sy: 1, color: pick(DOORS, rand(id, 74)) });
    }
  }
  return out;
}

// ------------------------------------------------------------------ buildings
/** Half the wall that each entry takes, with its steps or frame, and the least wall between the two (m). */
/** A surveyed shop: half its window, and the top of its name board over the sidewalk. */
const SHOP_HALF = 2.15, SHOP_TOP = 4.1;
const DOOR_HALF = STAIRS.width / 2 + 0.16, GARAGE_HALF = GARAGE.width / 2 + 0.2, ENTRY_GAP = 0.06;
/**
 * The entry and the garage of one lot, side by side: [entry, garage, garage width share]. On a narrow lot they
 * stood in the same place (one in four of the city's garages), and the two doors blinked as the camera moved.
 */
function apart(entry, garage, wide, u0, lw) {
  const room = lw - 0.1, w = Math.min(wide, Math.max(0.72, (room - 2 * DOOR_HALF - ENTRY_GAP) / (2 * GARAGE_HALF)));
  const half = GARAGE_HALF * w, need = DOOR_HALF + half + ENTRY_GAP, s = garage < entry ? -1 : 1;
  const keep = (u, h) => Math.min(u0 + lw - 0.05 - h, Math.max(u0 + 0.05 + h, u));
  let e = keep(entry, DOOR_HALF);
  let g = keep(Math.abs(garage - e) < need ? e + s * need : garage, half);
  if (Math.abs(garage - e) < need || Math.abs(g - e) < need) e = keep(g - s * need, DOOR_HALF);
  return [e, g, w];
}

/**
 * Pieces for one building. ctx: { index (roadIndex), ground(x, z), district(x, z), shops: Map
 * buildingId -> storefront records, painted(id, nx, nz): a wall with a painting, built(x, z, id): another building stands there, paintOf(id): the paint of its walls, groundFloors: false leaves commercial blocks as they were (Low) }.
 * Returns { pieces, garages: [[x, z, halfWidth]] }.
 */
export function planBuilding(b, ctx) {
  const out = { pieces: [], garages: [] };
  if (!b || b.underY !== undefined || !(b.topY > b.baseY)) return out;
  const meta = b.meta ?? {}, kind = String(meta.kind ?? '').toLowerCase();
  if (['seawall', 'wall', 'plain', 'pier', 'shed'].includes(kind)) return out;
  const pts = cleanRing(b.footprint);
  if (!pts || Math.abs(ringArea(pts)) < 20) return out;
  const id = String(b.id), r = (n) => rand(id, 40 + n);
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const district = ctx.district?.(cx, cz) ?? null;
  const style = styleOf(b, district);
  // The Presidio's Army houses and barracks have plain fronts: a door, no bay windows, no garage in the front wall.
  const army = style !== 'commercial' && inPresidio(cx, cz);
  const tall = b.topY - b.baseY > 26;
  const units = Number.isFinite(meta.units) ? meta.units : 1;
  // The baked wall colour is not what the wall shader shows (city-air and the facade sets change it),
  // so bays and trim take the style's palette, pulled toward a pale neutral that sits with any wall.
  // Two in three houses paint their bays like their walls; the others keep them light.
  const paint = style !== 'commercial' && r(7) < BAY_IN_HOUSE_PAINT ? ctx.paintOf?.(id) ?? null : null;
  const light = mix(pick(PALETTE[style] ?? PALETTE.edwardian, r(1)), lin(0xdcd8cf), 0.3), body = paint ? edgePaint(paint) : light;
  const doorCol = pick(DOORS, r(2)), garageCol = r(3) < 0.35 ? body : pick(GARAGES, r(4));
  const top = parapetTop(b);
  const ccw = ringArea(pts) > 0;
  const shops = ctx.shops?.get(id) ?? [];
  const P = (piece, x, y, z, angle, sx, sy, sz, color, far = null) => out.pieces.push({ piece, far, x, y, z, angle, pitch: 0, sx, sy, sz, color, id });

  // Shops first: an awning over each surveyed storefront, and a shopfront where the sign layer has no display picture.
  for (const s of shops) {
    const fx = Math.sin(s.heading), fz = -Math.cos(s.heading), rx = -fz, rz = fx;
    const wx = s.x - fx * 0.3, wz = s.z - fz * 0.3, g = ctx.ground(s.x, s.z);
    const angle = Math.atan2(fx, fz);
    if (!s.name) P('shopfront', wx, g, wz, angle, 1, 1, 1, pick(PALETTE.commercial, rand(s.id, 1)));
    if (rand(s.id, 2) < 0.7) {
      // Beside the blade sign (0.9 m along the wall on its side): the awning keeps to the door's other side.
      const along = -0.72, w = 2.6 / AWNING.width;
      P('awning', wx + rx * along, g + 2.75, wz + rz * along, angle, w, 1, 1, pick(district === 'Chinatown' ? DEEP_AWNING.cloth : CLOTH, rand(s.id, 3)));
    }
  }
  // Shipyard and power plant sheds have no home's bays, garages or stoops.
  if (inShipyard(cx, cz)) return out;
  const clear = ctx.built ? (x, z) => !ctx.built(x, z, id) : null;

  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], c = pts[(i + 1) % pts.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 4.2) continue;
    const ux = (c[0] - a[0]) / len, uz = (c[1] - a[1]) / len;
    let nx = ccw ? uz : -uz, nz = ccw ? -ux : ux;
    const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
    if (inside(pts, mx + nx * 0.1, mz + nz * 0.1)) { nx = -nx; nz = -nz; }
    const street = streetFacing(ctx.index, mx, mz, ux, uz, nx, nz, clear);
    if (!street) continue;
    // (a wall with a painting keeps its crown and nothing else: painted-walls/)
    const plain = ctx.painted?.(id, nx, nz) === true;
    const angle = Math.atan2(nx, nz);
    const at = (u, out = 0) => [a[0] + ux * u + nx * out, a[1] + uz * u + nz * out];
    // Cornices run along the whole street face; commercial blocks get one only before 1940.
    const year = Number.isFinite(meta.year) ? meta.year : null;
    // A home's door, stairs, garage or low bay never stands over a shop's window or its name board.
    const shopsHere = shops.map((s) => [(s.x - a[0]) * ux + (s.z - a[1]) * uz, (s.x - a[0]) * nx + (s.z - a[1]) * nz])
      .filter(([, out]) => Math.abs(out) < 2.5).map(([u]) => u);
    const overShop = (u, half) => shopsHere.some((s) => Math.abs(s - u) < half + SHOP_HALF);
    const cornice = !army && (style === 'victorian' || style === 'edwardian' || (style === 'commercial' && year !== null && year < 1940 && !tall));
    const row = ctx.groundFloors && !id.endsWith('-tower') && mz > SHOP_ROW.z0 && mz < SHOP_ROW.z1 && ctx.index.edges[street.edge]?.name === SHOP_ROW.street ? SHOP_ROW : null;
    const chinatown = row !== null || district === 'Chinatown';
    if (style === 'commercial' || row) {
      if (ctx.groundFloors && !plain) for (const s of groundFloor(b, i, len, (u, o) => at(u, o), ctx.ground, shops, chinatown ? deepAwning(street.sidewalk) : 0, row)) P(s.piece, s.x, s.y, s.z, angle, s.sx, s.sy, s.sz ?? 1, s.color);
    }
    if (style === 'commercial') {
      if (cornice) for (let u = 0; u < len - 0.5; u += 7.5) {
        const w = Math.min(7.5, len - u), [x, z] = at(u + w / 2, 0);
        if (w < 2.5) continue;
        P('cornice', x, top + 0.04 - CORNICE.height, z, angle, (w + 0.04) / CORNICE.width, 1, 0.9, pick(PALETTE.commercial, r(5)), 'cornice-far');
      }
      continue;
    }
    if (tall) {
      // An apartment tower: one entrance with an awning in the middle of each street face.
      const [x, z] = at(len / 2, 0), y = ctx.ground(...at(len / 2, 0.6));
      if (clear && street.sidewalk > 0.3 && !plain && len > 7 && !id.endsWith('-tower') && b.topY - y > 8 && !overShop(len / 2, 2)) {
        P('door', x, y, z, angle, 1.35, 1.12, 1, doorCol);
        P('awning', x, y + 2.75, z, angle, 3.2 / AWNING.width, 1, street.sidewalk > 2.6 ? 1.5 : 1, pick(CLOTH, r(6)));
      }
      continue;
    }
    const lots = Math.max(1, Math.round(len / 7.6)), lw = len / lots;
    for (let k = 0; k < lots; k++) {
      const u0 = k * lw, uc = u0 + lw / 2, lr = (n) => rand(id + ':' + i + ':' + k, n);
      const [gx, gz] = at(uc, 0.6);
      const g = ctx.ground(gx, gz);
      const T = b.topY, H = T - g;
      if (!(H > 3.6) || H > 40) continue;
      const flats = lw >= 9.5 || (units >= 3 && lw >= 8.2);
      const side = lr(1) < 0.5 ? -1 : 1;
      const garageP = { victorian: 0.4, edwardian: 0.55, marina: 0.92, stucco: 0.72, modern: 0.85 }[style] ?? 0.5;
      // (a "-tower" record stands on its own podium's plan, and the podium's record has the street doors)
      const atStreet = !plain && !id.endsWith('-tower') && !row;
      let hasGarage = atStreet && H > 5.2 && street.sidewalk > 1.6 && street.sidewalk < 12.5 && !army && lr(2) < garageP;
      const marina = style === 'marina';
      // Bay positions along the lot (centres), and the entry beside them.
      const bayPlan = plain || army || style === 'modern' ? [] : marina || style === 'stucco'
        ? (lr(3) < (marina ? 0.3 : 0.5) ? [uc + side * lw * 0.18] : [])
        : flats ? [uc - lw * 0.27, uc + lw * 0.27] : [uc + side * lw * 0.2];
      let entryU = flats && bayPlan.length === 2 ? uc : bayPlan.length ? uc - side * lw * 0.3 : uc + side * lw * 0.3;
      let garageU = marina || !bayPlan.length ? uc - side * lw * 0.08 : bayPlan[0];
      let wide = flats && marina && lw > 9 ? 1.35 : 1;
      if (hasGarage) [entryU, garageU, wide] = apart(entryU, garageU, wide, u0, lw);
      if (hasGarage && overShop(garageU, GARAGE.width * wide / 2)) hasGarage = false;
      // Flats over a shop keep their own door where the lot has a free place beside the window.
      if (overShop(entryU, DOOR_HALF)) entryU = [u0 + DOOR_HALF + 0.05, u0 + lw - DOOR_HALF - 0.05]
        .find((u) => !overShop(u, DOOR_HALF) && !(hasGarage && Math.abs(u - garageU) < DOOR_HALF + GARAGE_HALF * wide)) ?? NaN;
      // Entry: stairs up to a raised first floor where the sidewalk has room; else a door at the street.
      const wantRise = style === 'victorian' || style === 'edwardian' ? (hasGarage ? 2.2 + lr(4) * 0.5 : 1.1 + lr(4) * 0.8) : hasGarage ? 0.9 + lr(4) * 0.6 : 0.4 + lr(4) * 0.5;
      const maxRun = Math.max(0, street.sidewalk - 1.4);
      let rise = Math.min(wantRise, maxRun * 0.9);
      if (rise < 0.5) rise = 0;
      const nominal = STAIRS.steps * STAIRS.rise, nominalRun = STAIRS.steps * STAIRS.run;
      if (atStreet && (!army || k === lots >> 1) && street.sidewalk > 0.3 && entryU > DOOR_HALF && entryU < len - DOOR_HALF) {
        const [ex, ez] = at(entryU, 0);
        if (rise > 0) {
          const run = Math.min(maxRun, Math.max(rise * 1.1, rise / nominal * nominalRun));
          const [sx2, sz2] = at(entryU, run);
          const y0 = Math.min(ctx.ground(ex + nx * 0.2, ez + nz * 0.2), ctx.ground(sx2, sz2)) - 0.04;
          P('stairs', ex, y0, ez, angle, 1, rise / nominal, run / nominalRun, light);
        }
        P('door', ex, g + rise, ez, angle, 1, 1, 1, doorCol);
      }
      if (hasGarage) {
        const [x, z] = at(garageU, 0);
        const y = Math.min(ctx.ground(x + nx * 0.3, z + nz * 0.3), g) - 0.02;
        P('garage', x, y, z, angle, wide, 1, 1, garageCol);
        const [kx, kz] = at(garageU, street.d);
        out.garages.push([kx, kz, GARAGE.width * wide / 2 + 0.9]);
      }
      // Bays: from above the garage or the raised entry to just under the cornice.
      const angled = style === 'victorian' ? lr(5) < 0.85 : style === 'edwardian' ? lr(5) < 0.35 : false;
      for (const bu of bayPlan) {
        const yb = g + (overShop(bu, BAY.width / 2) ? SHOP_TOP : row ? 3.9 : hasGarage ? 2.85 : Math.max(rise + 0.5, street.sidewalk < 0.8 ? 3.4 : 1.6));
        const hb = top - 0.35 - yb - (cornice ? 0.5 : 0.1);
        if (hb < 3.5) continue;
        const n = Math.max(1, Math.min(3, Math.round((hb - BAY.base - BAY.cap) / BAY.storey)));
        const bw = Math.min(BAY.width * (flats ? 1.05 : 1.1), lw * (flats ? 0.42 : 0.52));
        if (bu - bw / 2 < 0.3 || bu + bw / 2 > len - 0.3 || bw < 2) continue;
        const [x, z] = at(bu, 0);
        const depth = style === 'victorian' ? 1 : 0.88;
        P(`bay-${angled ? 'a' : 's'}${n}`, x, yb, z, angle, bw / BAY.width, hb / bayHeight(n), depth, body, `bayfar-${angled ? 'a' : 's'}${n}`);
      }
      // The crown: a bracketed cornice, or a red tile pent roof on Mission Revival stucco.
      const [x, z] = at(uc, 0);
      if (cornice) P('cornice', x, top + 0.04 - CORNICE.height, z, angle, (lw + 0.04) / CORNICE.width, 1, style === 'victorian' ? 1 : 0.8, light, 'cornice-far');
      else if ((marina && lr(6) < (district === 'Marina' || district === 'Seacliff' ? 0.75 : 0.35)) || (style === 'stucco' && lr(6) < 0.2)) {
        P('tile-roof', x, top - 0.6, z, angle, (lw + 0.02) / TILE_ROOF.width, 1, 1, [1, 1, 1]);
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ kerbs
/** A 20 m point grid for gap tests. */
export function pointGrid(points, cell = 20) {
  const grid = new Map();
  for (const p of points) {
    const k = Math.floor(p[0] / cell) + ',' + Math.floor(p[1] / cell);
    let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(p);
  }
  return {
    near(x, z, r) {
      const i0 = Math.floor((x - r) / cell), i1 = Math.floor((x + r) / cell), j0 = Math.floor((z - r) / cell), j1 = Math.floor((z + r) / cell);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const p of grid.get(i + ',' + j) ?? []) {
        if (Math.hypot(p[0] - x, p[1] - z) < r + (p[2] ?? 0)) return true;
      }
      return false;
    },
  };
}

// Convert once for the linear instance colours shared by the kerb and its far tier.
const CAR_PAINT = STREET_COLORS.map(hex => lin(parseInt(hex.slice(1), 16)));
const CAR_SHARE = [36, 14, 22, 7, 3.5, 21]; // sedan, hatch, suv, pickup, van, wagon
/** At most one van in this many places of a row. */
const VAN_EVERY = 12;
function weighted(list, w, r) {
  const total = w.reduce((s, v) => s + v, 0);
  let t = r * total;
  for (let i = 0; i < list.length; i++) { t -= w[i]; if (t <= 0) return list[i]; }
  return list[list.length - 1];
}

/** No parked car within this many metres (horizontal, to the car's end) of a postcard camera. */
export const POSTCARD_CLEAR_M = 6;
/** Cameras this far or more above the ground (air views) do not clear the kerb under them. */
const POSTCARD_LOW_M = 40;
/** True when a car centred at (x, z), `half` long each way, would stand within POSTCARD_CLEAR_M of a low postcard eye. */
export function nearPostcardCamera(x, z, half, ground, cameras = POSTCARD_CAMERAS) {
  for (const [, cx, cy, cz] of cameras) {
    if (Math.abs(cx - x) > 40 || Math.abs(cz - z) > 40) continue;
    if (Math.hypot(cx - x, cz - z) > POSTCARD_CLEAR_M + half) continue;
    const g = ground?.(cx, cz);
    if (Number.isFinite(g) && cy - g >= POSTCARD_LOW_M) continue;
    return true;
  }
  return false;
}

// A one-way carriageway with a twin the other way between the same two nodes is half of a divided boulevard:
// its left kerb is the median, where nobody parks. Every such street of the city (first Marina Boulevard
// alone, marina-blvd-3; then all: on The Embarcadero the median-side cars stood between the carriageways
// where they meet at a junction, in the middle of the road).
const medianCache = new WeakMap();
export function medianEdges(roads) {
  let set = medianCache.get(roads);
  if (set) return set;
  set = new Set();
  const runs = new Set();
  for (const e of roads.edges ?? []) if (e.oneway && e.name) runs.add(e.name + ':' + e.a + '>' + e.b);
  for (const e of roads.edges ?? []) if (e.oneway && e.name && runs.has(e.name + ':' + e.b + '>' + e.a)) set.add(e.id);
  medianCache.set(roads, set);
  return set;
}

// Northbound, the right side carries the protected cycle lane and the
// left faces the transit median. At the Ferry Building the opposite road
// splits at Don Chee Way, so a reverse-edge lookup misses that median.
// The southbound side by the plaza has the same lane at its right curb and the same median.
const reserved = new Set([...NB_EMBARCADERO, SB_BIKE_LANE.edge]);
export const bothKerbsReserved = edge => reserved.has(edge.id);

/** Which kerb sides of an edge may hold parked cars, and how full they are. */
export function kerbSides(e, rules) {
  if (bothKerbsReserved(e) || carFree(e) || !['residential', 'collector', 'arterial', 'other'].includes(e.kind) || !(e.widthM >= 8.5)) return [];
  const lanes = Math.max(1, e.lanes ?? (e.oneway ? 1 : 2));
  const spare = e.widthM - lanes * 3.15;
  const sides = spare >= 3.6 ? ['R', 'L'] : spare >= 1.9 ? ['R'] : [];
  const out = [];
  for (const side of sides) {
    const kinds = rules?.get(e.id + '/' + side);
    if (kinds && [...kinds].some((k) => ['no-parking-any-time', 'no-stopping', 'government-permit', 'limited-no-parking'].includes(k))) continue;
    const fill = kinds ? 0.8 : e.kind === 'residential' ? 0.72 : e.kind === 'collector' ? 0.62 : 0.45;
    out.push({ side, fill });
  }
  return out;
}

/**
 * Parked cars and street-tree infill for the part of the road graph inside a box [x0, z0, x1, z1].
 * ctx: { roads, rules (Map 'edge/side' -> Set of kinds), degree (Map node -> edges), ground,
 * hydrants, noPark, garages, trees (pointGrids), occupied(x, z), district(x, z), buildings: [{pts, box}],
 * water(x, z), skipTrees(x, z), looks(x, z, reach) (the looks of the mapped cars there, a Set),
 * level (0 to 1: the part of the rows that stands; the game passes parkedLevel(), none today),
 * packed (tests: the full rows of before parked-share.mjs, the hardest case for stops and for the rules below) }. `buildings` are the footprints the city draws (box: [x0, x1, z0, z1]):
 * every one that reaches the planned box, the neighbouring tiles' too. `water` is the ground's water mask.
 */
// A kerb car belongs to its own street's parking lane. Where its street meets or runs beside another
// (a wide cross street's mouth, the far carriageway of a divided road, a slip road), the place the
// kerb offset gives can lie in that other road's travel lanes: a car standing in the junction (owner,
// 2026-12-04: "random cars sitting in the middle of the road ... in the middle of every intersection").
// No car is planned whose middle or either end is more than KERB_INTRUDE_M inside another road's
// carriageway: about a parking lane's width, so a car at a corner may reach the cross street's
// parking strip and no further.
export const KERB_INTRUDE_M = 2;
// Parking, street fronts and kerb planning read the same corrected graph.
const indexCache = new WeakMap();
export function sharedRoadIndex(roads) {
  let index = indexCache.get(roads);
  if (!index) indexCache.set(roads, (index = roadIndex(roads)));
  return index;
}
// Nor where a street narrows. Where a street goes on straight across a junction into a narrower one (3rd St
// from four lanes and 18 m into three lanes and 14.7 m at King St), the travel lanes of the wide one line up
// with the narrow one's parking strip, and the traffic and the cab that come across in the outer lane meet the
// first cars of the row end on: Ride Along's driver hit one at speed and was rescued (playthrough hotspot-east,
// 2026-12-14). No car is planned within KERB_TAPER_M of such a junction on a side the wide street's lanes
// reach into: about the room a car in the outer lane needs to move over.
export const KERB_TAPER_M = 30;
const LANE_M = 3.5; // (src/sim/roads.ts MAX_LANE_WIDTH_M: the widest lane the drivers keep)
/** Half a car's width and a little: how far a car in a lane reaches past the lane's middle (m). */
const BODY_M = 1;
/** How far from its centre line a car in a street's outer lane reaches, on the right of the way it is driven
 * (one-way: both sides): the outer lane's middle (route.mjs, tour-traffic.mjs) and BODY_M. */
export function laneReach(e) {
  const lanes = Math.max(1, e.lanes ?? (e.oneway ? 1 : 2)), w = Math.min(LANE_M, e.widthM / lanes);
  return (e.oneway ? lanes * w / 2 : Math.max(1, Math.floor(lanes / 2)) * w) - w / 2 + BODY_M;
}
const taperCache = new WeakMap();
/** For each edge, the lane reach (m) of the street that runs straight into it at each end, for each side:
 * Map id -> { aR, aL, bR, bL } (0: none). Only traffic that drives into the edge counts. */
export function narrowingEnds(roads) {
  let out = taperCache.get(roads);
  if (out) return out;
  out = new Map();
  const at = new Map();
  for (const e of roads.edges) if (Array.isArray(e.points) && e.points.length >= 2) for (const end of ['a', 'b']) {
    const node = e[end];
    if (!at.has(node)) at.set(node, []);
    at.get(node).push({ e, end });
  }
  // (the unit direction from the node into the edge, over its first stretch of up to 15 m)
  const away = (e, end) => {
    const pts = end === 'a' ? e.points : [...e.points].reverse(), [x0, z0] = pts[0];
    let q = pts[1];
    for (const p of pts) { q = p; if (Math.hypot(p[0] - x0, p[1] - z0) >= 15) break; }
    const l = Math.hypot(q[0] - x0, q[1] - z0) || 1;
    return [(q[0] - x0) / l, (q[1] - z0) / l];
  };
  for (const e of roads.edges) {
    if (!Array.isArray(e.points) || e.points.length < 2) continue;
    const ends = { aR: 0, aL: 0, bR: 0, bL: 0 };
    for (const end of ['a', 'b']) {
      // Traffic drives into the edge at `end`: at a always (a to b), at b only on a two-way edge.
      if (end === 'b' && e.oneway) continue;
      const [ux, uz] = away(e, end);
      for (const { e: f, end: fend } of at.get(e[end]) ?? []) {
        if (f === e) continue;
        // f is driven towards the node: from b to a when the node is its b end, the other way only when two-way.
        if (fend === 'a' && f.oneway) continue;
        const [fx, fz] = away(f, fend);
        if (-(ux * fx + uz * fz) < 0.95) continue; // (not straight on)
        const reach = laneReach(f);
        // (the side of the edge on the right of the way that traffic goes; one-way edges: both)
        const right = end === 'a' ? 'R' : 'L', left = end === 'a' ? 'L' : 'R';
        ends[end + right] = Math.max(ends[end + right], reach);
        if (e.oneway && f.oneway) ends[end + left] = Math.max(ends[end + left], reach);
      }
    }
    if (ends.aR || ends.aL || ends.bR || ends.bL) out.set(e.id, ends);
  }
  taperCache.set(roads, out);
  return out;
}

// Nor does a car stand on a junction itself: within KERB_NODE_M of a node where three or more roads meet
// (a side street that ends beside a road's kerb line, short of its centre line, has its node there).
export const KERB_NODE_M = 6;
const nodeCache = new WeakMap();
function junctionNodes(roads) {
  let grid = nodeCache.get(roads);
  if (grid) return grid;
  const count = new Map(), at = new Map();
  for (const e of roads.edges ?? []) {
    if (!Array.isArray(e.points) || e.points.length < 2 || e.kind === 'freeway' || e.kind === 'ramp' || e.kind === 'stairs' || e.kind === 'path') continue;
    for (const [n, p] of [[e.a, e.points[0]], [e.b, e.points.at(-1)]]) { count.set(n, (count.get(n) ?? 0) + 1); at.set(n, p); }
  }
  grid = pointGrid([...at].filter(([n]) => count.get(n) >= 3).map(([, p]) => [p[0], p[1]]));
  nodeCache.set(roads, grid);
  return grid;
}
// Nor in a building. The road graph's width is a table value for the street's class, not a survey: an
// alley listed 11 m wide between houses 6 m apart, or one carriageway of a divided street listed as wide
// as the whole street, puts the kerb offset inside the houses (2026-12-04: Quane St, Garden Walk, Taber
// Pl, the outer kerbs of Divisadero St and Guerrero St). No car is planned whose body, KERB_WALL_M wider
// all round, touches a building footprint; trees are held to the same footprints.
export const KERB_WALL_M = 0.15;
const BUILDING_CELL_M = 25;
const buildingCache = new WeakMap();
function buildingGrid(buildings) {
  let grid = buildingCache.get(buildings);
  if (grid) return grid;
  grid = new Map();
  const c = BUILDING_CELL_M;
  for (const bd of buildings) {
    for (let i = Math.floor(bd.box[0] / c); i <= Math.floor(bd.box[1] / c); i++) for (let k = Math.floor(bd.box[2] / c); k <= Math.floor(bd.box[3] / c); k++) {
      const key = i + ',' + k;
      let l = grid.get(key); if (!l) grid.set(key, (l = [])); l.push(bd);
    }
  }
  buildingCache.set(buildings, grid);
  return grid;
}
/**
 * The footprints among `records` ({ footprint }) that reach within `margin` m of the box [x0, z0, x1, z1],
 * as planKerb's `buildings`: a tile's kerb plan needs the neighbouring tiles' buildings along its edges.
 */
export function footprintsNear(box, records, margin = 8) {
  const out = [];
  for (const b of records ?? []) {
    if (!Array.isArray(b?.footprint)) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of b.footprint) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    if (x1 < box[0] - margin || x0 > box[2] + margin || z1 < box[1] - margin || z0 > box[3] + margin) continue;
    const pts = cleanRing(b.footprint);
    if (pts) out.push({ id: b.id, pts, box: [x0, x1, z0, z1] });
  }
  return out;
}
/** (x, z, id) => does a building other than `id` stand there? `list`: [{ id, pts, box }]. */
export function builtAt(list, cell = 24) {
  const grid = new Map();
  for (const b of list) for (let i = Math.floor(b.box[0] / cell); i <= Math.floor(b.box[1] / cell); i++) for (let j = Math.floor(b.box[2] / cell); j <= Math.floor(b.box[3] / cell); j++) {
    const k = i + ',' + j, l = grid.get(k);
    if (l) l.push(b); else grid.set(k, [b]);
  }
  return (x, z, id) => (grid.get(Math.floor(x / cell) + ',' + Math.floor(z / cell)) ?? [])
    .some((b) => b.id !== id && x >= b.box[0] && x <= b.box[1] && z >= b.box[2] && z <= b.box[3] && inside(b.pts, x, z));
}
/** Does test(building) hold for a building whose box reaches the square of half-side `reach` about (x, z)? */
function someBuilding(grid, x, z, reach, test) {
  const c = BUILDING_CELL_M, x0 = x - reach, x1 = x + reach, z0 = z - reach, z1 = z + reach;
  for (let i = Math.floor(x0 / c); i <= Math.floor(x1 / c); i++) for (let k = Math.floor(z0 / c); k <= Math.floor(z1 / c); k++) {
    for (const bd of grid.get(i + ',' + k) ?? []) {
      if (x1 > bd.box[0] && x0 < bd.box[1] && z1 > bd.box[2] && z0 < bd.box[3] && test(bd)) return true;
    }
  }
  return false;
}
/**
 * Does the rectangle centred on (x, z), `halfL` along the unit heading (fx, fz) and `halfW` across it,
 * overlap the ring? True when the centre is inside the ring or a side of the ring passes through the
 * rectangle (a ring wholly inside a car-sized rectangle is no building).
 */
export function rectTouchesRing(pts, x, z, fx, fz, halfL, halfW) {
  if (inside(pts, x, z)) return true;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    // The side in the rectangle's own frame (u along, v across), clipped to the rectangle.
    const ax = pts[j][0] - x, az = pts[j][1] - z, bx = pts[i][0] - x, bz = pts[i][1] - z;
    const au = ax * fx + az * fz, av = ax * fz - az * fx, du = bx * fx + bz * fz - au, dv = bx * fz - bz * fx - av;
    let t0 = 0, t1 = 1, open = true;
    for (const [d, lo, hi] of [[du, -halfL - au, halfL - au], [dv, -halfW - av, halfW - av]]) {
      if (Math.abs(d) < 1e-9) { if (lo > 0 || hi < 0) { open = false; break; } continue; }
      const ta = lo / d, tb = hi / d;
      t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb));
      if (t0 > t1) { open = false; break; }
    }
    if (open) return true;
  }
  return false;
}

/** Is the point more than `limit` m inside the carriageway of a road other than edge `own` (an index into roads.edges)? */
export function insideAnotherRoad(index, own, x, z, limit = KERB_INTRUDE_M) {
  for (const [ax, az, bx, bz, hw, ei] of index.grid.get(Math.floor(x / index.cell) + ',' + Math.floor(z / index.cell)) ?? []) {
    if (ei === own) continue;
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    if (l2 < 0.01) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    if (hw - Math.hypot(ax + dx * t - x, az + dz * t - z) > limit) return true;
  }
  return false;
}

// Nor in the lanes of a divided street where it goes straight over a crossing. Each carriageway has a line of its own, and at a crossing
// that line swings over to the one node on the median and back again: the lanes themselves go straight on. The first car of the cross
// street's row, or the last of the street's own row where its line swings in, stood in the middle of them (Van Ness Ave at Broadway,
// Geary Blvd, Dolores St, Lombard St: 212 cars in the whole city, 2026-12-25). No car is planned whose middle or either end is more than
// KERB_INTRUDE_M inside those lanes.
const THROUGH_BEND = 0.5; // (rad: a carriageway that turns more than this at the crossing does not go straight over it)
const throughCache = new WeakMap();
/** The lanes of the city's divided streets over their crossings, from the last bend before one to the first after it: an index like roadIndex. */
export function throughLanes(roads) {
  let index = throughCache.get(roads);
  if (index) return index;
  const median = medianEdges(roads), into = new Map(), edges = [], way = ([ax, az], [bx, bz]) => Math.atan2(bx - ax, bz - az);
  const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  for (const e of roads.edges ?? []) if (median.has(e.id) && e.points?.length > 2) into.set(e.b, [...(into.get(e.b) ?? []), e]);
  for (const e of roads.edges ?? []) if (median.has(e.id) && e.points?.length > 2) for (const from of into.get(e.a) ?? []) {
    const points = [from.points.at(-2), e.points[1]], over = way(...points);
    if (from.name !== e.name || from.a === e.b || turn(way(from.points.at(-3), points[0]), over) > THROUGH_BEND || turn(way(points[1], e.points[2]), over) > THROUGH_BEND) continue;
    edges.push({ points, widthM: Math.min(from.widthM, e.widthM) });
  }
  index = roadIndex({ edges });
  throughCache.set(roads, index);
  return index;
}

// Nor on the inside of a bend in its own street. A car is placed off the one piece of the street's line
// its middle is on; where the line turns sharply (Avila St's last 17 m swing 43 degrees to meet the
// Marina Blvd junction) the car at the turn's inside stood at the old angle across the next piece's travel
// lane, a metre from its centre line, and Ride Along's driver met it end on. No car is planned whose middle
// or either end is more than KERB_BEND_M nearer its street's line than the kerb row is.
export const KERB_BEND_M = 0.5;
// And none beside the bend itself: a driver cuts the inside of a sharp one by half a metre, and Ride Along's brushed a
// car whose tail stood at that same bend of Avila St (2026-12-24). No car's end is within KERB_CUT_M of it.
export const KERB_CUT_M = 6;
const SHARP = Math.sin(38 * Math.PI / 180);
/** Where a street's line turns by more than 38 degrees: [{ s (m along), side: 'R' | 'L' (the inside) }]. */
export function sharpBends(pts) {
  const out = [];
  let s = 0;
  for (let i = 1; i + 1 < pts.length; i++) {
    const ax = pts[i][0] - pts[i - 1][0], az = pts[i][1] - pts[i - 1][1], bx = pts[i + 1][0] - pts[i][0], bz = pts[i + 1][1] - pts[i][1];
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    s += la;
    const turn = (ax * bz - az * bx) / (la * lb || 1);
    if (Math.abs(turn) > SHARP || ax * bx + az * bz < 0) out.push({ s, side: turn > 0 ? 'R' : 'L' });
  }
  return out;
}
/** The distance from a point to a polyline [[x, z], ...]. */
export function lineDistance(pts, x, z) {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const ax = pts[i][0], az = pts[i][1], dx = pts[i + 1][0] - ax, dz = pts[i + 1][1] - az, l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}

export function planKerb(box, ctx) {
  const [bx0, bz0, bx1, bz1] = box, cars = [], trees = [], level = ctx.level ?? 1;
  const inBox = (x, z) => x >= bx0 && x < bx1 && z >= bz0 && z < bz1;
  const nodes = ctx.nodes ?? new Map();
  const index = sharedRoadIndex(ctx.roads), junctions = junctionNodes(ctx.roads), through = throughLanes(ctx.roads);
  const clearTreeSite = ctx.clearTreeSite ?? createTreeClearance(ctx.roads, ctx.markings, ctx.ground);
  const walls = ctx.buildings?.length ? buildingGrid(ctx.buildings) : null;
  for (let ei = 0; ei < ctx.roads.edges.length; ei++) {
    const e = ctx.roads.edges[ei];
    const pts = e.points;
    if (!Array.isArray(pts) || pts.length < 2) continue;
    if (!pts.some(([x, z]) => x > bx0 - 60 && x < bx1 + 60 && z > bz0 - 60 && z < bz1 + 60)) continue;
    const corner = (nid) => (ctx.degree.get(nid) ?? 0) >= 3 ? 7.5 : 1.5;
    let total = 0;
    for (let i = 0; i + 1 < pts.length; i++) total += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    const startGap = corner(e.a), endGap = corner(e.b);
    const at = (s) => {
      let acc = 0;
      for (let i = 0; i + 1 < pts.length; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1], l = Math.hypot(bx - ax, bz - az);
        if (s <= acc + l || i + 2 === pts.length) {
          const t = l > 0 ? Math.min(1, (s - acc) / l) : 0;
          return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, tx: l > 0 ? (bx - ax) / l : 1, tz: l > 0 ? (bz - az) / l : 0 };
        }
        acc += l;
      }
      return null;
    };
    const taper = narrowingEnds(ctx.roads).get(e.id), bends = sharpBends(pts);
    for (const { side, fill } of level > 0 ? kerbSides(e, ctx.rules) : []) {
      if (side === 'L' && medianEdges(ctx.roads).has(e.id)) continue;
      // (nor beside the median where the two halves of the boulevard come together and that list ends)
      if (side === 'L' && e.oneway && !ctx.packed && OPEN_STREETS.has(e.name)) continue;
      const dir = side === 'R' ? 1 : -1, seed = String(e.id) + side;
      const open = !ctx.packed && OPEN_STREETS.has(e.name);
      // (some stretches of four places are fuller and some nearly empty: a real row has gaps, not a pattern)
      const share = (slot) => ctx.packed ? fill : open ? OPEN_SHARE * level : level * fill * CURB_SHARE * (0.4 + 1.2 * rand(seed + '|' + (slot >> 2), 7));
      let s = startGap + rand(seed, 1) * 3, slot = 0, vanSlot = -VAN_EVERY, last = null, before = null;
      while (s < total - endGap) {
        const key = seed + ':' + slot++;
        // (never the look of the car before it or of a mapped car beside it, and no two long vans close together)
        const here = at(Math.min(s + 2.4, total)), beside = here && ctx.looks?.(here.x - here.tz * e.widthM / 2 * dir, here.z + here.tx * e.widthM / 2 * dir);
        let free = CAR_TYPES.filter((t) => carLook(t.id) !== last && !beside?.has(carLook(t.id)) && (t.id !== 'van' || slot - vanSlot >= VAN_EVERY));
        // (beside a full lot every look can be taken)
        if (!free.length) free = CAR_TYPES.filter((t) => t.id !== 'van' && carLook(t.id) !== last);
        const type = weighted(free, free.map((t) => CAR_SHARE[CAR_TYPES.indexOf(t)]), rand(key, 1));
        const L = type.L * (0.96 + rand(key, 2) * 0.08), half = L / 2;
        const mid = (open ? startGap + (slot - 1) * OPEN_STEP_M + rand(key, 3) * OPEN_SHIFT_M : s) + half;
        if (mid + half > total - endGap) break;
        s += open ? OPEN_STEP_M : L + 0.7 + rand(key, 3) * 1.8;
        if (rand(key, 4) > share(slot)) continue;
        const p = at(mid);
        if (!p) break;
        if (bends.some((b) => b.side === side && Math.abs(b.s - mid) < half + KERB_CUT_M)) continue;
        const off = (e.widthM / 2 - type.W / 2 - 0.3) * dir;
        if (taper) {
          const fromA = mid - half, fromB = total - mid - half, inner = e.widthM / 2 - type.W - 0.3;
          if ((fromA < KERB_TAPER_M && taper['a' + side] > inner) || (fromB < KERB_TAPER_M && taper['b' + side] > inner)) continue;
        }
        const x = p.x - p.tz * off, z = p.z + p.tx * off;
        const fx = e.oneway || dir > 0 ? p.tx : -p.tx, fz = e.oneway || dir > 0 ? p.tz : -p.tz, reach = half * 0.9;
        const inLanes = (lanes, own) => insideAnotherRoad(lanes, own, x, z) || insideAnotherRoad(lanes, own, x + fx * reach, z + fz * reach) || insideAnotherRoad(lanes, own, x - fx * reach, z - fz * reach);
        // (asked before the tile's box: two tiles must plan a row over their border alike)
        if (inLanes(through, -1)) continue;
        // (round a corner the inside of the row is shorter than the street)
        const near = open && before && Math.hypot(x - before.x, z - before.z) < OPEN_GAP_M + half + before.half;
        before = { x, z, half };
        if (near) continue;
        // (a car of the next tile still counts for the looks and the vans of this row)
        if (!inBox(x, z)) { last = carLook(type.id); if (last === 'van') vanSlot = slot; continue; }
        if (ctx.hydrants?.near(x, z, half + 2.2) || ctx.garages?.near(x, z, half + 0.2) || ctx.noPark?.near(x, z, half + 4)) continue;
        if (open && (ctx.looks?.(x, z, OPEN_APART_M).size || mid - half < OPEN_END_M || total - mid - half < OPEN_END_M)) continue;
        if (nearPostcardCamera(x, z, half, ctx.ground, ctx.cameras)) continue;
        if (junctions.near(x, z, KERB_NODE_M) || inLanes(index, ei)) continue;
        if (pts.length > 2) {
          const least = Math.abs(off) - KERB_BEND_M;
          if (lineDistance(pts, x, z) < least || lineDistance(pts, x + fx * half, z + fz * half) < least || lineDistance(pts, x - fx * half, z - fz * half) < least) continue;
        }
        const halfW = type.W / 2 * (L / type.L);
        if (walls && someBuilding(walls, x, z, half + halfW + KERB_WALL_M, (bd) => rectTouchesRing(bd.pts, x, z, fx, fz, half + KERB_WALL_M, halfW + KERB_WALL_M))) continue;
        // Nor on open water: the ground under a bridge deck or a wharf is the water's surface.
        // (its middle, both ends and the four corners, so a shore along its side counts too)
        if (ctx.water && [[0, 0], [1, 0], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].some(([a, b]) =>
          ctx.water(x + fx * half * a - fz * halfW * b, z + fz * half * a + fx * halfW * b))) continue;
        const k = half * 0.8;
        const yf = ctx.ground(x + fx * k, z + fz * k), yb = ctx.ground(x - fx * k, z - fz * k);
        if (!Number.isFinite(yf) || !Number.isFinite(yb) || Math.abs(yf - yb) > L * 0.4) continue;
        last = carLook(type.id);
        if (last === 'van') vanSlot = slot;
        // (last, so a mapped car that was pushed away or back does not change the rest of the row)
        if (ctx.occupied?.(x, z)) continue;
        const color = CAR_PAINT[Math.floor(rand(key, 5) * CAR_PAINT.length)];
        cars.push({ piece: 'car-' + type.id, far: 'carfar-' + type.id, patch: 'carpatch-' + type.id, type: type.id, x, y: (yf + yb) / 2 + 0.005, z, angle: Math.atan2(fx, fz),
          pitch: -Math.atan2(yf - yb, 2 * k), sx: L / type.L, sy: 1, sz: L / type.L, color, id: key, r: type.W / 2, half });
      }
    }
    // Trees: a row in the sidewalk's tree pits on the streets of a district that has them.
    if (e.kind !== 'residential' && e.kind !== 'collector' && e.kind !== 'arterial') continue;
    if (!(e.widthM <= 18)) continue;
    const mid = at(total / 2);
    if (!mid) continue;
    const district = ctx.district?.(mid.x, mid.z), wide = e.kind === 'residential' ? undefined : WIDE_TREE_SHARE[district];
    if (e.kind === 'arterial' && (!wide || OWN_TREES.has(e.name))) continue;
    const share = wide ?? TREE_SHARE[district] ?? 0.15;
    for (const dir of [1, -1]) {
      if (wide && dir < 0 && medianEdges(ctx.roads).has(e.id)) continue;
      const seed = 'tree:' + e.id + ':' + dir;
      if (rand(seed, 1) > share) continue;
      const spacing = 7.5 + rand(seed, 2) * 4, keep = (wide ? 0.7 : 0.55) + rand(seed, 3) * (wide ? 0.25 : 0.35);
      const species = rand(seed, 4) < 0.12 ? 1 : 0;
      for (let s = startGap + 3 + rand(seed, 5) * spacing, k = 0; s < total - endGap - 3; s += spacing * (0.85 + rand(seed + k, 6) * 0.3), k++) {
        const id = seed + ':' + k;
        if (rand(id, 1) > keep) continue;
        const p = at(s);
        const off = (e.widthM / 2 + 0.85) * dir;
        const x = p.x - p.tz * off, z = p.z + p.tx * off;
        if (!inBox(x, z) || ctx.skipTrees?.(x, z)) continue;
        if (ctx.trees?.near(x, z, 6) || ctx.hydrants?.near(x, z, 2.5) || ctx.garages?.near(x, z, 1.2)) continue;
        if (walls && someBuilding(walls, x, z, 1.2, (bd) => inside(bd.pts, x, z) || nearRing(bd.pts, x, z, 1.2))) continue;
        const h = species ? 8 + rand(id, 2) * 4 : 5.5 + rand(id, 2) * 4.5;
        const row = [id, x, z, species, h, species ? 4 + rand(id, 3) * 1.5 : 4 + rand(id, 3) * 2.5];
        if (clearStreetTree(clearTreeSite, row, AIR_TREE_CLASSES)) trees.push(row);
      }
    }
  }
  return { cars, trees };
}
function nearRing(pts, x, z, d) {
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[j], b = pts[i], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0;
    if (Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < d) return true;
  }
  return false;
}
