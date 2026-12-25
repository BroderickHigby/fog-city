// Small pieces off a hard hit: flakes of paint, lamp glass and slivers of black trim. One
// instanced draw with a fixed pool, hidden (no draw) while nothing flies. Simple arcs with one or two bounces, no
// physics bodies, nothing the sim sees. Objects only: a touch on a person never gets here (impacts.mjs).
import * as T from 'three';
import { warm } from '../load-time/warm.js';

export const BITS = Object.freeze({ count: 140, perHit: 36, from: 3, life: Object.freeze([.9, 2.1]) });
// (owner, 2026-12-24: "it looks like it's like a bunch of squares, when you scrape". They were boxes, some as large as a hand.
// Now every piece is one irregular thin shard, stretched its own way, and small.)
const PAINT = { size: [.02, .0012, .013], colours: null, drag: 1.6 };                                    // flakes of the car's own paint
const KINDS = [
  PAINT,
  { size: [.009, .002, .006], colours: ['#eef6fa', '#cfe0e8', '#f3b04a'], drag: .3 },                  // lamp glass
  PAINT,
  { size: [.032, .002, .008], colours: ['#17181b', '#24262a'], drag: .5 },                              // slivers of black trim
];
/** A thin shard with seven uneven corners, about 2 across and 2 thick: `size` scales it. */
function shard() {
  const rim = [[1, -.15], [.42, .62], [-.2, .38], [-.55, .95], [-1, .1], [-.3, -.55], [.35, -.9]], at = [], index = [], n = rim.length;
  for (const [y, k] of [[1, .8], [-1, 1]]) for (const [x, z] of rim) at.push(x * k, y, z * k);
  for (let i = 1; i + 1 < n; i++) index.push(0, i + 1, i, n, n + i, n + i + 1);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; index.push(i, j, n + i, j, n + j, n + i); }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(at, 3));
  geo.setIndex(index);
  const flat = geo.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

export function createBits(scene) {
  const mesh = new T.InstancedMesh(shard(), new T.MeshStandardMaterial({ roughness: .3, metalness: .1, side: T.DoubleSide }), BITS.count);
  mesh.name = 'car:bits'; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = false; mesh.count = 0;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.setColorAt(0, new T.Color(1, 1, 1));
  scene?.add(mesh);
  void warm(mesh);
  const list = [], m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), p = new T.Vector3(), s = new T.Vector3(), c = new T.Color();
  let rng = 71;
  const rand = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296; };
  return {
    mesh,
    /** A hit at (x, y, z): v the car's velocity [vx, vz], out the way away from the car [ox, oz], paint the car's colour. */
    burst(x, y, z, speed, v, out, paint = null) {
      const flake = paint?.isColor ? '#' + paint.getHexString() : '#d9531e';
      if (speed < BITS.from) return 0;
      const n = Math.min(BITS.perHit, Math.round(6 + speed * 2.4));
      for (let i = 0; i < n; i++) {
        if (list.length >= BITS.count) list.shift();
        const kind = KINDS[i % KINDS.length], push = (.5 + rand()) * Math.min(5, speed * .5), carry = .25 + rand() * .45;
        list.push({ kind, colour: kind.colours ? kind.colours[Math.floor(rand() * kind.colours.length)] : flake, long: .6 + rand() * .9, floor: y,
          x: x + (rand() - .5) * .5, y: y + .35 + rand() * .45, z: z + (rand() - .5) * .5,
          vx: v[0] * carry + out[0] * push + (rand() - .5) * 2.4, vy: 1 + rand() * Math.min(3.4, 1 + speed * .2), vz: v[1] * carry + out[1] * push + (rand() - .5) * 2.4,
          rx: rand() * 6, rz: rand() * 6, wx: (rand() - .5) * 26, wz: (rand() - .5) * 26, size: .45 + rand() * rand() * 1.3,
          age: 0, life: BITS.life[0] + rand() * (BITS.life[1] - BITS.life[0]) });
      }
      return n;
    },
    /** Per drawn frame. ground(x, z): the road's height, or null (the hit's own height). */
    update(dt, ground = null) {
      if (!list.length) { mesh.count = 0; mesh.visible = false; return; }
      for (let i = list.length - 1; i >= 0; i--) { const b = list[i]; b.age += dt; if (b.age >= b.life) list.splice(i, 1); }
      list.forEach((b, i) => {
        const drag = Math.exp(-dt * b.kind.drag);
        b.vx *= drag; b.vz *= drag; b.vy = b.vy * (b.kind.drag > 1 ? drag : 1) - 9.8 * dt;
        b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.rx += b.wx * dt; b.rz += b.wz * dt;
        const floor = (ground ? ground(b.x, b.z) : b.floor) + .02;
        if (b.y < floor) {
          b.y = floor; b.vy = b.vy < -1 ? -b.vy * .3 : 0; b.vx *= .55; b.vz *= .55; b.wx *= .4; b.wz *= .4;
          if (!b.vy) { b.rx = b.rz = 0; b.wx = b.wz = 0; }
        }
        const k = b.size * Math.min(1, (b.life - b.age) / .3);
        mesh.setMatrixAt(i, m.compose(p.set(b.x, b.y, b.z), q.setFromEuler(e.set(b.rx, b.rx * .7, b.rz)), s.set(b.kind.size[0] * k * b.long, b.kind.size[1] * k, b.kind.size[2] * k / b.long)));
        mesh.setColorAt(i, c.set(b.colour));
      });
      mesh.count = list.length; mesh.visible = list.length > 0;
      mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
    },
    info: () => ({ live: list.length }),
  };
}
