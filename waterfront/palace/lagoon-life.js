// Life on the Palace lagoon: mute swans drifting in slow loops, and the aerating fountain in
// front of the rotunda (both in the Commons photographs). Two small draws: one instanced swan
// mesh and one translucent spray. No images.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { isLagoonWater } from './lagoon-edge.js';

const LAGOON_LEVEL = 1.65;
// Rotunda centre and its facing; model +Y (toward the lagoon) points along bearing 84.44 degrees.
const ROTUNDA = [-4818.56, -823.93], H = -84.44334179005355 * Math.PI / 180;
/** Palace model frame (x south, y toward the lagoon) to world x, z. */
export function palaceToWorld(x, y) {
  const c = Math.cos(H), s = Math.sin(H);
  return [ROTUNDA[0] + x * c - y * s, ROTUNDA[1] - x * s - y * c];
}

// Each swan loops slowly around its own centre (model frame), radius in metres.
const LOOPS = [[-8, 48, 6, .021], [14, 58, 8, -.016], [-30, 66, 7, .018], [32, 74, 9, -.013], [4, 86, 6, .024]];
/** Swan loops that stay entirely in open water (checked at 16 points around each loop). */
export function swanLoops() {
  return LOOPS.map(([x, y, r, speed]) => ({ c: palaceToWorld(x, y), r, speed }))
    .filter(({ c, r }) => Array.from({ length: 16 }, (_, k) => k / 16 * Math.PI * 2)
      .every((a) => isLagoonWater(c[0] + Math.cos(a) * (r + 2), c[1] + Math.sin(a) * (r + 2))));
}
export const FOUNTAIN = palaceToWorld(0, 52);

/** One mute swan, about 1.4 m long, facing +z: white body, S-curved neck, orange bill. */
export function swanGeometry() {
  const white = [.93, .93, .9], bill = [.85, .38, .08], black = [.06, .06, .06];
  const paint = (g, c) => { const n = g.attributes.position.count; g.setAttribute('color', new T.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => c[i % 3]), 3)); return g.toNonIndexed(); };
  const body = new T.SphereGeometry(1, 10, 6); body.scale(.32, .2, .62); body.translate(0, .1, 0);
  const tail = new T.ConeGeometry(.16, .35, 6); tail.rotateX(-Math.PI / 2 - .5); tail.translate(0, .22, -.62);
  const curve = new T.CatmullRomCurve3([new T.Vector3(0, .18, .42), new T.Vector3(0, .5, .52), new T.Vector3(0, .82, .44), new T.Vector3(0, .98, .52)]);
  const neck = new T.TubeGeometry(curve, 8, .055, 5, false);
  const head = new T.SphereGeometry(.085, 6, 4); head.scale(1, .9, 1.4); head.translate(0, 1.0, .58);
  const beak = new T.ConeGeometry(.04, .16, 5); beak.rotateX(Math.PI / 2); beak.translate(0, .98, .72);
  const knob = new T.SphereGeometry(.035, 4, 3); knob.translate(0, 1.0, .66);
  const parts = [paint(body, white), paint(tail, white), paint(neck, white), paint(head, white), paint(beak, bill), paint(knob, black)];
  for (const p of parts) p.deleteAttribute('uv');
  const g = mergeGeometries(parts);
  g.computeVertexNormals();
  return g;
}

/** The fountain jet: a thin rising column, a crown and a falling bell of spray. */
export function fountainGeometry(height = 7.5) {
  const profile = [[.02, 0], [.28, .1], [.18, height * .4], [.14, height * .85], [.32, height], [.8, height * .92],
    [1.3, height * .65], [1.7, height * .3], [1.9, .05]].map(([r, y]) => new T.Vector2(r, y));
  const g = new T.LatheGeometry(profile, 18);
  const ring = new T.RingGeometry(.5, 2.4, 24, 1); ring.rotateX(-Math.PI / 2); ring.translate(0, .03, 0);
  g.deleteAttribute('uv'); ring.deleteAttribute('uv');
  return mergeGeometries([g.toNonIndexed(), ring.toNonIndexed()]);
}

export function createLagoonLife() {
  const group = new T.Group();
  group.name = 'Palace lagoon swans and fountain';
  const loops = swanLoops();
  const swans = new T.InstancedMesh(swanGeometry(), new T.MeshStandardMaterial({ vertexColors: true, roughness: .7 }), loops.length);
  swans.name = 'Lagoon swans'; swans.castShadow = true; swans.frustumCulled = false;
  const m = new T.Object3D();
  const place = (t) => {
    loops.forEach(({ c, r, speed }, i) => {
      const a = t * speed + i * 1.9, dir = Math.sign(speed);
      m.position.set(c[0] + Math.cos(a) * r, LAGOON_LEVEL - .05 + .02 * Math.sin(t * 1.3 + i), c[1] + Math.sin(a) * r);
      // Heading along the loop's tangent (the model faces +z).
      m.rotation.set(0, Math.atan2(-Math.sin(a) * dir, Math.cos(a) * dir), 0);
      m.updateMatrix(); swans.setMatrixAt(i, m.matrix);
    });
    swans.instanceMatrix.needsUpdate = true;
  };
  place(0);
  swans.onBeforeRender = () => place(performance.now() / 1000);
  group.add(swans);
  const spray = new T.Mesh(fountainGeometry(), new T.MeshStandardMaterial({
    color: 0xf4f7f8, roughness: .35, transparent: true, opacity: .34, depthWrite: false, side: T.DoubleSide,
  }));
  spray.name = 'Lagoon fountain';
  spray.position.set(FOUNTAIN[0], LAGOON_LEVEL, FOUNTAIN[1]);
  spray.onBeforeRender = () => { const t = performance.now() / 1000; spray.scale.set(1 + .04 * Math.sin(t * 3.1), 1 + .05 * Math.sin(t * 2.3), 1 + .04 * Math.cos(t * 2.7)); spray.updateMatrixWorld(); };
  group.add(spray);
  return group;
}
