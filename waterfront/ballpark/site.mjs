// Ground-level surroundings: the floor of the open outfield areas, Willie Mays Plaza (paving,
// curved brick bands, the statue's granite plinth with an abstract bronze, bollards, lamps,
// the gate marquee arch), the Portwalk on McCovey Cove (pile-supported deck, edge beam, white
// rail, lamps), the rip-rap edge of the cove and the water-taxi float. Palms are not drawn
// here: they are street-tree records (records.mjs BALLPARK_TREES) for the city's own palms.
import { Builder, rgb, hash01, pointInRing, distanceToRing, resample, offsetLine } from './geometry.mjs';
import { earclip } from './bowl.mjs';
import { FOOTPRINT, PLAZA, PLINTH, COVE_EDGE, SOUTH_SHORE, PORTWALK, PORTWALK_Y } from './plan.mjs';

export const SITE = Object.freeze({
  portwalkWidth: 7.3, railHeight: 1.07, lampSpacing: 19, ripRapOut: 8.5, waterY: 0,
  marquee: Object.freeze({ x: 247.2, z: 1916.6, heading: (243 * Math.PI) / 180, span: 15, rise: 11.5 }),
});

const PAVING = rgb(0x9b978f), PLAZA_PAVING = rgb(0xb3ada2), BRICKBAND = rgb(0x8d4f43), GRANITE = rgb(0x9c9a95);
const BRONZE = rgb(0x5a4630), DECK = rgb(0x9a968e), BEAM = rgb(0x6d6c68), RAIL = rgb(0xe6e6e1), POLE = rgb(0x24342f);
const STEEL = rgb(0x2b3c3f), FLOAT = rgb(0x8c8a84);

/** Earclip a ring and subdivide its triangles until edges are under `max` metres. */
function drapeTriangles(ring, max = 3) {
  const out = [];
  const split = (a, b, c, depth) => {
    const l = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    const [ab, bc, ca] = [l(a, b), l(b, c), l(c, a)];
    if (depth > 8 || Math.max(ab, bc, ca) <= max) { out.push([a, b, c]); return; }
    const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    if (ab >= bc && ab >= ca) { split(a, m(a, b), c, depth + 1); split(m(a, b), b, c, depth + 1); }
    else if (bc >= ca) { split(a, b, m(b, c), depth + 1); split(a, m(b, c), c, depth + 1); }
    else { split(a, b, m(c, a), depth + 1); split(m(c, a), b, c, depth + 1); }
  };
  for (const [i, j, k] of earclip(ring)) split(ring[i], ring[j], ring[k], 0);
  return out;
}

/** A floor over `ring` at y(x, z), facing up, UV = world x, z (paving pattern). */
function floor(builder, ring, y, color, max = 3) {
  for (const [a, b, c] of drapeTriangles(ring, max)) {
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const [p, q] = cross < 0 ? [b, c] : [c, b];
    builder.tri([a[0], y(a[0], a[1]), a[1]], [p[0], y(p[0], p[1]), p[1]], [q[0], y(q[0], q[1]), q[1]], color,
      [[a[0], a[1]], [p[0], p[1]], [q[0], q[1]]]);
  }
}

/** A post of n sides from y0 to y1. */
function post(b, x, z, r, y0, y1, color, n = 6) { b.cylinder(x, z, r, r, y0, y1, n, color, true); }

/** A low-poly boulder (flattened, jittered octahedron-plus) at x, y, z. */
function boulder(b, x, y, z, r, seed) {
  const sx = r * (0.9 + 0.5 * hash01(seed, 1)), sz = r * (0.8 + 0.5 * hash01(seed, 2)), sy = r * (0.55 + 0.3 * hash01(seed, 3));
  const rot = hash01(seed, 4) * Math.PI * 2, c = Math.cos(rot), s = Math.sin(rot);
  const tone = 0.075 + 0.09 * hash01(seed, 5);
  const color = [tone * 1.08, tone, tone * 0.9];
  const ring = 6;
  const P = (ang, rr, yy) => {
    const jx = Math.cos(ang) * rr * sx * (0.85 + 0.3 * hash01(seed, 10 + Math.round(ang * 10))), jz = Math.sin(ang) * rr * sz;
    return [x + jx * c - jz * s, y + yy, z + jx * s + jz * c];
  };
  const top = [x, y + sy, z], mid = [], low = [];
  for (let i = 0; i < ring; i++) { const a = (i / ring) * Math.PI * 2; mid.push(P(a, 1, sy * 0.25)); low.push(P(a + 0.4, 0.85, -sy * 0.45)); }
  for (let i = 0; i < ring; i++) {
    const j = (i + 1) % ring;
    b.tri(mid[i], top, mid[j], color);
    b.quad(low[i], mid[i], mid[j], low[j], [color[0] * 0.88, color[1] * 0.88, color[2] * 0.88]);
  }
}

/**
 * A rip-rap revetment along `line` (water to the right of travel): a slope surface from `inland`
 * metres on the land side (height top(x, z)) down to `out` metres into the water (1.6 m under
 * the surface), with boulders scattered on it, never sunk below the drawn ground.
 */
function ripRap(rocks, edge, { top, inland, out, per, ground, seed }) {
  const line = resample(edge, 1.6);
  const inner = offsetLine(line, -inland), outer = offsetLine(line, out);
  const yAt = (p, t, i) => { const y0 = top(inner[i][0], inner[i][1]); return y0 * (1 - t) + (SITE.waterY - 1.6) * t; };
  const col = rgb(0x45423c);
  for (let i = 0; i + 1 < line.length; i++) {
    const a = inner[i], b = inner[i + 1], c = outer[i + 1], d = outer[i];
    rocks.quad([a[0], yAt(a, 0, i), a[1]], [d[0], yAt(d, 1, i), d[1]], [c[0], yAt(c, 1, i + 1), c[1]], [b[0], yAt(b, 0, i + 1), b[1]], col);
  }
  for (let i = 0; i < line.length; i++) {
    for (let k = 0; k < per + (inland > 0 ? 1 : 0); k++) {
      seed++;
      const t = 0.05 + 0.9 * hash01(seed, 7);
      const ix = inner[i][0] + (outer[i][0] - inner[i][0]) * t, iz = inner[i][1] + (outer[i][1] - inner[i][1]) * t;
      const j = Math.min(line.length - 1, i + 1), tx = line[j][0] - line[Math.max(0, j - 1)][0], tz = line[j][1] - line[Math.max(0, j - 1)][1];
      const tl = Math.hypot(tx, tz) || 1, along = (hash01(seed, 8) - 0.5) * 1.4;
      const x = ix + (tx / tl) * along, z = iz + (tz / tl) * along;
      const y = Math.max(yAt(null, t, i), ground(x, z) - 0.3);
      if (y < SITE.waterY - 1.2) continue;
      boulder(rocks, x, y, z, 0.55 + 0.75 * hash01(seed, 9), seed);
    }
  }
}

/**
 * Build the site. y0: field level; ground(x, z): drawn ground. Returns { builders, detail,
 * info, deckY, portwalk }.
 */
export function buildSite({ y0, ground, quality = 'high' }) {
  const out = { paving: new Builder('site-paving'), solid: new Builder('site-solid'), steel: new Builder('site-steel'), sign: new Builder('site-sign'), lamp: new Builder('site-lamp') };
  const detail = { solid: new Builder('site-detail-solid'), steel: new Builder('site-detail-steel'), lamp: new Builder('site-detail-lamp') };

  // ---- Floor of the open areas inside the outline (centre field, fan lot, concourses). ----
  floor(out.paving, FOOTPRINT, (x, z) => Math.max(y0 - 0.05, ground(x, z) + 0.06), PAVING, 7);

  // ---- Willie Mays Plaza. ----
  const plazaY = (x, z) => ground(x, z) + 0.07;
  floor(out.paving, PLAZA, plazaY, PLAZA_PAVING, 2.5);
  // Curved brick bands round the statue, clipped to the plaza.
  for (const r of [8.5, 14.5, 20.5]) {
    const n = 64;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const p = (a, rr) => [PLINTH.x + Math.cos(a) * rr, PLINTH.z + Math.sin(a) * rr];
      const q = [p(a0, r - 0.45), p(a1, r - 0.45), p(a1, r + 0.45), p(a0, r + 0.45)];
      if (!q.every(([x, z]) => pointInRing(PLAZA, x, z) && distanceToRing(PLAZA, x, z) > 0.4)) continue;
      const Y = ([x, z]) => [x, plazaY(x, z) + 0.012, z];
      out.paving.quad(Y(q[0]), Y(q[3]), Y(q[2]), Y(q[1]), BRICKBAND, [[q[0][0] * 3, q[0][1] * 3], [q[3][0] * 3, q[3][1] * 3], [q[2][0] * 3, q[2][1] * 3], [q[1][0] * 3, q[1][1] * 3]]);
    }
  }
  // Statue plinth: rough granite block, and an abstract bronze swing arc (no figure, no likeness).
  {
    const g = plazaY(PLINTH.x, PLINTH.z), h = Math.atan2(247 - PLINTH.x, -(1912 - PLINTH.z));
    out.solid.box(PLINTH.x, PLINTH.z, h, 2.6, 2.4, g - 0.2, g + 1.35, GRANITE);
    out.solid.box(PLINTH.x, PLINTH.z, h, 3.1, 2.9, g - 0.2, g + 0.25, GRANITE);
    const n = 14;
    for (let i = 0; i < n; i++) {
      const a0 = -0.3 + (i / n) * 2.6, a1 = -0.3 + ((i + 1) / n) * 2.6;
      const fx = Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = Math.sin(h);
      const p = (a, d) => [PLINTH.x + rx * Math.cos(a) * 1.05 + fx * d, g + 2.25 + Math.sin(a) * 1.05, PLINTH.z + rz * Math.cos(a) * 1.05 + fz * d];
      out.solid.quad(p(a0, -0.12), p(a1, -0.12), p(a1, 0.12), p(a0, 0.12), BRONZE);
      out.solid.quad(p(a0, 0.12), p(a1, 0.12), p(a1, -0.12), p(a0, -0.12), BRONZE);
    }
    out.solid.cylinder(PLINTH.x, PLINTH.z, 0.2, 0.14, g + 1.35, g + 2.3, 8, BRONZE);
  }
  // Bollards along the plaza's street edges, lamp standards in the plaza.
  {
    const edge = [PLAZA[0], PLAZA[1]];
    for (const p of resample(edge, 3.2).slice(1, -1)) post(detail.solid, p[0] + 0.6, p[1] + 0.6, 0.22, plazaY(p[0], p[1]) - 0.1, plazaY(p[0], p[1]) + 0.9, rgb(0x1b1d1e), 8);
    for (const [x, z] of [[214, 1922.5], [228.5, 1945.5], [236.5, 1912.5]]) {
      const g = plazaY(x, z);
      post(detail.steel, x, z, 0.16, g - 0.1, g + 11.5, POLE, 8);
      for (const s of [-1, 1]) { detail.lamp.box(x + s * 0.5, z, 0, 0.5, 0.7, g + 11.1, g + 11.45, [1, 0.96, 0.85]); detail.steel.box(x + s * 0.3, z, 0, 0.12, 0.7, g + 11.45, g + 11.6, POLE); }
    }
  }
  // Gate marquee: a curved steel truss over the main gate carrying the lettering.
  {
    const M = SITE.marquee, fx = Math.sin(M.heading), fz = -Math.cos(M.heading), rx = Math.cos(M.heading), rz = Math.sin(M.heading);
    const g = plazaY(M.x, M.z);
    const arc = (t, lift = 0, d = 0) => {
      const s = (t - 0.5) * M.span, y = g + M.rise - 3.2 * (2 * t - 1) ** 2 + lift;
      return [M.x + rx * s + fx * d, y, M.z + rz * s + fz * d];
    };
    // Legs.
    for (const t of [0, 1]) { const [x, , z] = arc(t); out.steel.box(x, z, M.heading, 0.9, 0.9, g - 0.2, arc(t)[1] + 0.4, STEEL); }
    // Glass-and-steel entry canopy and ticket lanes below the street marquee.
    // The recessed gate, cross beams and projecting eave are visible from Third and King.
    const block = (across, depth, length, width, bottom, top, color) => {
      out.steel.box(M.x + rx * across + fx * depth, M.z + rz * across + fz * depth,
        M.heading, length, width, g + bottom, g + top, color, { bottom: true });
    };
    const frame = rgb(0x233e43), panel = rgb(0x627577);
    for (const depth of [-4.6, -2.5, 0, 2.1]) block(0,depth,.16,16.2,6.22,6.48,frame);
    for (let bay=0; bay<12; bay++) {
      const across = (bay - 5.5) * 1.34;
      block(across,-1.25,6.92,1.25,6.50,6.57,panel);
      block(across - .66,-1.25,7.2,.11,6.16,6.63,frame);
    }
    block(0,2.34,.25,16.2,6.12,6.7,frame);
    for (const across of [-7.3, 7.3]) block(across,-4.4,.32,.35,0,6.52,frame);
    for (let lane=-3; lane<=3; lane++){
      const across=lane*1.65;
      block(across,-3.5,.87,.26,.18,1.04,rgb(0x717d7c));
      block(across+.41,-3.5,.09,.79,.76,.83,frame);
    }
    // Truss: two chords, verticals and diagonals, faced both ways.
    const n = 20;
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      for (const [l0, l1] of [[-1.3, -1.0], [0, 0.3]]) {
        const a = arc(t0, l0), b = arc(t1, l0), c = arc(t1, l1), d = arc(t0, l1);
        out.steel.quad(a, b, c, d, STEEL); out.steel.quad(d, c, b, a, STEEL);
      }
      const v0 = arc(t0, -1.0), v1 = arc(t0, 0), w = [rx * 0.12, 0, rz * 0.12];
      out.steel.quad([v0[0] - w[0], v0[1], v0[2] - w[2]], [v0[0] + w[0], v0[1], v0[2] + w[2]], [v1[0] + w[0], v1[1], v1[2] + w[2]], [v1[0] - w[0], v1[1], v1[2] - w[2]], STEEL);
    }
    // Lettering ribbon above the top chord: front (toward the plaza) and a plain steel back.
    const k = 32;
    for (let i = 0; i < k; i++) {
      const t0 = i / k, t1 = (i + 1) / k, H = 2.6;
      const a = arc(t0, 0.35, 0.05), b = arc(t1, 0.35, 0.05), c = arc(t1, 0.35 + H, 0.05), d = arc(t0, 0.35 + H, 0.05);
      out.sign.quad(b, a, d, c, [1, 1, 1], [[1 - t1, 0], [1 - t0, 0], [1 - t0, 1], [1 - t1, 1]]);
      const e = arc(t0, 0.35, -0.08), f = arc(t1, 0.35, -0.08), gg = arc(t1, 0.35 + H * 0.15, -0.08), hh = arc(t0, 0.35 + H * 0.15, -0.08);
      out.steel.quad(f, e, hh, gg, STEEL);
    }
  }

  // ---- Portwalk on McCovey Cove. ----
  const deckY = PORTWALK_Y;
  const portwalk = PORTWALK;
  out.paving.floor(portwalk, deckY, DECK);
  // Edge beam and deck fascia along the water, white rail and lamps.
  const edge = resample(COVE_EDGE, 2.4);
  const outward = offsetLine(edge, 0.6); // the cove is to the right of travel (west to east)
  for (let i = 0; i + 1 < edge.length; i++) {
    const a = edge[i], b = edge[i + 1], a2 = outward[i], b2 = outward[i + 1];
    // The surveyed concrete face is drawn with the Portwalk photo atlas.
    out.solid.quad([a[0], deckY + 0.1, a[1]], [a2[0], deckY + 0.1, a2[1]], [b2[0], deckY + 0.1, b2[1]], [b[0], deckY + 0.1, b[1]], BEAM);
    out.solid.quad([a2[0], deckY - 1.3, a2[1]], [a[0], deckY - 1.3, a[1]], [b[0], deckY - 1.3, b[1]], [b2[0], deckY - 1.3, b2[1]], BEAM);
    // The ballpark side is a vertical quay. The photos show timber fenders hanging into
    // the water beneath a continuous concrete cap and metal rail.
    const wet=rgb(i%5===0?0x465650:0x394b49);
    out.solid.wall(a2[0],a2[1],b2[0],b2[1],SITE.waterY-.85,deckY-1.28,wet);
    if(i%4===1){
      const along=Math.atan2(b2[0]-a2[0],-(b2[1]-a2[1]));
      const dx=a2[0]-a[0],dz=a2[1]-a[1],x=a2[0]+dx*.31,z=a2[1]+dz*.31;
      out.solid.box(x,z,along,.46,.43,SITE.waterY-.7,deckY-.22,rgb(0x594e44));
      out.solid.box(x,z,along,.5,.47,deckY-1.22,deckY-1.06,rgb(0x2f3d3f));
    }
    const vx=b[0]-a[0], vz=b[1]-a[1], mag=Math.hypot(vx,vz);
    const tx=vx/mag,tz=vz/mag;
    const post=(s,d,h)=>[a[0]+(a2[0]-a[0])*.3+s*tx-d*tz,deckY+h,a[1]+(a2[1]-a[1])*.3+s*tz+d*tx];
    const strip=(s,d)=>{
      const q=[post(-s,-d,.1),post(s,d,.1),post(s,d,SITE.railHeight),post(-s,-d,SITE.railHeight)];
      detail.solid.quad(...q,RAIL);detail.solid.quad(...q.toReversed(),RAIL);
    };
    strip(.043,0);strip(0,.043);
  }
  // The uprights repeat every 2.4 m, while the rails and tension cables run
  // continuously around each surveyed bend.
  const railPath=offsetLine(COVE_EDGE,.18);
  for(let i=0;i+1<railPath.length;i++){
    const a=railPath[i],b=railPath[i+1],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
    const P=(v,y,d=0)=>[v[0]-dz/len*d,deckY+y,v[1]+dx/len*d];
    for(const [y,dia] of [[SITE.railHeight,.115],[.76,.060],[.18,.046],[.32,.016],[.47,.016],[.61,.016]]){
      const half=dia*.5, isCable=dia<.02, builder=isCable?detail.steel:detail.solid, color=isCable?BEAM:RAIL;
      const q=[P(a,y-half),P(b,y-half),P(b,y+half),P(a,y+half)];
      builder.quad(...q,color);builder.quad(...q.toReversed(),color);
      if(!isCable)builder.quad(P(a,y+half,half),P(b,y+half,half),P(b,y+half,-half),P(a,y+half,-half),color);
    }
  }
  // China Basin Park has a sloping riprap shore across the channel from the quay.
  const rocks = new Builder('site-rocks');
  const per = quality === 'low' ? 1 : 2;
  ripRap(rocks, SOUTH_SHORE.slice().reverse(), { top: (x, z) => ground(x, z) - 0.15, inland: 6, out: 4.5, per, ground, seed: 50000 });
  out.rock = rocks;
  // Water-taxi float off centre field, with a gangway to the Portwalk.
  {
    const a = [494.5, 1945.2], b = [540.5, 1928.5], dir = [(b[0] - a[0]), (b[1] - a[1])], L = Math.hypot(...dir), h = Math.atan2(dir[0], -dir[1]);
    out.solid.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, h, L, 4.2, SITE.waterY - 0.6, SITE.waterY + 0.55, FLOAT);
    const g0 = [536.5, 1922.5], g1 = [538.8, 1927.9];
    const gh = Math.atan2(g1[0] - g0[0], -(g1[1] - g0[1]));
    out.steel.box((g0[0] + g1[0]) / 2, (g0[1] + g1[1]) / 2, gh, Math.hypot(g1[0] - g0[0], g1[1] - g0[1]) + 2, 1.6, (deckY + SITE.waterY) / 2, (deckY + SITE.waterY) / 2 + 0.25, rgb(0x6d726f));
  }
  const tri = [...Object.values(out), ...Object.values(detail)].reduce((n, b) => n + b.triangles, 0);
  return { builders: out, detail, deckY, portwalk, info: { triangles: tri, deckY, rocks: rocks.triangles } };
}

/** Willie Mays Plaza has 24 palms in five radial rows. Locations follow the USDA
 * NAIP plaza crowns and OpenStreetMap's mapped palm rows. The two overlapping
 * center-row marks share one crown at the aerial resolution. */
export function plazaPalms() {
  const crowns = [
    [227.7, 1914.7], [223.2, 1918.4], [219.1, 1922.3], [215.2, 1925.6], [212.4, 1928.9], [209.5, 1931.1], [206.6, 1933.2],
    [229.6, 1927.8], [224.9, 1930.1], [219.1, 1932.9], [215.4, 1934.0], [211.9, 1935.0], [208.1, 1936.1],
    [221.4, 1939.7], [216.6, 1939.2], [212.8, 1939.4], [209.3, 1939.0],
    [219.9, 1946.3], [215.6, 1944.8], [210.4, 1943.2], [207.9, 1942.7],
    [206.5, 1945.3], [209.3, 1947.5], [212.5, 1950.2],
  ];
  return crowns.map(([x, z], i) => [9_240_001 + i, x, z, 2, +(15.5 + 2.5 * hash01(i + 1, 24)).toFixed(1)]);
}

/** Palms in Seals Plaza by the Marina Gate (traced crowns on the orthophoto). */
export function sealsPlazaPalms() {
  const crowns = [[507.5, 1876.5], [513.5, 1880.5], [521, 1877.5], [527.5, 1882], [516.5, 1888], [524.5, 1890.5], [531.5, 1894], [519.5, 1898.5], [527, 1902], [534.5, 1903.5]];
  return crowns.filter(([x, z]) => !pointInRing(FOOTPRINT, x, z)).map(([x, z], i) => [9_240_100 + i + 1, x, z, 2, +(12 + 3 * hash01(i, 77)).toFixed(1)]);
}
