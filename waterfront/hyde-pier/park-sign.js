// The San Francisco Maritime National Historical Park entrance sign at Hyde and Jefferson.
//
// A brown two-sided panel on a white plinth with a wave relief, two rope-bound timber posts at its
// south end, in a raised rectangular planting bed (concrete curb, mulch, low shrubs, a low iron
// hoop fence) at the north-east tip of Victorian Park. Its long axis follows Hyde Street.
//
// Sources (reference only, nothing shipped): the bed and slab traced on the City and County of San
// Francisco 2025 8 cm orthophoto (corners -2394.68,-1330.20 / -2391.20,-1330.63 / -2390.50,-1324.25 /
// -2393.70,-1323.80, about 3.5 by 6.5 m); proportions from Gregory Varnum's April 2018 photograph
// (Wikimedia Commons, CC BY-SA 4.0) and The Port Lowdown's March 2023 photograph. The panel carries
// the park's name only: no emblem.
//
// The bed sits inside the park's path polygon (turnaround-site.mjs parkPaths), 0.12 m short of its
// east edge, so the Hyde Street sidewalk, its curb and the hotel sign keep their clearance.
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { rgb } from '../marina-landmarks/geometry.js';

export const PARK_SIGN = Object.freeze({
  /** Bed centre and its long axis (Hyde Street, pointing south). */
  centre: Object.freeze([-2392.52, -1327.22]), axis: Object.freeze([0.157, 0.9876]),
  /** Outer bed size: across (east-west) and along (north-south), wall thickness, metres. */
  across: 3.5, along: 6.45, wall: 0.2,
  /** Heights above the drawn ground: the park lawn is drawn at +0.319 (turnaround.js). */
  wallTop: 0.72, mulch: 0.64,
  /** The sign: offset east of the bed axis; panel and plinth spans along the axis (south +). */
  signAcross: 0.35, panel: Object.freeze([-2.1, 1.5]), panelHeight: 1.28, panelDepth: 0.2, band: 0.21,
  plinth: Object.freeze([-1.39, 1.36]), plinthHeight: 0.66, plinthDepth: 0.5,
  posts: Object.freeze([1.70, 1.97]), postRadius: 0.135, postTop: 2.27,
  name: Object.freeze(['San Francisco Maritime', 'National Historical Park']),
});

const concrete = rgb('#8c8a72'), concreteTop = rgb('#9b977f'), mulch = rgb('#6a5442'), shrub = rgb('#4f6b39'), shrubDark = rgb('#3d5530');
const plinthWhite = rgb('#e3e1d8'), relief = rgb('#c3c1b8'), timber = rgb('#5e4a37'), timberEnd = rgb('#7a6550'), rope = rgb('#b6a888'), iron = rgb('#23262a');

/** World point at (along, across) metres in the bed frame (across: east positive). */
export function bedPoint(along, across, s = PARK_SIGN) {
  const [ax, az] = s.axis, ex = az, ez = -ax;
  return [s.centre[0] + ax * along + ex * across, s.centre[1] + az * along + ez * across];
}
/** The bed's outer ring, [x, z] clockwise from the north-west corner. */
export function bedRing(s = PARK_SIGN) {
  const a = s.along / 2, c = s.across / 2;
  return [bedPoint(-a, -c, s), bedPoint(-a, c, s), bedPoint(a, c, s), bedPoint(a, -c, s)];
}
const heading = (s = PARK_SIGN) => Math.atan2(s.axis[0], -s.axis[1]);

function panelTexture(s) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = Math.round(1024 * s.panelHeight / (s.panel[1] - s.panel[0]));
  const ctx = canvas.getContext('2d'), w = canvas.width, h = canvas.height, band = Math.round(h * s.band / s.panelHeight);
  // Weathered brown field, a darker band along the top, a thin pale reveal under the band.
  const field = ctx.createLinearGradient(0, 0, 0, h);
  field.addColorStop(0, '#80705a'); field.addColorStop(1, '#75654f');
  ctx.fillStyle = field; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#4b4232'; ctx.fillRect(0, 0, w, band);
  ctx.fillStyle = 'rgba(230,222,200,.35)'; ctx.fillRect(0, band, w, 2);
  for (let i = 0; i < 1400; i++) {
    ctx.fillStyle = `rgba(${Math.random() < .5 ? '40,30,20' : '200,185,160'},${(Math.random() * .05).toFixed(3)})`;
    ctx.fillRect(Math.random() * w, band + Math.random() * (h - band), 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  ctx.fillStyle = '#f3efe4';
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  const size = Math.round(h * 0.17);
  ctx.font = `600 ${size}px Georgia, 'Times New Roman', serif`;
  const mid = band + (h - band) / 2;
  ctx.fillText(s.name[0], w / 2, mid - size * 0.18);
  ctx.fillText(s.name[1], w / 2, mid + size * 0.98);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace; texture.anisotropy = roleAnisotropy('sign',8);
  return texture;
}

/**
 * Add the bed and sign. kit: the site's vertex-colour Builder (walls, mulch, plinth, posts, fence and
 * shrubs share its mesh); group: where the panel mesh goes; ground(x, z): the drawn ground.
 * Returns { panel, ring, nearby(p) } (nearby: collision circles on the bed's outline near p).
 */
export function addParkSign(kit, group, ground, s = PARK_SIGN) {
  const hd = heading(s), half = s.along / 2, side = s.across / 2, g0 = ground(...s.centre);
  // Raised bed: four walls, mulch, shrubs.
  const base = g0 + 0.15, top = g0 + s.wallTop;
  for (const [along, across, length, width] of [
    [0, -(side - s.wall / 2), s.along, s.wall], [0, side - s.wall / 2, s.along, s.wall],
    [-(half - s.wall / 2), 0, s.wall, s.across - 2 * s.wall], [half - s.wall / 2, 0, s.wall, s.across - 2 * s.wall],
  ]) {
    const [x, z] = bedPoint(along, across, s);
    kit.box(x, base, z, length, width, top - base, hd, concrete, { top: concreteTop });
  }
  const inner = [bedPoint(-half + s.wall, -side + s.wall, s), bedPoint(-half + s.wall, side - s.wall, s), bedPoint(half - s.wall, side - s.wall, s), bedPoint(half - s.wall, -side + s.wall, s)];
  kit.prism(inner, base, g0 + s.mulch, mulch);
  for (const [along, across, r] of [[-2.55, -0.95, .34], [-1.9, -1.1, .28], [2.55, -0.9, .36], [2.6, 0.95, .3], [0.2, -1.15, .26], [-2.6, 0.9, .27]]) {
    const [x, z] = bedPoint(along, across, s);
    kit.ball(x, g0 + s.mulch + r * 0.35, z, r, along > 0 ? shrub : shrubDark, 0.62, 1);
  }
  // Low iron hoop fence on the inner edge of the wall top: a bottom rail and linked hoops.
  const fenceY = top + 0.015, inset = s.wall - 0.04;
  const fence = [bedPoint(-half + inset, -side + inset, s), bedPoint(-half + inset, side - inset, s), bedPoint(half - inset, side - inset, s), bedPoint(half - inset, -side + inset, s)];
  for (let i = 0; i < 4; i++) {
    const a = fence[i], b = fence[(i + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
    kit.rod([a[0], fenceY + 0.02, a[1]], [b[0], fenceY + 0.02, b[1]], 0.012, iron, 4);
    const n = Math.max(1, Math.round(len / 0.19)), r = 0.095;
    for (let k = 0; k < n; k++) {
      const cx = a[0] + dx * (k + 0.5) * len / n, cz = a[1] + dz * (k + 0.5) * len / n, cy = fenceY + 0.03 + r;
      let prev = null;
      for (let j = 0; j <= 6; j++) {
        const t = (j / 6) * Math.PI * 2, p = [cx + dx * Math.cos(t) * r, cy + Math.sin(t) * r, cz + dz * Math.cos(t) * r];
        if (prev) kit.rod(prev, p, 0.008, iron, 3);
        prev = p;
      }
    }
  }
  // Plinth with a wave relief on both faces, on the mulch.
  const [p0, p1] = s.plinth, py0 = g0 + s.mulch - 0.04, py1 = g0 + s.mulch + s.plinthHeight;
  {
    const [x, z] = bedPoint((p0 + p1) / 2, s.signAcross, s);
    kit.box(x, py0, z, p1 - p0, s.plinthDepth, py1 - py0, hd, plinthWhite);
  }
  for (const face of [-1, 1]) for (const [lift, amp] of [[0.24, 0.035], [0.31, 0.03]]) {
    let prev = null;
    for (let k = 0; k <= 36; k++) {
      const along = p0 + 0.08 + (p1 - p0 - 0.16) * k / 36;
      const [x, z] = bedPoint(along, s.signAcross + face * (s.plinthDepth / 2 + 0.006), s);
      const p = [x, py0 + 0.04 + lift + Math.sin(along * 7.4 + lift * 9) * amp, z];
      if (prev) kit.rod(prev, p, 0.009, relief, 3);
      prev = p;
    }
  }
  // Two timber posts at the south end, bound with rope.
  const panelBottom = py1, panelTop = panelBottom + s.panelHeight;
  for (const along of s.posts) {
    const [x, z] = bedPoint(along, s.signAcross, s);
    kit.cylinder(x, g0 + s.mulch - 0.05, z, s.postRadius, s.postTop + 0.05, timber, 10, false);
    kit.cylinder(x, g0 + s.mulch + s.postTop - 0.001, z, s.postRadius * 0.98, 0.02, timberEnd, 10);
    for (const h of [panelBottom + 0.14, panelBottom + 0.95]) kit.cylinder(x, h - 0.06, z, s.postRadius + 0.025, 0.12, rope, 10, false);
  }
  {
    // The rope crosses between the two posts at both bands.
    const [ax, az] = bedPoint(s.posts[0], s.signAcross, s), [bx, bz] = bedPoint(s.posts[1], s.signAcross, s);
    for (const h of [panelBottom + 0.14, panelBottom + 0.95]) for (const off of [-1, 1]) {
      const ex = s.axis[1] * off * s.postRadius, ez = -s.axis[0] * off * s.postRadius;
      kit.rod([ax + ex, h, az + ez], [bx + ex, h, bz + ez], 0.03, rope, 5);
    }
  }
  // The two-sided panel: a box whose +z and -z faces carry the name.
  const texture = panelTexture(s);
  const edge = new T.MeshStandardMaterial({ color: 0x5a4d3b, roughness: 0.7, metalness: 0.15 });
  const face = new T.MeshStandardMaterial({ map: texture, color: texture ? 0xffffff : 0x7a6a52, roughness: 0.62, metalness: 0.05 });
  const length = s.panel[1] - s.panel[0];
  const panel = new T.Mesh(new T.BoxGeometry(length, s.panelHeight, s.panelDepth), [edge, edge, edge, edge, face, face]);
  const [cx, cz] = bedPoint((s.panel[0] + s.panel[1]) / 2, s.signAcross, s);
  panel.position.set(cx, (panelBottom + panelTop) / 2, cz);
  panel.rotation.y = Math.atan2(-s.axis[1], s.axis[0]);
  panel.castShadow = panel.receiveShadow = true;
  panel.name = 'San Francisco Maritime National Historical Park entrance sign';
  group.add(panel);
  // Collision: the bed's outline as circles, like the site's fences.
  const ring = bedRing(s), box = ring.reduce((b, [x, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)], [Infinity, Infinity, -Infinity, -Infinity]);
  function nearby(p) {
    if (p.x < box[0] - 5 || p.x > box[2] + 5 || p.z < box[1] - 5 || p.z > box[3] + 5) return [];
    const out = [];
    for (let i = 0; i < 4; i++) {
      const a = ring[i], b = ring[(i + 1) % 4], dx = b[0] - a[0], dz = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / (dx * dx + dz * dz)));
      out.push({ x: a[0] + t * dx, z: a[1] + t * dz, r: 0.12, person: false });
    }
    // Inside the bed (a walker dropped there): the sign itself.
    const [sx, sz] = bedPoint((s.panel[0] + s.posts[1]) / 2, s.signAcross, s);
    out.push({ x: sx, z: sz, r: 0.3, person: false });
    return out;
  }
  return { panel, ring, nearby };
}
