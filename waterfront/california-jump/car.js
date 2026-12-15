// A California St cable car for the California jump (owner, 2026-12-01): double ended, as the real line's cars
// (open grip sections at both ends, the closed cabin between, about 9.2 m long), made from the Powell car's own
// procedural parts (cable-car/model.js): the front half up to MIRROR m is kept, mirrored onto the back, and the
// whole scaled along the car to LINE.length. Route boards read VAN NESS AVE / CALIFORNIA ST (the line's own names).
// Seated riders and standing board riders as the Powell cars carry them (cable-car/index.js riderLayout), at both ends.
//
// Local frame as model.js: -z the front (the end going uphill), +x right, y = 0 the rail top.
//   const car = createCaliforniaCar(scene); car.setPose(carPose(...)); car.spot([x, y, z]) (own frame)
//   car.powellSpot([x, y, z]): a point given in the Powell car's frame, at the same place on this car's front half
//   (cablecar-jump/riders.js stands its riders by the Powell frame).
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { buildCablecarParts, personParts, CLOTHES, SKIN, UNIFORM, CAR } from '../cable-car/model.js';
import { Builder, rgb } from '../marina-landmarks/geometry.js';
import { riderLayout } from '../cable-car/index.js';
import { LINE } from './line.mjs';

/** The mirror plane (Powell frame z) and the scale along the car that makes it LINE.length long. */
export const MIRROR = 1.8;
const HALF = 4.25 + MIRROR; // (the Powell car runs from -4.25)
export const ZSCALE = LINE.length / (2 * HALF);
/** Powell-frame z to this car's frame (front half). */
export const zOf = (z) => (z - MIRROR) * ZSCALE;

/** Keep the triangles in front of the plane (clamped to it), add their mirror image, recentre and scale. */
export function doubleEnded(geo, m = MIRROR, k = ZSCALE) {
  const p = geo.attributes.position.array, c = geo.attributes.color?.array ?? null;
  const P = [], C = [];
  for (let t = 0; t < p.length / 9; t++) {
    const zs = [p[t * 9 + 2], p[t * 9 + 5], p[t * 9 + 8]];
    if (Math.min(...zs) > m - 0.02) continue;
    for (const mirror of [false, true]) {
      const order = mirror ? [0, 2, 1] : [0, 1, 2];
      for (const v of order) {
        const i = t * 9 + v * 3, z = Math.min(p[i + 2], m);
        P.push(p[i], p[i + 1], ((mirror ? 2 * m - z : z) - m) * k);
        if (c) C.push(c[i], c[i + 1], c[i + 2]);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
  if (c) g.setAttribute('color', new T.Float32BufferAttribute(C, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function boardTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  // rows: end board (two lines), side board, car number; red ground and gold letters as the line's end boards
  const row = (i, bg, fg, lines, size) => {
    g.fillStyle = bg; g.fillRect(0, i * 64, 512, 64);
    g.strokeStyle = '#d9b44a'; g.lineWidth = 3; g.strokeRect(5, i * 64 + 5, 502, 54);
    g.fillStyle = fg; g.font = `bold ${size}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach((t, k) => g.fillText(t, 256, i * 64 + 34 + (k - (lines.length - 1) / 2) * (size + 2), 480));
  };
  row(0, '#9b1c1f', '#f4d35e', ['VAN NESS AVE', 'CALIFORNIA ST'], 24);
  row(1, '#9b1c1f', '#f4d35e', ['MARKET ST', 'CALIFORNIA ST'], 24);
  row(2, '#f0e4c0', '#6e1f26', ['CALIFORNIA ST'], 38);
  row(3, '#6e1f26', '#e9cf86', ['53'], 44);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace; t.anisotropy = roleAnisotropy('prop',4);
  return t;
}

function boardGeometry() {
  const P = [], U = [];
  const quad = (pts, row) => {
    const lo = 1 - (row + 1) / 4 + 0.004, hi = 1 - row / 4 - 0.004, tex = [[0, lo], [1, lo], [1, hi], [0, hi]];
    for (const i of [0, 1, 2, 0, 2, 3]) { P.push(...pts[i]); U.push(...tex[i]); }
  };
  const fz = zOf(-4.27), y0 = 2.6, y1 = 2.96;
  quad([[1.0, y0, fz], [-1.0, y0, fz], [-1.0, y1, fz], [1.0, y1, fz]], 0); // front (uphill end)
  quad([[-1.0, y0, -fz], [1.0, y0, -fz], [1.0, y1, -fz], [-1.0, y1, -fz]], 1); // back
  for (const s of [-1, 1]) {
    const x = s * 0.632, L = 2.4, pts = [[x, 2.79, -L], [x, 2.79, L], [x, 2.99, L], [x, 2.99, -L]];
    quad(s > 0 ? pts.map((q) => [q[0], q[1], -q[2]]) : pts, 2);
    const d = s * 1.214, a = -0.5, b = 0.5;
    quad(s > 0 ? [[d, 1.02, b], [d, 1.02, a], [d, 1.32, a], [d, 1.32, b]] : [[d, 1.02, a], [d, 1.02, b], [d, 1.32, b], [d, 1.32, a]], 3);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(U, 2));
  g.computeVertexNormals();
  return g;
}

/** The cabin's end windows (look check 4K 2: "flat black panels with a rough top edge"): a varnished sash round each
 *  end pane on both faces, closing the 4 cm gap above and below the glass (Powell frame: doubleEnded makes both ends),
 *  and endPanes() fills the openings. */
export function endSash() {
  const sash = new Builder(), wood = rgb('#5a3a22');
  const bx = (k, x, y, z, w, h, l, c) => k.box(x, y, z, l, w, h, 0, c, { bottom: true });
  const z = CAR.cabin[0], y0 = 1.52, y1 = 2.36, b = 0.045;
  for (const s of [-1, 1]) {
    const x0 = s * 0.49, x1 = s * 1.05, xc = (x0 + x1) / 2, w = Math.abs(x1 - x0);
    for (const f of [-1, 1]) {
      const zf = z + f * 0.042;
      bx(sash, xc, y0, zf, w, b, 0.012, wood); // sill
      bx(sash, xc, y1 - b, zf, w, b, 0.012, wood); // head
      bx(sash, x0 + Math.sign(x1 - x0) * b / 2, y0, zf, b, y1 - y0, 0.012, wood);
      bx(sash, x1 - Math.sign(x1 - x0) * b / 2, y0, zf, b, y1 - y0, 0.012, wood);
    }
  }
  return sash.geometry();
}

/** The end panes in this car's frame, both ends and both faces: one quad each, its normals bowed (up at the head, down
 *  at the sill) so the flat pane mirrors bright sky at the top and the darker street at the bottom, as real glass
 *  seen from the street does, not one flat colour. */
export function endPanes() {
  const P = [], N = [], y0 = 1.52, y1 = 2.36, up = 0.32, down = 0.22;
  for (const end of [-1, 1]) {
    const zWall = end < 0 ? zOf(CAR.cabin[0]) : -zOf(CAR.cabin[0]); // the front wall (< 0) and the back one, mirrored
    for (const face of [-1, 1]) {
      const z = zWall + face * 0.008, nz = face;
      const nTop = new T.Vector3(0, up, nz).normalize(), nBot = new T.Vector3(0, -down, nz).normalize();
      for (const s of [-1, 1]) {
        const xa = s * 0.49, xb = s * 1.05;
        // (wound to face nz)
        const [l, r] = (nz > 0) === (s > 0) ? [xa, xb] : [xb, xa];
        const q = [[l, y0, z, nBot], [r, y0, z, nBot], [r, y1, z, nTop], [l, y1, z, nTop]];
        for (const i of [0, 1, 2, 0, 2, 3]) { P.push(q[i][0], q[i][1], q[i][2]); N.push(q[i][3].x, q[i][3].y, q[i][3].z); }
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(N, 3));
  g.computeBoundingSphere();
  return g;
}

/** A soft sunrise sky with a darker street and roof line under it, for the glass to mirror (equirectangular). */
function skyReflection() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d'), sky = g.createLinearGradient(0, 0, 0, 64);
  sky.addColorStop(0, '#6f97c8'); sky.addColorStop(0.6, '#a9c1dc'); sky.addColorStop(1, '#f1d2ad');
  g.fillStyle = sky; g.fillRect(0, 0, 256, 64);
  const low = g.createLinearGradient(0, 64, 0, 128);
  low.addColorStop(0, '#6d6258'); low.addColorStop(1, '#3a3532');
  g.fillStyle = low; g.fillRect(0, 64, 256, 64);
  // (the street's buildings: a broken roof line just over the horizon)
  g.fillStyle = '#7d7064';
  for (let x = 0, k = 0; x < 256; k++) { const w = 10 + ((k * 37) % 19), h = 4 + ((k * 53) % 13); g.fillRect(x, 64 - h, w, h); x += w; }
  const t = new T.CanvasTexture(c);
  t.mapping = T.EquirectangularReflectionMapping; t.colorSpace = T.SRGBColorSpace;
  return t;
}

/** The riders, this car's frame: [kind, x, y, z, yaw, role, front]. Both open ends carry seated and board riders. */
export function californiaRiders(id = 53) {
  const out = [];
  for (const [kind, x, y, z, yaw, role] of riderLayout(id)) {
    if (role === 'conductor') continue;
    if (z >= MIRROR) continue;
    out.push([kind, x, y, zOf(z), yaw, role, true]);
    if (role !== 'gripman') out.push([kind, -x, y, -zOf(z), yaw + Math.PI, role, false]);
  }
  return out;
}

export function createCaliforniaCar(scene, { shadows = true } = {}) {
  const parts = buildCablecarParts();
  const group = new T.Group();
  group.name = 'California St cable car';
  const paint = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.04 });
  const metal = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.75 });
  // (glass: a tinted pane that mirrors a sunrise sky, its own envMap: the scene's light is not touched)
  const glass = new T.MeshStandardMaterial({ color: '#5f747c', roughness: 0.04, metalness: 0.72, envMap: skyReflection(), envMapIntensity: 1.25, emissive: '#ffcf8a', emissiveIntensity: 0 });
  const map = boardTexture();
  const board = new T.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.7, side: T.DoubleSide });
  let triangles = 0;
  for (const [geo, mat, cast] of [[parts.paint, paint, true], [parts.metal, metal, true], [parts.glass, glass, false]]) {
    const m = new T.Mesh(doubleEnded(geo), mat);
    m.castShadow = cast && shadows; m.receiveShadow = shadows;
    triangles += m.geometry.attributes.position.count / 3;
    group.add(m);
  }
  group.add(new T.Mesh(boardGeometry(), board));
  for (const [geo, mat] of [[doubleEnded(endSash()), paint], [endPanes(), glass]]) {
    const m = new T.Mesh(geo, mat);
    m.receiveShadow = shadows; m.castShadow = false;
    triangles += m.geometry.attributes.position.count / 3;
    group.add(m);
  }
  // riders
  const people = personParts(), personMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  const list = californiaRiders();
  const byKind = { stand: list.filter((r) => r[0] === 'stand'), sit: list.filter((r) => r[0] === 'sit') };
  const inst = {};
  const m4 = new T.Matrix4(), color = new T.Color();
  for (const kind of ['stand', 'sit']) {
    const src = kind === 'stand' ? people.standing : people.seated, rows = byKind[kind];
    inst[kind] = [src.clothes, src.skin].map((g) => { const im = new T.InstancedMesh(g, personMat, rows.length); im.castShadow = shadows; group.add(im); return im; });
    rows.forEach(([, x, y, z, yaw, role], i) => {
      m4.makeRotationY(yaw).setPosition(x, y, z);
      const uniform = role === 'gripman';
      inst[kind][0].setMatrixAt(i, m4); inst[kind][1].setMatrixAt(i, m4);
      inst[kind][0].setColorAt(i, color.set(uniform ? UNIFORM : CLOTHES[(i * 7 + 3) % CLOTHES.length]));
      inst[kind][1].setColorAt(i, color.set(SKIN[(i * 5 + 1) % SKIN.length]));
    });
  }
  scene.add(group);
  const tmp = new T.Vector3();
  function hideBoard(on) {
    // (the front half's board riders give way to cablecar-jump/riders.js's skinned bodies)
    const rows = byKind.stand;
    rows.forEach(([, x, y, z, yaw, role, front], i) => {
      if (role !== 'board' || !front) return;
      m4.makeRotationY(yaw).setPosition(x, y, z);
      if (on) m4.makeScale(0, 0, 0);
      inst.stand[0].setMatrixAt(i, m4); inst.stand[1].setMatrixAt(i, m4);
    });
    for (const im of inst.stand) im.instanceMatrix.needsUpdate = true;
  }
  // (trailer detail, people.js: every other rider (seated, back boards, gripman) gives way to skinned bodies)
  function hideRest(on) {
    for (const kind of ['stand', 'sit']) {
      byKind[kind].forEach(([, x, y, z, yaw, role, front], i) => {
        if (kind === 'stand' && role === 'board' && front) return;
        m4.makeRotationY(yaw).setPosition(x, y, z);
        if (on) m4.makeScale(0, 0, 0);
        inst[kind][0].setMatrixAt(i, m4); inst[kind][1].setMatrixAt(i, m4);
      });
      for (const im of inst[kind]) im.instanceMatrix.needsUpdate = true;
    }
  }
  let pose = null;
  return {
    group,
    triangles,
    setPose(p) {
      pose = p;
      group.position.set(p.x, p.y, p.z);
      group.rotation.set(p.pitch ?? 0, -p.heading, 0, 'YXZ');
      group.updateMatrixWorld(true);
    },
    pose: () => pose,
    setVisible(v) { group.visible = v; },
    setLit(lit) { glass.emissiveIntensity = lit ? 0.55 : 0; board.emissiveIntensity = lit ? 0.35 : 0; },
    /** A point of this car's own frame in the world. */
    spot(local, out = new T.Vector3()) { return out.set(local[0], local[1], local[2]).applyMatrix4(group.matrixWorld); },
    /** A point of the Powell car's frame, at the same place on this car's front half, in the world. */
    powellSpot(local, out = new T.Vector3()) { return out.set(local[0], local[1], zOf(local[2])).applyMatrix4(group.matrixWorld); },
    hideBoard,
    hideRest,
    tmp,
  };
}
