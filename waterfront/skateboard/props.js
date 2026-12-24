// What stands on the hill during a run: the plywood kicker ramps and the finish banner across the street. Made in code,
// one draw each, there only while a run goes on.
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial } from 'three';
import { KICKER } from './hills.mjs';

function shape() {
  const pos = [], color = [], c = new Color();
  const tri = (a, b, d, hex) => { c.set(hex); for (const p of [a, b, d]) { pos.push(...p); color.push(c.r, c.g, c.b); } };
  const quad = (a, b, d, e, hex) => { tri(a, b, d, hex); tri(a, d, e, hex); };
  return { quad, tri, done(shadows, name) {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(color, 3));
    g.computeVertexNormals();
    const mesh = new Mesh(g, new MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: DoubleSide }));
    mesh.castShadow = mesh.receiveShadow = shadows;
    mesh.name = name;
    return mesh;
  } };
}

/** `height(x, z)`: the street there. */
export function createProps(course, height, shadows) {
  const group = new Group();
  group.name = 'skateboard-hill';
  const N = 8, wood = ['#d9a866', '#cf9d5b'], arrow = '#f0553a';
  const ramps = course.kickers.map((k) => {
    const s = shape(), w = KICKER.width / 2, fx = Math.sin(k.heading), fz = -Math.cos(k.heading), base = height(k.x, k.z);
    // (a point `t` metres along the ramp, `d` right of its middle, `u` metres over the street there)
    const at = (t, d, u) => { const x = fx * t - fz * d, z = fz * t + fx * d; return [x, height(k.x + x, k.z + z) - base + 0.012 + u, z]; };
    const lift = (t) => { const u = t / KICKER.length; return KICKER.lip * u * (0.45 + 0.55 * u); };
    for (let i = 0; i < N; i++) {
      const a = (KICKER.length * i) / N, b = (KICKER.length * (i + 1)) / N, A = lift(a), B = lift(b);
      s.quad(at(a, -w, A), at(a, w, A), at(b, w, B), at(b, -w, B), wood[i % 2]);
      s.quad(at(a, -w, 0), at(a, -w, A), at(b, -w, B), at(b, -w, 0), '#8b6236');
      s.quad(at(a, w, 0), at(b, w, 0), at(b, w, B), at(a, w, A), '#8b6236');
    }
    // Two painted arrows that point off the lip.
    for (const t0 of [0.7, 1.8]) for (const side of [-1, 1]) {
      const p = (t, d) => at(t, d * side, lift(t) + 0.012);
      s.quad(p(t0, 0.75), p(t0 + 0.35, 0.75), p(t0 + 0.95, 0), p(t0 + 0.6, 0), arrow);
    }
    s.quad(at(KICKER.length, -w, 0), at(KICKER.length, -w, KICKER.lip), at(KICKER.length, w, KICKER.lip), at(KICKER.length, w, 0), '#6f4c28');
    const mesh = s.done(shadows, 'kicker');
    mesh.position.set(k.x, base, k.z);
    group.add(mesh);
    return mesh;
  });
  // The finish: a checkered banner on two poles.
  const s = shape(), end = course.at(course.length - 0.5, 0), half = course.hill.half + 0.4, fx = Math.sin(end.heading), fz = -Math.cos(end.heading), base = height(end.x, end.z);
  const p = (d, y, t = 0) => [fx * t - fz * d, y, fz * t + fx * d];
  for (const side of [-1, 1]) {
    const foot = height(end.x - fz * half * side, end.z + fx * half * side) - base;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3, b = ((i + 1) * Math.PI) / 3, r = 0.05;
      s.quad(p(half * side + Math.cos(a) * r, foot, Math.sin(a) * r), p(half * side + Math.cos(b) * r, foot, Math.sin(b) * r), p(half * side + Math.cos(b) * r, 6, Math.sin(b) * r), p(half * side + Math.cos(a) * r, 6, Math.sin(a) * r), '#d8dade');
    }
  }
  const cols = 20, rows = 3, size = (half * 2) / cols;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const d = -half + i * size, y = 5.9 - (j + 1) * size, sag = (q) => -0.35 * (1 - (q / half) ** 2);
    s.quad(p(d, y + sag(d)), p(d + size, y + sag(d + size)), p(d + size, y + size + sag(d + size)), p(d, y + size + sag(d)), (i + j) % 2 ? '#17181b' : '#f4f4f0');
  }
  const banner = s.done(shadows, 'finish');
  banner.position.set(end.x, base, end.z);
  group.add(banner);

  return {
    group,
    /** The ramps fold flat for a car (run.mjs `up`). */
    frame() { ramps.forEach((m, i) => { const up = Math.max(0.03, course.kickers[i].up); if (m.scale.y !== up) m.scale.y = up; }); },
    dispose() { for (const m of [...ramps, banner]) { m.geometry.dispose(); m.material.dispose(); } group.removeFromParent(); },
  };
}
