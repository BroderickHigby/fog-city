// Palms, swinging rings, enamel lamps and the diving tower of the 1896 photos.
import * as T from 'three';
import { PALMS, POT_RADIUS, RINGS, RING_Y, ROPE_Y, TOWER } from './fittings.mjs';

function frondGeometry(low) {
  // One arching feather: a rib with paired leaflets, drooping toward the tip. Unit length along +x.
  const xyz = [], color = [], n = low ? 14 : 26;
  const rib = t => [.86 * t, .62 * t - .95 * t * t, 0];
  function tri(a, b, c, base, tip) {
    xyz.push(...a, ...b, ...c);
    color.push(base * .52, base * .72, base * .30, base * .52, base * .72, base * .30, tip * .60, tip * .76, tip * .33);
  }
  for (let i = 0; i < n; i++) {
    const t = (i + 1) / n, [x, y] = rib(t), [x0, y0] = rib(t - .34 / n);
    const long = .27 * Math.sin(Math.PI * Math.min(1, .16 + .84 * t)) + .05;
    for (const s of [-1, 1])
      tri([x0, y0, 0], [x, y, 0], [x + long * .52, y - long * .5, s * long], .62, .95 + .1 * s);
  }
  for (let i = 0; i < 6; i++) {
    const a = rib(i / 6), b = rib((i + 1) / 6), h = .012 * (1 - i / 7);
    tri([a[0], a[1], -h], [b[0], b[1], 0], [a[0], a[1], h], .7, .7);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(color, 3));
  g.computeVertexNormals();
  // Leaves face the light from above on both sides.
  const normal = g.attributes.normal;
  for (let i = 0; i < normal.count; i++) if (normal.getY(i) < 0) normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
  return g;
}

function palms(root, k, low) {
  const each = low ? 11 : 17;
  const leaves = new T.InstancedMesh(frondGeometry(low),
    new T.MeshStandardMaterial({ vertexColors: true, roughness: .55, side: T.DoubleSide }), PALMS.length * each);
  leaves.name = 'Sutro · palms';
  const o = new T.Object3D(), tint = new T.Color();
  o.rotation.order = 'YZX';
  let n = 0;
  for (const [i, [x, z, size]] of PALMS.entries()) {
    // A glazed tub with a rim, soil, and a short stem in old leaf bases.
    k.taper(0x8a4a2c, x, .27, z, POT_RADIUS * 1.5, .54, POT_RADIUS * 1.5, 12, 1.28);
    k.taper(0x9c5836, x, .56, z, POT_RADIUS * 2, .08, POT_RADIUS * 2, 12, .98);
    k.taper(0x1d150f, x, .605, z, POT_RADIUS * 1.7, .012, POT_RADIUS * 1.7, 12, 1);
    const stem = .42 * size;
    for (let j = 0; j < 4; j++) k.taper(j % 2 ? 0x4b3a26 : 0x5f4a2f, x, .6 + stem * (j + .5) / 4, z, .19 - .015 * j, stem / 4 + .02, .19 - .015 * j, 9, 1.18);
    for (let j = 0; j < each; j++) {
      const ring = j / each, wild = Math.sin(i * 7.1 + j * 3.7);
      o.position.set(x, .58 + stem, z);
      o.rotation.set(0, j * 2.399 + i, .95 - 1.15 * ring + .09 * wild);
      o.scale.setScalar(size * (.82 + .2 * ring + .06 * wild));
      o.updateMatrix();
      leaves.setMatrixAt(n, o.matrix);
      leaves.setColorAt(n++, tint.setScalar(.34 + .22 * (1 - ring) + .05 * wild));
    }
  }
  leaves.castShadow = !low;
  root.add(leaves);
}

function rings(root, k) {
  for (const x of [-28, -20]) k.pipe(0x2d2b24, [x, ROPE_Y, -50], [x, ROPE_Y, 42], .05);
  const hoop = new T.InstancedMesh(new T.TorusGeometry(.125, .019, 7, 20),
    new T.MeshStandardMaterial({ color: 0xb9ae98, metalness: .55, roughness: .42 }), RINGS.length);
  hoop.name = 'Sutro · swinging rings';
  const m = new T.Matrix4();
  for (const [i, [x, z]] of RINGS.entries()) {
    k.pipe(0x9a8867, [x, ROPE_Y, z], [x, RING_Y + .14, z], .014);
    m.makeRotationY(i * 1.7).setPosition(x, RING_Y, z);
    hoop.setMatrixAt(i, m);
  }
  root.add(hoop);
}

/** Lamp under a black enamel shade, hung at (x, y, z). */
export function shadeLamp(k, x, y, z, top) {
  k.rod(0x1a1b19, x, (y + top) / 2 + .2, z, .028, top - y - .4);
  k.taper(0x141615, x, y + .36, z, .34, .22, .34, 16, .55);
  k.taper(0x141615, x, y + .15, z, 1.12, .24, 1.12, 20, .32);
  k.taper(0xcfc6b0, x, y + .025, z, 1.13, .02, 1.13, 20, 1);
  k.globe(null, x, y - .07, z, .27, .25);
}

// Two red platforms on green posts in the north end of the big pool.
function tower(k) {
  const { x, z, floors, ladder, board } = TOWER, green = 0x687f5f, red = 0x85452f;
  for (const dx of [-1.5, 1.5]) for (const dz of [-1.1, 1.1]) k.box(green, x + dx, 1.9, z + dz, .19, 7.3, .19);
  for (const y of floors) {
    k.box(red, x, y - .07, z + .35, 3.3, .14, 3.2);
    k.box(0x6d2c1d, x, y - .2, z + .35, 3.0, .14, .16);
    k.box(0xb8a27c, x + board.x, y + board.top - .03, z + (board.from + board.tip) / 2, .55, .06, board.tip - board.from);
    for (const dx of [-1.5, 1.5]) for (const h of [.5, 1]) k.pipe(0xd8ccb0, [x + dx, y + h, z - 1.1], [x + dx, y + h, z + 1.5], .024);
    // The back rail leaves a gap beside the ladder.
    for (const [a, b] of [[-1.5, -.72], [.08, 1.5]]) k.pipe(0xd8ccb0, [x + a, y + 1, z - 1.1], [x + b, y + 1, z - 1.1], .024);
  }
  const { at } = ladder;
  for (const dx of [-.28, .28]) k.beam(green, [ladder.x + dx, -1.7, at(-1.7)], [ladder.x + dx, 5.75, at(5.75)], .07);
  for (let y = -1.5; y < 5.7; y += .3) k.pipe(0xb9ab8c, [ladder.x - .28, y, at(y)], [ladder.x + .28, y, at(y)], .02);
}

export function furnish(root, k, low) {
  palms(root, k, low);
  rings(root, k);
  tower(k);
}
