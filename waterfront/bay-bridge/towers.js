// The four suspension towers of the Bay Bridge west span, drawn in place of the imported grey posts.
// Shape from HAER CA-32 (photographs 175 and 187) and Wikimedia Commons photographs (work/bridge-deyoung
// SOURCES.md): two riveted cellular legs that step in as they rise and flare along the bridge below the
// deck, tall X bracing between the legs (three panels above the roadway, two below it), a deep portal
// strut under the cable saddles, and a concrete pier inside a dark timber fender at the water.
//
// Pure geometry: no three.js. `b` is a Builder (south-waterfront/models.js); `at(dt, y, side)` gives the
// world point dt metres along the bridge from the tower's centre, y up, side metres across the bridge.
// (dt, y, side) is a right-handed frame: dt x y = side.

/** Stations of the four towers along the west span, in the imported model's own station metres. */
export const TOWER_STATIONS = Object.freeze([-1819, -1115, -355, 355]);

export const TOWER = Object.freeze({
  top: 160, // the imported status lamps sit at 159.9 to 161.5
  saddle: 153.6, // top of the legs and of the portal strut; the main cables arrive at 156.5
  strut: 148.6, // underside of the portal strut
  pierTop: 14, // the steel starts here, as in the imported model
  inner: 10.0, // inner face of each leg: clear of the 20 m roadway
  braceWidth: 1.9, // X members, in the plane of the bracing
  braceDepth: 1.25, // and along the bridge
});

const tone = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

/** Near-tier detail switches (ferry-bridge-look): laced X members, seam lines on the legs. */
export const TOWER_DETAIL = Object.freeze({ laced: true, seams: true });

/** A prism between two rectangles [dt0, dt1, side0, side1] at heights y0 and y1 (a box or a frustum). */
function prism(b, at, y0, r0, y1, r1, col, { top = false, bottom = false, shade = 1 } = {}) {
  const [a0, a1, s0, s1] = r0,
    [c0, c1, u0, u1] = r1;
  const dark = tone(col, shade);
  b.quad(at(a0, y0, s1), at(a1, y0, s1), at(c1, y1, u1), at(c0, y1, u1), col); // +side
  b.quad(at(a1, y0, s0), at(a0, y0, s0), at(c0, y1, u0), at(c1, y1, u0), dark); // -side
  b.quad(at(a1, y0, s0), at(c1, y1, u0), at(c1, y1, u1), at(a1, y0, s1), col); // +dt
  b.quad(at(a0, y0, s1), at(c0, y1, u1), at(c0, y1, u0), at(a0, y0, s0), col); // -dt
  if (top) b.quad(at(c0, y1, u0), at(c0, y1, u1), at(c1, y1, u1), at(c1, y1, u0), col);
  if (bottom) b.quad(at(a0, y0, s0), at(a1, y0, s0), at(a1, y0, s1), at(a0, y0, s1), dark);
}

/** A flat bar in the plane across the bridge, from (sideA, yA) to (sideB, yB): width w in that plane, depth d along the bridge. */
function bar(b, at, sideA, yA, sideB, yB, w, d, col, shade = 0.8) {
  const ds = sideB - sideA,
    dy = yB - yA,
    L = Math.hypot(ds, dy);
  if (L < 1e-6) return;
  const ps = (-dy / L) * (w / 2),
    py = (ds / L) * (w / 2),
    h = d / 2;
  const P = (t, s, y) => at(t, y, s);
  const dark = tone(col, shade);
  b.quad(P(h, sideA - ps, yA - py), P(h, sideB - ps, yB - py), P(h, sideB + ps, yB + py), P(h, sideA + ps, yA + py), col);
  b.quad(P(-h, sideB - ps, yB - py), P(-h, sideA - ps, yA - py), P(-h, sideA + ps, yA + py), P(-h, sideB + ps, yB + py), col);
  b.quad(P(-h, sideA + ps, yA + py), P(h, sideA + ps, yA + py), P(h, sideB + ps, yB + py), P(-h, sideB + ps, yB + py), dark);
  b.quad(P(h, sideA - ps, yA - py), P(-h, sideA - ps, yA - py), P(-h, sideB - ps, yB - py), P(h, sideB - ps, yB - py), dark);
}

/**
 * A laced X-bracing member (ferry-bridge-look, from HAER 175 and 187 and the 2025 Commons photograph): two flanges
 * along its edges and V lacing between them on both faces, so the sky shows through each member as in the
 * photographs, where a solid bar read as a flat plank. The lacing is single quads (the bridge material is
 * double-sided). About 90 triangles a 33 m member.
 */
export function lacedBar(b, at, sideA, yA, sideB, yB, w, d, col, shade = 0.8) {
  const ds = sideB - sideA,
    dy = yB - yA,
    L = Math.hypot(ds, dy);
  if (L < 1e-6) return 0;
  const ux = ds / L,
    uy = dy / L,
    px = -uy,
    py = ux;
  const f = w * 0.2,
    edge = w / 2 - f / 2;
  const before = b.triangles;
  // the two flanges: full depth, each a narrow bar along an edge
  for (const o of [-edge, edge])
    bar(b, at, sideA + px * o, yA + py * o, sideB + px * o, yB + py * o, f, d, col, shade);
  // V lacing on both faces between the flanges, one leg every `pitch` metres
  const pitch = w * 0.85,
    n = Math.max(2, Math.round(L / pitch)),
    lw = 0.14,
    inner = edge - f / 2;
  const dark = tone(col, 0.86);
  for (const t of [d / 2 - 0.04, -d / 2 + 0.04])
    for (let i = 0; i < n; i++) {
      const u0 = (i / n) * L,
        u1 = ((i + 1) / n) * L,
        o0 = i % 2 ? inner : -inner,
        o1 = -o0;
      const a = [sideA + ux * u0 + px * o0, yA + uy * u0 + py * o0],
        c = [sideA + ux * u1 + px * o1, yA + uy * u1 + py * o1];
      const ls = c[0] - a[0],
        ly = c[1] - a[1],
        ll = Math.hypot(ls, ly),
        qs = (-ly / ll) * (lw / 2),
        qy = (ls / ll) * (lw / 2);
      b.quad(at(t, a[1] - qy, a[0] - qs), at(t, c[1] - qy, c[0] - qs), at(t, c[1] + qy, c[0] + qs), at(t, a[1] + qy, a[0] + qs), dark);
    }
  // tie plates at both ends and at the third points
  for (const u of [0.02, 0.33, 0.67, 0.98]) {
    const cs = sideA + ds * u,
      cy = yA + dy * u;
    bar(b, at, cs - px * edge, cy - py * edge, cs + px * edge, cy + py * edge, 0.5, d * 1.02, tone(col, 0.92), shade);
  }
  return b.triangles - before;
}

/** An upright eight-sided prism (a rectangle with cut corners) from y0 to y1: half sizes along and across the bridge. */
function octagon(b, at, y0, y1, halfDt, halfSide, cut, col, { top = true, grow = 0 } = {}) {
  const ring = (g) => {
    const a = halfDt + g,
      s = halfSide + g,
      c = cut;
    return [
      [a, s - c],
      [a - c, s],
      [-a + c, s],
      [-a, s - c],
      [-a, -s + c],
      [-a + c, -s],
      [a - c, -s],
      [a, -s + c],
    ];
  };
  const lo = ring(grow),
    hi = ring(0);
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    b.quad(at(lo[i][0], y0, lo[i][1]), at(hi[i][0], y1, hi[i][1]), at(hi[j][0], y1, hi[j][1]), at(lo[j][0], y0, lo[j][1]), col);
  }
  if (top) for (let i = 1; i < 7; i++) b.tri(at(hi[0][0], y1, hi[0][1]), at(hi[i + 1][0], y1, hi[i + 1][1]), at(hi[i][0], y1, hi[i][1]), col);
}

/**
 * Heights that depend on the deck: soffit is the underside of the lower deck at the tower (the stiffening
 * truss hangs 1.7 m below it, the upper roadway is 10 m above it).
 */
export function towerLevels(soffit) {
  const roadway = soffit + 10;
  const high0 = roadway + 6.2, // the lowest gusset and brace clear a truck at the edge of the outer lane
    high1 = TOWER.strut;
  const low0 = TOWER.pierTop + 5.2,
    low1 = soffit - 3.4;
  const clear = 2 * TOWER.inner;
  return {
    roadway,
    high: [high0, high1, Math.max(2, Math.round((high1 - high0) / (1.27 * clear)))],
    low: [low0, low1, 2],
  };
}

/** Leg sections, bottom to top: [y0, y1, width across the bridge, depth along it at y0, depth at y1]. */
function legTiers(levels) {
  const [h0, h1, n] = levels.high;
  const step = (h1 - h0) / n;
  const tiers = [
    [TOWER.pierTop, levels.low[1] + 1.2, 4.7, 11.4, 7.4], // the flare below the deck
    [levels.low[1] + 1.2, h0 + step * 0.5, 4.7, 7.4, 7.4],
  ];
  const widths = [4.3, 3.9, 3.5],
    depths = [6.6, 5.8, 5.0];
  let y = h0 + step * 0.5;
  for (let k = 0; k < 3; k++) {
    const next = k === 2 ? TOWER.saddle : Math.min(TOWER.saddle, y + step * (n >= 3 ? 1 : 0.67));
    tiers.push([y, next, widths[k], depths[k], depths[k]]);
    y = next;
  }
  return tiers;
}

/** One tower in full: about 1,900 triangles. colors: { steel, concrete, fender }. */
export function drawTower(b, at, soffit, colors) {
  const { steel, concrete, fender } = colors;
  const levels = towerLevels(soffit);
  const plate = tone(steel, 0.9),
    inside = tone(steel, 0.78);
  for (const sign of [-1, 1]) {
    const S = (s) => sign * s;
    const rect = (halfDt, s0, s1) => [-halfDt, halfDt, Math.min(S(s0), S(s1)), Math.max(S(s0), S(s1))];
    // Each leg is a cruciform cell: a wide web across the bridge and a narrower flange that runs the full
    // depth along it, so the faces carry a raised rib and a shadow line as the riveted legs do.
    for (const [y0, y1, w, d0, d1] of legTiers(levels)) {
      const out = TOWER.inner + w;
      prism(b, at, y0, rect(d0 * 0.3, TOWER.inner, out), y1, rect(d1 * 0.3, TOWER.inner, out), steel, { top: true, shade: sign > 0 ? 0.8 : 1 });
      prism(b, at, y0, rect(d0 * 0.5, TOWER.inner + w * 0.2, out - w * 0.2), y1, rect(d1 * 0.5, TOWER.inner + w * 0.2, out - w * 0.2), steel, { top: true });
      // (ferry-bridge-look) The riveted cells: two dark seam lines down each face across the bridge and one down each
      // face along it, a hair proud, so the legs read as built-up steel and not as a smooth post.
      if (TOWER_DETAIL.seams) {
        const seam = tone(steel, 0.62);
        for (const f of [0.36, 0.64]) {
          const sc = TOWER.inner + w * f,
            ss = sign * sc;
          for (const t of [d0 * 0.5 + 0.02, -(d0 * 0.5 + 0.02)]) {
            const t1 = Math.sign(t) * (d1 * 0.5 + 0.02);
            b.quad(at(t, y0, ss - 0.07), at(t, y0, ss + 0.07), at(t1, y1, ss + 0.07), at(t1, y1, ss - 0.07), seam);
          }
        }
        const outS = sign * (out + 0.02);
        for (const f of [-0.17, 0.17]) b.quad(at(d0 * f - 0.07, y0, outS), at(d0 * f + 0.07, y0, outS), at(d1 * f + 0.07, y1, outS), at(d1 * f - 0.07, y1, outS), seam);
      }
      // Splice plates: a thin belt round the leg every 8.6 m.
      for (let y = y0 + 4.3; y < y1 - 1; y += 8.6) {
        const u = (y - y0) / (y1 - y0),
          d = d0 + (d1 - d0) * u;
        prism(b, at, y, rect(d * 0.5 + 0.07, TOWER.inner - 0.07, out + 0.07), y + 0.55, rect(d * 0.5 + 0.07, TOWER.inner - 0.07, out + 0.07), plate, { top: true, bottom: true });
      }
    }
    // Cable saddle housing on the leg, long along the cable, with a pitched cover up to the lamp.
    const mid = TOWER.inner + 1.75;
    prism(b, at, TOWER.saddle, rect(4.1, mid - 2.15, mid + 2.15), TOWER.saddle + 3.6, rect(4.1, mid - 2.15, mid + 2.15), steel, { bottom: true });
    prism(b, at, TOWER.saddle + 3.6, rect(4.1, mid - 2.15, mid + 2.15), TOWER.top, rect(1.3, mid - 1.5, mid + 1.5), plate, { top: true });
    // Concrete pedestal under the leg.
    prism(b, at, 10.6, rect(7.4, TOWER.inner - 1.5, TOWER.inner + 6.2), TOWER.pierTop - 0.6, rect(7.0, TOWER.inner - 1.1, TOWER.inner + 5.8), concrete);
    prism(b, at, TOWER.pierTop - 0.6, rect(7.0, TOWER.inner - 1.1, TOWER.inner + 5.8), TOWER.pierTop, rect(6.3, TOWER.inner - 0.5, TOWER.inner + 5.2), concrete, { top: true });
  }
  // X bracing between the legs: flat riveted members that cross on a gusset plate.
  const braces = (y0, y1, n) => {
    const h = (y1 - y0) / n,
      s = TOWER.inner + 0.25;
    for (let k = 0; k < n; k++) {
      const a = y0 + k * h,
        c = a + h;
      if (TOWER_DETAIL.laced) {
        lacedBar(b, at, -s, a, s, c, TOWER.braceWidth, TOWER.braceDepth, steel);
        lacedBar(b, at, s, a, -s, c, TOWER.braceWidth, TOWER.braceDepth * 0.92, steel);
      } else {
        bar(b, at, -s, a, s, c, TOWER.braceWidth, TOWER.braceDepth, steel);
        bar(b, at, s, a, -s, c, TOWER.braceWidth, TOWER.braceDepth * 0.92, steel);
      }
      const g = 2.1;
      prism(b, at, (a + c) / 2 - g, [-0.72, 0.72, -g * 0.8, g * 0.8], (a + c) / 2 + g, [-0.72, 0.72, -g * 0.8, g * 0.8], plate, { top: true, bottom: true });
      // Gussets where the members land on the legs.
      for (const sign of [-1, 1])
        for (const y of k === 0 ? [a, c] : [c]) {
          const s0 = Math.min(sign * (TOWER.inner + 0.1), sign * (TOWER.inner - 1.35)),
            s1 = Math.max(sign * (TOWER.inner + 0.1), sign * (TOWER.inner - 1.35));
          prism(b, at, y - 1.8, [-0.7, 0.7, s0, s1], y + 1.8, [-0.7, 0.7, s0, s1], plate, { top: true, bottom: true });
        }
    }
  };
  braces(...levels.high);
  braces(...levels.low);
  // Struts: at the foot of the lower bracing and under the truss.
  const strut = (y0, y1, depth, col = steel) => prism(b, at, y0, [-depth / 2, depth / 2, -TOWER.inner, TOWER.inner], y1, [-depth / 2, depth / 2, -TOWER.inner, TOWER.inner], col, { top: true, bottom: true });
  strut(levels.low[0] - 2.6, levels.low[0], 2.2);
  strut(levels.low[1], levels.low[1] + 1.7, 2.6);
  // Portal strut: two chords, posts between them and a set-back web, so it reads as a framed beam.
  strut(TOWER.strut, TOWER.strut + 1.3, 3.0);
  strut(TOWER.saddle - 1.2, TOWER.saddle, 3.0);
  strut(TOWER.strut + 1.3, TOWER.saddle - 1.2, 1.2, inside);
  for (let k = -3; k <= 3; k++) {
    const s = k * 2.75;
    prism(b, at, TOWER.strut + 1.3, [-1.5, 1.5, s - 0.32, s + 0.32], TOWER.saddle - 1.2, [-1.5, 1.5, s - 0.32, s + 0.32], steel);
  }
  // Handrail posts and a rail along the top of the strut.
  for (let k = -4; k <= 4; k++) {
    const s = k * 2.1;
    prism(b, at, TOWER.saddle, [-1.4, -1.22, s - 0.09, s + 0.09], TOWER.saddle + 1.15, [-1.4, -1.22, s - 0.09, s + 0.09], plate);
    prism(b, at, TOWER.saddle, [1.22, 1.4, s - 0.09, s + 0.09], TOWER.saddle + 1.15, [1.22, 1.4, s - 0.09, s + 0.09], plate);
  }
  for (const t of [-1.31, 1.31]) prism(b, at, TOWER.saddle + 1.05, [t - 0.08, t + 0.08, -8.4, 8.4], TOWER.saddle + 1.2, [t - 0.08, t + 0.08, -8.4, 8.4], plate, { top: true, bottom: true });
  // Pier: a concrete shaft with cut corners, a tide-stained foot, and the timber fender round it.
  octagon(b, at, -3, 1.4, 10.6, 19.6, 4.2, tone(concrete, 0.62), { top: false });
  octagon(b, at, 1.4, 10.6, 10.6, 19.6, 4.2, concrete, { top: true, grow: 0.5 });
  octagon(b, at, -1.5, 3.0, 14.6, 23.8, 5.6, fender, { top: true, grow: 0.9 });
  for (let k = 0; k < 20; k++) {
    // Fender piles standing proud of the skirt.
    const a = (k / 20) * Math.PI * 2,
      t = Math.cos(a) * 15.3,
      s = Math.sin(a) * 24.6;
    const ct = Math.max(-14.9, Math.min(14.9, t)),
      cs = Math.max(-24.1, Math.min(24.1, s));
    prism(b, at, -1.5, [ct - 0.28, ct + 0.28, cs - 0.28, cs + 0.28], 3.9, [ct - 0.28, ct + 0.28, cs - 0.28, cs + 0.28], tone(fender, 1.25), { top: true });
  }
}

/** The far tier of one tower: legs, flat X members, the portal strut and the pier. About 110 triangles. */
export function drawTowerFar(b, at, soffit, colors) {
  const { steel, concrete, fender } = colors;
  const levels = towerLevels(soffit);
  for (const sign of [-1, 1]) {
    const lo = Math.min(sign * TOWER.inner, sign * (TOWER.inner + 4.7)),
      hi = Math.max(sign * TOWER.inner, sign * (TOWER.inner + 4.7));
    const lo2 = Math.min(sign * TOWER.inner, sign * (TOWER.inner + 3.9)),
      hi2 = Math.max(sign * TOWER.inner, sign * (TOWER.inner + 3.9));
    prism(b, at, TOWER.pierTop, [-5.7, 5.7, lo, hi], levels.low[1], [-3.7, 3.7, lo, hi], steel);
    prism(b, at, levels.low[1], [-3.7, 3.7, lo, hi], TOWER.top - 2, [-2.6, 2.6, lo2, hi2], steel, { top: true });
  }
  const flat = (sA, yA, sB, yB) => {
    const w = TOWER.braceWidth * 0.62,
      L = Math.hypot(sB - sA, yB - yA),
      ps = (-(yB - yA) / L) * w,
      py = ((sB - sA) / L) * w;
    b.quad(at(0, yA - py, sA - ps), at(0, yB - py, sB - ps), at(0, yB + py, sB + ps), at(0, yA + py, sA + ps), steel);
  };
  for (const [y0, y1, n] of [levels.high, levels.low]) {
    const h = (y1 - y0) / n;
    for (let k = 0; k < n; k++) {
      flat(-TOWER.inner, y0 + k * h, TOWER.inner, y0 + (k + 1) * h);
      flat(TOWER.inner, y0 + k * h, -TOWER.inner, y0 + (k + 1) * h);
    }
  }
  prism(b, at, TOWER.strut, [-1.5, 1.5, -TOWER.inner, TOWER.inner], TOWER.saddle, [-1.5, 1.5, -TOWER.inner, TOWER.inner], steel, { top: true, bottom: true });
  prism(b, at, -3, [-10.6, 10.6, -19.6, 19.6], TOWER.pierTop - 0.6, [-10.6, 10.6, -19.6, 19.6], concrete, { top: true });
  prism(b, at, -1.5, [-15.5, 15.5, -24.7, 24.7], 3.0, [-14.6, 14.6, -23.8, 23.8], fender, { top: true });
}

/** Station of the centre anchorage (pier W4 of the record), where both suspension bridges tie down. */
export const ANCHORAGE_STATION = -742;

/**
 * The centre anchorage: a concrete monolith between the two suspension bridges, drawn in place of the
 * imported solid block. A stepped base at the water, a battered shaft with five pilasters a side, a portal
 * right through it for the two decks and their truss, a lintel over the upper roadway and the cap where
 * the four main cables come in. About 330 triangles. soffit is the lower deck's underside at the station.
 */
export function drawAnchorage(b, at, soffit, concrete) {
  const dark = tone(concrete, 0.55),
    shade = tone(concrete, 0.86);
  const floor = soffit - 2.4,
    roof = Math.min(81, soffit + 16.5);
  // base at the water and its tide-stained foot
  prism(b, at, -8, [-31, 31, -23, 23], 1.2, [-31, 31, -23, 23], tone(concrete, 0.6));
  prism(b, at, 1.2, [-31, 31, -23, 23], 12.5, [-30, 30, -22, 22], concrete);
  prism(b, at, 12.5, [-30, 30, -22, 22], 14, [-21.2, 21.2, -17.2, 17.2], shade, { top: true });
  // shaft up to the portal floor
  prism(b, at, 14, [-20.6, 20.6, -16.6, 16.6], floor, [-20, 20, -16, 16], concrete, { top: true });
  // the two cheeks of the portal, the lintel and the cap
  for (const sign of [-1, 1]) {
    const s0 = Math.min(sign * 11.7, sign * 16),
      s1 = Math.max(sign * 11.7, sign * 16);
    prism(b, at, floor, [-20, 20, s0, s1], roof, [-20, 20, s0, s1], concrete);
    // pilasters on the long face, from the base to the lintel
    for (let k = -2; k <= 2; k++) {
      const t = k * 8.2,
        p0 = Math.min(sign * 16, sign * 16.75),
        p1 = Math.max(sign * 16, sign * 16.75);
      prism(b, at, 14, [t - 1.15, t + 1.15, p0, p1], 82, [t - 1.15, t + 1.15, p0, p1], shade, { top: true });
    }
  }
  // the dark inside of the portal: its ceiling and the inner faces of the cheeks are in shade
  b.quad(at(-20, roof, -11.7), at(20, roof, -11.7), at(20, roof, 11.7), at(-20, roof, 11.7), dark);
  prism(b, at, roof, [-20, 20, -16, 16], 82, [-20, 20, -16, 16], concrete, { top: true });
  prism(b, at, 81.2, [-20.5, 20.5, -16.5, 16.5], 82, [-20.5, 20.5, -16.5, 16.5], shade, { top: true, bottom: true });
  prism(b, at, 82, [-14.6, 14.6, -12.6, 12.6], 87, [-14, 14, -12, 12], concrete);
  prism(b, at, 87, [-14.5, 14.5, -12.5, 12.5], 88, [-14.5, 14.5, -12.5, 12.5], shade, { top: true, bottom: true });
}
