// The street level of the pyramid tower at 600 Montgomery St. The shipped model ends in a plain
// dark box under the first floor. The real tower stands on a ring of leaning white legs with a
// glass lobby behind them. One mesh, local to the model: 1 m is the top of its plaza plinth,
// 6 m the bottom of its precast skirt.
import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three';

export const PYRAMID_BASE = Object.freeze({ x: -0.33, z: -2.44, foot: 0.9, head: 6.1, legs: 26.05, glass: 25, modules: 8 });
const LEG = new Color(0xd9d4c8), PANE = new Color(0x3b4a50), FRAME = new Color(0x8b8d88);

/** Plain arrays (position, normal, color), so the shape can be tested without a renderer. */
export function pyramidBaseMesh() {
  const { x, z, foot, head, legs, glass, modules } = PYRAMID_BASE;
  const position = [], normal = [], color = [];
  // Each side in its own frame: u along the wall, y up, out from the tower's middle.
  const sides = [[1, 0, 0, 1], [0, -1, 1, 0], [-1, 0, 0, -1], [0, 1, -1, 0]];
  for (const [ux, uz, nx, nz] of sides) {
    const face = (corners, [u, y, out], tint) => {
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const [cu, cy, co] = corners[i];
        position.push(x + ux * cu + nx * co, cy, z + uz * cu + nz * co);
        normal.push(ux * u + nx * out, y, uz * u + nz * out);
        color.push(tint.r, tint.g, tint.b);
      }
    };
    /** A bar from (u0, y0) to (u1, y1), `w0` and `w1` wide along the wall, between two depths. No end caps: both ends are buried. */
    const bar = (u0, y0, w0, u1, y1, w1, back, front, tint) => {
      const a = u0 - w0 / 2, b = u0 + w0 / 2, c = u1 + w1 / 2, d = u1 - w1 / 2;
      face([[a, y0, front], [b, y0, front], [c, y1, front], [d, y1, front]], [0, 0, 1], tint);
      const l = Math.hypot(y1 - y0, d - a), r = Math.hypot(y1 - y0, c - b);
      face([[a, y0, back], [a, y0, front], [d, y1, front], [d, y1, back]], [-(y1 - y0) / l, (d - a) / l, 0], tint);
      face([[b, y0, front], [b, y0, back], [c, y1, back], [c, y1, front]], [(y1 - y0) / r, -(c - b) / r, 0], tint);
    };
    // Lobby glass just in front of the model's dark box, with its frames.
    const g = glass + 0.04;
    face([[-g, foot, g], [g, foot, g], [g, head, g], [-g, head, g]], [0, 0, 1], PANE);
    const step = 2 * g / (modules * 2);
    for (let i = 0; i <= modules * 2; i++) bar(-g + i * step, foot, 0.12, -g + i * step, head, 0.12, g, g + 0.08, FRAME);
    face([[-g, 3.55, g + 0.06], [g, 3.55, g + 0.06], [g, 3.75, g + 0.06], [-g, 3.75, g + 0.06]], [0, 0, 1], FRAME);
    // The ceiling between the lobby and the skirt: the model is open there, and the sky showed through.
    const edge = legs + 0.4, ceiling = head - 0.08;
    face([[-g, ceiling, g], [g, ceiling, g], [edge, ceiling, edge], [-edge, ceiling, edge]], [0, -1, 0], LEG);
    // The legs: a zigzag of pairs that meet under the skirt and stand apart on the plaza.
    const pitch = 2 * legs / modules;
    for (let i = 0; i < modules; i++) {
      const mid = -legs + (i + 0.5) * pitch;
      for (const s of [-1, 1]) bar(mid + s * (pitch / 2 - 0.42), foot, 0.62, mid + s * 0.28, head, 0.95, legs - 0.75, legs, LEG);
    }
  }
  return { position, normal, color };
}

export function addPyramidBase(model) {
  const { position, normal, color } = pyramidBaseMesh();
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(color, 3));
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ name: 'pyramid_base', vertexColors: true, roughness: 0.6 }));
  mesh.name = 'pyramid-base';
  model.add(mesh);
  return mesh;
}
