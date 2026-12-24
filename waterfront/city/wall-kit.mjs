// Drawing kit for landmark walls: flat boxes, arched openings and turned shapes, laid out along a wall
// in the model's own frame. Everything lands in one vertex-colored mesh, so a dressed building costs
// one draw. Used by dolores-basilica.mjs and grace-cathedral.mjs.
import { BufferAttribute, BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three';

export const tints = (hexes) => Object.freeze(Object.fromEntries(Object.entries(hexes).map(([k, hex]) => { const c = new Color(hex); return [k, [c.r, c.g, c.b]]; })));

/** `palette` names the colors; `trim` and `inside` are the ones for window frames and their inner edges. Openings narrower than `coarse` get plainer arches. */
export function wallKit(palette, { trim, inside, coarse = 0 }) {
  const position = [], normal = [], color = [];
  /** A flat convex polygon, wound to face `toward`. */
  const poly = (points, toward, tint) => {
    const [a, b, c] = points, e = [0, 1, 2].map((k) => b[k] - a[k]), f = [0, 1, 2].map((k) => c[k] - a[k]);
    let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const size = Math.hypot(...n), flip = n[0] * toward[0] + n[1] * toward[1] + n[2] * toward[2] < 0;
    n = n.map((v) => (flip ? -v : v) / size);
    for (let i = 1; i < points.length - 1; i++) for (const p of flip ? [a, points[i + 1], points[i]] : [a, points[i], points[i + 1]]) {
      position.push(...p); normal.push(...n); color.push(...palette[tint]);
    }
  };
  /** Drawing on one wall: u meters along it, y up, out from its face. `away` points outward; without it, that is away from the model's middle. */
  const wall = ([a, b], away = [a[0] + b[0], a[1] + b[1]]) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / length, tz = (b[1] - a[1]) / length, side = tx * away[1] - tz * away[0] > 0 ? 1 : -1, nx = -tz * side, nz = tx * side;
    const at = (u, y, out) => [a[0] + tx * u + nx * out, y, a[1] + tz * u + nz * out], dir = (u, y, out) => [tx * u + nx * out, y, tz * u + nz * out];
    const box = (u0, u1, y0, y1, o0, o1, tint) => {
      poly([at(u0, y0, o1), at(u1, y0, o1), at(u1, y1, o1), at(u0, y1, o1)], dir(0, 0, 1), tint);
      for (const [u, s] of [[u0, -1], [u1, 1]]) poly([at(u, y0, o0), at(u, y0, o1), at(u, y1, o1), at(u, y1, o0)], dir(s, 0, 0), tint);
      poly([at(u0, y1, o0), at(u1, y1, o0), at(u1, y1, o1), at(u0, y1, o1)], [0, 1, 0], tint);
      if (y0 > 1) poly([at(u0, y0, o0), at(u1, y0, o0), at(u1, y0, o1), at(u0, y0, o1)], [0, -1, 0], tint);
    };
    /** A thin level bar across an opening: only its face and underside, the parts seen from the street. */
    const bar = (u0, u1, y0, y1, o0, o1, tint) => {
      poly([at(u0, y0, o1), at(u1, y0, o1), at(u1, y1, o1), at(u0, y1, o1)], dir(0, 0, 1), tint);
      poly([at(u0, y0, o0), at(u1, y0, o0), at(u1, y0, o1), at(u0, y0, o1)], [0, -1, 0], tint);
    };
    /** The outline of an arched opening, from its lower left over the head to its lower right. `pointed` is a Gothic arch. */
    const outline = (mid, y0, width, height, pointed = false, n = width < coarse ? 4 : 8) => {
      const r = width / 2, spring = y0 + height - (pointed ? r * Math.sqrt(3) : r), points = [[mid - r, y0]];
      for (let i = 0; i <= n; i++) {
        const t = i / n, left = t <= 0.5, a = (left ? t : 1 - t) * 2 * Math.PI / 3;
        // Each side of a Gothic arch is drawn around the foot of the other side.
        points.push(pointed ? [mid + (left ? 1 : -1) * (r - width * Math.cos(a)), spring + width * Math.sin(a)] : [mid - r * Math.cos(Math.PI * t), spring + r * Math.sin(Math.PI * t)]);
      }
      points.push([mid + r, y0]);
      return points;
    };
    const arch = (mid, y0, width, height, out, tint, pointed) => poly(outline(mid, y0, width, height, pointed).map(([u, y]) => at(u, y, out)), dir(0, 0, 1), tint);
    /** A raised frame around an arched opening: `band` wide, standing from `o0` to `o1`. */
    const frame = (mid, y0, width, height, band, o0, o1, tint, pointed) => {
      const inner = outline(mid, y0, width, height, pointed), outer = outline(mid, y0, width + band * 2, height + band * (pointed ? 1.7 : 1), pointed, inner.length - 3);
      for (let i = 0; i < inner.length - 1; i++) {
        const [p, q, r, s] = [inner[i], inner[i + 1], outer[i + 1], outer[i]], mu = (p[0] + q[0]) / 2 - mid, my = (p[1] + q[1]) / 2 - (y0 + height - width / 2);
        poly([at(...p, o1), at(...q, o1), at(...r, o1), at(...s, o1)], dir(0, 0, 1), tint);
        const away = i === 0 ? dir(-1, 0, 0) : i === inner.length - 2 ? dir(1, 0, 0) : dir(mu, Math.max(my, 0), 0);
        poly([at(...s, o0), at(...r, o0), at(...r, o1), at(...s, o1)], away, tint);
        poly([at(...p, o0), at(...q, o0), at(...q, o1), at(...p, o1)], away.map((v) => -v), inside);
      }
    };
    /** Stained glass in a raised frame with a sill and lead lines. */
    const window = (mid, y0, width, height, out = 0) => {
      arch(mid, y0, width, height, out + 0.03, 'glass');
      frame(mid, y0, width, height, 0.24, out, out + 0.22, trim);
      box(mid - width / 2 - 0.35, mid + width / 2 + 0.35, y0 - 0.22, y0, out, out + 0.32, trim);
      box(mid - 0.05, mid + 0.05, y0, y0 + height - 0.1, out, out + 0.08, 'lead');
      for (let y = y0 + 1; y < y0 + height - width / 2 + 0.1; y += 1) box(mid - width / 2, mid + width / 2, y, y + 0.07, out, out + 0.07, 'lead');
    };
    return { length, at, dir, box, bar, arch, frame, window };
  };
  /** A faceted solid of revolution about a vertical line: profile of [radius, y] from the bottom up. */
  const turned = ([cx, , cz], profile, n, tint) => {
    for (let i = 0; i < profile.length - 1; i++) for (let k = 0; k < n; k++) {
      const [r0, y0] = profile[i], [r1, y1] = profile[i + 1], p = (r, y, j) => { const t = 2 * Math.PI * (j + 0.5) / n; return [cx + r * Math.cos(t), y, cz + r * Math.sin(t)]; };
      const t = 2 * Math.PI * (k + 1) / n, ring = [p(r0, y0, k), p(r0, y0, k + 1), p(r1, y1, k + 1), p(r1, y1, k)];
      poly(r1 < 0.01 ? ring.slice(0, 3) : ring, [Math.cos(t) * (y1 - y0) + 1e-3 * Math.cos(t), r0 - r1, Math.sin(t) * (y1 - y0) + 1e-3 * Math.sin(t)], tint);
    }
  };
  return { position, normal, color, poly, wall, turned };
}

/** Normals and colors as bytes: 20 bytes a corner in place of 36. The fourth byte keeps the rows aligned. */
export function colorMesh({ position, normal, color }, name, roughness) {
  const count = position.length / 3, turn = new Int8Array(count * 4), paint = new Uint8Array(count * 4).fill(255);
  for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) {
    turn[i * 4 + k] = Math.round(normal[i * 3 + k] * 127); paint[i * 4 + k] = Math.round(color[i * 3 + k] * 255);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(turn, 4, true));
  geometry.setAttribute('color', new BufferAttribute(paint, 4, true));
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ name: name.replaceAll('-', '_'), vertexColors: true, roughness }));
  mesh.name = name;
  return mesh;
}
