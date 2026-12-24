// The instruments and market things of street-music/acts.mjs, for park life's props (park-life/props.js: one draw a
// type). Plain shapes with vertex colors, no names or marks. The player faces -z; brass hangs from the head (its mouth
// is 0.12 m in front of the head's middle), a tint of white takes the color of TINTS.
import * as T from 'three';

export const MUSIC_TINTS = {
  bucket: [0xf2f0ea, 0xe8662a, 0x2f7fc4, 0x3f9b6b], tote: [0xefe3c8, 0xd9b98a, 0x9fbf8f, 0xe0a0a0],
  balloon: [0xe8323c, 0x2f8fe0, 0xf7c52b, 0x3fae5a, 0xff6fae, 0x8a5bd0, 0xff8a1f],
};
const WHITE = [1, 1, 1], BRASS = 0xe0b040;

export function musicProps({ merge, paint, box, cyl, col }) {
  /** A pipe through points. */
  const pipe = (points, r, color, closed = false) => paint(new T.TubeGeometry(new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)), closed, 'catmullrom', 0.2), points.length * 5, r, 6, closed), col(color));
  /** A bell that opens along -z from (x, y, z). */
  const bell = (x, y, z, r, length, color) => paint(new T.LatheGeometry([[0.012, 0], [0.018, 0.4], [0.035, 0.7], [0.07, 0.88], [0.13, 1]].map(([k, h]) => new T.Vector2(k * r / 0.13, h * length)), 14).rotateX(-Math.PI / 2).translate(x, y, z), col(color));
  /** The body of a fiddle or a bass, `tall` m high from y = 0, `deep` m along +z: two rounds with a waist between. */
  const fiddleBody = (tall, deep, color) => {
    const half = [[0, 0], [0.2, 0.01], [0.3, 0.12], [0.31, 0.26], [0.24, 0.4], [0.18, 0.5], [0.185, 0.6], [0.24, 0.7], [0.245, 0.83], [0.17, 0.95], [0.04, 1]];
    const line = new T.SplineCurve([...half, ...half.slice(1).reverse().map(([x, y]) => [-x, y])].map(([x, y]) => new T.Vector2(x * tall, y * tall))).getPoints(44);
    return paint(new T.ExtrudeGeometry(new T.Shape(line), { depth: deep, bevelEnabled: false }), col(color));
  };
  const hoopRing = (r, y, color) => paint(new T.TorusGeometry(r, 0.012, 5, 20).rotateX(Math.PI / 2).translate(0, y, 0), col(color));
  return {
    trumpet: () => merge([pipe([[0, -0.03, -0.13], [0, -0.03, -0.5]], 0.008, BRASS), bell(0, -0.03, -0.46, 0.065, 0.2, BRASS),
      pipe([[0, -0.03, -0.24], [0, -0.1, -0.24], [0, -0.1, -0.46], [0, -0.03, -0.46]], 0.008, BRASS), ...[-0.31, -0.345, -0.38].map((z) => cyl(0.011, 0.011, 0.13, 0, -0.06, z, 0xf2d684, 6))]),
    trombone: () => merge([pipe([[0.03, -0.03, -0.13], [0.03, -0.03, -0.82], [0.03, -0.12, -0.86], [0.03, -0.12, -0.25]], 0.009, BRASS), pipe([[0.03, -0.12, -0.25], [-0.06, -0.02, 0.12], [-0.08, 0.05, 0.12], [-0.08, 0.05, -0.3]], 0.011, BRASS), bell(-0.08, 0.05, -0.28, 0.1, 0.34, BRASS)]),
    // (round the body: a ring over the left shoulder and the wide bell above the head)
    sousaphone: () => { const ring = Array.from({ length: 10 }, (_, i) => { const a = i / 10 * Math.PI * 2; return [0.36 * Math.cos(a), 0.05 + 0.4 * Math.sin(a), 0.16 * Math.sin(a) + 0.02]; });
      return merge([pipe(ring, 0.042, 0xf3efe2, true), pipe([[-0.34, 0.2, 0.08], [-0.33, 0.55, 0.16], [-0.24, 0.8, 0.12], [-0.12, 0.86, -0.02]], 0.05, 0xf3efe2), bell(-0.1, 0.86, 0.0, 0.33, 0.36, BRASS), pipe([[0.3, 0.2, -0.05], [0.1, 0.3, -0.2]], 0.01, BRASS)]); },
    'street-snare': () => merge([cyl(0.18, 0.18, 0.2, 0, 0, 0, 0x2464a8, 18), cyl(0.176, 0.176, 0.01, 0, 0.102, 0, 0xf7f4ec, 18), hoopRing(0.183, 0.095, 0xd8d8d8), hoopRing(0.183, -0.095, 0xd8d8d8)]),
    'street-bass-drum': () => { const g = [cyl(0.36, 0.36, 0.3, 0, 0, 0, 0xc22b2b, 22), cyl(0.352, 0.352, 0.31, 0, 0, 0, 0xf7f4ec, 22), hoopRing(0.365, 0.14, 0xf0c040), hoopRing(0.365, -0.14, 0xf0c040)]; return merge(g).rotateZ(Math.PI / 2); },
    bucket: () => merge([paint(new T.CylinderGeometry(0.135, 0.155, 0.38, 16).translate(0, 0.19, 0), WHITE), paint(new T.TorusGeometry(0.157, 0.01, 5, 18).rotateX(Math.PI / 2).translate(0, 0.03, 0), WHITE), cyl(0.13, 0.13, 0.006, 0, 0.383, 0, 0xdad6cc, 16)]),
    'crate-seat': () => merge([box(0.44, 0.05, 0.34, 0, 0.4, 0, 0x3a6fb0), ...[0.07, 0.19, 0.31].flatMap((y) => [box(0.44, 0.07, 0.02, 0, y, 0.16, 0x3a6fb0), box(0.44, 0.07, 0.02, 0, y, -0.16, 0x3a6fb0), box(0.02, 0.07, 0.34, 0.21, y, 0, 0x33639e), box(0.02, 0.07, 0.34, -0.21, y, 0, 0x33639e)])]),
    stick: () => merge([paint(new T.CylinderGeometry(0.008, 0.008, 0.38, 5).rotateX(Math.PI / 2).translate(0, 0, -0.14), col(0xe2c89a))]),
    // (a chromed bowl with its notes hammered in, on a stand)
    steelpan: () => { const g = [paint(new T.CylinderGeometry(0.29, 0.29, 0.2, 24, 1, true).translate(0, 0.86, 0), col(0xc9d2da)), paint(new T.SphereGeometry(0.42, 20, 5, 0, Math.PI * 2, Math.PI * 0.757, Math.PI * 0.243).translate(0, 1.265, 0), col(0xe6edf2)), paint(new T.TorusGeometry(0.29, 0.014, 6, 24).rotateX(Math.PI / 2).translate(0, 0.96, 0), col(0xffffff))];
      for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; g.push(paint(new T.CylinderGeometry(0.052, 0.052, 0.008, 10).rotateZ(-0.5).rotateY(-a).translate(Math.cos(a) * 0.2, 0.905, Math.sin(a) * 0.2), col(0x9fb2c2))); }
      for (const a of [0.5, 2.6, 4.7]) g.push(paint(new T.CylinderGeometry(0.012, 0.012, 0.98, 5).translate(0, 0.45, 0).rotateZ(0.22).rotateY(a).translate(-Math.cos(a) * 0.14, 0, Math.sin(a) * 0.14), col(0x2a2a2a)));
      return merge(g); },
    // (under the chin, the neck out to the left hand)
    fiddle: () => { const tilt = (g) => g.rotateY(0.62).translate(-0.1, 0.4, -0.15), body = fiddleBody(0.38, 0.04, 0x9a4a1c).rotateX(-Math.PI / 2).translate(0, 0, 0.1);
      return merge([tilt(body), tilt(box(0.026, 0.022, 0.3, 0, 0.03, -0.38, 0x1c1410)), tilt(box(0.04, 0.03, 0.012, 0, 0.055, -0.08, 0xe8d2a0))]); },
    bow: () => merge([box(0.62, 0.012, 0.012, -0.2, 0, 0, 0x5a2c10), box(0.58, 0.004, 0.008, -0.2, -0.022, 0, 0xf4efe0), box(0.03, 0.03, 0.014, 0.08, -0.012, 0, 0x1c1410)]),
    // (stands on its pin at the group's floor, its back to the player)
    'double-bass': () => merge([fiddleBody(1.08, 0.2, 0x8a4318).translate(0, 0.14, -0.1), box(0.055, 0.72, 0.04, 0, 1.34, 0.12, 0x1c1410), box(0.05, 0.14, 0.07, 0, 1.76, 0.1, 0x5a2c10), cyl(0.01, 0.01, 0.16, 0, 0.08, 0, 0x333333, 5),
      box(0.14, 0.1, 0.02, 0, 0.56, 0.13, 0xe8d2a0), box(0.07, 0.26, 0.02, 0, 0.36, 0.12, 0x1c1410)]),
    balloon: () => merge([paint(new T.SphereGeometry(0.17, 12, 9).scale(1, 1.2, 1), (x, y, z) => { const s = 0.82 + 0.5 * Math.max(0, (y + 0.5 * x) / 0.2) * 0.4; return [s, s, s]; }), paint(new T.ConeGeometry(0.025, 0.04, 6).translate(0, -0.215, 0), WHITE), box(0.005, 0.8, 0.005, 0, -0.62, 0, 0xe8e8e8)]),
    tote: () => merge([paint(new T.BoxGeometry(0.3, 0.32, 0.12), WHITE), pipe([[-0.08, 0.16, 0], [-0.06, 0.34, 0], [0.06, 0.34, 0], [0.08, 0.16, 0]], 0.008, 0xb8a988), box(0.22, 0.1, 0.09, 0, 0.18, 0, 0x4f8f3a)]),
  };
}
