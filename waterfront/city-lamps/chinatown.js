// Grant Avenue in Chinatown: the turquoise lamp posts with gold dragons and a red pagoda lantern, and the strings of red
// lanterns across the street (photos of Grant Avenue, 2026-12-24). The posts are the city's own lamps in another shape
// (index.js): same place, met and broken in the same way. Not at low quality.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { circleBlockedBand, meshGroundHeight } from '../../src/sim/world.ts';
import { fcUniforms } from '../../src/render/materials.ts';
import { rand01 } from '../../src/render/hash.ts';

/** From the gate at Bush to Broadway (world z), and how high the lantern of a post hangs (m). */
export const GRANT = Object.freeze({ z0: -258, z1: 535, lens: 4.75 });
const EVERY_M = 15, HANG_M = 7.4, SAG_M = 0.55, HALF_MAX = 13, PER_STRING = 7, SHOW_M = 420;

const onGrant = (roads, edge) => /^grant ave$/i.test(roads.edges[edge].name ?? '');
/** Marks the lamps of the street: `dragon`, and the night light's place (`lens`, `reach`). Before the night lights are made. */
export function markDragonLamps(roads, list) {
  for (let n = 0; n < list.count; n++) if (list.z(n) > GRANT.z0 && list.z(n) < GRANT.z1 && onGrant(roads, list.edge(n))) { const l = list.at(n); l.dragon = true; l.lens = GRANT.lens; l.reach = 0; }
}

function painted() {
  const parts = [];
  return {
    add(g, color) {
      const flat = g.index ? g.toNonIndexed() : g, c = new T.Color(color), n = flat.getAttribute('position').count;
      flat.deleteAttribute('uv');
      flat.setAttribute('color', new T.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
      parts.push(flat);
      if (flat !== g) g.dispose();
    },
    merge() {
      const g = mergeGeometries(parts);
      for (const p of parts) p.dispose();
      g.computeBoundingSphere();
      return g;
    },
  };
}

/** A dragon lamp, about 5.6 m tall: ringed foot, turquoise post, two gold dragons, six-sided lantern, pagoda roof, bells. */
export function dragonLampGeometry() {
  const { add, merge } = painted(), TURQUOISE = '#4fb0ab', GOLD = '#b98a35', RED = '#b0302a', CREAM = '#e4d8b8';
  const ring = (y, h, r0, r1, color, sides = 8) => add(new T.CylinderGeometry(r1, r0, h, sides, 1, true).translate(0, y + h / 2, 0), color);
  ring(0, 0.22, 0.27, 0.25, TURQUOISE); ring(0.22, 0.1, 0.25, 0.21, RED); ring(0.32, 0.1, 0.21, 0.2, CREAM);
  ring(0.42, 0.5, 0.17, 0.14, TURQUOISE); ring(0.92, 0.08, 0.17, 0.17, RED); ring(1.0, 3.2, 0.1, 0.075, TURQUOISE);
  // The dragons: a body that winds once round the top of the post, and a head that reaches out on either side.
  for (const turn of [0, Math.PI]) {
    const at = (t) => { const a = turn + t * Math.PI * 1.7, r = 0.13 + 0.3 * Math.max(0, t - 0.55) ** 1.2 * 1.6; return new T.Vector3(Math.cos(a) * r, 3.05 + t * 1.12, Math.sin(a) * r); };
    add(new T.TubeGeometry(new T.CatmullRomCurve3(Array.from({ length: 8 }, (_, i) => at(i / 7))), 14, 0.052, 5), GOLD);
    const head = at(1);
    add(new T.ConeGeometry(0.085, 0.26, 5).rotateZ(-Math.PI / 2).rotateY(-(turn + Math.PI * 1.7)).translate(head.x * 1.25, head.y + 0.02, head.z * 1.25), GOLD);
  }
  ring(4.2, 0.12, 0.09, 0.24, TURQUOISE, 6); ring(4.32, 0.06, 0.27, 0.27, RED, 6);
  ring(4.38, 0.72, 0.2, 0.25, '#f3e6c4', 6);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * 2 * Math.PI, x = Math.sin(a), z = Math.cos(a);
    add(new T.BoxGeometry(0.035, 0.74, 0.035).translate(x * 0.235, 4.74, z * 0.235), RED);
    add(new T.ConeGeometry(0.035, 0.09, 4).translate(x * 0.5, 5.0, z * 0.5), GOLD);
  }
  ring(5.08, 0.09, 0.5, 0.36, RED, 6); ring(5.17, 0.16, 0.36, 0.13, '#c23f36', 6); ring(5.33, 0.07, 0.2, 0.16, RED, 6); ring(5.4, 0.26, 0.05, 0.005, GOLD, 5);
  add(new T.CircleGeometry(0.5, 6).rotateX(Math.PI / 2).translate(0, 5.08, 0), '#7d2420');
  return merge();
}

/** One lantern, its hook at the origin: a ribbed ball, two gold caps and a tassel. */
export function lanternGeometry() {
  const { add, merge } = painted();
  add(new T.SphereGeometry(0.29, 10, 6).scale(1, 0.8, 1).translate(0, -0.34, 0), '#ffffff');
  for (const y of [-0.11, -0.57]) add(new T.CylinderGeometry(0.11, 0.11, 0.06, 8).translate(0, y, 0), '#c39a45');
  add(new T.CylinderGeometry(0.03, 0.05, 0.3, 5, 1, true).translate(0, -0.75, 0), '#a8261f');
  return merge();
}

/** The strings: [{ a, b }], wall to wall, one every EVERY_M m. Where a side has no wall there is none. */
export function lanternStrings(roads, world) {
  const out = [], reach = (x, z, nx, nz) => {
    for (let d = 3; d <= HALF_MAX; d += 0.4) {
      const px = x + nx * d, pz = z + nz * d, y = meshGroundHeight(world, px, pz);
      if (!Number.isFinite(y)) return null;
      if (circleBlockedBand(world, px, pz, 0.1, y + HANG_M - 0.4, y + HANG_M + 0.4)) return [px, y + HANG_M, pz];
    }
    return null;
  };
  const near = (p) => out.some((s) => Math.hypot((s.a[0] + s.b[0]) / 2 - p[0], (s.a[2] + s.b[2]) / 2 - p[1]) < EVERY_M * 0.8);
  roads.edges.forEach((e, n) => {
    if (!onGrant(roads, n)) return;
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], len = Math.hypot(bx - ax, bz - az), k = Math.max(1, Math.round(len / EVERY_M));
      for (let j = 0; j < k; j++) {
        const t = (j + 0.5) / k, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        if (z < GRANT.z0 || z > GRANT.z1 || near([x, z])) continue;
        const nx = -(bz - az) / len, nz = (bx - ax) / len, a = reach(x, z, nx, nz), b = a && reach(x, z, -nx, -nz);
        if (b) out.push({ a, b });
      }
    }
  });
  return out;
}

export function createLanterns(group, { roads, world, shadows }) {
  const geometry = lanternGeometry(), material = new T.MeshStandardMaterial({ name: 'grant-lanterns', vertexColors: true, roughness: 0.6 });
  // (a bulb in each: they glow in the dark)
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fcNight = fcUniforms.fcNight;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float fcNight;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * vec3( 1.5, 0.9, 0.6 ) * fcNight;');
  };
  material.customProgramCacheKey = () => 'grant-lanterns-v1';
  let mesh = null, wires = null;
  const clear = () => { if (mesh) { group.remove(mesh); mesh.dispose(); } mesh = wires = null; };
  function build() {
    const strings = lanternStrings(roads, world), m = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), at = new T.Vector3(), size = new T.Vector3(), color = new T.Color();
    wires = strings.map(({ a, b }) => [...a, ...b, SAG_M, 0.008]);
    mesh = new T.InstancedMesh(geometry, material, Math.max(1, strings.length * PER_STRING));
    mesh.name = 'city-lamps-lanterns';
    strings.forEach(({ a, b }, s) => {
      // (a string was hung in one year: the old ones have lost their red to the sun)
      const faded = rand01('grant-' + s) ** 2 * 0.75;
      for (let i = 0; i < PER_STRING; i++) {
        const t = (i + 0.7) / (PER_STRING + 0.4), n = s * PER_STRING + i, r = rand01('grant-' + s + '-' + i);
        at.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 4 * SAG_M * t * (1 - t), a[2] + (b[2] - a[2]) * t);
        mesh.setMatrixAt(n, m.compose(at, q.setFromAxisAngle(up, r * 6.28), size.setScalar(0.9 + 0.25 * r)));
        mesh.setColorAt(n, color.set('#b3161c').lerp(new T.Color('#d99a98'), Math.min(0.85, faded + 0.12 * r)));
      }
    });
    mesh.count = strings.length * PER_STRING;
    mesh.castShadow = shadows; mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return {
    /** The wires to draw with the camera at `eye`; the lanterns are made the first time it comes near. */
    update(eye) {
      const away = Math.hypot(eye.x + 1110, Math.max(0, GRANT.z0 - eye.z, eye.z - GRANT.z1)), near = away < SHOW_M;
      if (near && !mesh) build();
      if (mesh) mesh.visible = near;
      return near ? wires : [];
    },
    recheck: clear,
    dispose() { clear(); geometry.dispose(); material.dispose(); },
  };
}
