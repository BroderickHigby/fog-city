import {gableSideSkin} from '../embarcadero/pier-seventeen-gable-site.mjs';
import {behindPier17Canopy} from '../embarcadero/pier-seventeen-site.mjs';
// North Embarcadero pier fronts. Edge pairs are surveyed facade segments from the
// DataSF footprints. Port register photos 3, 7, 8 and 10 inform the historic bays;
// the Port's Pier 27 cruise terminal photographs inform the modern screen.
import { pointInPolygon } from '../../src/sim/world.ts';

const PIERS = [
  { id: '0000005', edges: [11, 14, 16], label: 'PIER 15', face: 'museum', portalEdge: 16, bays: 8, wall: [0.56, 0.55, 0.51] },
  { id: '0000010', edges: [15, 18], label: 'PIER 19', face: 'freight', bays: 4, wall: [0.58, 0.54, 0.45] },
  { id: '0000010', edges: [9, 11], label: 'PIER 23', face: 'pier23', portalEdge: 11, bays: 9, wall: [0.65, 0.61, 0.51] },
  { id: '0014907', edges: [0, 1, 3, 5, 7, 8], label: 'PIER 23 CAFE', face: 'cafe', bays: 11, wall: [0.63, 0.63, 0.47] },
  { id: '0000169', edges: [7, 8, 12], label: 'PIER 27', face: 'terminal', bays: 26, wall: [0.31, 0.39, 0.43] },
  { id: '0000042', edges: [8, 10], label: 'PIER 29', face: 'parapet', bays: 5, wall: [0.65, 0.61, 0.51] },
  { id: '0001692', edges: [8], label: 'PIER 31', face: 'parapet', portalEdge: 8, bays: 13, wall: [0.63, 0.58, 0.49] },
  { id: '0004234', edges: [7], label: 'PIER 33', face: 'ferry', portalEdge: 7, bays: 6, wall: [0.57, 0.53, 0.45] },
  { id: '0002329', edges: [0, 2, 4], label: 'PIER 35', face: 'cruise', portalEdge: 2, bays: 11, wall: [0.69, 0.61, 0.50] },
];
export const NORTH_PIER_BUILDINGS = PIERS.map(pier => `201006.${pier.id}`);

const TRIM = [0.72, 0.69, 0.59];
const STONE = [0.44, 0.41, 0.36];
const GLASS = [0.040, 0.064, 0.069];
const CAFE_BLUE = [0.034, 0.119, 0.205];
const STEEL = [0.26, 0.31, 0.32];
const TIMBER = [0.20, 0.095, 0.075];

const hash = (n) => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };

function front(builder, record, pier, edgeNo, bays, grade, label, sideWall = false, glazing = null) {
  const ring = record.footprint;
  const a = ring[edgeNo], b = ring[(edgeNo + 1) % ring.length];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let dx = (b[0] - a[0]) / length, dz = (b[1] - a[1]) / length;
  const x = (a[0] + b[0]) * .5, z = (a[1] + b[1]) * .5;
  const inward = pointInPolygon(x + dz * .3, z - dx * .3, ring);
  const origin = inward ? b : a;
  if (inward) { dx = -dx; dz = -dz; }
  const base = Math.max(record.baseY, grade(x, z) - .13);
  const height = record.topY - base - .12;
  if (height < 2.6) return null;

  const P = (u, y, o) => [origin[0] + u * dx + o * dz, base + y, origin[1] + u * dz - o * dx];
  const quad = (lo, hi, low, high, offset, color) =>
    builder.quad(P(hi, low, offset), P(lo, low, offset), P(lo, high, offset), P(hi, high, offset), color);
  const detail = (lo, hi, low, high, color) => quad(lo, hi, low, high, .23, color);
  /**
   * A steel sash window: a frame that stands proud of the wall, thin bars, and one pane per light. Old
   * panes sit a little crooked and differ in tone, so each one mirrors its own piece of sky. Without
   * `glazing` (Low) it is one flat panel.
   */
  const sash = (lo, hi, low, high, offset, { pane = [.62, .56], bar = .022, frame = .07, color = STEEL } = {}) => {
    if (!glazing) { quad(lo, hi, low, high, offset, GLASS); return; }
    const cols = Math.max(1, Math.round((hi - lo) / pane[0])), rows = Math.max(1, Math.round((high - low) / pane[1]));
    const w = (hi - lo) / cols, h = (high - low) / rows, face = offset + .035, rim = offset + .13;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const id = Math.round(origin[0] * 7 + (lo + c * w) * 31 + (low + r * h) * 57), k = hash(id), lean = (hash(id + 3) - .5) * .022, tip = (hash(id + 9) - .5) * .022;
      const shade = r === rows - 1 ? .62 : 1, milky = k > .93 ? 1.7 : 1;
      const tone = [.30, .355, .365].map(v => v * (.72 + .5 * k) * shade * milky);
      const l = lo + c * w, t = low + r * h;
      glazing.quad(P(l + w, t, offset + lean), P(l, t, offset - lean), P(l, t + h, offset - lean + tip), P(l + w, t + h, offset + lean + tip), tone);
    }
    for (let c = 1; c < cols; c++) quad(lo + c * w - bar, lo + c * w + bar, low, high, face, color);
    for (let r = 1; r < rows; r++) quad(lo, hi, low + r * h - bar, low + r * h + bar, face + .004, color);
    // The frame, with the inner faces that show its depth.
    for (const [a, b, y0, y1] of [[lo - frame, lo + frame, low - frame, high + frame], [hi - frame, hi + frame, low - frame, high + frame],
      [lo + frame, hi - frame, low - frame, low + frame], [lo + frame, hi - frame, high - frame, high + frame]]) quad(a, b, y0, y1, rim, color);
    builder.quad(P(lo + frame, low, offset), P(lo + frame, low, rim), P(lo + frame, high, rim), P(lo + frame, high, offset), color);
    builder.quad(P(hi - frame, low, rim), P(hi - frame, low, offset), P(hi - frame, high, offset), P(hi - frame, high, rim), color);
    builder.quad(P(hi, high - frame, offset), P(lo, high - frame, offset), P(lo, high - frame, rim), P(hi, high - frame, rim), color);
    builder.quad(P(lo, low + frame, offset), P(hi, low + frame, offset), P(hi, low + frame, rim), P(lo, low + frame, rim), color);
  };
  const wall = pier.wall;
  const modern = pier.face === 'terminal';
  const cafe = pier.face === 'cafe';
  const museum = pier.face === 'museum';
  const heritage = museum || pier.face === 'pier23' || pier.face === 'parapet' || pier.face === 'cruise';
  const trim = cafe ? CAFE_BLUE : TRIM;
  const frontBand = height - .36;
  const cornice = (from, to, lower, upper, projection, color) => {
    quad(from, to, lower, upper, projection, color);
    builder.quad(P(from, upper, .11), P(to, upper, .11), P(to, upper, projection), P(from, upper, projection), color);
    builder.quad(P(to, lower, .11), P(from, lower, .11), P(from, lower, projection), P(to, lower, projection), color);
  };
  quad(0, length, 0, height, .11, wall);
  cornice(0, length, frontBand, height, modern ? .73 : cafe ? .53 : .31, modern ? STEEL : trim);
  if (!modern) quad(0, length, 0, .34, .18, cafe ? CAFE_BLUE : STONE);
  if (sideWall) {
    const interval = length/bays;
    for (let i=0; i<bays; i++) {
      const left = i*interval, right = left+interval;
      sash(left+.12,right-.12,height*.61,height*.82,.21);
      if (!glazing) for (let pane=1; pane<4; pane++) {
        const x=left+pane*interval/4;
        quad(x-.055,x+.055,height*.61,height*.82,.24,STEEL);
      }
      if (modern) {
        sash(left+.15,right-.15,.48,height*.57,.19,{pane:[1.5,1.7]});
      } else if (i%3 === 1) {
        quad(left+interval*.21,right-interval*.21,.15,height*.51,.22,STONE);
        quad(left+interval*.24,right-interval*.24,.19,height*.48,.24,[.23,.25,.24]);
      }
      quad(left,left+.24,.34,height-.36,.28,modern ? STEEL : trim);
    }
    return null;
  }
  if (heritage) {
    cornice(0, length, height - .91, height - .73, .27, trim);
    for (let h = .63; h < height - 1.0; h += .71) {
      quad(0, length, h, h + .022, .115, STONE);
    }
  }
  const cell = length / bays;
  const portalCount = (museum || pier.face === 'pier23') ? 1 : Math.min(2, bays);
  const portalStart = Math.floor((bays - portalCount) / 2);
  const labelX = edgeNo === pier.portalEdge ? (portalStart + portalCount / 2) * cell : length / 2;
  const labelW = Math.min(cell * .84, 7.3);
  for (let i = 0; i < bays; i++) {
    const at = (i + .5) * cell, left = at - cell * .32, right = at + cell * .32;
    const start = i * cell;
    if (modern) {
      // Broad curtain-wall panes, a recessed lower lobby and a deeper roof overhang.
      sash(start + .12, start + cell - .12, height * .45, height - .68, .23, { pane: [1.4, 1.5] });
      if (!glazing) for (let k = 1; k < 3; k++) {
        const bar = start + cell * k / 3;
        quad(bar - .026, bar + .026, height * .45, height - .68, .28, STEEL);
      }
      if (i % 3 === 2) detail(left, right, .55, height * .35, STEEL);
      else sash(left, right, .55, height * .35, .23, { pane: [1.2, 2.4] });
      cornice(start, start + cell, height * .38, height * .42, .46, STEEL);
      continue;
    }
    if (cafe) {
      const top = height * .72, sill = Math.max(.64, height * .2);
      detail(left - .16, right + .16, sill - .10, top + .10, CAFE_BLUE);
      sash(left, right, sill, top, .25, { pane: [1.1, 2.2], color: CAFE_BLUE });
      quad(left, right, sill + .13, sill + .20, .27, TRIM);
      if (i % 3 === 0) quad(at - .038, at + .038, sill, top, .28, TRIM);
      cornice(left - .22, right + .21, top + .21, top + .39, .58, CAFE_BLUE);
      continue;
    }
    const portal = edgeNo === pier.portalEdge && i === portalStart;
    if (portal) {
      const center = (i + portalCount / 2) * cell;
      const spring = height * .55, radius = Math.min(cell * portalCount * .42, height * .40);
      const rise = height * .26;
      const portalZ = .33;
      const frameColor = museum ? [0.79, 0.76, 0.65] : TRIM;
      const arch = (angle, extra, o) => P(center + (radius + extra) * Math.cos(angle), spring + (rise + extra) * Math.sin(angle), o);
      quad(center - radius, center + radius, .15, spring, portalZ, GLASS);
      for (let j = 0; j < 24; j++) {
        const from = j * Math.PI / 24, to = (j + 1) * Math.PI / 24;
        builder.tri(P(center, spring, portalZ), arch(to, 0, portalZ), arch(from, 0, portalZ), GLASS);
        builder.quad(arch(from, .44, .52), arch(to, .44, .52), arch(to, 0, .52), arch(from, 0, .52), j % 2 ? frameColor : TRIM);
        builder.quad(arch(from, 0, portalZ), arch(to, 0, portalZ), arch(to, 0, .52), arch(from, 0, .52), STONE);
      }
      for (const side of [-1, 1]) {
        const e = center + side * radius;
        quad(e - (side < 0 ? .45 : 0), e + (side > 0 ? .45 : 0), .15, spring, .52, frameColor);
      }
      for (let k = -3; k <= 3; k++) {
        const offset = k * radius / 4, top = spring + rise * Math.sqrt(1 - (offset / radius) ** 2);
        quad(center + offset - .032, center + offset + .032, .15, top, .37, STEEL);
      }
      quad(center - radius, center + radius, spring - .09, spring + .03, .38, STEEL);
      i += portalCount - 1;
      continue;
    }
    const sill = (museum || heritage) ? height * .14 : .8;
    const top = height * .52;
    if (pier.face === 'freight') detail(left, right, sill, top, TIMBER);
    else sash(left, right, sill, top, .23);
    if (pier.face === 'freight') {
      for (let y = sill + .25; y < top - .12; y += .42) quad(left, right, y, y + .03, .27, STONE);
    } else {
      if (!glazing) {
        quad(at - .035, at + .035, sill, top, .28, STEEL);
        quad(left, right, top * .72, top * .72 + .070, .27, STEEL);
      }
      cornice(left - .15, right + .15, sill - .09 - (glazing ? .07 : 0), sill + (glazing ? -.05 : .025), glazing ? .42 : .35, trim);
    }
    const upper = Math.min(cell * .21, .85);
    sash(at - upper, at + upper, height * .66, height * .78, .23);
    const pilaster = Math.min(.25, cell * .1);
    if (i > 0 && heritage) quad(start - pilaster, start + pilaster, .42, height - .85, .32, trim);
    if (pier.face === 'ferry' && i % 2 === 0) cornice(left - .2, right + .2, top, top + .25, .74, [0.13, 0.19, 0.16]);
  }
  if (cafe && label) {
    // The street sees the cafe's blue sill and eave before the perpendicular oval blade sign.
    const centerY = height - .34, reach = .95, width = .51, rise = .52;
    const circle = (t, u) => P(labelX + u, centerY + rise * Math.sin(t), reach + width * Math.cos(t));
    cornice(labelX - .037, labelX + .037, centerY - .054, centerY + .054, reach, CAFE_BLUE);
    const sign = [0.055, 0.114, 0.076];
    for (const face of [-.045, .045]) {
      for (let i = 0; i < 20; i++) {
        builder.tri(P(labelX + face, centerY, reach), circle(i * Math.PI / 10, face), circle((i + 1) * Math.PI / 10, face), sign);
      }
      // Paint the number on both sides of the same sign, with the digits facing each viewer.
      const glyphs = ['1011011', '1011101'];
      const bars = [[0, 3, 1, 3], [0, 1.5, 0, 3], [1, 1.5, 1, 3], [0, 1.5, 1, 1.5], [1, 0, 1, 1.5], [0, 0, 0, 1.5], [0, 0, 1, 0]];
      const side = Math.sign(face);
      for (const [i, glyph] of glyphs.entries()) for (const [k, bar] of bars.entries()) {
        if (glyph[k] !== '1') continue;
        const [a, b, c, d] = bar;
        const point = (x, y) => P(labelX + side * .051, centerY + (y - 1.5) * .14, reach + side * (x + i * 1.6 - 1.3) * .22);
        builder.quad(point(a - .075, b - .075), point(c - .075, d - .075), point(c + .075, d + .075), point(a + .075, b + .075), TRIM);
      }
    }

  }
  if (pier.face === 'parapet') {
    for (const y of [height * .59, height * .87]) quad(0, length, y, y + .13, .33, TRIM);
  }
  if (pier.face === 'cruise') {
    if (edgeNo === pier.portalEdge) {
      const width = Math.min(length * .86, portalCount * cell * 1.48);
      const left = labelX - width / 2, right = labelX + width / 2;
      const rise = Math.min(1.7, height * .16);
      const ridge = P(labelX, height + rise, .34);
      builder.tri(P(left, height - .37, .34), P(right, height - .37, .34), ridge, wall);
      for (const edge of [left, right]) {
        builder.quad(P(edge, height - .13, .49), P(labelX, height + rise - .13, .49), P(labelX, height + rise + .06, .49), P(edge, height + .06, .49), TRIM);
        builder.quad(P(edge, height + .06, .49), P(labelX, height + rise + .06, .49), P(labelX, height + rise + .06, -.46), P(edge, height + .06, -.46), TRIM);
      }
    }
    for (const y of [height * .63, height * .86]) quad(0, length, y, y + .21, .33, STONE);
  }
  if (!label) return null;

  const labelY = cafe ? height * .82 : height * .89, labelH = Math.min(1.0, height * .13);
  quad(labelX - labelW * .55, labelX + labelW * .55, labelY - .07, labelY + labelH + .07, .37, modern ? TRIM : [0.68, 0.65, 0.54]);
  return { P, x: labelX, y: labelY, z: .39, w: labelW, h: labelH, text: pier.label };
}

/** `glazing`: a second builder for the window panes, drawn as mirroring glass (not at Low). */
export function addNorthPierFronts(builder, records, grade, glazing = null) {
  return PIERS.flatMap((pier, index) => {
    const record = records.get(NORTH_PIER_BUILDINGS[index]);
    if (!record) return [];
    const lengths = pier.edges.map(edge => {
      const a = record.footprint[edge], b = record.footprint[(edge + 1) % record.footprint.length];
      return Math.hypot(b[0] - a[0], b[1] - a[1]);
    });
    const total = lengths.reduce((sum, length) => sum + length, 0);
    const widest = lengths.indexOf(Math.max(...lengths));
    const labelEdge = pier.portalEdge ?? pier.edges[widest];
    return pier.edges.flatMap((edge, i) => {
      // The restored west entrance and north exhibit wing stream with their signed municipal walls.
      // Keep the original bay allocation on the surrounding north pier fronts.
      if (pier.id === '0000010' && (edge === 15 || edge === 18)) return [];
      if (pier.id === '0000005' && (edge === 14 || edge === 16)) return [];
      const label = front(builder, record, pier, edge, Math.max(1, Math.round(pier.bays * lengths[i] / total)), grade, edge === labelEdge, false, glazing);
      return label ? [label] : [];
    });
  });
}

/** Service elevations along the recorded pier footprints, with clerestory bays and loading doors. */
export function addNorthPierSides(builder, records, grade, glazing = null) {
  const finished = new Set();
  for (const [index,pier] of PIERS.entries()) {
    const record = records.get(NORTH_PIER_BUILDINGS[index]);
    if (!record || finished.has(pier.id) || pier.face === 'cafe') continue;
    const fronts = new Set(PIERS.filter(p => p.id === pier.id).flatMap(p => p.edges));
    record.footprint.forEach((a,edge) => {
      const b = record.footprint[(edge+1)%record.footprint.length];
      const span = Math.hypot(b[0]-a[0],b[1]-a[1]);
      if (span>45 && !fronts.has(edge)) {
        let skin=builder;
        if(pier.id==='0000005'&&edge===5)skin=behindPier17Canopy(builder);
        if(pier.id==='0000005'&&edge===2)skin=gableSideSkin(builder);
        front(skin, record, pier, edge, Math.round(span/9), grade, false, true, skin === builder ? glazing : null);
      }
    });
    finished.add(pier.id);
  }
}
