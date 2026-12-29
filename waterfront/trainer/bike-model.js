// The player's road bike: an original aero race bike (deep-section carbon wheels, integrated bar and stem, dropped
// seat stays, disc brakes, 2×12 drivetrain), modelled here in code so every tube keeps its true shape at any
// distance. No maker's design is copied and no maker's name is on it: the down tube says FOG CITY.
//
// The bike faces -Z, X is to its right, Y up; the origin is on the ground under the bottom bracket.
// createBikeModel() → { group, steer (the fork, front wheel and bar that turn), parts, setPaint, setReflection,
//   pose({ roll, crank, steer }) }.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x, y, z) => new T.Vector3(x, y, z);
const UP = V(0, 1, 0);

// ------------------------------------------------------------------ geometry (metres): a 56 cm race frame
export const GEO = Object.freeze({
  tyreR: 0.3365,                 // 700×28 on a wide rim
  bb: V(0, 0.266, 0),
  rearAxle: V(0, 0.3365, 0.408),
  frontAxle: V(0, 0.3365, -0.587),
  headTop: V(0, 0.800, -0.392),
  headBottom: V(0, 0.664, -0.434),
  seatTop: V(0, 0.712, 0.133),
  saddle: V(0, 0.972, 0.215),
  crank: 0.1725,
  barY: 0.816, barZ: -0.517,
  hood: V(0.2, 0.838, -0.618),
});
// the steering axis: from the head tube's top down through its bottom
export const STEER_AXIS = GEO.headBottom.clone().sub(GEO.headTop).normalize();

// ------------------------------------------------------------------ textures drawn once
function canvasTexture(w, h, draw, { repeat = [1, 1], srgb = true } = {}) {
  const c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!c) return null;
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.repeat.set(...repeat);
  if (srgb) t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
let shared;
function textures() {
  return (shared ??= {
    // 3K twill carbon: diagonal tows, each a little lighter along its middle
    carbon: canvasTexture(128, 128, (g, w, h) => {
      g.fillStyle = '#0d0e10'; g.fillRect(0, 0, w, h);
      const n = 8, s = w / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const along = (i + j) % 4 < 2;
        const grad = along ? g.createLinearGradient(i * s, 0, i * s + s, 0) : g.createLinearGradient(0, j * s, 0, j * s + s);
        grad.addColorStop(0, '#0b0c0e'); grad.addColorStop(0.5, along ? '#2a2c31' : '#1c1e22'); grad.addColorStop(1, '#0b0c0e');
        g.fillStyle = grad; g.fillRect(i * s + 0.5, j * s + 0.5, s - 1, s - 1);
      }
    }, { repeat: [1, 1] }),
    // bar tape: an overlapping wrap of soft black with a fine perforation
    tape: canvasTexture(64, 64, (g, w, h) => {
      g.fillStyle = '#141517'; g.fillRect(0, 0, w, h);
      for (let k = -2; k < 4; k++) {
        g.strokeStyle = '#050506'; g.lineWidth = 3;
        g.beginPath(); g.moveTo(0, k * 22); g.lineTo(w, k * 22 + 26); g.stroke();
        g.strokeStyle = '#26282b'; g.lineWidth = 1;
        g.beginPath(); g.moveTo(0, k * 22 + 4); g.lineTo(w, k * 22 + 30); g.stroke();
      }
      g.fillStyle = '#08090a';
      for (let x = 4; x < w; x += 8) for (let y = 4; y < h; y += 8) g.fillRect(x, y, 1.4, 1.4);
    }),
    // the chain: links along U, one link per 12.7 mm
    chain: canvasTexture(64, 16, (g, w, h) => {
      g.fillStyle = '#3a3d41'; g.fillRect(0, 0, w, h);
      for (let k = 0; k < 2; k++) {
        const x = k * 32;
        const grad = g.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, '#5e6368'); grad.addColorStop(0.5, '#c9ced2'); grad.addColorStop(1, '#4a4e52');
        g.fillStyle = grad; g.fillRect(x + 2, 2, 28, h - 4);
        g.fillStyle = '#16181a'; g.beginPath(); g.arc(x + 6, h / 2, 3.4, 0, 7); g.arc(x + 26, h / 2, 3.4, 0, 7); g.fill();
        g.fillStyle = '#8b9095'; g.beginPath(); g.arc(x + 6, h / 2, 1.8, 0, 7); g.arc(x + 26, h / 2, 1.8, 0, 7); g.fill();
      }
    }),
    // the tyre's tread: a fine file pattern in the middle, smooth shoulders
    tread: canvasTexture(16, 256, (g, w, h) => {
      g.fillStyle = '#171717'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#0e0e0e';
      for (let y = 0; y < h; y += 3) g.fillRect(4, y, 8, 1);
    }, { repeat: [1, 1] }),
    decal: canvasTexture(1024, 128, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.font = 'italic 900 96px "Helvetica Neue", Arial, sans-serif';
      g.textBaseline = 'middle'; g.textAlign = 'center';
      g.fillStyle = 'rgba(255,255,255,0.96)';
      g.fillText('FOG CITY', w / 2, h / 2 + 4);
    }, { repeat: [1, 1] }),
    rimDecal: canvasTexture(1024, 64, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.font = '800 40px "Helvetica Neue", Arial, sans-serif';
      g.textBaseline = 'middle';
      g.fillStyle = 'rgba(235,238,240,0.85)';
      for (let k = 0; k < 2; k++) g.fillText('FOG CITY  AERO 55', k * w / 2 + 40, h / 2 + 2);
    }, { repeat: [1, 1] }),
  });
}

// ------------------------------------------------------------------ materials
function materials(paintHex) {
  const tx = textures();
  const carbon = new T.MeshPhysicalMaterial({ name: 'bike-carbon', color: 0xffffff, map: tx.carbon, roughness: 0.42, metalness: 0.1, clearcoat: 0.6, clearcoatRoughness: 0.35 });
  if (carbon.map) carbon.map.repeat.set(1, 1);
  return {
    paint: new T.MeshPhysicalMaterial({ name: 'bike-paint', color: paintHex, roughness: 0.32, metalness: 0.45, clearcoat: 1, clearcoatRoughness: 0.06 }),
    carbon,
    rim: new T.MeshPhysicalMaterial({ name: 'bike-rim', color: 0xffffff, map: tx.carbon?.clone(), roughness: 0.5, metalness: 0.05, clearcoat: 0.35, clearcoatRoughness: 0.5 }),
    tyre: new T.MeshStandardMaterial({ name: 'bike-tyre', color: 0x1b1b1b, roughness: 0.88, metalness: 0, map: tx.tread }),
    sidewall: new T.MeshStandardMaterial({ name: 'bike-sidewall', color: 0x8a6a45, roughness: 0.8 }),
    alloy: new T.MeshStandardMaterial({ name: 'bike-alloy', color: 0xb9bec4, roughness: 0.28, metalness: 0.95 }),
    darkAlloy: new T.MeshStandardMaterial({ name: 'bike-dark-alloy', color: 0x2b2e33, roughness: 0.35, metalness: 0.85 }),
    steel: new T.MeshStandardMaterial({ name: 'bike-steel', color: 0xd8dce0, roughness: 0.18, metalness: 1 }),
    rubber: new T.MeshStandardMaterial({ name: 'bike-rubber', color: 0x111214, roughness: 0.75 }),
    tape: new T.MeshStandardMaterial({ name: 'bike-tape', color: 0xffffff, map: tx.tape, roughness: 0.85 }),
    saddle: new T.MeshPhysicalMaterial({ name: 'bike-saddle', color: 0x121314, roughness: 0.55, sheen: 0.5, sheenRoughness: 0.6, sheenColor: 0x444444 }),
    chain: new T.MeshStandardMaterial({ name: 'bike-chain', color: 0xffffff, map: tx.chain, roughness: 0.35, metalness: 0.9 }),
    decal: new T.MeshBasicMaterial({ name: 'bike-decal', map: tx.decal, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
    rimDecal: new T.MeshBasicMaterial({ name: 'bike-rim-decal', map: tx.rimDecal, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
    screen: new T.MeshBasicMaterial({ name: 'bike-screen', color: 0xffffff }),
    bottle: new T.MeshPhysicalMaterial({ name: 'bike-bottle', color: 0xf4f6f7, roughness: 0.4, transmission: 0, clearcoat: 0.2 }),
  };
}

// ------------------------------------------------------------------ swept tubes
/** A truncated airfoil (NACA 00xx, Kamm tail at 82 % chord) or an ellipse, as unit 2D points: x across, y along the chord. */
function profile(kind, n) {
  const pts = [];
  if (kind === 'round' || kind === 'oval') {
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; pts.push([Math.cos(a), -Math.sin(a)]); } // (clockwise, as the airfoil runs: faces outward)
    return pts;
  }
  const cut = kind === 'teardrop' ? 1 : 0.82;
  const half = Math.floor(n / 2);
  const thick = (x) => 5 * 0.2 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4) / 0.1;
  // x: 0 leading edge … cut; the chord runs from +1 (front) to -1 (tail) in y
  const side = [];
  for (let i = 0; i <= half; i++) {
    const s = i / half, x = cut * (1 - Math.cos(s * Math.PI)) / 2;
    side.push([thick(x), 1 - (2 * x) / cut]);
  }
  for (const [t, y] of side) pts.push([t, y]);
  for (let i = side.length - 2; i > 0; i--) pts.push([-side[i][0], side[i][1]]);
  // normalise the width to 1
  const maxW = Math.max(...pts.map((p) => Math.abs(p[0])));
  return pts.map(([x, y]) => [x / maxW, y]);
}

/**
 * A tube swept along `path` (Vector3s, or a Curve sampled `steps` times). size(t) → [half width, half chord];
 * the chord lies along `hint` (leading edge toward it) where that is not along the tube, else along `fallback`.
 */
function sweep(path, { size = () => [0.01, 0.01], kind = 'aero', hint = V(0, 0, -1), fallback = V(0, 1, 0), sides = 28, steps = 24, caps = true } = {}) {
  const points = Array.isArray(path) ? (path.length > 2 ? new T.CatmullRomCurve3(path, false, 'centripetal').getPoints(steps) : path) : path.getPoints(steps);
  const prof = profile(kind, sides), n = prof.length, m = points.length;
  const pos = [], uv = [], idx = [];
  const tangent = new T.Vector3(), chord = new T.Vector3(), across = new T.Vector3();
  let lengthSoFar = 0;
  const prev = new T.Vector3(), transported = new T.Vector3(), fromHint = new T.Vector3();
  for (let j = 0; j < m; j++) {
    const a = points[Math.max(0, j - 1)], b = points[Math.min(m - 1, j + 1)];
    tangent.subVectors(b, a).normalize();
    // where the tube runs along the hint, carry the last ring's chord on (parallel transport) rather than jump to the
    // fallback: a jump turns the profile a quarter round between two rings and pinches the tube shut there. Near that
    // band the chord blends between the carried one and the hint's, so leaving it is as smooth as entering it.
    const along = Math.abs(hint.dot(tangent));
    if (!j) chord.copy(along <= 0.92 ? hint : fallback);
    else {
      const w = Math.min(1, Math.max(0, (0.92 - along) / 0.12));
      transported.copy(prev).addScaledVector(tangent, -prev.dot(tangent)).normalize();
      fromHint.copy(hint).addScaledVector(tangent, -hint.dot(tangent));
      if (w > 0 && fromHint.lengthSq() > 1e-8) {
        fromHint.normalize();
        // (round and oval sections look the same turned half round: take the nearer way)
        if ((kind === 'round' || kind === 'oval') && fromHint.dot(transported) < 0) fromHint.negate();
        chord.copy(transported).lerp(fromHint, w);
        if (chord.lengthSq() < 1e-8) chord.copy(fromHint);
      } else chord.copy(transported);
    }
    chord.addScaledVector(tangent, -chord.dot(tangent)).normalize();
    prev.copy(chord);
    across.crossVectors(chord, tangent).normalize();
    if (j) lengthSoFar += points[j].distanceTo(points[j - 1]);
    const [w, d] = size(j / (m - 1));
    for (let i = 0; i < n; i++) {
      const [px, py] = prof[i];
      const p = points[j].clone().addScaledVector(across, px * w).addScaledVector(chord, py * d);
      pos.push(p.x, p.y, p.z);
      uv.push(i / n, lengthSoFar * 8);
    }
  }
  for (let j = 0; j < m - 1; j++) for (let i = 0; i < n; i++) {
    const a = j * n + i, b = j * n + ((i + 1) % n), c = (j + 1) * n + i, d = (j + 1) * n + ((i + 1) % n);
    idx.push(a, c, b, b, c, d);
  }
  if (caps) for (const [j, flip] of [[0, true], [m - 1, false]]) {
    const centre = pos.length / 3, p = points[j];
    pos.push(p.x, p.y, p.z); uv.push(0.5, 0.5);
    for (let i = 0; i < n; i++) {
      const a = j * n + i, b = j * n + ((i + 1) % n);
      if (flip) idx.push(centre, a, b); else idx.push(centre, b, a);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const lerp = (a, b, t) => a + (b - a) * t;
const taper = (w0, d0, w1, d1) => (t) => [lerp(w0, w1, t), lerp(d0, d1, t)];

/** A solid of revolution about the X axis (the wheel's axle): `pts` are [radius, x] pairs. */
function lathe(pts, segments = 96) {
  const g = new T.LatheGeometry(pts.map(([r, x]) => new T.Vector2(r, x)), segments);
  g.rotateZ(-Math.PI / 2); // (lathe axis Y → X)
  return g;
}
/** A toothed ring (chainring, cog) of `teeth` in the YZ plane, `thick` across X. */
function gear(teeth, { hole = 0, thick = 0.0022, toothDepth = 0.0042, bolts = 0 } = {}) {
  const r = (teeth * 0.0127) / (2 * Math.PI);
  const s = new T.Shape();
  const n = teeth * 4;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, phase = i % 4;
    const rr = phase === 1 || phase === 2 ? r + toothDepth * 0.55 : r - toothDepth * 0.45;
    const p = [Math.cos(a) * rr, Math.sin(a) * rr];
    if (!i) s.moveTo(...p); else s.lineTo(...p);
  }
  if (hole) { const h = new T.Path(); h.absarc(0, 0, hole, 0, Math.PI * 2, true); s.holes.push(h); }
  for (let k = 0; k < bolts; k++) {
    const a = (k / bolts) * Math.PI * 2, h = new T.Path();
    h.absarc(Math.cos(a) * (hole + 0.006), Math.sin(a) * (hole + 0.006), 0.003, 0, Math.PI * 2, true);
    s.holes.push(h);
  }
  const g = new T.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelThickness: 0.0004, bevelSize: 0.0004, bevelSegments: 1, curveSegments: 16 });
  g.translate(0, 0, -thick / 2);
  g.rotateY(Math.PI / 2); // (shape in XY → YZ, thickness along X)
  return { geometry: g, r };
}
/** A drilled brake rotor of radius r. */
function rotor(r) {
  const s = new T.Shape();
  s.absarc(0, 0, r, 0, Math.PI * 2, false);
  const inner = new T.Path(); inner.absarc(0, 0, r - 0.017, 0, Math.PI * 2, true); s.holes.push(inner);
  const ring = new T.ExtrudeGeometry(s, { depth: 0.0018, bevelEnabled: false, curveSegments: 48 });
  // the alloy spider: six arms to the hub
  const spider = new T.Shape();
  spider.absarc(0, 0, 0.026, 0, Math.PI * 2, false);
  const parts = [ring];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const arm = new T.BoxGeometry(0.006, r - 0.03, 0.002);
    arm.translate(0, (r - 0.03) / 2 + 0.012, 0.0009);
    arm.rotateZ(a + 0.25);
    parts.push(arm);
  }
  const hub = new T.CylinderGeometry(0.024, 0.024, 0.003, 24); hub.rotateX(Math.PI / 2); hub.translate(0, 0, 0.0009);
  parts.push(hub);
  const g = mergeGeometries(parts.map((p) => { p.deleteAttribute('uv'); p.deleteAttribute('normal'); return p.toNonIndexed(); }));
  g.computeVertexNormals();
  g.rotateY(Math.PI / 2);
  return g;
}
/** A flat plate in the YZ plane, `thick` across X, from a 2D outline whose points are [z, y] (same frame as gear()). */
function plate(outline, thick, { bevel = 0.0005 } = {}) {
  const s = new T.Shape();
  outline.forEach(([z, y], i) => (i ? s.lineTo(-z, y) : s.moveTo(-z, y)));
  const g = new T.ExtrudeGeometry(s, { depth: thick, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -thick / 2);
  g.rotateY(Math.PI / 2);
  return g;
}
/** The outline of a capsule round two centres ([z, y]) of radius r: a derailleur cage plate. */
function capsule(c1, c2, r, n = 12) {
  const phi = Math.atan2(c2[1] - c1[1], c2[0] - c1[0]), pts = [];
  for (let i = 0; i <= n; i++) { const a = phi - Math.PI / 2 + (i / n) * Math.PI; pts.push([c2[0] + Math.cos(a) * r, c2[1] + Math.sin(a) * r]); }
  for (let i = 0; i <= n; i++) { const a = phi + Math.PI / 2 + (i / n) * Math.PI; pts.push([c1[0] + Math.cos(a) * r, c1[1] + Math.sin(a) * r]); }
  return pts;
}
/** An arc band (an annular sector) about [z, y] = [0, 0], from bearing a0 to a1 (radians, 0 = forward/-Z, π/2 = up). */
function arcBand(r0, r1, a0, a1, n = 16) {
  const pts = [];
  for (let i = 0; i <= n; i++) { const a = lerp(a0, a1, i / n); pts.push([-Math.cos(a) * r1, Math.sin(a) * r1]); }
  for (let i = n; i >= 0; i--) { const a = lerp(a0, a1, i / n); pts.push([-Math.cos(a) * r0, Math.sin(a) * r0]); }
  return pts;
}
const mesh = (g, m, parent, { cast = true } = {}) => { const o = new T.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; parent?.add(o); return o; };


/**
 * One draw per material: the meshes under `root` that do not move against it (all but those under `skip`) are baked into
 * root's frame and merged by material. The bike is close to the camera all the time; this keeps it to a few dozen draws.
 */
function mergeStatic(root, skip = []) {
  root.updateMatrixWorld(true);
  const inv = new T.Matrix4().copy(root.matrixWorld).invert();
  const byMaterial = new Map(), gone = [];
  const walk = (o) => {
    if (skip.includes(o)) return;
    for (const c of o.children) walk(c);
    if (o.isMesh && o !== root) {
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(new T.Matrix4().multiplyMatrices(inv, o.matrixWorld));
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      const key = o.material;
      if (!byMaterial.has(key)) byMaterial.set(key, { list: [], cast: false });
      const entry = byMaterial.get(key);
      entry.list.push(g); entry.cast ||= o.castShadow;
      gone.push(o);
    }
  };
  walk(root);
  for (const o of gone) { o.parent.remove(o); o.geometry.dispose(); }
  // (empty groups left behind go too)
  const prune = (o) => { for (const c of [...o.children]) { if (skip.includes(c)) continue; prune(c); if (c.isGroup && !c.children.length) o.remove(c); } };
  prune(root);
  for (const [material, { list, cast }] of byMaterial) {
    const m = new T.Mesh(mergeGeometries(list), material);
    list.forEach((g) => g.dispose());
    m.castShadow = cast; m.receiveShadow = true;
    m.name = 'bike:' + material.name;
    root.add(m);
  }
}

// ------------------------------------------------------------------ wheel
function buildWheel(mat, { depth, rear }) {
  const g = new T.Group();
  const bead = 0.3095, inner = bead - depth, halfW = 0.0128;
  // the rim: wide U section, blunt inner edge (a modern aero hoop), carbon all round
  const rimProfile = [
    [bead - 0.001, -0.0105], [bead + 0.0035, -0.0112], [bead + 0.004, -0.0098], [bead, -0.0098],
    [bead - 0.006, -halfW], [bead - depth * 0.35, -halfW - 0.0012], [bead - depth * 0.7, -halfW + 0.0004],
    [inner + 0.006, -0.0085], [inner + 0.0015, -0.005], [inner, 0],
    [inner + 0.0015, 0.005], [inner + 0.006, 0.0085], [bead - depth * 0.7, halfW - 0.0004],
    [bead - depth * 0.35, halfW + 0.0012], [bead - 0.006, halfW], [bead, 0.0098], [bead + 0.004, 0.0098], [bead + 0.0035, 0.0112], [bead - 0.001, 0.0105],
  ];
  const rim = lathe(rimProfile.map(([r, x]) => [r, x]), 128);
  mesh(rim, mat.rim, g);
  // rim decals, both sides
  for (const side of [-1, 1]) {
    const ring = new T.RingGeometry(bead - depth * 0.72, bead - depth * 0.28, 128, 1);
    // map U around the ring
    const p = ring.attributes.position, uv = ring.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getY(i), p.getX(i)), r = Math.hypot(p.getX(i), p.getY(i));
      const u = (a / (Math.PI * 2) + 1) % 1;
      uv.setXY(i, side > 0 ? 1 - u : u, (r - (bead - depth * 0.72)) / (depth * 0.44));
    }
    ring.rotateY(side * Math.PI / 2);
    ring.translate(side * (halfW + 0.0016), 0, 0);
    mesh(ring, mat.rimDecal, g, { cast: false });
  }
  // the tyre: a 28 mm slick, a hair flatter than round, tan sidewalls below the tread
  const tyreR = 0.0138, centre = bead + 0.0115;
  const tyre = new T.TorusGeometry(centre, tyreR, 20, 160);
  tyre.scale(1, 1, 1.0);
  tyre.rotateY(Math.PI / 2);
  const tuv = tyre.attributes.uv;
  for (let i = 0; i < tuv.count; i++) tuv.setXY(i, tuv.getY(i), tuv.getX(i) * 260);
  mesh(tyre, mat.tyre, g);
  const wall = new T.TorusGeometry(centre - 0.004, tyreR * 0.93, 12, 128, Math.PI * 2);
  wall.rotateY(Math.PI / 2);
  const side = mesh(wall, mat.sidewall, g);
  side.scale.set(1.02, 0.985, 0.985);
  // hub: flanges, body, end caps; the rear carries the freehub and its cassette
  const hubPts = rear
    ? [[0.006, -0.068], [0.015, -0.068], [0.016, -0.06], [0.028, -0.05], [0.028, -0.046], [0.014, -0.044], [0.0135, 0.02], [0.022, 0.03], [0.022, 0.034], [0.015, 0.036], [0.017, 0.066], [0.006, 0.066]]
    : [[0.006, -0.05], [0.014, -0.05], [0.015, -0.043], [0.027, -0.036], [0.027, -0.032], [0.013, -0.03], [0.0125, 0.03], [0.022, 0.035], [0.022, 0.039], [0.014, 0.041], [0.014, 0.05], [0.006, 0.05]];
  mesh(lathe(hubPts, 48), mat.darkAlloy, g);
  // bladed spokes: 24 (rear) or 20 (front), straight-pull, two-cross
  const count = rear ? 24 : 20, spokes = [];
  for (let k = 0; k < count; k++) {
    const left = k % 2 === 0;
    const flangeX = left ? (rear ? -0.047 : -0.034) : (rear ? 0.032 : 0.037);
    const a = (k / count) * Math.PI * 2;
    const lead = (left ? 1 : -1) * 0.55; // tangential lacing
    const hub = V(flangeX, Math.cos(a + lead) * 0.026, Math.sin(a + lead) * 0.026);
    const end = V(flangeX * 0.18, Math.cos(a) * (inner + 0.002), Math.sin(a) * (inner + 0.002));
    const len = hub.distanceTo(end);
    const s = new T.BoxGeometry(0.0009, len, 0.0034);
    s.translate(0, len / 2, 0);
    const dir = end.clone().sub(hub).normalize();
    const q = new T.Quaternion().setFromUnitVectors(UP, dir);
    // the blade's flat side faces the wind (along the wheel's turning direction)
    const twist = new T.Quaternion().setFromAxisAngle(dir, 0);
    s.applyQuaternion(q.premultiply(twist));
    s.translate(hub.x, hub.y, hub.z);
    s.deleteAttribute('uv');
    spokes.push(s);
  }
  mesh(mergeGeometries(spokes), mat.darkAlloy, g);
  // brake rotor on the left
  const disc = mesh(rotor(rear ? 0.07 : 0.08), mat.steel, g);
  disc.position.x = rear ? -0.058 : -0.044;
  return g;
}

// ------------------------------------------------------------------ the whole bike
export const PAINTS = Object.freeze({
  'golden-gate': { name: 'International Orange', hex: 0xc0362c },
  'bay-blue': { name: 'Bay Blue', hex: 0x1d4f8c },
  'fog': { name: 'Fog Pearl', hex: 0xd9dcdf },
  'stealth': { name: 'Stealth', hex: 0x1b1d21 },
  'sutro': { name: 'Sutro Red', hex: 0x8e1d22 },
  'cypress': { name: 'Cypress Green', hex: 0x2c4a3a },
});
export const DEFAULT_PAINT = 'stealth';

export function createBikeModel({ paint = DEFAULT_PAINT } = {}) {
  const mat = materials(PAINTS[paint]?.hex ?? PAINTS[DEFAULT_PAINT].hex);
  const group = new T.Group();
  group.name = 'trainer:bike';
  const frame = new T.Group(); frame.name = 'frame'; group.add(frame);
  const { bb, rearAxle, frontAxle, headTop, headBottom, seatTop, saddle } = GEO;
  const fwd = V(0, 0, -1);

  // --- main triangle: deep truncated-airfoil tubes, wider where they meet the bottom bracket
  // head tube: one deep aero section from the top cover to the crown race (tapered steerer inside)
  mesh(sweep([V(0, 0.836, -0.384), V(0, 0.742, -0.413), V(0, 0.648, -0.442)],
    { size: (t) => [lerp(0.0215, 0.0255, t), lerp(0.040, 0.047, t)], hint: fwd, kind: 'aero', steps: 12 }), mat.paint, frame);
  // down tube: its top end buried in the head tube, widest where it meets the bottom bracket
  mesh(sweep([V(0, 0.705, -0.418), V(0, 0.55, -0.30), V(0, 0.38, -0.12), V(0, 0.285, -0.015)],
    { size: (t) => [lerp(0.019, 0.031, t * t), lerp(0.036, 0.030, t)], hint: fwd, steps: 30 }), mat.paint, frame);
  // top tube: sloping down to a low seat cluster, taller at the head
  mesh(sweep([V(0, 0.792, -0.405), V(0, 0.783, -0.30), V(0, 0.763, -0.12), V(0, 0.716, 0.127)],
    { size: (t) => { const e = Math.exp(-t * 7); return [lerp(0.0145, 0.019, e), lerp(0.017, 0.034, e)]; }, kind: 'oval', hint: UP, fallback: UP, steps: 30 }), mat.paint, frame);
  // seat tube: aero, hugging the rear tyre's front
  mesh(sweep([V(0, 0.27, 0.012), V(0, 0.45, 0.075), V(0, 0.60, 0.107), seatTop.clone()],
    { size: (t) => [lerp(0.024, 0.016, t), lerp(0.030, 0.025, t)], hint: fwd, steps: 28 }), mat.paint, frame);
  // bottom bracket shell
  const shell = new T.CylinderGeometry(0.024, 0.024, 0.086, 32); shell.rotateZ(Math.PI / 2); shell.translate(bb.x, bb.y, bb.z);
  mesh(shell, mat.paint, frame);

  // --- rear triangle: dropped seat stays, asymmetric chainstays (the drive side is the right)
  for (const s of [-1, 1]) {
    mesh(sweep([V(s * 0.013, 0.612, 0.104), V(s * 0.045, 0.52, 0.22), V(s * 0.062, 0.40, 0.355), V(s * 0.066, 0.343, 0.402)],
      { size: taper(0.008, 0.016, 0.0065, 0.0095), hint: V(0, -1, -1).normalize(), steps: 26 }), mat.paint, frame);
    mesh(sweep([V(s * 0.03, 0.262, 0.03), V(s * 0.058, 0.288, 0.2), V(s * 0.064, 0.33, 0.395)],
      { size: s > 0 ? taper(0.012, 0.022, 0.0075, 0.012) : taper(0.010, 0.019, 0.007, 0.011), kind: 'oval', hint: UP, fallback: UP, steps: 22 }), mat.paint, frame);
    // dropouts and thru-axle ends
    mesh(new T.BoxGeometry(0.008, 0.045, 0.032).translate(s * 0.066, 0.3365, 0.405), mat.paint, frame);
  }
  const rearAxleRod = new T.CylinderGeometry(0.0075, 0.0075, 0.152, 16); rearAxleRod.rotateZ(Math.PI / 2); rearAxleRod.translate(0, rearAxle.y, rearAxle.z);
  mesh(rearAxleRod, mat.darkAlloy, frame);
  // the brake caliper on the left chainstay, flat mount
  mesh(sweep([V(-0.061, 0.392, 0.328), V(-0.062, 0.396, 0.352), V(-0.061, 0.392, 0.376)], { size: (t) => [0.0085, lerp(0.011, 0.014, Math.sin(t * Math.PI))], kind: 'oval', hint: UP, fallback: UP, steps: 10 }), mat.darkAlloy, frame);

  // --- seatpost (aero, D section) and saddle (short-nose race saddle with carbon rails)
  mesh(sweep([seatTop.clone().add(V(0, -0.02, -0.006)), saddle.clone().add(V(0, -0.045, -0.013))],
    { size: () => [0.0125, 0.024], hint: fwd, steps: 2 }), mat.paint, frame);
  const saddleTop = new T.Group(); saddleTop.position.copy(saddle); frame.add(saddleTop);
  const width = (t) => (t < 0.45 ? lerp(0.016, 0.03, t / 0.45) : lerp(0.03, 0.07, Math.min(1, (t - 0.45) / 0.4)));
  mesh(sweep([V(0, -0.006, -0.155), V(0, 0.0, -0.06), V(0, 0.0, 0.03), V(0, -0.004, 0.09)],
    { size: (t) => [width(t), 0.014], kind: 'oval', hint: UP, fallback: UP, steps: 30, sides: 32 }), mat.saddle, saddleTop);
  for (const s of [-1, 1]) mesh(sweep([V(s * 0.012, -0.02, -0.12), V(s * 0.022, -0.04, -0.02), V(s * 0.03, -0.022, 0.07)],
    { size: () => [0.0035, 0.0045], kind: 'oval', hint: UP, steps: 14 }), mat.carbon, saddleTop);
  mesh(new T.BoxGeometry(0.03, 0.022, 0.04).translate(0, -0.048, -0.02), mat.darkAlloy, saddleTop); // clamp

  // --- bottle cage and bottle on the down tube
  const bottle = new T.Group();
  bottle.position.set(0, 0.47, -0.205);
  bottle.rotation.x = -0.73;
  frame.add(bottle);
  mesh(new T.CylinderGeometry(0.036, 0.036, 0.19, 28).translate(0, 0.095 + 0.03, 0.045), mat.bottle, bottle);
  mesh(new T.CylinderGeometry(0.02, 0.028, 0.03, 20).translate(0, 0.23, 0.045), mat.rubber, bottle);
  mesh(new T.CylinderGeometry(0.006, 0.01, 0.02, 12).translate(0, 0.255, 0.045), mat.rubber, bottle);
  for (const s of [-1, 1]) mesh(sweep([V(s * 0.03, 0.02, 0.02), V(s * 0.04, 0.12, 0.05), V(s * 0.03, 0.2, 0.04)], { size: () => [0.003, 0.004], kind: 'oval', steps: 10 }), mat.carbon, bottle);

  // --- down tube decals (both sides), on the tube's widest line
  {
    const top = V(0, 0.705, -0.418), bottom = V(0, 0.285, -0.015);
    const along = bottom.clone().sub(top).normalize();
    const chordDir = fwd.clone().addScaledVector(along, -fwd.dot(along)).normalize();
    for (const s of [-1, 1]) {
      const d = new T.PlaneGeometry(0.29, 0.026);
      const u = s > 0 ? along.clone().negate() : along.clone(), n = V(s, 0, 0), v = n.clone().cross(u);
      const centre = top.clone().lerp(bottom, 0.52).addScaledVector(chordDir, 0.0095);
      const w = lerp(0.019, 0.031, 0.52 * 0.52);
      d.applyMatrix4(new T.Matrix4().makeBasis(u, v, n));
      d.translate(centre.x + s * (w + 0.0012), centre.y, centre.z);
      mesh(d, mat.decal, frame, { cast: false });
    }
  }

  // --- the steering assembly: fork, front wheel, bar and stem turn together about the head tube's axis
  const steer = new T.Group(); steer.name = 'steer';
  steer.position.copy(headTop);
  group.add(steer);
  const local = (v) => v.clone().sub(headTop);
  // fork: crown blended into the head tube, legs with a forward sweep to the axle
  // the crown continues the head tube's section, then widens to the legs
  mesh(sweep([local(V(0, 0.650, -0.4415)), local(V(0, 0.628, -0.448)), local(V(0, 0.612, -0.453))],
    { size: (t) => [lerp(0.0256, 0.058, t * t), lerp(0.047, 0.040, t)], hint: fwd, kind: 'aero', steps: 8 }), mat.paint, steer);
  for (const s of [-1, 1]) {
    mesh(sweep([local(V(s * 0.045, 0.622, -0.452)), local(V(s * 0.052, 0.52, -0.49)), local(V(s * 0.053, 0.40, -0.55)), local(V(s * 0.053, 0.3365, -0.586))],
      { size: taper(0.012, 0.024, 0.0085, 0.015), hint: V(0, 0.3, -1).normalize(), steps: 24 }), mat.paint, steer);
    mesh(new T.BoxGeometry(0.008, 0.04, 0.03).translate(...local(V(s * 0.053, 0.3365, -0.587)).toArray()), mat.paint, steer);
  }
  const frontAxleRod = new T.CylinderGeometry(0.0075, 0.0075, 0.118, 16); frontAxleRod.rotateZ(Math.PI / 2);
  frontAxleRod.translate(...local(frontAxle).toArray());
  mesh(frontAxleRod, mat.darkAlloy, steer);
  mesh(sweep([local(V(-0.047, 0.428, -0.512)), local(V(-0.048, 0.402, -0.528)), local(V(-0.047, 0.376, -0.545))], // caliper, astride the rotor
    { size: (t) => [0.0085, lerp(0.011, 0.014, Math.sin(t * Math.PI))], kind: 'oval', hint: V(0, 0.5, 1).normalize(), steps: 10 }), mat.darkAlloy, steer);
  // steerer cover and spacers above the head tube
  const spacer = new T.CylinderGeometry(0.019, 0.02, 0.03, 28); spacer.scale(1, 1, 1.6); spacer.translate(0, 0.02, 0.006);
  mesh(spacer, mat.paint, steer);
  // integrated bar and stem: one carbon piece
  const stemStart = local(V(0, 0.835, -0.398)), stemEnd = local(V(0, GEO.barY, GEO.barZ));
  mesh(sweep([stemStart, stemStart.clone().lerp(stemEnd, 0.5).add(V(0, 0.004, 0)), stemEnd],
    { size: () => [0.017, 0.016], kind: 'oval', hint: UP, fallback: UP, steps: 12 }), mat.carbon, steer);
  // flat aero tops, rounding into the drops at their ends
  const tops = [V(-0.19, GEO.barY, GEO.barZ - 0.012), V(-0.1, GEO.barY, GEO.barZ - 0.003), V(0, GEO.barY, GEO.barZ), V(0.1, GEO.barY, GEO.barZ - 0.003), V(0.19, GEO.barY, GEO.barZ - 0.012)].map(local);
  const edge = (t) => { const e = Math.max(0, (Math.abs(t - 0.5) * 2 - 0.7) / 0.3); return e * e * (3 - 2 * e); };
  mesh(sweep(tops, { size: (t) => [lerp(0.0085, 0.0125, edge(t)), lerp(0.022, 0.0125, edge(t))], hint: V(0, 0, -1), fallback: V(0, 0, -1), steps: 40 }), mat.carbon, steer);
  for (const s of [-1, 1]) {
    // drops: out and forward to the hoods, then down and back; wrapped in tape
    const by = GEO.barY, bz = GEO.barZ;
    const drop = [V(s * 0.18, by, bz - 0.01), V(s * 0.198, by - 0.001, bz - 0.04), V(s * 0.203, by - 0.006, bz - 0.075), V(s * 0.207, by - 0.035, bz - 0.104),
      V(s * 0.21, by - 0.078, bz - 0.104), V(s * 0.213, by - 0.11, bz - 0.078), V(s * 0.215, by - 0.122, bz - 0.035), V(s * 0.215, by - 0.124, bz + 0.012)].map(local);
    mesh(sweep(drop, { size: () => [0.0125, 0.0125], kind: 'round', hint: V(1, 0, 0), steps: 48, sides: 20 }), mat.tape, steer);
    // the shift/brake lever: a hood on the bend, its horn up front, the blade down the front of the drop
    mesh(sweep([V(s * 0.201, by + 0.006, bz - 0.045), V(s * 0.203, by + 0.017, bz - 0.09), V(s * 0.204, by + 0.03, bz - 0.122), V(s * 0.205, by + 0.024, bz - 0.134)].map(local),
      { size: (t) => [lerp(0.0145, 0.011, t), lerp(0.017, 0.013, t)], kind: 'oval', hint: UP, fallback: UP, steps: 16 }), mat.rubber, steer);
    mesh(sweep([V(s * 0.205, by + 0.012, bz - 0.126), V(s * 0.208, by - 0.03, bz - 0.123), V(s * 0.21, by - 0.072, bz - 0.114), V(s * 0.212, by - 0.098, bz - 0.096)].map(local),
      { size: (t) => [lerp(0.0055, 0.0045, t), lerp(0.011, 0.008, t)], kind: 'oval', hint: V(0, 0, -1), steps: 16 }), mat.carbon, steer);
    // bar end plug
    const plug = new T.CylinderGeometry(0.0125, 0.0125, 0.006, 16); plug.rotateX(Math.PI / 2);
    plug.translate(...drop.at(-1).clone().add(V(0, 0, 0.003)).toArray());
    mesh(plug, mat.rubber, steer);
  }
  // out-front mount and the bike computer: its screen shows the watts (setScreen)
  const mountAt = local(V(0, GEO.barY + 0.01, GEO.barZ - 0.06));
  mesh(new T.BoxGeometry(0.014, 0.01, 0.07).translate(mountAt.x, mountAt.y - 0.005, mountAt.z + 0.02), mat.darkAlloy, steer);
  const unit = new T.Group(); unit.position.copy(mountAt).add(V(0, 0.016, -0.02)); unit.rotation.x = -0.35; steer.add(unit);
  mesh(new T.BoxGeometry(0.052, 0.014, 0.082), mat.rubber, unit);
  const screen = mesh(new T.PlaneGeometry(0.044, 0.07), mat.screen, unit, { cast: false });
  screen.rotation.x = -Math.PI / 2; screen.position.y = 0.0072;

  // --- wheels
  const front = buildWheel(mat, { depth: 0.05, rear: false });
  front.position.copy(local(frontAxle));
  steer.add(front);
  const rear = buildWheel(mat, { depth: 0.06, rear: true });
  rear.position.copy(rearAxle);
  group.add(rear);

  // --- drivetrain (right side): 2×12, 52/36 and 11–30, pedals, chain
  const cassette = new T.Group(); cassette.position.copy(rearAxle); group.add(cassette);
  [11, 12, 13, 14, 15, 17, 19, 21, 24, 27, 30].forEach((t, i) => {
    const c = gear(t, { thick: 0.0018, toothDepth: 0.0035, hole: 0.012 });
    mesh(c.geometry, i < 6 ? mat.steel : mat.alloy, cassette).position.x = 0.064 - i * 0.0039;
  });
  const crankset = new T.Group(); crankset.position.copy(bb); group.add(crankset);
  const bigRing = gear(52, { hole: 0.06 }), smallRing = gear(36, { hole: 0.045 });
  mesh(bigRing.geometry, mat.darkAlloy, crankset).position.x = 0.072;
  mesh(smallRing.geometry, mat.darkAlloy, crankset).position.x = 0.065;
  // the spider: four carbon arms behind the rings
  for (let k = 0; k < 4; k++) {
    const arm = sweep([V(0.068, 0, 0), V(0.068, 0.066, 0)], { size: (t) => [0.0045, lerp(0.016, 0.009, t)], kind: 'oval', hint: V(0, 0, 1), steps: 4 });
    arm.rotateX((k * Math.PI) / 2 + 0.4);
    mesh(arm, mat.carbon, crankset);
  }
  const spindle = new T.CylinderGeometry(0.0125, 0.0125, 0.15, 20); spindle.rotateZ(Math.PI / 2);
  mesh(spindle, mat.darkAlloy, crankset);
  const pedals = [];
  for (const s of [-1, 1]) {
    const dir = s; // the right arm points forward-down at crank 0, the left the other way
    const end = V(s * 0.082, 0, dir * GEO.crank);
    const arm = sweep([V(s * 0.075, 0, 0), V(s * 0.08, 0, dir * GEO.crank * 0.5), end],
      { size: taper(0.0105, 0.021, 0.008, 0.012), kind: 'oval', hint: UP, fallback: UP, steps: 12 });
    mesh(arm, mat.carbon, crankset);
    const pedal = new T.Group(); pedal.position.copy(end); crankset.add(pedal);
    // clipless road pedal: carbon body on a steel axle, a cleat on top
    const axle = new T.CylinderGeometry(0.0045, 0.0045, 0.05, 12); axle.rotateZ(Math.PI / 2); axle.translate(s * 0.025, 0, 0);
    mesh(axle, mat.steel, pedal);
    // the body: a rounded wedge, wide behind the axle and narrowing to a nose up front, seen from above
    const body = new T.Shape();
    body.moveTo(-0.033, 0.03); body.quadraticCurveTo(-0.036, -0.012, -0.012, -0.044); body.quadraticCurveTo(0, -0.05, 0.012, -0.044);
    body.quadraticCurveTo(0.036, -0.012, 0.033, 0.03); body.quadraticCurveTo(0, 0.04, -0.033, 0.03);
    const bodyGeo = new T.ExtrudeGeometry(body, { depth: 0.009, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 3, curveSegments: 10 });
    bodyGeo.rotateX(Math.PI / 2); bodyGeo.translate(s * 0.054, 0.0045, 0);
    mesh(bodyGeo, mat.carbon, pedal);
    // the cleat clipped in on top: the same wedge, smaller
    const cleat = bodyGeo.clone(); cleat.translate(-s * 0.054, -0.0045, 0); cleat.scale(0.78, 0.55, 0.8); cleat.translate(s * 0.054, 0.0105, -0.003);
    mesh(cleat, mat.rubber, pedal);
    pedals.push(pedal);
  }
  // rear derailleur: hanger, knuckle, cage with two pulleys
  const mech = new T.Group(); mech.position.set(0.076, rearAxle.y - 0.02, rearAxle.z + 0.01); group.add(mech);
  // the knuckle on the hanger, then the parallelogram angling down and back to the cage's pivot
  mesh(sweep([V(-0.006, 0.022, -0.012), V(0.0, 0.012, 0.0), V(0.004, -0.004, 0.012)], { size: (t) => [lerp(0.007, 0.009, t), lerp(0.011, 0.014, t)], kind: 'oval', hint: V(0, 0, -1), steps: 10 }), mat.darkAlloy, mech);
  mesh(sweep([V(0.004, -0.004, 0.012), V(0.006, -0.02, 0.016), V(0.002, -0.04, 0.006)], { size: (t) => [lerp(0.009, 0.007, t), lerp(0.016, 0.012, t)], kind: 'oval', hint: V(0, 0, -1), steps: 10 }), mat.carbon, mech);
  const pulleyUp = V(-0.007, -0.055, 0.0), pulleyDown = V(-0.007, -0.125, 0.012);
  for (const p of [pulleyUp, pulleyDown]) mesh(gear(12, { thick: 0.004, toothDepth: 0.003 }).geometry, mat.darkAlloy, mech).position.copy(p);
  // the cage: two capsule plates either side of the pulleys, an alloy bolt through each
  const cageLine = capsule([pulleyUp.z, pulleyUp.y], [pulleyDown.z, pulleyDown.y], 0.0135);
  for (const dx of [-0.0058, 0.0058]) mesh(plate(cageLine, 0.0016).translate(pulleyUp.x + dx, 0, 0), dx > 0 ? mat.carbon : mat.darkAlloy, mech);
  for (const p of [pulleyUp, pulleyDown]) { const b = new T.CylinderGeometry(0.0035, 0.0035, 0.015, 12); b.rotateZ(Math.PI / 2); b.translate(p.x, p.y, p.z); mesh(b, mat.alloy, mech); }
  // front derailleur on the seat tube
  // (a cage of two arc plates just above the big ring's teeth, behind its top; a body clamped to the seat tube's braze-on)
  {
    const R = bigRing.r, band = arcBand(R + 0.006, R + 0.02, 1.72, 2.42);
    const fd = new T.Group(); fd.position.copy(bb); frame.add(fd);
    mesh(plate(band, 0.0018).translate(0.081, 0, 0), mat.darkAlloy, fd);
    mesh(plate(arcBand(R + 0.008, R + 0.016, 1.78, 2.3), 0.0016).translate(0.059, 0, 0), mat.darkAlloy, fd);
    const top = (a, r) => V(0, Math.sin(a) * r, -Math.cos(a) * r);
    // the bridge across the top of the cage and the body back to the seat tube
    mesh(sweep([top(1.95, R + 0.02).setX(0.058), top(1.95, R + 0.021).setX(0.082)], { size: () => [0.004, 0.006], kind: 'oval', hint: V(0, 0, 1), steps: 2 }), mat.darkAlloy, fd);
    mesh(sweep([top(2.0, R + 0.027).setX(0.07), top(2.02, R + 0.034).setX(0.05), V(0.024, 0.135, 0.046)], { size: (t) => [lerp(0.007, 0.009, t), lerp(0.009, 0.012, t)], kind: 'oval', hint: V(0, 0, -1), steps: 10 }), mat.darkAlloy, fd);
  }
  // the chain: the big ring's top to the 15 t cog, the cog's bottom round the derailleur and back to the ring
  const ringR = bigRing.r + 0.002, cogR = (15 * 0.0127) / (2 * Math.PI) + 0.002, cx = 0.069;
  const ringC = bb.clone(), cogC = rearAxle.clone();
  const up = mech.position.clone().add(pulleyUp), down = mech.position.clone().add(pulleyDown);
  const chainPath = [
    V(cx, ringC.y + ringR, ringC.z), V(cx, cogC.y + cogR + 0.002, cogC.z - 0.01), V(cx, cogC.y + cogR, cogC.z + 0.006),
    V(cx, cogC.y + cogR * 0.3, cogC.z + cogR * 0.9), V(cx, up.y + 0.006, up.z + 0.006),
    V(cx, up.y - 0.008, up.z - 0.008), V(cx, down.y + 0.004, down.z + 0.012), V(cx, down.y - 0.006, down.z - 0.002),
    V(cx, ringC.y - ringR - 0.004, ringC.z + 0.03), V(cx, ringC.y - ringR, ringC.z),
  ];
  const chainGeo = sweep(chainPath, { size: () => [0.0034, 0.0042], kind: 'oval', hint: V(1, 0, 0), fallback: V(1, 0, 0), steps: 120, sides: 8, caps: false });
  // (the chain's U runs along its length: one texture repeat per two links)
  const cuv = chainGeo.attributes.uv;
  for (let i = 0; i < cuv.count; i++) cuv.setXY(i, cuv.getY(i) / 8 / 0.0254, cuv.getX(i));
  const chainMat = mat.chain.clone();
  if (chainMat.map) { chainMat.map = chainMat.map.clone(); chainMat.map.needsUpdate = true; }
  mesh(chainGeo, chainMat, group);
  // the chain around the big ring's upper back quarter (the rest is behind the ring)
  mesh(new T.TorusGeometry(ringR, 0.004, 6, 64, Math.PI).rotateY(Math.PI / 2).translate(cx, ringC.y, ringC.z), mat.chain, group);

  // --- ground shadow under the tyres, for the low quality lighting that has no shadow maps
  const shadow = contactShadow();
  group.add(shadow);

  // --- the screen of the bike computer
  const screenCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  let screenTex = null;
  if (screenCanvas) {
    screenCanvas.width = 128; screenCanvas.height = 200;
    screenTex = new T.CanvasTexture(screenCanvas);
    screenTex.colorSpace = T.SRGBColorSpace;
    mat.screen.map = screenTex;
  }
  let lastScreen = '';
  /** speed m/s, meters ridden; units 'mi' or 'km' as the ride card shows them. */
  function setScreen({ watts = 0, speed = 0, meters = 0, units = 'mi', cadence = 0, color = '#36b37e' }) {
    if (!screenCanvas) return;
    const km = units === 'km', shown = speed * (km ? 3.6 : 2.23694), far = meters / (km ? 1000 : 1609.344);
    const key = [Math.round(watts), Math.round(shown * 10), Math.round(cadence), Math.round(far * 100), color, units].join();
    if (key === lastScreen) return;
    lastScreen = key;
    const g = screenCanvas.getContext('2d');
    g.fillStyle = '#0b0f12'; g.fillRect(0, 0, 128, 200);
    g.fillStyle = color; g.fillRect(0, 0, 128, 10);
    g.fillStyle = '#e9eef2'; g.textAlign = 'center';
    g.font = '700 54px Arial'; g.fillText(String(Math.round(watts)), 64, 70);
    g.font = '600 15px Arial'; g.fillStyle = '#8fa1ad'; g.fillText('WATTS', 64, 90);
    g.font = '700 30px Arial'; g.fillStyle = '#e9eef2'; g.fillText(shown.toFixed(1), 64, 128);
    g.font = '600 13px Arial'; g.fillStyle = '#8fa1ad'; g.fillText(km ? 'KM/H' : 'MPH', 64, 144);
    g.font = '700 22px Arial'; g.fillStyle = '#e9eef2'; g.fillText(Math.round(cadence) + ' rpm', 64, 172);
    g.font = '600 15px Arial'; g.fillText(far.toFixed(2) + (km ? ' km' : ' mi'), 64, 194);
    screenTex.needsUpdate = true;
  }

  // --- a few draws: everything that does not move against its part, merged by material
  mergeStatic(front); mergeStatic(rear); mergeStatic(cassette);
  mergeStatic(crankset, pedals);
  for (const p of pedals) mergeStatic(p);
  mergeStatic(steer, [front, unit]);
  mergeStatic(group, [steer, rear, cassette, crankset, shadow]);

  const chainMap = chainMat.map;
  const tilt = new T.Quaternion();
  return {
    group,
    steer,
    parts: { frame, front, rear, crankset, pedals, cassette },
    setScreen,
    setPaint(key) { const p = PAINTS[key]; if (p) mat.paint.color.setHex(p.hex); },
    setReflection(env) {
      if (!env?.texture) return;
      for (const m of [mat.paint, mat.carbon, mat.rim, mat.alloy, mat.darkAlloy, mat.steel, mat.saddle, mat.chain, chainMat, mat.bottle]) {
        m.envMap = env.texture; m.envMapIntensity = m === mat.paint ? 0.9 : 0.6; m.needsUpdate = true;
      }
    },
    /** roll: wheel angle (rad); crank: crank angle (rad, 0 = right arm forward); steer: rad about the head tube. */
    pose({ roll = 0, crank = 0, steer: turn = 0 }) {
      front.rotation.x = rear.rotation.x = -roll;
      cassette.rotation.x = -roll;
      crankset.rotation.x = -crank;
      for (const p of pedals) p.rotation.x = crank; // (the pedals stay level under the shoes)
      tilt.setFromAxisAngle(STEER_AXIS, -turn);
      steer.quaternion.copy(tilt);
      if (chainMap) chainMap.offset.x = -(crank * bigRing.r) / 0.0254;
    },
  };
}

let shadowMaterial;
function contactShadow() {
  if (!shadowMaterial) {
    const c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    let map = null;
    if (c) {
      c.width = 64; c.height = 256;
      const g = c.getContext('2d');
      for (const [y, len, op] of [[128, 120, 0.18], [36, 22, 0.42], [222, 22, 0.42]]) {
        g.save(); g.translate(32, y); g.scale(14, len);
        const r = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        r.addColorStop(0, `rgba(20,22,24,${op})`); r.addColorStop(1, 'rgba(20,22,24,0)');
        g.fillStyle = r; g.fillRect(-1, -1, 2, 2); g.restore();
      }
      map = new T.CanvasTexture(c);
    }
    shadowMaterial = new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, color: 0xffffff });
  }
  const m = new T.Mesh(new T.PlaneGeometry(0.5, 1.75), shadowMaterial);
  m.rotation.x = -Math.PI / 2;
  m.position.set(0, 0.012, -0.09);
  m.name = 'bike-shadow';
  return m;
}
