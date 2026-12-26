// Moves the metal of one car's body where a crash hit it (dents.mjs): every sheet, lamp and trim piece near the mark goes
// in together, folds, and catches the light anew; the window glass near it breaks out. Done once a hit on the processor, for
// a few milliseconds, so a whole car costs nothing more to draw. mend() gives the car its own shapes back.
import * as T from 'three';
import { foldAt, shareAt } from './dents.mjs';

const GLASS = 1.5, E = .012, REACH = 2.2; // m of a mark that breaks windows; m; no mark reaches further
const REHEARSAL = Object.freeze({ x: 0, y: .6, z: 0, depth: .1, more: 0, way: [0, 0, 1], reach: [3, 3, 3] });
const own = (a) => { const out = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) { out[i * 3] = a.getX(i); out[i * 3 + 1] = a.getY(i); out[i * 3 + 2] = a.getZ(i); } return new T.BufferAttribute(out, 3); };
const noise = (i) => { const v = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return v - Math.floor(v); };

/** `body`: the car's sprung body; `model`: the part of it that bends (no people). */
export function createBend(body, model) {
  const sheets = new Map(); // mesh -> { was, now, own }
  const toCar = new T.Matrix4(), toMesh = new T.Matrix4(), inverse = new T.Matrix4(), p = new T.Vector3(), n = new T.Vector3(), ball = new T.Sphere();
  let bent = false, waiting = null;
  const bends = (o) => o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && o.geometry.attributes.position && !/^wheel_/.test(o.name) && !/^wheel_/.test(o.parent?.name ?? '');
  function sheetOf(mesh) {
    let s = sheets.get(mesh);
    if (!s) {
      const was = mesh.geometry, now = new T.BufferGeometry();
      for (const [name, a] of Object.entries(was.attributes)) now.setAttribute(name, a);
      now.setIndex(was.index); now.groups = was.groups;
      sheets.set(mesh, s = { was, now, whole: false });
    }
    if (!s.whole) { // (first mark since it was whole)
      for (const name of ['position', 'normal']) {
        const a = s.was.attributes[name];
        if (!a) continue;
        const b = own(a);
        if (s[name]) { s[name].array.set(b.array); s[name].needsUpdate = true; } else s.now.setAttribute(name, s[name] = b);
      }
      s.now.setIndex(s.was.index);
      s.now.boundingSphere = s.was.boundingSphere?.clone() ?? null; s.now.boundingBox = s.was.boundingBox?.clone() ?? null;
      s.whole = true;
    }
    return s;
  }
  function crumple(mesh, d) {
    const s = sheetOf(mesh), { position, normal } = s, into = new T.Vector3(...d.way).transformDirection(toMesh), scale = toMesh.getMaxScaleOnAxis();
    const crease = Math.min(.45, .13 / d.depth); // (folds of a few inches, however deep the mark)
    const field = (x, y, z) => { const k = shareAt(d, x, y, z); return k ? k * (.8 + crease * foldAt(x, y, z)) : 0; };
    const slope = new T.Vector3(), normalToMesh = new T.Matrix3().setFromMatrix4(toMesh);
    mesh.geometry = s.now;
    let moved = false;
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(toCar);
      const f = field(p.x, p.y, p.z);
      if (f === 0) continue;
      moved = true;
      if (normal) {
        slope.set(field(p.x + E, p.y, p.z) - f, field(p.x, p.y + E, p.z) - f, field(p.x, p.y, p.z + E) - f).multiplyScalar(d.more / E);
        n.fromBufferAttribute(normal, i);
        const along = n.dot(into);
        n.addScaledVector(slope.applyMatrix3(normalToMesh).divideScalar(scale), -along).normalize();
        normal.setXYZ(i, n.x, n.y, n.z);
      }
      const go = d.more * f * scale;
      position.setXYZ(i, position.getX(i) + into.x * go, position.getY(i) + into.y * go, position.getZ(i) + into.z * go);
    }
    if (moved) { position.needsUpdate = true; if (normal) normal.needsUpdate = true; }
  }
  /** Drops the panes near the mark (`all`: nearly every one), with a ragged edge. Returns how many went. */
  function shatter(mesh, d, all) {
    const s = sheetOf(mesh), index = s.now.index, at = s.now.attributes.position, keep = [], count = index ? index.count : at.count;
    for (let i = 0; i < count; i += 3) {
      const k = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
      p.set(0, 0, 0);
      for (const v of k) p.add(n.fromBufferAttribute(at, v));
      p.divideScalar(3).applyMatrix4(toCar);
      const far = Math.hypot(p.x - d.x, p.y - d.y, p.z - d.z), ragged = noise(Math.floor(p.x * 9) + 31 * Math.floor(p.y * 9) + 7 * Math.floor(p.z * 9));
      if (far > GLASS * (.75 + .5 * ragged) && !(all && ragged < .8)) keep.push(...k);
    }
    const gone = (count - keep.length) / 3;
    if (gone) { s.now.setIndex(keep); mesh.geometry = s.now; }
    return gone;
  }
  return {
    /** One sheet a call, while the car is whole: its own copy is ready before the first crash (all at once took a tenth of a second). */
    prepare() {
      if (bent || waiting?.length === 0) return;
      if (!waiting) { waiting = []; model.traverse((o) => { if (bends(o)) waiting.push(o); }); return; }
      const mesh = waiting.pop(), shape = mesh.geometry;
      toCar.identity(); toMesh.identity();
      crumple(mesh, REHEARSAL); mesh.geometry = shape;
    },
    /** Bend the body at a mark (addDent's answer). `wreck`: nearly all the glass goes. Returns true when glass broke. */
    hit(d, { wreck = false } = {}) {
      let glass = 0;
      bent = true;
      body.updateWorldMatrix(true, true);
      inverse.copy(body.matrixWorld).invert();
      model.traverse((o) => {
        if (!bends(o)) return;
        toCar.multiplyMatrices(inverse, o.matrixWorld); toMesh.copy(toCar).invert();
        const pane = o.material.name === 'glass' && (wreck || d.depth > .12);
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        ball.copy(o.geometry.boundingSphere).applyMatrix4(toCar);
        const near = Math.hypot(ball.center.x - d.x, ball.center.y - d.y, ball.center.z - d.z) < ball.radius + REACH;
        if (near) crumple(o, d);
        if (pane && (near || wreck)) glass += shatter(o, d, wreck);
      });
      return glass > 0;
    },
    /** The car is whole again. */
    mend() {
      if (!bent) return;
      bent = false; waiting = null;
      for (const [mesh, s] of sheets) { mesh.geometry = s.was; s.whole = false; }
    },
    bent: () => bent,
  };
}
