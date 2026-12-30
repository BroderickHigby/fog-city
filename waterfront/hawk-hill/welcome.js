// The start of the ride (issue 877): the Golden Gate Bridge Welcome Center plaza at the bridge's south end, placed from
// OpenStreetMap (welcome.json, ODbL): the Round House (the round 1938 Art Deco building, a café and shop now), the
// Welcome Center pavilion, the bronze statue of Joseph Strauss on its granite plinth, and the planted beds round them.
// One mesh of coloured faces and one of the beds (two draw calls), stood on the city's ground.
import * as T from 'three';
import data from './welcome.json';

const CREAM = '#e4ddcb', TRIM = '#c9c0aa', GLASS = '#2c3640', ROOF = '#8f8a80', TIMBER = '#8a6a4a', GRANITE = '#8d8a86', BRONZE = '#5b4a33';

function centre(poly) {
  const n = poly.length - (poly[0][0] === poly.at(-1)[0] && poly[0][1] === poly.at(-1)[1] ? 1 : 0);
  let x = 0, z = 0; for (let k = 0; k < n; k++) { x += poly[k][0]; z += poly[k][1]; }
  return [x / n, z / n, n];
}

/** The plaza's buildings, statue and beds: { group, triangles }. ground(x, z) → y or null; base is the fallback height. */
export function buildWelcome(ground, base = 51) {
  const gy = (x, z) => ground?.(x, z) ?? base;
  const pos = [], col = [], idx = [], c = new T.Color();
  const v = (x, y, z, hex) => { c.set(hex); pos.push(x, y, z); col.push(c.r, c.g, c.b); return pos.length / 3 - 1; };
  const quad = (a, b, cc, d) => idx.push(a, cc, b, b, cc, d);
  const upright = (x0, z0, x1, z1, y0, y1, hex) => quad(v(x0, y0, z0, hex), v(x1, y0, z1, hex), v(x0, y1, z0, hex), v(x1, y1, z1, hex));
  const flat = (ring, y, hex) => { const k0 = pos.length / 3; ring.forEach(([x, z]) => v(x, y, z, hex)); for (let k = 1; k < ring.length - 1; k++) idx.push(k0, k0 + k + 1, k0 + k); };

  // the Round House: a drum of cream walls with tall windows all round between pilasters, a cornice and a flat roof
  {
    const [cx, cz] = centre(data.roundHouse), r = 9.5, y0 = gy(cx, cz) - .3, n = 32, wall = 5.6;
    const at = (k, rr) => [cx + Math.cos((k / n) * Math.PI * 2) * rr, cz + Math.sin((k / n) * Math.PI * 2) * rr];
    for (let k = 0; k < n; k++) {
      const [ax, az] = at(k, r), [bx, bz] = at(k + 1, r);
      upright(ax, az, bx, bz, y0, y0 + 1.0, TRIM);                               // the base course
      if (k % 2) upright(ax, az, bx, bz, y0 + 1.0, y0 + wall, CREAM);              // a pilaster
      else {
        upright(ax, az, bx, bz, y0 + 1.0, y0 + 1.15, CREAM);
        const [gx0, gz0] = at(k, r - .12), [gx1, gz1] = at(k + 1, r - .12);
        upright(gx0, gz0, gx1, gz1, y0 + 1.15, y0 + 4.5, GLASS);                    // a tall window, set in
        upright(ax, az, bx, bz, y0 + 4.5, y0 + wall, CREAM);
      }
      const [ox, oz] = at(k, r + .35), [px, pz] = at(k + 1, r + .35);
      upright(ox, oz, px, pz, y0 + wall, y0 + wall + .45, TRIM);                    // the cornice
    }
    flat(Array.from({ length: n }, (_, k) => at(k, r + .35)), y0 + wall + .45, ROOF);
  }
  // the Welcome Center pavilion: its footprint, timber walls with a band of glass, a flat roof overhanging
  {
    const ring = data.welcomeCenter.slice(0, -1), [cx, cz] = centre(data.welcomeCenter), y0 = gy(cx, cz) - .3, h = 4.6;
    for (let k = 0; k < ring.length; k++) {
      const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % ring.length];
      upright(ax, az, bx, bz, y0, y0 + 1.0, TIMBER);
      upright(ax, az, bx, bz, y0 + 1.0, y0 + 3.4, GLASS);
      upright(ax, az, bx, bz, y0 + 3.4, y0 + h, TIMBER);
    }
    const grow = ring.map(([x, z]) => { const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz) || 1; return [x + dx / d * .9, z + dz / d * .9]; });
    flat(grow, y0 + h, ROOF);
  }
  // Joseph Strauss: a bronze figure, standing, on a granite plinth (the statue of 1941, moved to the plaza in 2012)
  {
    const [x, z] = data.strauss, y0 = gy(x, z);
    const box = (cx, cz, sx, sz, ya, yb, hex) => {
      const p = [[cx - sx, cz - sz], [cx + sx, cz - sz], [cx + sx, cz + sz], [cx - sx, cz + sz]];
      for (let k = 0; k < 4; k++) upright(...p[k], ...p[(k + 1) % 4], ya, yb, hex);
      flat(p, yb, hex);
    };
    box(x, z, .8, .8, y0 - .2, y0 + .35, GRANITE);
    box(x, z, .6, .6, y0 + .35, y0 + 1.9, GRANITE);
    box(x, z, .22, .14, y0 + 1.9, y0 + 2.75, BRONZE);                              // legs
    box(x, z, .3, .18, y0 + 2.75, y0 + 3.55, BRONZE);                              // coat and body
    box(x, z, .11, .11, y0 + 3.55, y0 + 3.68, BRONZE);                             // neck
    box(x, z, .12, .13, y0 + 3.68, y0 + 3.95, BRONZE);                             // head
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const mesh = new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: true, roughness: .85, side: T.DoubleSide }));
  mesh.name = 'hawk-hill welcome center'; mesh.castShadow = mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;

  // the beds: each garden's outline filled with low planting (canvas: shrubs, flowers, bark between), 15 cm up
  const bp = [], buv = [], bi = [];
  for (const ring0 of data.gardens) {
    const ring = ring0.slice(0, -1), [cx, cz] = centre(ring0), k0 = bp.length / 3;
    ring.forEach(([x, z]) => { bp.push(x, gy(x, z) + .15, z); buv.push(x / 3, z / 3); });
    // (a fan from the first corner: the beds are near enough to convex at this size)
    for (let k = 1; k < ring.length - 1; k++) bi.push(k0, k0 + k + 1, k0 + k);
    void cx; void cz;
  }
  const bg = new T.BufferGeometry();
  bg.setAttribute('position', new T.Float32BufferAttribute(bp, 3));
  bg.setAttribute('uv', new T.Float32BufferAttribute(buv, 2));
  bg.setIndex(bi); bg.computeVertexNormals();
  const beds = new T.Mesh(bg, new T.MeshStandardMaterial({ map: bedTexture(), roughness: 1, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
  beds.name = 'hawk-hill welcome beds'; beds.receiveShadow = true; beds.matrixAutoUpdate = false;
  const group = new T.Group(); group.name = 'hawk-hill welcome'; group.add(mesh, beds);
  return { group, triangles: idx.length / 3 + bi.length / 3 };
}

function bedTexture() {
  if (typeof document === 'undefined') return null;
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  let a = 99; const rand = () => ((a = (a * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#4a3a2c'; g.fillRect(0, 0, S, S);                                  // bark mulch
  for (let k = 0; k < 420; k++) {                                                    // low shrubs, greys and greens
    const x = rand() * S, y = rand() * S, r = 5 + rand() * 12, v = rand();
    g.fillStyle = v < .4 ? '#5d7048' : v < .7 ? '#7d8a68' : '#46603a';
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  for (let k = 0; k < 700; k++) {                                                    // flowers: orange poppies, purple, yellow, white
    const x = rand() * S, y = rand() * S, v = rand();
    g.fillStyle = v < .35 ? '#e98a2a' : v < .6 ? '#8a5fb0' : v < .85 ? '#e6cf4a' : '#efece0';
    g.beginPath(); g.arc(x, y, 1.2 + rand() * 1.8, 0, Math.PI * 2); g.fill();
  }
  const t = new T.CanvasTexture(cv); t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
