// Small props for park-life groups: drums, hoops, a picnic blanket, frisbees, juggling balls, a kite
// and its string, bubbles, headphones, laptops, an easel with a hockey-stick chart, strollers and
// more. One instanced draw per prop type, all procedural geometry with vertex colours; nothing is
// branded. Props are placed in a group's frame or attached to a person's hand or head.
import * as T from 'three';
import { BAND_HEIGHT, SHELL_EDGE } from './headphones.js';
import { musicProps, MUSIC_TINTS } from '../street-music/props.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const col = (hex) => { const c = new T.Color(hex); return [c.r, c.g, c.b]; };
function paint(g, rgb) {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  if (!g.getAttribute('uv')) g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
  const n = g.getAttribute('position').count, c = new Float32Array(n * 3);
  const f = typeof rgb === 'function' ? rgb : () => rgb;
  const p = g.getAttribute('position');
  for (let i = 0; i < n; i++) { const v = f(p.getX(i), p.getY(i), p.getZ(i), i); c[i * 3] = v[0]; c[i * 3 + 1] = v[1]; c[i * 3 + 2] = v[2]; }
  g.setAttribute('color', new T.BufferAttribute(c, 3));
  return g;
}
const merge = (parts) => { const g = mergeGeometries(parts); g.computeBoundingSphere(); return g; };
const box = (w, h, d, x, y, z, c) => paint(new T.BoxGeometry(w, h, d).translate(x, y, z), col(c));
const cyl = (r0, r1, h, x, y, z, c, seg = 12) => paint(new T.CylinderGeometry(r0, r1, h, seg).translate(x, y, z), col(c));
const WHITE = [1, 1, 1];

function djembe() {
  const pts = [[0.001, 0], [0.12, 0], [0.1, 0.06], [0.075, 0.2], [0.08, 0.3], [0.15, 0.42], [0.165, 0.52], [0.16, 0.6], [0.001, 0.6]].map(([r, y]) => new T.Vector2(r, y));
  const wood = col(0x8a4f26), skin = col(0xe6d3a8), rope = col(0x9a2a24);
  const body = paint(new T.LatheGeometry(pts, 16), (x, y) => (y > 0.595 ? skin : y > 0.36 && y < 0.5 && Math.floor(y * 60) % 2 ? rope : wood));
  return merge([body]);
}
function blanket() {
  const parts = [], nx = 8, nz = 6, w = 2.2, d = 1.7;
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) parts.push(box(w / nx, 0.012, d / nz, -w / 2 + (i + 0.5) * w / nx, 0.008, -d / 2 + (k + 0.5) * d / nz, (i + k) % 2 ? 0xc8352e : 0xf2ede4));
  return merge(parts);
}
function basket() {
  return merge([box(0.42, 0.2, 0.28, 0, 0.1, 0, 0x9a7240), box(0.44, 0.03, 0.3, 0, 0.21, 0, 0x7a5530), paint(new T.TorusGeometry(0.15, 0.012, 6, 16, Math.PI).translate(0, 0.21, 0), col(0x7a5530)), box(0.3, 0.02, 0.18, 0.02, 0.225, 0, 0xc8352e)]);
}
function plate() {
  return merge([cyl(0.13, 0.11, 0.015, 0, 0.008, 0, 0xffffff, 16), paint(new T.IcosahedronGeometry(0.035, 0).translate(0.03, 0.03, 0.02), col(0xd9a03a)), paint(new T.IcosahedronGeometry(0.03, 0).translate(-0.04, 0.027, -0.01), col(0x6a9a3a)), paint(new T.IcosahedronGeometry(0.028, 0).translate(0.0, 0.027, -0.05), col(0xc8352e))]);
}
function easelFrame() {
  const leg = (x, z, rx) => paint(new T.BoxGeometry(0.035, 1.75, 0.035).rotateX(rx).translate(x, 0.86, z), col(0x6a4a30));
  const back = paint(new T.BoxGeometry(0.9, 0.7, 0.012).translate(0, 1.2, -0.006).rotateX(-0.1), col(0xcfc6b6));
  return merge([leg(-0.38, -0.08, -0.1), leg(0.38, -0.08, -0.1), leg(0, 0.32, 0.32), box(0.9, 0.04, 0.08, 0, 0.82, -0.04, 0x6a4a30), back]);
}
function chartTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 256; c.height = 200;
  const x = c.getContext('2d');
  x.fillStyle = '#fbfbf7'; x.fillRect(0, 0, 256, 200);
  x.strokeStyle = '#333'; x.lineWidth = 4; x.beginPath(); x.moveTo(30, 20); x.lineTo(30, 175); x.lineTo(240, 175); x.stroke();
  x.strokeStyle = '#2f9d4a'; x.lineWidth = 7; x.beginPath(); x.moveTo(34, 168);
  for (let i = 0; i <= 40; i++) { const u = i / 40; x.lineTo(34 + u * 196, 168 - 6 * u - 140 * Math.pow(u, 7)); }
  x.stroke();
  x.fillStyle = '#2f9d4a'; x.beginPath(); x.moveTo(226, 14); x.lineTo(242, 36); x.lineTo(212, 32); x.fill();
  x.fillStyle = '#c8352e'; x.font = 'bold 30px sans-serif'; x.fillText('TAM $4T', 52, 60);
  x.fillStyle = '#555'; x.font = '16px sans-serif'; x.fillText('Q1   Q2   Q3   Q4  ...', 40, 195);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function laptop() {
  const screen = paint(new T.BoxGeometry(0.33, 0.22, 0.012).translate(0, 0.11, 0).rotateX(-0.35).translate(0, 0.012, 0.11), (x, y, z) => (z < 0.1 + 0.11 * 0 && y > 0.03 ? col(0x9fc7ff) : col(0xb9bcc2)));
  return merge([box(0.33, 0.018, 0.23, 0, 0.009, 0, 0xb9bcc2), screen]);
}
// The cushioned shells and crown take light from the scene. Only the
// channel rings and level bars glow, using one tint per dancer.
function headphoneShells() {
  const parts = [];
  for (const side of [-1, 1]) {
    const lathe = (profile, colour) => {
      const points = profile.map(([x, r]) => new T.Vector2(r, x));
      const shape = new T.LatheGeometry(points, 20).rotateZ(-side * Math.PI / 2).scale(1, 1.12, 1);
      parts.push(paint(shape, col(colour)));
    };
    lathe([[.056,.021], [.063,.037], [.079,.044], [.093,.044], [.101,.04]], 0x19191c);
    lathe([[.099,.038], [.101,.043], [.106,.043], [.108,.042]], 0x686972);
    lathe([[.107,.042], [.117,.041], [.124,.037], [SHELL_EDGE,.031], [SHELL_EDGE,0]], 0x25252c);
    parts.push(box(.016, .037, .022, .11 * side, .045, 0, 0x363740));
  }
  return merge(parts);
}
function headphoneBand() {
  const arc = new T.TorusGeometry(1, .068, 8, 24, Math.PI)
    .scale(.11, BAND_HEIGHT - .028, .205).translate(0, .028, 0);
  return paint(arc, col(0x22232a));
}
function headphones() {
  const parts = [];
  for (const side of [-1, 1]) {
    const x = SHELL_EDGE * side;
    parts.push(paint(new T.TorusGeometry(.033, .004, 6, 24).rotateY(Math.PI / 2).scale(1, 1.12, 1).translate(x, 0, 0), WHITE));
    for (const slot of [-1, 0, 1]) parts.push(box(.002, slot ? .015 : .028, .004, x * 1.01, 0, slot * .009, 0xffffff));
  }
  return merge(parts);
}
function headset() { return merge([box(0.19, 0.1, 0.11, 0, 0.0, -0.09, 0xf0f0f0), box(0.17, 0.07, 0.01, 0, 0.0, -0.148, 0x151515), box(0.02, 0.03, 0.22, -0.1, 0.01, 0.0, 0x333333), box(0.02, 0.03, 0.22, 0.1, 0.01, 0.0, 0x333333)]); }
function kite() {
  const g = new T.BufferGeometry();
  const v = [0, 0.62, 0, -0.45, 0.1, 0, 0, -0.55, 0, 0, 0.62, 0, 0, -0.55, 0, 0.45, 0.1, 0];
  g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); g.computeVertexNormals();
  const sail = paint(g, (x) => (x < -0.01 ? col(0xe23b3b) : col(0xf4c430)));
  return merge([sail, box(0.012, 1.17, 0.012, 0, 0.035, 0.01, 0x5a4020), box(0.9, 0.012, 0.012, 0, 0.1, 0.01, 0x5a4020)]);
}
function kiteTail() {
  const parts = [box(0.015, 2.6, 0.004, 0, 1.3, 0, 0xf2ede4)];
  for (let i = 0; i < 5; i++) parts.push(box(0.16, 0.05, 0.004, 0, 0.3 + i * 0.5, 0, [0xe23b3b, 0x2f6fb3, 0xf4c430, 0x3f9b6b, 0xe57aa1][i]));
  return merge(parts);
}
function wand() { return merge([box(0.02, 0.62, 0.02, -0.05, 0.31, 0, 0x7a5530), box(0.02, 0.62, 0.02, 0.05, 0.31, 0, 0x7a5530), paint(new T.TorusGeometry(0.22, 0.008, 5, 20).rotateY(Math.PI / 2).translate(0, 0.84, 0), col(0xdddddd))]); }
function basketballGeo() {
  return merge([paint(new T.IcosahedronGeometry(0.12, 2), (x, y, z) => (Math.abs(y) < 0.008 || Math.abs(x) < 0.008 || Math.abs(Math.hypot(x, y) - 0.085) < 0.006 ? col(0x2a1a10) : col(0xd8641e)))]);
}
function stroller() {
  const fab = WHITE, tube = 0x2a2a2a;
  const wheel = (x, y, z, r) => paint(new T.TorusGeometry(r, 0.025, 6, 16).rotateY(Math.PI / 2).translate(x, y, z), col(0x1a1a1a));
  const hub = (x, y, z) => cyl(0.03, 0.03, 0.06, 0, 0, 0, 0x888888).rotateZ(Math.PI / 2).translate(x, y, z);
  const seat = paint(new T.BoxGeometry(0.42, 0.42, 0.55).translate(0, 0.52, 0.05), fab);
  const canopy = paint(new T.CylinderGeometry(0.24, 0.24, 0.44, 12, 1, true, -Math.PI / 2, Math.PI).rotateZ(Math.PI / 2).translate(0, 0.78, 0.18), fab);
  const kidHead = paint(new T.IcosahedronGeometry(0.085, 1).translate(0, 0.8, -0.05), col(0xe0ac82));
  const kidHat = paint(new T.SphereGeometry(0.09, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.83, -0.05), col(0x3a7bff));
  const bar = paint(new T.BoxGeometry(0.5, 0.03, 0.03).translate(0, 1.02, 0.62), col(tube));
  const frameL = paint(new T.BoxGeometry(0.025, 0.025, 1.25).rotateX(0.62).translate(-0.22, 0.62, 0.18), col(tube));
  const frameR = paint(new T.BoxGeometry(0.025, 0.025, 1.25).rotateX(0.62).translate(0.22, 0.62, 0.18), col(tube));
  const front = paint(new T.BoxGeometry(0.025, 0.025, 0.55).rotateX(-0.5).translate(0, 0.32, -0.3), col(tube));
  return merge([seat, canopy, kidHead, kidHat, bar, frameL, frameR, front, wheel(-0.27, 0.25, 0.32, 0.25), wheel(0.27, 0.25, 0.32, 0.25), wheel(0, 0.19, -0.55, 0.19), hub(-0.27, 0.25, 0.32), hub(0.27, 0.25, 0.32)]);
}

// --- park-fun (2026-11-30): the bandshell band, picnic food, cameras and bikes ---------------------
// An acoustic guitar held across the body: the body faces -z, the neck runs out to the player's left (-x) and up.
function guitar() {
  const wood = 0xb4733a, dark = 0x3a2416;
  const bodyShape = (r, x, y) => paint(new T.CylinderGeometry(r, r, 0.1, 18).rotateX(Math.PI / 2).translate(x, y, 0), col(wood));
  const hole = paint(new T.CylinderGeometry(0.045, 0.045, 0.004, 14).rotateX(Math.PI / 2).translate(-0.06, 0.02, -0.052), col(0x120c08));
  const neck = paint(new T.BoxGeometry(0.5, 0.05, 0.03).translate(-0.4, 0.06, -0.02).rotateZ(0.32), col(dark));
  const head = paint(new T.BoxGeometry(0.12, 0.07, 0.03).translate(-0.7, 0.07, -0.02).rotateZ(0.32), col(dark));
  const strap = paint(new T.BoxGeometry(0.03, 0.62, 0.012).rotateZ(-0.6).translate(0.05, 0.3, 0.07), col(0x2a2a2a));
  return merge([bodyShape(0.17, 0.06, -0.02), bodyShape(0.13, -0.14, 0.03), hole, neck, head, strap]);
}
// A tenor saxophone, held in front: the bell low and forward, the neck up to the mouth.
function sax() {
  const brass = 0xd2a64a;
  const tube = paint(new T.CylinderGeometry(0.035, 0.05, 0.55, 10).translate(0, 0.0, 0).rotateX(0.18), col(brass));
  const bell = paint(new T.CylinderGeometry(0.085, 0.05, 0.16, 12).rotateX(-1.2).translate(0, -0.3, -0.12), col(brass));
  const crook = paint(new T.CylinderGeometry(0.014, 0.02, 0.2, 8).rotateX(-0.9).translate(0, 0.33, -0.05), col(brass));
  return merge([tube, bell, crook]);
}
function micStand() {
  return merge([cyl(0.16, 0.18, 0.02, 0, 0.01, 0, 0x1a1a1a, 14), cyl(0.012, 0.012, 1.5, 0, 0.76, 0, 0x222222, 6), paint(new T.CylinderGeometry(0.008, 0.008, 0.28, 6).rotateX(-1.1).translate(0, 1.56, 0.11), col(0x222222)), paint(new T.IcosahedronGeometry(0.035, 1).scale(1, 1.4, 1).translate(0, 1.62, 0.22), col(0x555555))]);
}
function drumKit() {
  const shell = 0xb0202a, chrome = 0xc9c9c9, head = 0xf2f0ea;
  const drum = (r, h, x, y, z, rx = 0) => [paint(new T.CylinderGeometry(r, r, h, 16).rotateX(rx).translate(x, y, z), col(shell)), paint(new T.CylinderGeometry(r * 0.98, r * 0.98, 0.006, 16).rotateX(rx).translate(x, y + (rx ? 0 : h / 2), z), col(head))];
  const cymbal = (x, y, z) => [paint(new T.CylinderGeometry(0.2, 0.2, 0.006, 16).translate(x, y, z), col(0xd8b24a)), cyl(0.008, 0.008, y, x, y / 2, z, chrome, 5)];
  return merge([
    paint(new T.CylinderGeometry(0.28, 0.28, 0.42, 18).rotateX(Math.PI / 2).translate(0, 0.3, -0.35), col(shell)), // kick drum, facing out
    paint(new T.CylinderGeometry(0.27, 0.27, 0.01, 18).rotateX(Math.PI / 2).translate(0, 0.3, -0.57), col(head)),
    ...drum(0.18, 0.14, -0.28, 0.62, -0.05), // snare
    ...drum(0.14, 0.18, -0.12, 0.78, -0.3), ...drum(0.15, 0.18, 0.14, 0.78, -0.3), // toms
    ...drum(0.2, 0.36, 0.42, 0.42, 0.0), // floor tom
    cyl(0.006, 0.006, 0.62, -0.28, 0.31, -0.05, chrome, 5),
    ...cymbal(-0.5, 1.15, -0.25), ...cymbal(0.45, 1.2, -0.38), ...cymbal(-0.45, 0.85, 0.05),
  ]);
}
const amp = () => merge([box(0.6, 0.5, 0.3, 0, 0.25, 0, 0x1c1c1c), box(0.52, 0.34, 0.01, 0, 0.22, -0.152, 0x3a3a3a), box(0.56, 0.06, 0.01, 0, 0.44, -0.152, 0xc8b88a)]);
const bottle = () => merge([cyl(0.035, 0.035, 0.2, 0, 0.1, 0, 0x2f5a2a, 10), cyl(0.012, 0.03, 0.08, 0, 0.24, 0, 0x2f5a2a, 8), cyl(0.036, 0.036, 0.07, 0, 0.11, 0, 0xefe6cf, 10)]);
const sandwich = () => merge([box(0.12, 0.022, 0.08, 0, 0, 0, 0xdcb06a), box(0.125, 0.014, 0.085, 0, 0.018, 0, 0x6aa03a), box(0.12, 0.022, 0.08, 0, 0.034, 0, 0xdcb06a)]);
function watermelon() {
  const rind = paint(new T.CylinderGeometry(0.16, 0.16, 0.05, 16, 1, false, 0, Math.PI).rotateX(Math.PI / 2).translate(0, 0, 0), (x, y) => (Math.hypot(x, y) > 0.14 ? col(0x2e7a32) : col(0xe8424a)));
  return merge([rind.translate(0, 0.025, 0).rotateX(-Math.PI / 2).translate(0, 0.025, 0)]);
}
const bowl = () => merge([cyl(0.13, 0.08, 0.07, 0, 0.035, 0, 0xf4efe6, 14), ...[[0.04, 0.02], [-0.05, 0.01], [0.0, -0.05], [-0.02, 0.05], [0.06, -0.04]].map(([x, z], i) => paint(new T.IcosahedronGeometry(0.03, 0).translate(x, 0.08, z), col(i % 2 ? 0xd8283a : 0xf0b02a)))]);
const TWO_PI = Math.PI * 2;
// A camera held to the face (lens toward -z) and one on a tripod.
const cameraBody = (y) => [box(0.13, 0.09, 0.07, 0, y, 0, 0x1a1a1a), paint(new T.CylinderGeometry(0.034, 0.036, 0.09, 12).rotateX(Math.PI / 2).translate(0, y, -0.075), col(0x262626)), box(0.03, 0.02, 0.02, 0.04, y + 0.055, 0, 0x333333)];
const camera = () => merge(cameraBody(0));
function tripod() {
  const leg = (a) => paint(new T.BoxGeometry(0.018, 1.45, 0.018).translate(0, 0.72, 0).rotateZ(0.16).rotateY(a), col(0x2a2a2a));
  return merge([leg(0), leg(TWO_PI / 3), leg((2 * TWO_PI) / 3), ...cameraBody(1.47)]);
}
// A city bike standing on its wheels, front to -z: wheels 0.34 m, saddle 0.9 m, bars 1.0 m (scaled for a child).
function bike() {
  const frame = 0xffffff, tyre = 0x161616;
  const wheel = (z) => [paint(new T.TorusGeometry(0.33, 0.022, 6, 22).rotateY(Math.PI / 2).translate(0, 0.34, z), col(tyre)), cyl(0.004, 0.004, 0.64, 0, 0.34, z, 0xaaaaaa, 4).rotateX(0), cyl(0.035, 0.035, 0.05, 0, 0, 0, 0x888888, 8).rotateZ(Math.PI / 2).translate(0, 0.34, z)];
  const tube = (a, b, r = 0.018) => { const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dy, dz); const g = new T.CylinderGeometry(r, r, l, 6); g.translate(0, l / 2, 0); const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(dx / l, dy / l, dz / l)); g.applyQuaternion(q); g.translate(a[0], a[1], a[2]); return paint(g, WHITE); };
  const hub = [0, 0.34, 0.52], crank = [0, 0.3, 0.0], seat = [0, 0.86, 0.12], head = [0, 0.84, -0.42], front = [0, 0.34, -0.52];
  void frame;
  return merge([
    ...wheel(0.52), ...wheel(-0.52),
    tube(hub, crank), tube(crank, seat), tube(seat, hub), tube(crank, head, 0.022), tube(seat, head, 0.016), tube(head, front, 0.016),
    tube(head, [0, 1.0, -0.4], 0.014), paint(new T.BoxGeometry(0.5, 0.022, 0.022).translate(0, 1.0, -0.4), col(0x222222)),
    paint(new T.BoxGeometry(0.13, 0.04, 0.26).translate(0, 0.9, 0.14), col(0x1d1d1d)),
    paint(new T.BoxGeometry(0.06, 0.012, 0.36).translate(0, 0.3, 0), col(0x333333)),
    paint(new T.BoxGeometry(0.3, 0.2, 0.22).translate(0, 0.8, -0.58), col(0x7a5a3a)), // a front basket
  ]);
}


// The Mission (issue #725): a conga for the salsa drummer, a taco cart under a striped umbrella, and a taco.
function conga() {
  const pts = [[0.001, 0], [0.13, 0], [0.15, 0.25], [0.155, 0.45], [0.14, 0.68], [0.13, 0.74], [0.001, 0.74]].map(([r, y]) => new T.Vector2(r, y));
  const wood = col(0x9b4a1e), band = col(0xd9b04a), skin = col(0xeadbb6);
  return merge([paint(new T.LatheGeometry(pts, 16), (x, y) => (y > 0.735 ? skin : (y > 0.66 && y < 0.7) || (y > 0.05 && y < 0.09) ? band : wood))]);
}
function tacoCart() {
  const steel = 0xb9bec2, body = 0xff7a1a, trim = 0x18b8b0, tyre = 0x1f1f1f, parts = [];
  // the cart: 1.5 m long along x, 0.75 m deep, the griddle on top at 0.95 m
  parts.push(box(1.5, 0.62, 0.75, 0, 0.55, 0, body), box(1.52, 0.06, 0.77, 0, 0.88, 0, steel), box(1.52, 0.04, 0.77, 0, 0.25, 0, trim));
  parts.push(box(0.7, 0.03, 0.5, -0.3, 0.92, 0.05, 0x2b2b2b), box(0.5, 0.18, 0.4, 0.42, 1.0, 0.05, steel)); // griddle and the glass of fillings
  for (const [x, c] of [[0.3, 0xd7262e], [0.42, 0x3fc25a], [0.54, 0xf6efe0]]) parts.push(box(0.1, 0.03, 0.3, x, 1.1, 0.05, c));
  // a painted band on the customers' side (-z): a row of coloured diamonds
  for (let k = 0; k < 6; k++) parts.push(paint(new T.PlaneGeometry(0.16, 0.16).rotateZ(Math.PI / 4).rotateY(Math.PI).translate(-0.6 + k * 0.24, 0.55, -0.378), col([0xffd21f, 0xff3d8b, 0x18c7c0][k % 3])));
  for (const x of [-0.55, 0.55]) parts.push(paint(new T.CylinderGeometry(0.17, 0.17, 0.07, 14).rotateX(Math.PI / 2).translate(x, 0.17, -0.4), col(tyre)), paint(new T.CylinderGeometry(0.17, 0.17, 0.07, 14).rotateX(Math.PI / 2).translate(x, 0.17, 0.4), col(tyre)));
  parts.push(cyl(0.02, 0.02, 1.4, 0.68, 1.6, 0.25, 0x6b6b6b, 6));
  // the umbrella: eight panels in alternating colours, 1.0 m across the ribs
  const panels = [0xd7262e, 0xf6efe0, 0x1f8a46, 0xffd21f];
  for (let k = 0; k < 8; k++) {
    const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2, R = 1.0, top = 2.42, rim = 2.12, cx = 0.68, cz = 0.25;
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute([cx, top, cz, cx + Math.cos(a1) * R, rim, cz + Math.sin(a1) * R, cx + Math.cos(a0) * R, rim, cz + Math.sin(a0) * R], 3));
    g.computeVertexNormals();
    parts.push(paint(g, col(panels[k % 4])));
  }
  return merge(parts);
}
function taco() {
  const shell = paint(new T.CylinderGeometry(0.075, 0.075, 0.03, 12, 1, true, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI), col(0xe9b44c));
  const filling = box(0.12, 0.025, 0.02, 0, 0.005, 0, 0x5a9a3a);
  return merge([shell, filling]);
}
// --- the street acts (street-acts.mjs) ---
// An ice cream cart: a tub on two wheels with a counter, an umbrella on a pole and a handle. The customer stands at -z.
function cart() {
  const wheel = (x) => [paint(new T.TorusGeometry(0.27, 0.025, 6, 20).rotateY(Math.PI / 2).translate(x, 0.29, 0.12), col(0x1a1a1a)), box(0.02, 0.5, 0.02, x, 0.29, 0.12, 0xb9b9b9), box(0.02, 0.02, 0.5, x, 0.29, 0.12, 0xb9b9b9)];
  const top = new T.ConeGeometry(1.05, 0.36, 8, 1, true).translate(0, 2.28, 0), rim = new T.CylinderGeometry(1.05, 1.05, 0.12, 8, 1, true).translate(0, 2.05, 0);
  return merge([paint(new T.BoxGeometry(1.25, 0.58, 0.66).translate(0, 0.68, 0), WHITE), box(1.36, 0.05, 0.78, 0, 0.995, 0, 0xd9d4c8), box(1.27, 0.07, 0.67, 0, 0.44, 0, 0xf3efe6),
    ...[-0.38, 0, 0.38].map((x) => cyl(0.13, 0.13, 0.03, x, 1.035, 0.08, 0x8f979d, 14)), cyl(0.018, 0.018, 1.45, 0.52, 1.72, -0.2, 0xe8e8e8, 8).translate(-0.52, 0, 0.2),
    paint(top, WHITE), paint(rim, col(0xf6f1e4)), ...wheel(-0.68), ...wheel(0.68), box(0.04, 0.3, 0.04, -0.5, 0.2, -0.24, 0x333333), box(0.04, 0.3, 0.04, 0.5, 0.2, -0.24, 0x333333),
    box(1.1, 0.03, 0.03, 0, 0.93, 0.5, 0x333333), cyl(0.05, 0.035, 0.12, -0.52, 1.08, -0.24, 0xd6a058, 10), cyl(0.05, 0.035, 0.12, -0.4, 1.08, -0.24, 0xd6a058, 10)]);
}
// An open guitar case on the ground with a few notes and coins in it.
function guitarCase() {
  const half = (y, z, tilt) => [box(1.05, 0.04, 0.4, 0, y, z, 0x1b1715, tilt), box(0.96, 0.015, 0.33, 0, y + 0.028, z, 0x7a1f28, tilt)];
  return merge([...half(0.03, 0, 0), box(1.05, 0.38, 0.04, 0, 0.2, -0.22, 0x1b1715), box(0.96, 0.31, 0.012, 0, 0.2, -0.193, 0x7a1f28),
    ...[[-0.3, 0.05], [-0.05, -0.04], [0.2, 0.06], [0.32, -0.08]].map(([x, z]) => box(0.13, 0.006, 0.06, x, 0.07, z, 0x7f9a72))]);
}
// A guide's pennant on a stick, held up by its lower end.
const guideFlag = () => merge([box(0.016, 0.75, 0.016, 0, 0.32, 0, 0xdedede), paint(new T.BoxGeometry(0.36, 0.22, 0.008).translate(0.19, 0.58, 0), col(0xff7a1a))]);

// --- the silly people (silly.mjs) ---
/** A tube along `spine`, a function of u in 0..1 that gives [x, y, z, radius]; `rgb(u)` colors it. */
function tube(spine, rgb, rings = 14, seg = 10) {
  const curve = new T.CatmullRomCurve3(Array.from({ length: rings }, (_, i) => new T.Vector3(...spine(i / (rings - 1)))));
  const g = new T.TubeGeometry(curve, rings - 1, 1, seg), pos = g.getAttribute('position'), c = new T.Vector3();
  const tint = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const u = Math.floor(i / (seg + 1)) / (rings - 1), r = spine(u)[3], v = rgb(u);
    curve.getPointAt(u, c);
    pos.setXYZ(i, c.x + (pos.getX(i) - c.x) * r, c.y + (pos.getY(i) - c.y) * r, c.z + (pos.getZ(i) - c.z) * r);
    tint.set(v, i * 3);
  }
  g.setAttribute('color', new T.BufferAttribute(tint, 3)); g.computeVertexNormals();
  const flat = g.toNonIndexed(), kept = flat.getAttribute('color').array.slice(), out = paint(flat, WHITE);
  out.setAttribute('color', new T.BufferAttribute(kept, 3));
  return out;
}
const ball = (r, x, y, z, c, sx = 1, sy = 1, sz = 1) => paint(new T.SphereGeometry(r, 14, 10).scale(sx, sy, sz).translate(x, y, z), col(c));
const peel = (u) => (u < 0.05 ? col(0x5a4a22) : u > 0.93 ? col(0x6d6a2a) : col(0xf2c81e));
/** Four feet of foam banana, held overhead: its length along x, the ends up. */
const bigBanana = () => merge([tube((u) => { const a = (u - 0.5) * 1.7; return [0.8 * Math.sin(a), 0.62 * (1 - Math.cos(a)), 0, 0.135 * Math.pow(Math.sin(Math.PI * (0.06 + 0.88 * u)), 0.6)]; }, peel, 18, 7)]);
/** A banana to dance in: open for the face; the origin is at the knees. */
function bananaSuit() {
  const g = new T.CylinderGeometry(1, 1, 1, 22, 26, true), pos = g.getAttribute('position'), side = [];
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getY(i) + 0.5, r = 0.31 * Math.pow(Math.sin(Math.PI * (0.16 + 0.8 * u)), 0.55), bend = -0.3 * Math.max(0, u - 0.62) ** 1.6 * 2;
    side.push(u); pos.setXYZ(i, pos.getX(i) * r, -0.12 + 1.5 * u, pos.getZ(i) * r * 0.86 + bend);
  }
  const index = g.index.array, kept = [];
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]], y = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3, x = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3, z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    if (z < 0 && (x / 0.15) ** 2 + ((y - 0.87) / 0.19) ** 2 < 1) continue; // the hole for the face
    kept.push(a, b, c);
  }
  g.setIndex(kept); g.computeVertexNormals();
  return merge([paint(g, (x, y) => (y > 1.3 ? col(0x6d6a2a) : y < -0.08 ? col(0x5a4a22) : Math.abs(x) > 0.2 ? col(0xe0b012) : col(0xf4cd25)))]);
}
/** A rubber duck as long as an arm span; it looks along -z. */
const rubberDuck = () => merge([ball(0.36, 0, 0.27, 0.02, 0xf7d21c, 0.92, 0.72, 1.18), ball(0.2, 0, 0.66, -0.2, 0xf7d21c), ball(0.1, 0, 0.64, -0.42, 0xf07d1a, 1.05, 0.42, 1.1),
  ball(0.035, -0.1, 0.72, -0.355, 0x14110f), ball(0.035, 0.1, 0.72, -0.355, 0x14110f), ball(0.17, -0.3, 0.32, 0.06, 0xefc410, 0.35, 0.7, 1.2), ball(0.17, 0.3, 0.32, 0.06, 0xefc410, 0.35, 0.7, 1.2), ball(0.13, 0, 0.42, 0.42, 0xf7d21c, 0.8, 0.8, 1)]);
/** A swim ring with the neck and head of a flamingo, worn around the waist. */
const flamingo = () => merge([paint(new T.TorusGeometry(0.33, 0.12, 9, 24).rotateX(Math.PI / 2), WHITE),
  tube((u) => [0, 0.05 + 0.62 * u, -0.4 - 0.16 * Math.sin(u * Math.PI) * (1 - u) + 0.12 * Math.sin(u * Math.PI * 1.1), 0.07 - 0.015 * u], () => WHITE, 10, 8), paint(new T.SphereGeometry(0.088, 12, 9).translate(0, 0.69, -0.4), WHITE),
  ball(0.045, 0, 0.67, -0.51, 0xf4ead8, 0.8, 0.8, 1.5), ball(0.032, 0, 0.64, -0.575, 0x17130f), ball(0.014, -0.075, 0.71, -0.44, 0x17130f), ball(0.014, 0.075, 0.71, -0.44, 0x17130f), paint(new T.ConeGeometry(0.1, 0.24, 8).rotateX(0.7).translate(0, 0.16, 0.44), WHITE)]);
/** A long loaf, held at its end; it points along -z. */
const baguette = () => merge([paint(new T.CapsuleGeometry(0.036, 0.66, 5, 10).rotateX(Math.PI / 2).translate(0, 0, -0.32), (x, y, z) => (y > 0.012 && Math.abs(((z * 9 + x * 6) % 1 + 1) % 1 - 0.5) < 0.16 ? col(0xeccb8f) : col(0xb9742c)))]);
/** The limbo pole, across the strip (along z), in red and white. */
const pole = () => merge(Array.from({ length: 9 }, (_, i) => paint(new T.CylinderGeometry(0.016, 0.016, 0.17, 8).rotateX(Math.PI / 2).translate(0, 0, -0.68 + i * 0.17), col(i % 2 ? 0xf4f0e6 : 0xd83a2e))));
/** A roller skate under a shoe: the origin is on the sole under the ankle, the toe along -z. */
const skate = () => merge([paint(new T.BoxGeometry(0.085, 0.018, 0.25).translate(0, -0.006, -0.055), col(0xd8d8d4)), paint(new T.CylinderGeometry(0.058, 0.066, 0.13, 10).scale(0.85, 1, 1.15).translate(0, 0.07, 0.005), WHITE),
  ...[-0.045, 0.045].flatMap((x) => [-0.13, 0.03].map((z) => paint(new T.CylinderGeometry(0.031, 0.031, 0.034, 12).rotateZ(Math.PI / 2).translate(x, -0.044, z), col(0xf0e2b0)))), paint(new T.CylinderGeometry(0.02, 0.024, 0.045, 8).translate(0, -0.035, -0.185), col(0xe2492f))]);

const SHAPES = {
  djembe: () => djembe(),
  speaker: () => merge([box(0.36, 0.24, 0.2, 0, 0.12, 0, 0x222222), cyl(0.07, 0.07, 0.01, -0.09, 0.12, -0.1, 0x555555).rotateX(Math.PI / 2), box(0.2, 0.02, 0.02, 0, 0.25, 0, 0x111111)]),
  blanket, basket, plate,
  // arguello (2026-12-29): a bakery's paper bag, folded over at the top, for the line at Arsicault
  bag: () => merge([box(0.16, 0.2, 0.09, 0, -0.1, 0, 0xc9a274), box(0.16, 0.03, 0.05, 0, 0.015, 0, 0xb48a5c)]),
  cup: () => merge([cyl(0.04, 0.032, 0.11, 0, 0.0, 0, 0xffffff), cyl(0.043, 0.043, 0.012, 0, 0.058, 0, 0x6a4a30)]),
  frisbee: () => merge([paint(new T.CylinderGeometry(0.135, 0.12, 0.025, 20), WHITE)]),
  ball: () => merge([paint(new T.IcosahedronGeometry(0.036, 1), WHITE)]),
  tennis: () => merge([paint(new T.IcosahedronGeometry(0.034, 1), col(0xcde23a))]),
  hoop: () => merge([paint(new T.TorusGeometry(0.48, 0.013, 6, 36).rotateX(Math.PI / 2), WHITE)]),
  headphones, headphoneShells, headphoneBand, headset, kite, 'kite-tail': kiteTail, wand,
  phone: () => merge([box(0.072, 0.145, 0.009, 0, 0, 0, 0x151515)]),
  // park-polish: a soft-serve cone from the ice cream truck (held by the rim, point down)
  cone: () => merge([cyl(0.032, 0.004, 0.11, 0, -0.02, 0, 0xd6a058), cyl(0.034, 0.036, 0.03, 0, 0.05, 0, 0xfaf2dc), cyl(0.026, 0.006, 0.05, 0, 0.09, 0, 0xf7ecd8)]),
  laptop, basketball: basketballGeo, stroller,
  easel: () => easelFrame(),
  ...musicProps({ merge, paint, box, cyl, col }), // (street-music/props.js)
  conga, 'taco-cart': tacoCart, taco,
  guitar, sax, 'mic-stand': micStand, 'drum-kit': drumKit, amp, bottle, sandwich, watermelon, bowl, camera, tripod, bike, cart, 'guitar-case': guitarCase, 'guide-flag': guideFlag,
  'big-banana': bigBanana, 'banana-suit': bananaSuit, 'rubber-duck': rubberDuck, flamingo, baguette, pole, skate,
};
const TINTED = { ...MUSIC_TINTS, skate: [0xffffff, 0xff5fa2, 0x39c2d7, 0xf4c430], flamingo: [0xff6fa8, 0xff86b8, 0xfa5c98], hoop: [0xff4f8b, 0x18d1b7, 0xf4c430, 0x7a5ea8], frisbee: [0xf4c430, 0xff4f8b, 0x3a7bff], ball: [0xe23b3b, 0x3a7bff, 0xf4c430], headphones: [0x39d0ff, 0xff3b7a, 0x6cff5a, 0xffb627], stroller: [0x3a6f9a, 0xc8352e, 0x4b5a3a], bike: [0x2f6fb3, 0xc8352e, 0x3f9b6b, 0xf4c430, 0xe8e4da, 0x1f2a38], cart: [0xe57aa1, 0x4aa3a0, 0xf0b23a, 0x5b86c4], blanket: [0xffffff, 0xc7dcff, 0xffe6a8, 0xcff0d0] };
const GLOW = new Set(['headphones']);

export class Props {
  constructor() {
    this.group = new T.Group(); this.group.name = 'park-life props';
    const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.05, side: T.DoubleSide });
    const glow = new T.MeshBasicMaterial({ vertexColors: true });
    this.kinds = {};
    for (const [type, build] of Object.entries(SHAPES)) {
      const cap = type === 'cup' ? 64 : type === 'djembe' ? 24 : 48;
      const mesh = new T.InstancedMesh(build(), GLOW.has(type) ? glow : mat, cap);
      mesh.name = 'park-life ' + type; mesh.frustumCulled = false; mesh.count = 0;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
      this.group.add(mesh);
      this.kinds[type] = { mesh, n: 0, cap };
    }
    // the easel's chart board
    const chart = chartTexture();
    this.board = new T.InstancedMesh(new T.PlaneGeometry(0.86, 0.66).rotateY(Math.PI), new T.MeshStandardMaterial({ map: chart, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1 }), 8);
    this.board.name = 'park-life easel chart'; this.board.frustumCulled = false; this.board.count = 0;
    this.group.add(this.board);
    // bubbles: thin film, bright at the rim
    const film = new T.MeshStandardMaterial({ color: 0xeef6ff, transparent: true, depthWrite: false, roughness: 0.05, metalness: 0.0 });
    film.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
        float rim = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
        float fres = pow(rim, 2.2);
        outgoingLight += vec3(0.35 * sin(rim * 9.0) + 0.25, 0.3 * sin(rim * 9.0 + 2.1) + 0.25, 0.35 * sin(rim * 9.0 + 4.2) + 0.3) * fres;
        diffuseColor.a = 0.03 + 0.62 * fres;
        #include <opaque_fragment>`);
    };
    film.customProgramCacheKey = () => 'park-life-bubble';
    this.bubbles = new T.InstancedMesh(new T.IcosahedronGeometry(1, 3), film, 64);
    this.bubbles.name = 'park-life bubbles'; this.bubbles.frustumCulled = false; this.bubbles.count = 0; this.bubbles.renderOrder = 2;
    this.group.add(this.bubbles);
    // kite strings
    this.lineGeo = new T.BufferGeometry();
    this.lineGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(16 * 6), 3).setUsage(T.DynamicDrawUsage));
    this.lines = new T.LineSegments(this.lineGeo, new T.LineBasicMaterial({ color: 0xf6f2e8, transparent: true, opacity: 0.8 }));
    this.lines.frustumCulled = false; this.lines.name = 'park-life kite strings';
    this.group.add(this.lines);
    this.m = new T.Matrix4(); this.q = new T.Quaternion(); this.e = new T.Euler(0, 0, 0, 'YXZ'); this.p = new T.Vector3(); this.s = new T.Vector3();
    this.nb = 0; this.nboard = 0; this.nline = 0;
  }
  begin() { for (const k in this.kinds) this.kinds[k].n = 0; this.nb = 0; this.nboard = 0; this.nline = 0; }
  end() {
    for (const k in this.kinds) { const e = this.kinds[k]; e.mesh.count = e.n; e.mesh.visible = e.n > 0; if (e.n) { e.mesh.instanceMatrix.needsUpdate = true; e.mesh.instanceColor.needsUpdate = true; } }
    this.bubbles.count = this.nb; this.bubbles.visible = this.nb > 0; this.bubbles.instanceMatrix.needsUpdate = true;
    this.board.count = this.nboard; this.board.visible = this.nboard > 0; this.board.instanceMatrix.needsUpdate = true;
    this.lineGeo.setDrawRange(0, this.nline * 2); this.lineGeo.getAttribute('position').needsUpdate = true; this.lines.visible = this.nline > 0;
  }
  /** Place a prop at world position with yaw (compass sense), pitch and roll; or a full matrix. */
  add(type, x, y, z, yaw = 0, pitch = 0, roll = 0, scale = 1, tint = 0) {
    if (type === 'bubble') {
      if (this.nb >= 64) return;
      this.m.compose(this.p.set(x, y, z), this.q.identity(), this.s.set(scale, scale, scale));
      this.bubbles.setMatrixAt(this.nb++, this.m);
      return;
    }
    const e = this.kinds[type];
    if (!e || e.n >= e.cap) return;
    this.q.setFromEuler(this.e.set(pitch, -yaw, roll, 'YXZ'));
    this.m.compose(this.p.set(x, y, z), this.q, this.s.set(scale, scale, scale));
    this.write(type, e, this.m, tint);
    if (type === 'easel' && this.nboard < 8) {
      const b = new T.Matrix4().makeTranslation(0, 1.2, -0.014).premultiply(new T.Matrix4().makeRotationX(-0.1));
      this.board.setMatrixAt(this.nboard++, this.m.clone().multiply(b));
    }
  }
  headphones(matrix, height, tint) {
    this.addMatrix('headphones', matrix, tint);
    this.addMatrix('headphoneShells', matrix);
    this.m.copy(matrix).scale(this.s.set(1, height, 1));
    this.addMatrix('headphoneBand', this.m);
  }
  /** Place a prop by a world matrix (attached props). */
  addMatrix(type, matrix, tint = 0) {
    const e = this.kinds[type];
    if (!e || e.n >= e.cap) return;
    this.write(type, e, matrix, tint);
  }
  write(type, e, matrix, tint) {
    e.mesh.setMatrixAt(e.n, matrix);
    const list = TINTED[type];
    if (list) { const c = new T.Color(list[tint % list.length]); e.mesh.instanceColor.setXYZ(e.n, c.r, c.g, c.b); }
    e.n++;
  }
  line(a, b) {
    if (this.nline >= 16) return;
    const arr = this.lineGeo.getAttribute('position').array, o = this.nline * 6;
    arr[o] = a[0]; arr[o + 1] = a[1]; arr[o + 2] = a[2]; arr[o + 3] = b[0]; arr[o + 4] = b[1]; arr[o + 5] = b[2];
    this.nline++;
  }
}
export const PROP_TYPES = Object.keys(SHAPES);
