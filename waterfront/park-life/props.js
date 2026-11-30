// Small props for park-life groups: drums, hoops, a picnic blanket, frisbees, juggling balls, a kite
// and its string, bubbles, headphones, laptops, an easel with a hockey-stick chart, strollers and
// more. One instanced draw per prop type, all procedural geometry with vertex colours; nothing is
// branded. Props are placed in a group's frame or attached to a person's hand or head.
import * as T from 'three';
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
function headphones() {
  const band = paint(new T.TorusGeometry(0.105, 0.012, 6, 14, Math.PI).translate(0, 0.03, 0), WHITE);
  const cup = (x) => paint(new T.CylinderGeometry(0.045, 0.045, 0.035, 12).rotateZ(Math.PI / 2).translate(x, 0.0, 0), WHITE);
  return merge([band, cup(-0.11), cup(0.11)]);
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

const SHAPES = {
  djembe: () => djembe(),
  speaker: () => merge([box(0.36, 0.24, 0.2, 0, 0.12, 0, 0x222222), cyl(0.07, 0.07, 0.01, -0.09, 0.12, -0.1, 0x555555).rotateX(Math.PI / 2), box(0.2, 0.02, 0.02, 0, 0.25, 0, 0x111111)]),
  blanket, basket, plate,
  cup: () => merge([cyl(0.04, 0.032, 0.11, 0, 0.0, 0, 0xffffff), cyl(0.043, 0.043, 0.012, 0, 0.058, 0, 0x6a4a30)]),
  frisbee: () => merge([paint(new T.CylinderGeometry(0.135, 0.12, 0.025, 20), WHITE)]),
  ball: () => merge([paint(new T.IcosahedronGeometry(0.036, 1), WHITE)]),
  tennis: () => merge([paint(new T.IcosahedronGeometry(0.034, 1), col(0xcde23a))]),
  hoop: () => merge([paint(new T.TorusGeometry(0.48, 0.013, 6, 36).rotateX(Math.PI / 2), WHITE)]),
  headphones, headset, kite, 'kite-tail': kiteTail, wand,
  phone: () => merge([box(0.072, 0.145, 0.009, 0, 0, 0, 0x151515)]),
  laptop, basketball: basketballGeo, stroller,
  easel: () => easelFrame(),
};
const TINTED = { hoop: [0xff4f8b, 0x18d1b7, 0xf4c430, 0x7a5ea8], frisbee: [0xf4c430, 0xff4f8b, 0x3a7bff], ball: [0xe23b3b, 0x3a7bff, 0xf4c430], headphones: [0x39d0ff, 0xff3b7a, 0x6cff5a, 0xffb627], stroller: [0x3a6f9a, 0xc8352e, 0x4b5a3a] };
const GLOW = new Set(['headphones']);

export class Props {
  constructor() {
    this.group = new T.Group(); this.group.name = 'park-life props';
    const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.05, side: T.DoubleSide });
    const glow = new T.MeshBasicMaterial({ vertexColors: true });
    this.kinds = {};
    for (const [type, build] of Object.entries(SHAPES)) {
      const cap = type === 'cup' ? 40 : type === 'djembe' ? 24 : 48;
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
