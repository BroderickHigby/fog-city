// A race fan as an instanced figure: the stand-in while the skinned bodies load, and everyone past
// the nearest few. It draws into the park-life Figures meshes (same geometry, material and draw calls
// as Figures.person), with a clothed person's outline in place of the jointed-doll one: sleeves and
// trouser legs of an adult's width that meet at the elbow and knee with no ball standing proud, a
// shoulder inside the sleeve, a flat hand in line with the forearm, and a neck as wide as a neck.
// No new mesh, texture or shader: at most 11 limbs and 8 balls a person, the budget Figures allots.
//
// The few fans nearest the camera are drawn with `detail` (fans-view.js keeps the count inside the
// same instance capacity): a shoulder line from the neck out to each arm, so a raised arm grows from
// a shoulder and not from a knob beside the chest; a short sleeve that ends above the elbow and
// shorts that end above the knee, so no skin-coloured ball caps a cloth tube.
//
// dressFigures gives the fans' own Figures smooth-shaded shells, a face and long hair that hangs
// behind the head. Same meshes, material and draw calls; nothing is fetched.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const REF_H = 1.72;
/** Limb instances a detailed fan can take (neck, 2 shoulder lines, 6 arm, 6 leg), and a plain one. */
export const DETAIL_LIMBS = 15, PLAIN_LIMBS = 9;
/** How many of `budget` fans can be detailed inside a Figures of that capacity (11 limbs a person). */
export const detailCount = (budget) => Math.max(0, Math.floor((budget * 11 - budget * PLAIN_LIMBS) / (DETAIL_LIMBS - PLAIN_LIMBS)) - 4);

const tint = (g, rgb) => {
  const n = g.getAttribute('position').count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set(rgb, i * 3);
  g.setAttribute('color', new T.BufferAttribute(c, 3));
  return g;
};
const plain = (g) => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k); return g; };
const merge = (parts) => { const g = mergeGeometries(parts.map(plain)); g.computeBoundingSphere(); return g; };

// A shell of stacked oval rings [y, half width, half depth, z offset], smooth across its facets.
function shell(rings, seg = 14) {
  rings = [...rings].sort((a, b) => a[0] - b[0]);
  const pos = [], index = [];
  for (const [y, w, d, o = 0] of rings) for (let k = 0; k < seg; k++) { const a = (k / seg) * Math.PI * 2; pos.push(Math.sin(a) * w, y, Math.cos(a) * d + o); }
  for (let r = 1; r < rings.length; r++) for (let k = 0; k < seg; k++) {
    const a = (r - 1) * seg + k, b = (r - 1) * seg + (k + 1) % seg, c = r * seg + (k + 1) % seg, e = r * seg + k;
    index.push(a, b, c, a, c, e);
  }
  const side = new T.BufferGeometry();
  side.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  side.setIndex(index);
  side.computeVertexNormals();
  const caps = [];
  for (const [i, up] of [[0, false], [rings.length - 1, true]]) {
    const [y, w, d, o = 0] = rings[i];
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
      const p0 = [Math.sin(a0) * w, y, Math.cos(a0) * d + o], p1 = [Math.sin(a1) * w, y, Math.cos(a1) * d + o];
      caps.push(0, y, o, ...(up ? p0 : p1), ...(up ? p1 : p0));
    }
  }
  const cap = new T.BufferGeometry();
  cap.setAttribute('position', new T.Float32BufferAttribute(caps, 3));
  cap.computeVertexNormals();
  return merge([tint(side, [1, 1, 1]), tint(cap, [1, 1, 1])]);
}
// The park figure's shells (figures.js TORSO, HIPS, SKIRT) with a rounded shoulder line.
// (the waist sits a centimetre inside the hips shell, tucked in, so the two never share a surface)
const TORSO = [[-.02, .138, .088], [.22, .126, .085], [.36, .132, .089], [.5, .158, .108, -.006], [.74, .178, .104], [.86, .18, .092, .008], [.93, .152, .08, .01], [.98, .092, .062, .01], [1, .056, .05, .01]];
const HIPS = [[-.13, .14, .1], [-.05, .165, .11], [.06, .162, .108], [.16, .142, .096]];
const SKIRT = [[.16, .15, .105], [.02, .19, .14], [-.28, .26, .21], [-.33, .27, .22]];

// A head on the unit sphere, face toward -z: a jaw narrower than the skull, eyes set in a shaded
// socket at mid height, and a mouth and brows a shade off the skin instead of black and brown bars.
function head() {
  const skull = new T.SphereGeometry(1, 18, 14), p = skull.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), t = Math.max(0, -y);
    p.setXYZ(i, x * (1 - .24 * t * t), y, z > 0 ? z * (1 - .3 * t) : z * (1 - .06 * t));
  }
  skull.computeVertexNormals();
  const blob = (r, sx, sy, sz, x, y, z, rgb) => tint(new T.SphereGeometry(r, 8, 6).scale(sx, sy, sz).translate(x, y, z), rgb);
  const bar = (w, h, x, y, z, tilt, rgb) => tint(new T.BoxGeometry(w, h, .06).rotateZ(tilt).translate(x, y, z), rgb);
  const parts = [tint(skull, [1, 1, 1])];
  for (const e of [-1, 1]) {
    parts.push(blob(.17, 1.1, .72, .22, e * .31, .05, -.925, [.8, .73, .7]));   // socket
    parts.push(blob(.075, 1.2, .8, .4, e * .31, .04, -.95, [.09, .07, .07]));   // eye
    parts.push(bar(.25, .04, e * .31, .2, -.935, e * -.1, [.42, .36, .33]));    // brow
    parts.push(blob(.2, .45, 1, .75, e * .97, .0, .06, [.93, .88, .86]));       // ear
  }
  parts.push(blob(.15, .62, 1.15, .8, 0, -.16, -.985, [.95, .9, .88]));         // nose
  parts.push(bar(.27, .042, 0, -.5, -.835, 0, [.74, .45, .42]));                // mouth
  return merge(parts);
}

// Long hair: the short cap (as figures.js cuts it: high at the brow, low at the nape) and a fall
// behind the head to the shoulders. figures.js hangs that fall in front of the face, like a beard.
function longHair() {
  const s = new T.SphereGeometry(1.09, 14, 10).toNonIndexed(), p = s.getAttribute('position'), keep = [];
  const line = (x, z) => { const front = Math.max(0, -z); return -.45 + .85 * front * front - .05 * Math.abs(x); };
  for (let i = 0; i < p.count; i += 3) {
    let ok = true;
    for (let k = 0; k < 3; k++) if (p.getY(i + k) < line(p.getX(i + k), p.getZ(i + k))) ok = false;
    if (ok) for (let k = 0; k < 3; k++) keep.push(p.getX(i + k), p.getY(i + k), p.getZ(i + k));
  }
  const cap = new T.BufferGeometry();
  cap.setAttribute('position', new T.Float32BufferAttribute(keep, 3));
  cap.computeVertexNormals();
  const arc = Math.PI - .5;
  const fall = new T.CylinderGeometry(1.02, .98, 1.7, 12, 1, true, -arc / 2, arc).translate(0, -.95, .08);
  return merge([tint(cap, [1, 1, 1]), tint(fall, [1, 1, 1])]);
}

/** Give a fan-owned Figures its smooth shells, face and long hair. Same meshes and material. */
export function dressFigures(figures) {
  const swap = (key, geometry) => { const mesh = figures.m[key].mesh; mesh.geometry.dispose(); mesh.geometry = geometry; };
  swap('torso', shell(TORSO)); swap('hips', shell(HIPS, 12)); swap('skirt', shell(SKIRT, 14));
  swap('head', head()); swap('hair1', longHair());
  return figures;
}

// A sleeve or trouser leg from A to B, `r` wide at A. Figures.limb builds a mirrored basis (its Z is
// u x X, so X, Y, Z is left-handed): the instance draws inside out, and what shows is the far wall of
// the open tube, lit from the wrong side and narrower than the joint balls that plug its ends. That
// hollow limb between two solid balls is most of the jointed-doll look. Same mesh here, right-handed.
function limb(figures, A, B, r, color) {
  const yx = B[0] - A[0], yy = B[1] - A[1], yz = B[2] - A[2], l = Math.hypot(yx, yy, yz) || 1e-4;
  const ux = yx / l, uy = yy / l, uz = yz / l;
  let rx = 0, ry = 1;
  if (Math.abs(uy) > .9) { rx = 1; ry = 0; }
  // X = normalize(u x ref) with ref = (rx, ry, 0); Z = X x u.
  let xx = -uz * ry, xy = uz * rx, xz = ux * ry - uy * rx;
  const xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
  const zx = xy * uz - xz * uy, zy = xz * ux - xx * uz, zz = xx * uy - xy * ux;
  figures.put('limb', [xx * r, xy * r, xz * r], [yx, yy, yz], [zx * r, zy * r, zz * r], A, color);
}

/**
 * Draw a solved fan. root: [x, y, z] world, heading, j: rig joints, d: dims, look (figures.js lookFor).
 * detail: one of the nearest fans (up to DETAIL_LIMBS limbs; the extra ones are written last).
 */
export function drawFan(figures, root, heading, j, d, look, detail = false) {
  const c = Math.cos(heading), s = Math.sin(heading), [wx, wy, wz] = root;
  const W = (v) => [wx + v[0] * c - v[2] * s, wy + v[1], wz + v[0] * s + v[2] * c];
  const Wd = (x, y, z) => [x * c - z * s, y, x * s + z * c];
  const col = (R, k) => Wd(R[k], R[3 + k], R[6 + k]);
  const k = d.H / REF_H, g = d.girth * k;
  const { Rp, Rc, Rh } = j;
  // Torso and hips: the shared shells, a little fuller front to back than the park figure's.
  const P = W(j.P);
  figures.framed('torso', col(Rc, 0), col(Rc, 1), col(Rc, 2), [g * 1.04, d.torso, g * 1.12], P, look.torso);
  figures.framed(look.skirt ? 'skirt' : 'hips', col(Rp, 0), col(Rp, 1), col(Rp, 2), [g * 1.04, k, g * 1.1], P, look.pants);
  if (look.skirt) figures.framed('hips', col(Rp, 0), col(Rp, 1), col(Rp, 2), [g * .95, k * .9, g * .95], P, look.pants);
  // Neck and head.
  const neck = W(j.neck), head = W(j.head);
  limb(figures, neck, head, .058 * g, look.skin);
  const hs = [d.headR * .9, d.headR * 1.04, d.headR * .98];
  const hx = col(Rh, 0), hy = col(Rh, 1), hz = col(Rh, 2);
  figures.framed('head', hx, hy, hz, hs, head, look.skin);
  if (look.print) {
    // The printed outfits' big hair, as the skinned body wears it: above the brow, not over the eyes.
    const r = d.headR * 1.22;
    figures.framed('hair0', hx, hy, hz, [r, r * 1.06, r], head.map((v, i) => v + .052 * k * hy[i] + .03 * k * hz[i]), look.hair);
  } else if (look.style < 3) figures.framed('hair' + look.style, hx, hy, hz, hs, head, look.hair);
  else figures.framed('hair0', hx, hy, hz, hs, head, look.hair);
  // Arms. The limb mesh is 1.0 wide at its start and 0.82 at its end, so each next piece starts at
  // the width the last one ended with and the joint ball sits flush inside both.
  const cuff = look.shortSleeve ? look.skin : look.sleeve;
  const extra = [], part = (A, B, t) => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t];
  for (const [sh, el, wr] of [[j.shL, j.elL, j.wrL], [j.shR, j.elR, j.wrR]]) {
    const S = W(sh), E = W(el), Wr = W(wr);
    const upper = .058 * g, fore = look.shortSleeve ? .041 * g : .048 * g;
    if (detail) {
      // The shoulder line: cloth from the arm's root in to the base of the neck.
      extra.push([S, part(S, [neck[0], neck[1] - .035 * k, neck[2]], .8), upper * .92, look.torso]);
      // A short sleeve ends above the elbow; the bare arm comes out of it.
      if (look.shortSleeve) extra.push([part(S, E, .5), E, upper * .8, look.skin]);
    }
    limb(figures, S, detail && look.shortSleeve ? part(S, E, .58) : E, upper, look.sleeve);
    limb(figures, E, Wr, fore, cuff);
    figures.ball(S, upper * 1.02, look.sleeve);
    figures.ball(E, (detail && look.shortSleeve ? upper * .66 : Math.min(upper * .82, fore)) * 1.0, cuff);
    // The hand: a flat palm and fingers along the forearm, not a ball on a stick.
    let ax = Wr[0] - E[0], ay = Wr[1] - E[1], az = Wr[2] - E[2];
    const al = Math.hypot(ax, ay, az) || 1; ax /= al; ay /= al; az /= al;
    // (palm faces the body's front: X across the palm is the forearm crossed with the chest's forward)
    const f = col(Rc, 2);
    let px = ay * f[2] - az * f[1], py = az * f[0] - ax * f[2], pz = ax * f[1] - ay * f[0];
    const pl = Math.hypot(px, py, pz);
    if (pl < 1e-3) { px = c; py = 0; pz = s; } else { px /= pl; py /= pl; pz /= pl; }
    const nx = py * az - pz * ay, ny = pz * ax - px * az, nz = px * ay - py * ax;
    const reach = .075 * k;
    figures.ballFramed([Wr[0] + ax * reach, Wr[1] + ay * reach, Wr[2] + az * reach],
      [px, py, pz], [ax, ay, az], [nx, ny, nz], [.043 * k, .092 * k, .024 * k], look.skin);
  }
  // Legs: trouser legs fall straight from a full thigh; bare legs keep a calf and a slim ankle.
  const bare = look.shorts || look.skirt;
  const shin = bare ? look.skin : look.pants;
  for (const [hip, kn, an, toe] of [[j.hipL, j.knL, j.anL, j.toL], [j.hipR, j.knR, j.anR, j.toR]]) {
    const H = W(hip), K = W(kn), A = W(an), To = W(toe);
    const thigh = .09 * g, calf = bare ? .058 * g : .072 * g;
    // Shorts end above the knee; the bare leg comes out of them.
    const hem = detail && look.shorts && !look.skirt;
    if (hem) extra.push([part(H, K, .55), K, thigh * .74, look.skin]);
    limb(figures, H, hem ? part(H, K, .64) : K, thigh, look.skirt ? look.skin : look.pants);
    limb(figures, K, A, calf, shin);
    figures.ball(K, Math.min(thigh * .82, calf) * (bare ? 1.02 : .98), look.shorts && !look.skirt ? look.skin : shin);
    // Shoe: from the ankle toward the toe, as Figures.person places it.
    let fx = To[0] - A[0], fy = To[1] - A[1], fz = To[2] - A[2];
    const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
    const Z = [-fx, -fy, -fz];
    let ux = 0, uy = 1, uz = 0; const dd = uy * Z[1]; ux -= Z[0] * dd; uy -= Z[1] * dd; uz -= Z[2] * dd;
    const ul = Math.hypot(ux, uy, uz) || 1; const Y = [ux / ul, uy / ul, uz / ul];
    const X = [Y[1] * Z[2] - Y[2] * Z[1], Y[2] * Z[0] - Y[0] * Z[2], Y[0] * Z[1] - Y[1] * Z[0]];
    const base = [A[0] - Y[0] * d.ankleY * .95 + fx * .06 * k, A[1] - Y[1] * d.ankleY * .95 + fy * .06 * k, A[2] - Y[2] * d.ankleY * .95 + fz * .06 * k];
    figures.framed(look.skates ? 'skate' : 'shoe', X, Y, Z, [k * 1.08, k, k * (d.footLen / .258)], base, look.shoes);
  }
  for (const [A, B, r, color] of extra) limb(figures, A, B, r, color);
}
