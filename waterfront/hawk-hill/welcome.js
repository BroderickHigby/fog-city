// The start of the ride (issue 877): the Golden Gate Bridge Welcome Center plaza at the bridge's south end, placed from
// OpenStreetMap (welcome.json, ODbL): the Round House (the round 1938 Art Deco building, a café and shop now), the
// Welcome Center pavilion, the bronze statue of Joseph Strauss on its granite plinth, and the planted beds round them.
// One mesh of coloured faces and one of the beds (two draw calls), stood on the city's ground.
import * as T from 'three';
import data from './welcome.json';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';

const CURB = '#8f8b84', CREAM = '#e2d6b8', GLASS = '#5a6670', WHITE = '#efece4', RED = '#8e3a30', DECKING = '#9a8f80', SOFFIT = '#6d3a33', ROOF = '#8f8a80', PAVING = '#8f8a80',
  TIMBER = '#8a6a4a', BRONZE = '#5b4a33', BRONZE_TOP = '#6e5c42';

function centre(poly) {
  const n = poly.length - (poly[0][0] === poly.at(-1)[0] && poly[0][1] === poly.at(-1)[1] ? 1 : 0);
  let x = 0, z = 0; for (let k = 0; k < n; k++) { x += poly[k][0]; z += poly[k][1]; }
  return [x / n, z / n, n];
}

/** The plaza's buildings, statue and beds: { group, triangles }. ground(x, z) → y or null; base is the fallback height. */
export function buildWelcome(ground, base = 51) {
  const gy = (x, z) => ground?.(x, z) ?? base;
  const pos = [], col = [], idx = [], c = new T.Color(), spots = {};
  const v = (x, y, z, hex) => { c.set(hex); pos.push(x, y, z); col.push(c.r, c.g, c.b); return pos.length / 3 - 1; };
  const quad = (a, b, cc, d) => idx.push(a, cc, b, b, cc, d);
  const upright = (x0, z0, x1, z1, y0, y1, hex) => quad(v(x0, y0, z0, hex), v(x1, y0, z1, hex), v(x0, y1, z0, hex), v(x1, y1, z1, hex));
  const flat = (ring, y, hex) => { const k0 = pos.length / 3; ring.forEach(([x, z]) => v(x, y, z, hex)); for (let k = 1; k < ring.length - 1; k++) idx.push(k0, k0 + k + 1, k0 + k); };

  // the Round House (Commons, 'Roundhouse Cafe', Cullen328, 2019, CC BY-SA 3.0): a cream lower storey, a balcony ring
  // with a red railing, an upper storey glazed all round between thin white mullions, and a wide flat roof whose dark-red
  // eave overhangs it like a disc
  {
    const [cx, cz] = centre(data.roundHouse), y0 = gy(cx, cz) - .4, n = 36;
    spots.roundHouse = [cx, gy(cx, cz), cz];
    const at = (k, rr) => [cx + Math.cos((k / n) * Math.PI * 2) * rr, cz + Math.sin((k / n) * Math.PI * 2) * rr];
    const ring = (rr, y, hex) => flat(Array.from({ length: n }, (_, k) => at(k, rr)), y, hex);
    const lower = 3.0, upper = 3.1, glassR = 7.6, deckR = 9.2, roofR = 10.4;
    for (let k = 0; k < n; k++) {
      const seg = (rr, ya, yb, hex) => { const [ax, az] = at(k, rr), [bx, bz] = at(k + 1, rr); upright(ax, az, bx, bz, ya, yb, hex); };
      seg(8.4, y0, y0 + lower, CREAM);                                             // the lower storey
      seg(deckR, y0 + lower - .25, y0 + lower, RED);                                // the balcony's edge
      seg(glassR, y0 + lower, y0 + lower + upper, GLASS);                           // the glazing
      const [mx, mz] = at(k, glassR + .06);                                         // a mullion
      const [mx2, mz2] = at(k + .08, glassR + .06);
      upright(mx, mz, mx2, mz2, y0 + lower, y0 + lower + upper, WHITE);
      seg(glassR + .04, y0 + lower + .95, y0 + lower + 1.05, WHITE);                // the transom
      seg(deckR - .05, y0 + lower + .95, y0 + lower + 1.05, RED);                   // the railing's top rail
      if (k % 2 === 0) { const [px, pz] = at(k, deckR - .05), [qx, qz] = at(k + .06, deckR - .05); upright(px, pz, qx, qz, y0 + lower, y0 + lower + 1, RED); }
      seg(roofR, y0 + lower + upper, y0 + lower + upper + .55, RED);                // the eave's fascia
    }
    ring(deckR, y0 + lower, DECKING);
    ring(roofR, y0 + lower + upper, SOFFIT);                                       // under the eave
    ring(roofR, y0 + lower + upper + .55, ROOF);
    // the paved apron round it (Strauss Plaza's paving), just over the ground
    ring(roofR + 5, gy(cx, cz) + .06, PAVING);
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
  // Joseph Strauss (Commons, 'Joseph Baermann Strauss statue and memorial, Presidio, SF', JCruzTheTruth, 2013, CC BY-SA
  // 4.0): a bronze figure, standing in a long coat, on a low round bronze plinth with the memorial's lettering, in a
  // paved circle
  {
    const [x, z] = data.strauss, y0 = gy(x, z), n = 24;
    spots.strauss = [x, y0, z];
    const disc = (rr, ya, yb, side, top) => {
      const at = (k) => [x + Math.cos((k / n) * Math.PI * 2) * rr, z + Math.sin((k / n) * Math.PI * 2) * rr];
      for (let k = 0; k < n; k++) upright(...at(k), ...at(k + 1), ya, yb, side);
      flat(Array.from({ length: n }, (_, k) => at(k)), yb, top);
    };
    // the paved circle laid on the ground as it lies, flush, its rim a hand's width proud of the grass and rounded
    // down to it (coordinator's review: the slab with a raised edge read wrong)
    {
      const rings = [0, 2.5, 5, 6.6, 7], k0 = pos.length / 3;
      for (const rr of rings) for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2, px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr;
        v(px, gy(px, pz) + (rr < 7 ? .05 : -.02), pz, rr < 7 ? PAVING : CURB);
      }
      for (let r = 0; r < rings.length - 1; r++) for (let k = 0; k < n; k++) {
        const a = k0 + r * n + k, b = k0 + r * n + (k + 1) % n, cc = a + n, d = b + n;
        idx.push(a, b, cc, b, d, cc);
      }
    }
    disc(1.75, y0, y0 + .62, BRONZE, BRONZE_TOP);
    disc(.5, y0 + .62, y0 + .7, BRONZE, BRONZE);                                   // the figure's footing
    // (the figure itself: one of the game's crowd bodies cast in bronze, loaded after: strausFigure below)
    spots.figure = [x, y0 + .7, z];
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
  statueFigure(group, spots.figure);
  return { group, triangles: idx.length / 3 + bi.length / 3, spots };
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

/** The Strauss figure: a man from the game's crowd (public/models/crowd, Microsoft Rocketbox, MIT) standing with his
 *  arms at his sides, every part in one bronze, on the plinth's footing at `at`, facing the way the riders come in (south-east). */
const STATUE_FILE = 'models/crowd/Male_Adult_08.glb', STATUE_TURN = 3.97;
function statueFigure(parent, at) {
  if (!at || typeof window === 'undefined') return;
  const bronze = new T.MeshStandardMaterial({ color: '#7a5c38', metalness: .55, roughness: .38, emissive: '#2a1d10', emissiveIntensity: .6 });
  createGltfLoader().loadAsync(CITY_ASSET_ROOT + STATUE_FILE).then((gltf) => {
    const body = clone(gltf.scene);
    body.name = 'hawk-hill strauss statue';
    const bone = (n) => body.getObjectByName('Bip01_' + n);
    body.position.set(at[0], at[1], at[2]);
    body.rotation.y = STATUE_TURN;
    body.scale.setScalar(1.12);                                            // (a little over life size, as cast)
    parent.add(body);
    // arms down from the bind pose to the sides, a little forward: each upper arm turned in the world so its elbow
    // lies below its shoulder, then the forearm the same for the hand
    const down = new T.Vector3(), a = new T.Vector3(), b = new T.Vector3(), q = new T.Quaternion(), pq = new T.Quaternion();
    const fwd = new T.Vector3(-Math.sin(STATUE_TURN), 0, -Math.cos(STATUE_TURN));  // (the body faces its own −Z)
    const aim = (n, child, dir) => {
      const bn = bone(n), ch = bone(child);
      if (!bn || !ch) return;
      body.updateMatrixWorld(true);
      bn.getWorldPosition(a); ch.getWorldPosition(b);
      q.setFromUnitVectors(b.sub(a).normalize(), dir);
      bn.parent.getWorldQuaternion(pq);
      // world turn q applied to the bone: local' = parent⁻¹ · q · parent · local
      bn.quaternion.premultiply(pq.clone().invert().multiply(q).multiply(pq));
    };
    for (const side of ['L', 'R']) {
      aim(side + '_UpperArm', side + '_Forearm', down.set(0, -1, 0).addScaledVector(fwd, .12).normalize().clone());
      aim(side + '_Forearm', side + '_Hand', down.set(0, -1, 0).addScaledVector(fwd, .3).normalize().clone());
    }
    body.traverse((o) => { if (o.isMesh) { o.material = bronze; o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
  }).catch(() => {});
}
