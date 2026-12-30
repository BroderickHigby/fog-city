// The Headlands' coastal scrub along the ride (issue 877): coyote brush and sage in dark clumps, and tufts of dry
// grass, beside Conzelman Road from where it leaves the bridge to the top, and thick round the top of the hill, where
// the photo under them is bare grey. Two instanced meshes (two draw calls); placed by a fixed seed, never on the road,
// the paths or the parking lane at the top. Each bush is a dark core and a dome of ragged leaf cards (three draw calls).
import * as T from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { KIND } from './grid.mjs';

/** Places for the scrub: [x, z, scale, kind (0 bush, 1 grass)]. Pure, for the spec. */
export function scrubSpots(route, groundAt, keepOut = []) {
  const P = route.points, n = P.length, top = route.summit ?? n - 1, out = [];
  let seed = 20261230;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  // the road's points near a place, for the test that keeps the scrub off it
  const cell = new Map(), key = (x, z) => `${Math.floor(x / 20)},${Math.floor(z / 20)}`;
  P.forEach((p, i) => { const k = key(p[0], p[1]); if (!cell.has(k)) cell.set(k, []); cell.get(k).push(i); });
  const clear = (x, z, spare) => {
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      for (const i of cell.get(`${Math.floor(x / 20) + a},${Math.floor(z / 20) + b}`) ?? []) if (Math.hypot(P[i][0] - x, P[i][1] - z) < P[i][3] / 2 + spare) return false;
    }
    return !keepOut.some(([kx, kz, r]) => Math.hypot(kx - x, kz - z) < r);
  };
  const put = (x, z, kind, spare) => {
    const g = groundAt(x, z);
    if (g === null || g < 2 || !clear(x, z, spare)) return;
    // (low round the top, where the brush is cropped and the view over the bridge is open: Commons, 'Golden Gate Bridge
    //  seen from Hawk Hill', 2013)
    const low = !kind && Math.hypot(x - P[top][0], z - P[top][1]) < 70 ? .5 : 1;
    out.push([x, z, (kind ? .7 + rand() * .7 : .8 + rand() ** 1.5 * 1.6) * low, kind]);
  };
  // beside the road: from the first road point after the bridge, ten clumps every 2 m on each side, 1.6 to 17 m out
  // (the slopes along Conzelman are thick with coyote brush: Commons, 'Hike out from Kirby Cove', 2022)
  let lastWalk = 0; P.forEach((p, i) => { if (p[4] === KIND.sidewalk) lastWalk = i; });
  const first = P.findIndex((p, i) => i > lastWalk && p[4] === KIND.road);
  for (let i = Math.max(first, 0); i < top; i++) {
    const h = Math.atan2(P[i + 1][0] - P[i][0], -(P[i + 1][1] - P[i][1]));
    for (const s of [-1, 1]) for (let k = 0; k < 10; k++) {
      // (the first three of each ten packed close, 1.6 to 5 m out, so the near bank is one mat with no bare gaps)
      const d = s * (P[i][3] / 2 + 1.6 + (k < 3 ? rand() * 3.4 : rand() ** 1.6 * 15)), along = (rand() - .5) * 2;
      put(P[i][0] + Math.cos(h) * d + Math.sin(h) * along, P[i][1] + Math.sin(h) * d - Math.cos(h) * along, rand() < .25 ? 1 : 0, 1.4);
    }
  }
  // round the top: thick, out to 230 m
  const [cx, cz] = [P[top][0], P[top][1]];
  for (let k = 0; k < 2600; k++) {
    const r = Math.sqrt(rand()) * 230, a = rand() * Math.PI * 2;
    put(cx + Math.cos(a) * r, cz + Math.sin(a) * r, rand() < .5 ? 1 : 0, 2);
  }
  // the top itself, round the restrooms and out to the far bank: grass tufts close together and low plants among them,
  // so the trodden ground between the paths is not bare (coordinator's review 2026-12-30: smooth and pale there)
  // (about one tuft to 3 m² within 60 m, as thick as the grass stands in the photos; 4 triangles a tuft)
  for (let k = 0; k < 4200; k++) {
    const r = Math.sqrt(64 + rand() * (3600 - 64)), a = rand() * Math.PI * 2;
    put(cx + Math.cos(a) * r, cz + Math.sin(a) * r, rand() < .85 ? 1 : 0, 1.4);
  }
  return out;
}

const tris = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
/** Only the scrub this near the rider is drawn (m), written again when the rider has moved this far (m). */
const DRAW_M = { bush: 220, grass: 110 }, MOVE_M = 25;

/** A tuft of grass: blades, light at the tips, on a clear ground (canvas; outside a page, null). */
function grassTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 70; k++) {
    const x = 10 + rand() * 108, lean = (rand() - .5) * 46, h = 50 + rand() * 72, w = 2 + rand() * 3;
    const grd = g.createLinearGradient(0, 128, 0, 128 - h);
    const v = 150 + rand() * 80;
    grd.addColorStop(0, `rgb(${v * .55},${v * .5},${v * .3})`); grd.addColorStop(1, `rgb(${v},${v * .9},${v * .62})`);
    g.fillStyle = grd;
    g.beginPath(); g.moveTo(x - w, 128); g.quadraticCurveTo(x + lean * .4, 128 - h * .6, x + lean, 128 - h); g.quadraticCurveTo(x + lean * .4 + w * .4, 128 - h * .6, x + w, 128); g.fill();
  }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** Coyote brush up close: small grey-green leaves, light and shade, in a tiling picture (canvas; outside a page, null). */
function leafTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, 128, 128);
  let seed = 11;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 900; k++) {
    const v = 70 + rand() * 185, x = rand() * 128, y = rand() * 128;
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.beginPath(); g.ellipse(x, y, 1.2 + rand() * 2.2, 0.8 + rand() * 1.2, rand() * Math.PI, 0, Math.PI * 2); g.fill();
  }
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace;
  return t;
}

/** A spray of coyote brush for a leaf card: hundreds of small leaves packed into a blob whose edge is broken into twigs
 *  and gaps, on a clear ground, so the cards' edges read ragged and see-through as the game's trees do (canvas). */
function sprayTexture() {
  if (typeof document === 'undefined') return null;
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  let seed = 23;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // (the blob's reach in each direction, broken by three waves, so no two edges match)
  const reach = (a) => .36 + .07 * Math.sin(a * 3 + 1.3) + .05 * Math.sin(a * 7 + .4) + .04 * Math.sin(a * 13 + 2.2);
  for (let k = 0; k < 2600; k++) {
    const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * (reach(a) + .1 * rand() ** 3);
    const x = S / 2 + Math.cos(a) * r * S, y = S * .55 + Math.sin(a) * r * S * .85;
    const inner = 1 - r / (reach(a) + .1);
    const v = 150 + rand() * 80 + 25 * (1 - inner) * rand();        // a little darker inside, lit leaves at the edge
    g.fillStyle = `rgb(${v * .95},${v},${v * .82})`;
    g.beginPath(); g.ellipse(x, y, 1.6 + rand() * 2.6, 1 + rand() * 1.4, rand() * Math.PI, 0, Math.PI * 2); g.fill();
  }
  // a few dark twigs showing through
  g.strokeStyle = 'rgba(40,36,28,.9)'; g.lineWidth = 1.4;
  for (let k = 0; k < 14; k++) {
    const a = rand() * Math.PI * 2, r = reach(a) * S * (.6 + rand() * .45);
    g.beginPath(); g.moveTo(S / 2 + Math.cos(a) * r * .3, S * .55 + Math.sin(a) * r * .3); g.lineTo(S / 2 + Math.cos(a) * r, S * .55 + Math.sin(a) * r * .85); g.stroke();
  }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; t.generateMipmaps = true;
  return t;
}

/** A bush of leaf cards: a dark core lump to fill the middle, and cards round it facing out, each lit as if it were the
 *  dome's surface (normals from the bush's centre), so it shades soft and its edge breaks into leaves. */
function cardBush() {
  const cards = [];
  let seed = 5;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const n = 16;
  for (let k = 0; k < n; k++) {
    // spread over the dome by a golden-angle spiral; low cards larger and more upright
    const t = (k + .5) / n, el = Math.asin(t * .92), az = k * 2.399;
    const w = 1.05 - .35 * t + rand() * .2;
    const g = new T.PlaneGeometry(w, w * .85);
    g.rotateX(-(Math.PI / 2 - el) * .55 * (rand() * .4 + .8));      // tipped back toward the sky as they climb
    g.rotateY(az + Math.PI);
    const rr = .42 * Math.cos(el), y = .1 + .62 * Math.sin(el) * .8;
    g.translate(Math.sin(az) * rr, y + .28, Math.cos(az) * rr);
    cards.push(g);
  }
  const geo = mergeGeometries(cards);
  cards.forEach((g) => g.dispose());
  const p = geo.attributes.position, nrm = geo.attributes.normal;
  for (let k = 0; k < p.count; k++) {
    const v = new T.Vector3(p.getX(k), (p.getY(k) - .2) * 1.3, p.getZ(k)).normalize();
    nrm.setXYZ(k, v.x, v.y, v.z);
  }
  return geo;
}

export function createScrub({ route, groundAt, keepOut }) {
  const spots = scrubSpots(route, groundAt, keepOut);
  // a bush: five lumps of mixed sizes run together, broken and lumpy at the edge as coyote brush is, not round
  const lump = (x, z, r, h) => { const g = new T.IcosahedronGeometry(r, 0); g.scale(1, h, 1); g.translate(x, r * h * .7, z); return g; };
  const parts = [lump(0, 0, .55, .62), lump(.5, .15, .38, .7), lump(-.35, .4, .34, .55), lump(.1, -.48, .3, .8), lump(-.5, -.2, .26, .6)];
  // (corners joined, so the lumps shade smooth rather than as facets)
  const bushGeo = mergeVertices(mergeGeometries(parts.map((g) => { g.deleteAttribute('normal'); g.deleteAttribute('uv'); return g; })), 1e-4);
  parts.forEach((g) => g.dispose());
  const p = bushGeo.attributes.position;
  // (the outline broken: each corner pushed in or out by up to a third, by two waves that do not repeat across the bush)
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
    const w = 1 + .2 * Math.sin(x * 9.1 + z * 6.3) * Math.cos(y * 11.7) + .14 * Math.sin(x * 23.3 - z * 17.9 + y * 5.1);
    p.setXYZ(k, x * w, y * (.8 + .4 * (w - .66)), z * w);
  }
  bushGeo.computeVertexNormals();
  // (the leaves' picture wrapped round the lumps: about three tiles to a metre)
  const uvs = new Float32Array(p.count * 2);
  for (let k = 0; k < p.count; k++) { uvs[2 * k] = (p.getX(k) + p.getZ(k) * .7) * 3; uvs[2 * k + 1] = (p.getY(k) * 1.4 + p.getZ(k) * .5) * 3; }
  bushGeo.setAttribute('uv', new T.BufferAttribute(uvs, 2));
  bushGeo.scale(.45, .5, .45);                                         // (now only the dark middle under the leaf cards)
  const sprayGeo = cardBush();
  const spray = sprayTexture();
  const sprayMat = new T.MeshStandardMaterial({ color: '#ffffff', roughness: 1, side: T.DoubleSide, map: spray, alphaTest: .5,
    // (light through the leaves and off the ground: the shaded side keeps a grey-green, not black, as in the photos)
    emissive: '#4a5238', emissiveMap: spray, emissiveIntensity: .55 });
  // a tuft: two crossed upright cards
  const card = (turn) => { const g = new T.PlaneGeometry(1, .8); g.translate(0, .38, 0); g.rotateY(turn); return g; };
  const grassGeo = mergeGeometries([card(0), card(Math.PI / 2)]);
  const leaf = leafTexture();
  const bushMat = new T.MeshStandardMaterial({ color: '#ffffff', roughness: 1, map: leaf });
  const grassTex = grassTexture();
  const grassMat = new T.MeshStandardMaterial({ color: '#ffffff', roughness: 1, side: T.DoubleSide, map: grassTex, alphaTest: .45 });
  const kinds = [
    { list: spots.filter((s) => s[3] === 0), geo: bushGeo, mat: bushMat, far: DRAW_M.bush, colours: ['#6f7856', '#79805c', '#69744d'], name: 'hawk-hill-bushes' },
    { list: spots.filter((s) => s[3] === 0), geo: sprayGeo, mat: sprayMat, far: DRAW_M.bush, colours: ['#8e9a6c', '#9aa078', '#86935f', '#a3a383', '#7e8d5c', '#949b70', '#a59a6e'], name: 'hawk-hill-bush-leaves' },
    { list: spots.filter((s) => s[3] === 1), geo: grassGeo, mat: grassMat, far: DRAW_M.grass, colours: ['#d9c48a', '#c4b277', '#b3b07a', '#9aa266', '#8f9a5c', '#a9a36c'], name: 'hawk-hill-grass' },
  ];
  const group = new T.Group();
  group.name = 'hawk-hill-scrub';
  const q = new T.Matrix4(), c = new T.Color(), rot = new T.Quaternion(), up = new T.Vector3(0, 1, 0), at = new T.Vector3(), size = new T.Vector3();
  for (const k of kinds) {
    // (the most that can be near at once: counted from the densest place, the top)
    k.mesh = new T.InstancedMesh(k.geo, k.mat, Math.min(k.list.length, 12000) || 1);
    k.mesh.name = k.name; k.mesh.count = 0; k.mesh.frustumCulled = false; k.mesh.receiveShadow = true;
    k.y = k.list.map(([x, z]) => groundAt(x, z) - .12);
    group.add(k.mesh);
  }
  let last = null, drawn = 0;
  /** Each frame with the rider's place: the instances near them, written again only after they have moved MOVE_M. */
  function update(rider) {
    if (last && Math.hypot(rider.x - last.x, rider.z - last.z) < MOVE_M) return;
    last = { x: rider.x, z: rider.z };
    drawn = 0;
    for (const k of kinds) {
      let n = 0;
      const cap = k.mesh.instanceMatrix.count;
      for (let j = 0; j < k.list.length && n < cap; j++) {
        const [x, z, sc] = k.list[j];
        if (Math.abs(x - rider.x) > k.far || Math.abs(z - rider.z) > k.far || Math.hypot(x - rider.x, z - rider.z) > k.far) continue;
        rot.setFromAxisAngle(up, (j * 2.399) % (Math.PI * 2));
        size.set(sc * (.7 + (j % 7) * .1), sc * (.6 + ((j * 3) % 5) * .14), sc * (.75 + ((j * 5) % 6) * .1));
        q.compose(at.set(x, k.y[j], z), rot, size);
        k.mesh.setMatrixAt(n, q);
        k.mesh.setColorAt(n, c.set(k.colours[j % k.colours.length]).multiplyScalar(.85 + ((j * 37) % 11) * .03));
        n++;
      }
      k.mesh.count = n;
      k.mesh.instanceMatrix.needsUpdate = true;
      if (k.mesh.instanceColor) k.mesh.instanceColor.needsUpdate = true;
      drawn += n * tris(k.geo);
    }
  }
  return {
    group, update, count: spots.length,
    triangles: () => drawn,
    dispose() { bushGeo.dispose(); sprayGeo.dispose(); sprayMat.dispose(); spray?.dispose(); grassGeo.dispose(); bushMat.dispose(); grassMat.dispose(); grassTex?.dispose(); leaf?.dispose(); group.removeFromParent(); },
  };
}
