// Hill spill, during a run: the tipped crate in the gutter, the delivery robot on the sidewalk beside it
// (an original four-wheeled bot with a roll-top lid like a bread bin, rocking as it apologizes), the cargo
// as one InstancedMesh read straight from the run's arrays (in the crate until it spills, rolling, hopping,
// popping up onto the cab when caught, rolling on and shrinking when lost), a shadow under each piece, a
// puff where each was caught, and the line at the foot of the block where the pieces are lost.
// Six draws in all. Unlit materials with the light baked into vertex colours; everything made here at the
// countdown, nothing allocated per frame, everything disposed at the end.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { oranges, CARGO, PIECE } from './oranges.mjs';

const LIGHT = new T.Vector3(0.35, 1, 0.25).normalize();
const CAUGHT_POP = 0.38; // s: a caught piece's hop onto the cab
const LOST_FADE = 1.2; // s: a lost piece rolls on, shrinking
const PUFF = 0.35; // s

/** Paint a geometry: `colour(normal, position)` -> [r, g, b] (0..1), times a light baked from its normals. */
function paint(geo, colour, { light = 0.38, base = 0.62 } = {}) {
  const pos = geo.attributes.position, nor = geo.attributes.normal, n = new T.Vector3(), p = new T.Vector3();
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(nor, i); p.fromBufferAttribute(pos, i);
    const [r, g, b] = colour(n, p), k = base + light * Math.max(0, n.dot(LIGHT));
    out[i * 3] = r * k; out[i * 3 + 1] = g * k; out[i * 3 + 2] = b * k;
  }
  geo.setAttribute('color', new T.BufferAttribute(out, 3));
  return geo;
}
const rgb = (hex) => { const c = new T.Color(hex); return [c.r, c.g, c.b]; };
/** A part of a model: a box (w, h, d) at (x, y, z) in one colour. */
function box(w, h, d, x, y, z, hex, rz = 0) {
  const g = new T.BoxGeometry(w, h, d);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  const c = rgb(hex);
  return paint(g, () => c);
}
function merged(parts) {
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return g;
}

/** The robot (faces -z, 0.7 m tall): four wheels, a cream body, a teal roll-top lid with three slats, a face. */
function robotGeometry() {
  const parts = [];
  const wheel = rgb('#2a2f33');
  for (const x of [-0.27, 0.27]) for (const z of [-0.23, 0.23]) {
    const g = new T.CylinderGeometry(0.09, 0.09, 0.07, 14);
    g.rotateZ(Math.PI / 2); g.translate(x, 0.09, z);
    parts.push(paint(g, () => wheel));
  }
  parts.push(box(0.5, 0.32, 0.66, 0, 0.27, 0, '#ece6d6')); // the body
  parts.push(box(0.52, 0.05, 0.68, 0, 0.135, 0, '#ffb84d')); // a stripe round the foot of the body
  const lid = new T.CylinderGeometry(0.25, 0.25, 0.66, 18, 1, false, Math.PI / 2, Math.PI); // (the top half, its axis along z)
  lid.rotateX(Math.PI / 2); lid.translate(0, 0.43, 0);
  const teal = rgb('#2e8c86');
  parts.push(paint(lid, () => teal));
  for (const z of [-0.2, 0, 0.2]) { // the slats of the roll-top
    const slat = new T.CylinderGeometry(0.255, 0.255, 0.018, 18, 1, false, Math.PI / 2, Math.PI);
    slat.rotateX(Math.PI / 2); slat.translate(0, 0.43, z);
    const dark = rgb('#1d5e5a');
    parts.push(paint(slat, () => dark));
  }
  parts.push(box(0.36, 0.15, 0.02, 0, 0.3, -0.335, '#1a2226')); // the face panel
  parts.push(box(0.07, 0.03, 0.012, -0.08, 0.31, -0.347, '#a8f6ff', 0.35)); // and its worried eyes
  parts.push(box(0.07, 0.03, 0.012, 0.08, 0.31, -0.347, '#a8f6ff', -0.35));
  return merged(parts);
}

/** The crate, tipped on its side: its open top faces -x (turned round for the other gutter by the caller). */
function crateGeometry(hex) {
  const light = rgb(hex), dark = light.map((v) => v * 0.72);
  const parts = [];
  const slab = (w, h, d, x, y, z, c) => { const g = new T.BoxGeometry(w, h, d); g.translate(x, y, z); return paint(g, () => c); };
  parts.push(slab(0.38, 0.02, 0.56, 0, 0.01, 0, dark)); // the bottom
  for (const x of [-0.18, 0.18]) parts.push(slab(0.02, 0.26, 0.56, x, 0.15, 0, light));
  for (const z of [-0.27, 0.27]) parts.push(slab(0.38, 0.26, 0.02, 0, 0.15, z, light));
  for (const x of [-0.18, 0.18]) parts.push(slab(0.03, 0.03, 0.58, x, 0.27, 0, dark)); // the rims
  const g = merged(parts);
  g.rotateZ(Math.PI / 2); // (on its side: the open top now faces -x)
  g.computeBoundingBox();
  g.translate(0, -g.boundingBox.min.y, 0);
  return g;
}

/** One piece of cargo, coloured in its vertices (a stem on an orange, a calyx on a tomato, a stripe round a can). */
function pieceGeometry(kind) {
  const body = rgb(kind.colour);
  if (kind.shape === 'can') {
    const g = new T.CylinderGeometry(kind.radius, kind.radius, kind.length ?? 0.17, 14);
    const cap = rgb('#c8d0d6'), band = rgb('#f8f1df');
    paint(g, (n, p) => (Math.abs(n.y) > 0.7 ? cap : Math.atan2(p.x, p.z) > 1.2 && Math.atan2(p.x, p.z) < 2.3 ? band : body), { light: 0.25, base: 0.75 });
    g.rotateZ(Math.PI / 2); // (rolls with its axis across the way it goes: local x)
    return g;
  }
  const g = new T.SphereGeometry(kind.radius, 12, 8);
  const tomato = kind.noun === 'tomato', leaf = rgb(tomato ? '#2f6b26' : '#3d7a2a');
  paint(g, (n) => (n.y > (tomato ? 0.8 : 0.93) ? leaf : body), { light: 0.25, base: 0.75 });
  if (tomato) g.scale(1, 0.84, 1);
  return g;
}

export function createOrangesView({ challenge: ch, scene, ground }) {
  const kind = CARGO[ch.cargo] ?? CARGO.orange, side = Math.sign(ch.crate.u || 1);
  const root = new T.Group();
  root.name = 'playground-oranges:' + ch.id;
  scene.add(root);
  const made = []; // (geometries and materials to dispose)
  const keep = (x) => (made.push(x), x);
  const basic = (o) => keep(new T.MeshBasicMaterial({ toneMapped: false, ...o }));
  const p = { x: 0, z: 0, fx: 0, fz: -1 }, xz = { x: 0, z: 0 };
  /** The world point s m down the block and u m across it (into `xz`, reused). */
  const place = (s, u) => { ch.path.at(s, p); xz.x = p.x - p.fz * u; xz.z = p.z + p.fx * u; return xz; };
  const streetHeading = ch.crate.heading;

  // the crate in the gutter, open toward the middle of the street
  const crate = new T.Mesh(keep(crateGeometry(kind.shape === 'can' ? '#c79a63' : '#b98b57')), basic({ vertexColors: true }));
  place(ch.crate.s, ch.crate.u);
  crate.position.set(xz.x, ground(xz.x, xz.z), xz.z);
  crate.rotation.y = -(streetHeading + 0.25 * side) + (side < 0 ? Math.PI : 0);
  root.add(crate);

  // the robot on the sidewalk just above it, turned to the street and down the hill
  const robot = new T.Mesh(keep(robotGeometry()), basic({ vertexColors: true }));
  place(ch.crate.s - 1.1, side * (ch.halfWidth + 0.55));
  const robotHeading = streetHeading - side * 0.9;
  robot.position.set(xz.x, ground(xz.x, xz.z) + 0.16, xz.z); // (the sidewalk stands 16 cm over the road)
  robot.rotation.order = 'YXZ';
  robot.rotation.y = -robotHeading;
  root.add(robot);

  // the cargo, their shadows and the puffs: one InstancedMesh each
  const n = ch.bursts.reduce((a, [, k]) => a + k, 0);
  const pieces = new T.InstancedMesh(keep(pieceGeometry(kind)), basic({ vertexColors: true }), n);
  const shadowGeo = keep(new T.CircleGeometry(1, 12)); shadowGeo.rotateX(-Math.PI / 2);
  const shadows = new T.InstancedMesh(shadowGeo, basic({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), n);
  const puffGeo = keep(new T.RingGeometry(0.72, 1, 20)); puffGeo.rotateX(-Math.PI / 2);
  const puffs = new T.InstancedMesh(puffGeo, basic({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide }), n);
  for (const m of [pieces, shadows, puffs]) { m.frustumCulled = false; m.instanceMatrix.setUsage(T.DynamicDrawUsage); root.add(m); }
  const tint = new T.Color(), hide = new T.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < n; i++) { puffs.setColorAt(i, tint.set(0, 0, 0)); for (const m of [pieces, shadows, puffs]) m.setMatrixAt(i, hide); }
  puffs.instanceColor.setUsage(T.DynamicDrawUsage);

  // the line at the foot of the block: past it a piece is lost
  const lineGeo = keep(new T.PlaneGeometry(ch.halfWidth * 2 + 1.5, 0.32)); lineGeo.rotateX(-Math.PI / 2);
  const lineMat = basic({ color: oranges.colour, transparent: true, opacity: 0.7, depthWrite: false, blending: T.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2 });
  const line = new T.Mesh(lineGeo, lineMat);
  place(ch.lostAt, 0);
  line.position.set(xz.x, ground(xz.x, xz.z) + 0.03, xz.z);
  line.rotation.y = -streetHeading;
  root.add(line);

  // (reused every frame)
  const m4 = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(0, 0, 0, 'YXZ'), at = new T.Vector3(), sc = new T.Vector3();
  const puffColour = new T.Color(kind.colour);
  const heading = new Float64Array(n);
  let clock = 0;

  function update(st, dt) {
    clock += Math.min(0.1, dt || 0);
    const cargo = st?.cargo;
    if (!cargo) return;
    const now = st.time ?? 0, car = st.prev;
    // the robot rocks as each burst spills, then stands there looking down the hill
    const b = st.burst ?? -1, since = b >= 0 ? now - ch.bursts[b][0] : 9;
    robot.rotation.z = Math.sin(clock * 17) * 0.09 * Math.max(0, 1 - since / 0.9);
    robot.rotation.y = -robotHeading + Math.sin(clock * 1.3) * 0.12;
    lineMat.opacity = 0.55 + 0.25 * Math.sin(clock * 4);
    for (let i = 0; i < n; i++) {
      const state = cargo.state[i];
      let s = cargo.s[i], u = cargo.u[i], y = cargo.y[i], scale = 1, shadow = 1;
      if (state === PIECE.WAIT) y = kind.radius + (y - 0.35) * 0.8; // (in the crate)
      else if (state === PIECE.LOST) {
        const k = (now - cargo.since[i]) / LOST_FADE;
        if (k >= 1) { pieces.setMatrixAt(i, hide); shadows.setMatrixAt(i, hide); puffs.setMatrixAt(i, hide); continue; }
        s += cargo.vs[i] * (now - cargo.since[i]); u += cargo.vu[i] * (now - cargo.since[i]) * 0.5; y = kind.radius;
        scale = 1 - k; shadow = scale;
      }
      // where it is on the road (the road's own height under it)
      ch.path.at(s, p);
      let x = p.x - p.fz * u, z = p.z + p.fx * u;
      const road = ground(x, z);
      let wy = road + y;
      if (state === PIECE.ROLL || state === PIECE.AIR) {
        const vx = p.fx * cargo.vs[i] - p.fz * cargo.vu[i], vz = p.fz * cargo.vs[i] + p.fx * cargo.vu[i];
        if (vx * vx + vz * vz > 0.01) heading[i] = Math.atan2(vx, -vz);
      } else if (state === PIECE.WAIT) heading[i] = streetHeading;
      // caught: it hops up onto the cab and is gone; a puff where it was caught
      puffs.setMatrixAt(i, hide);
      if (state === PIECE.CAUGHT) {
        const k = (now - cargo.since[i]) / CAUGHT_POP;
        shadows.setMatrixAt(i, hide);
        if (k >= 1 || !car) { pieces.setMatrixAt(i, hide); } else {
          const ty = ground(car.x, car.z) + car.lift + 1.55, ease = k * (2 - k);
          const fx = x, fz = z, fy = wy;
          x = fx + (car.x - fx) * ease; z = fz + (car.z - fz) * ease;
          wy = fy + (ty - fy) * ease + Math.sin(Math.PI * k) * 0.9;
          const squash = 1 + 0.35 * Math.sin(Math.PI * Math.min(1, k * 2));
          sc.set(squash * (1 - k * 0.6), (1 / squash) * (1 - k * 0.6), squash * (1 - k * 0.6));
          e.set(-cargo.spin[i], -heading[i], 0); q.setFromEuler(e);
          pieces.setMatrixAt(i, m4.compose(at.set(x, wy, z), q, sc));
        }
        const kp = (now - cargo.since[i]) / PUFF;
        if (kp < 1) {
          place(cargo.s[i], cargo.u[i]);
          puffs.setMatrixAt(i, m4.compose(at.set(xz.x, ground(xz.x, xz.z) + 0.35 + kp * 0.5, xz.z), q.identity(), sc.setScalar(0.25 + kp * 0.9)));
          puffs.setColorAt(i, tint.copy(puffColour).multiplyScalar(1 - kp));
        }
        continue;
      }
      e.set(-cargo.spin[i], -heading[i], 0); q.setFromEuler(e);
      pieces.setMatrixAt(i, m4.compose(at.set(x, wy, z), q, sc.setScalar(scale)));
      // the shadow: smaller and fainter the higher it flies
      const hy = Math.max(0, y - kind.radius), sz = kind.radius * 1.25 * shadow / (1 + hy * 1.6);
      if (state === PIECE.WAIT) shadows.setMatrixAt(i, hide);
      else shadows.setMatrixAt(i, m4.compose(at.set(x, road + 0.02, z), q.identity(), sc.set(sz, 1, sz)));
    }
    pieces.instanceMatrix.needsUpdate = true; shadows.instanceMatrix.needsUpdate = true;
    puffs.instanceMatrix.needsUpdate = true; puffs.instanceColor.needsUpdate = true;
  }

  return {
    update,
    dispose() {
      scene.remove(root);
      for (const m of [pieces, shadows, puffs]) m.dispose();
      for (const x of made) x.dispose();
    },
  };
}
