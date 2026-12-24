// The skateboard: a bent deck of seven plies with grip tape on top, two trucks, four wheels. Made in code, two draws.
import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial } from 'three';

/** Join shapes ([geometry, color]) into one with vertex colors. */
function joined(parts) {
  const pos = [], normal = [], color = [], c = new Color();
  for (const [g, hex] of parts) {
    const flat = g.index ? g.toNonIndexed() : g, p = flat.attributes.position, n = flat.attributes.normal;
    c.set(hex);
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); normal.push(n.getX(i), n.getY(i), n.getZ(i)); color.push(c.r, c.g, c.b); }
    g.dispose(); if (flat !== g) flat.dispose();
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  out.setAttribute('color', new Float32BufferAttribute(color, 3));
  return out;
}
/** Deck: 0.96 m long, 0.25 m wide, nose and tail bent up, round ends. The front is -z, the wheels stand on y = 0. */
function deck() {
  const L = 0.48, W = 0.125, N = 22, top = 0.112, thick = 0.013;
  const ring = (z) => {
    const u = Math.abs(z) / L, end = Math.max(0, (u - 0.72) / 0.28), wide = W * Math.sqrt(Math.max(0.02, 1 - end * end * 0.98));
    const lift = 0.055 * Math.max(0, (u - 0.62) / 0.38) ** 1.4;
    return { wide, y: top + lift };
  };
  const pos = [], color = [], grip = new Color('#1b1b1e'), wood = new Color('#c4884a'), under = new Color('#e2462f'), stripe = new Color('#f4d35e');
  const quad = (p, col) => { for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...p[i]); color.push(col.r, col.g, col.b); } };
  for (let i = 0; i < N; i++) {
    const z0 = -L + (2 * L * i) / N, z1 = -L + (2 * L * (i + 1)) / N, a = ring(z0), b = ring(z1);
    const A = a.y, B = b.y, a2 = A - thick, b2 = B - thick, concave = 0.008;
    quad([[-a.wide, A, z0], [-b.wide, B, z1], [0, B - concave, z1], [0, A - concave, z0]], grip);
    quad([[0, A - concave, z0], [0, B - concave, z1], [b.wide, B, z1], [a.wide, A, z0]], grip);
    quad([[a.wide, a2, z0], [b.wide, b2, z1], [-b.wide, b2, z1], [-a.wide, a2, z0]], i % 6 < 2 ? stripe : under);
    quad([[a.wide, A, z0], [b.wide, B, z1], [b.wide, b2, z1], [a.wide, a2, z0]], wood);
    quad([[-a.wide, a2, z0], [-b.wide, b2, z1], [-b.wide, B, z1], [-a.wide, A, z0]], wood);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(color, 3));
  g.computeVertexNormals();
  return g;
}

export function createBoard(shadows = true) {
  const group = new Group();
  group.name = 'skateboard';
  const wood = new MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }), metal = new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 });
  const top = new Mesh(deck(), wood), parts = [];
  for (const z of [-0.25, 0.25]) {
    parts.push([new BoxGeometry(0.055, 0.03, 0.09).translate(0, 0.082, z), '#9a9ca3'], [new BoxGeometry(0.2, 0.022, 0.028).translate(0, 0.052, z), '#b9bbc2']);
    for (const x of [-0.115, 0.115]) parts.push([new CylinderGeometry(0.036, 0.036, 0.046, 14).rotateZ(Math.PI / 2).translate(x, 0.036, z), '#efe9d8'], [new CylinderGeometry(0.014, 0.014, 0.05, 8).rotateZ(Math.PI / 2).translate(x, 0.036, z), '#4b4d55']);
  }
  const trucks = new Mesh(joined(parts), metal);
  for (const mesh of [top, trucks]) { mesh.castShadow = shadows; mesh.receiveShadow = shadows; group.add(mesh); }
  return { group, dispose() { top.geometry.dispose(); trucks.geometry.dispose(); wood.dispose(); metal.dispose(); group.removeFromParent(); } };
}
