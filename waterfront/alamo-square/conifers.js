// The old Monterey cypresses and pines of Alamo Square, drawn here: the game's street-tree models are young
// conifers with a narrow crown high on the trunk, while the park's trees are broad, dark, flat-topped masses
// that carry foliage far down several leaning limbs (photographs, SOURCES.md).
// Each variant is a reference tree (18 m tall, foliage reaching about 10.5 m from the trunk): a trunk and limbs,
// and foliage masses. A mass is a dark noise-broken core wrapped in spray cards from the game's conifer leaf
// atlas (public/textures/vegetation/leaf-atlas-conifer.webp: cypress sprays in its top two rows, pine needles in
// the bottom two), so the crown edge is feathery and the light falls through it in flecks.
// Instances scale the reference to each survey crown: per variant one instanced mesh each for the wood, the
// cores and the sprays, a dozen draw calls for every conifer in the park.
import * as T from 'three';
import { cullInstances } from '../../src/render/pass-cull.ts';
import { leafLook } from '../../src/render/leaf-look.ts';
import { createTreeCard, treeCardCamera, usesCard } from '../landscape/tree-cards.js';
import { runSteps } from '../air-perf/steps.mjs';

const REF_H = 18, REF_R = 10.5;
// Radius of each reference model's lower wood, including leaning trunks.
const TRUNK = { cypress: 1.22, pine: 1.07, ficus: 1.12, broad: 1.05, willow: 2.30 };
const widthScale = t => (t.crown / 2) / REF_R;
export const squareTrunkRadius = t => TRUNK[t.form] * widthScale(t);
const seeded = (seed) => { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); };
function noise3(x, y, z) {
  const s = Math.sin(x * 1.7 + y * 3.1) * Math.cos(z * 2.3 - x * 0.9) + Math.sin(y * 4.3 + z * 1.3) * 0.5 + Math.sin(x * 5.1 - z * 4.7 + y) * 0.25;
  return s / 1.75;
}
const bucket = () => ({ p: [], n: [], c: [], uv: [] });

/** A foliage mass at (x, y, z), radii (a, b, c): a core and `cards` spray cards on its surface. */
function mass(core, sprays, rand, kind, x, y, z, a, b, c, shade, cards, detail = 1) {
  const g = new T.IcosahedronGeometry(1, detail), p = g.getAttribute('position');
  const k = rand() * 10, turn = rand() * 6.283, cs = Math.cos(turn), sn = Math.sin(turn);
  const rot = (px, pz) => [px * cs - pz * sn, px * sn + pz * cs];
  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
    // The far tier has no spray cards round it, so its core is drawn at the full crown size.
    const d = (detail ? 0.86 : 0.98) * (1 + 0.2 * noise3(px * 2.2 + k, py * 2.2, pz * 2.2 - k)), fy = py < 0 ? (kind === 'willow' ? 1 : 0.7) : 1;
    const nx0 = px / a, ny0 = py * fy / b, nz0 = pz / c, nl = Math.hypot(nx0, ny0, nz0) || 1, [nx, nz] = rot(nx0 / nl, nz0 / nl);
    core.n.push(nx, ny0 / nl, nz);
    const [rx, rz] = rot(px * d * a, pz * d * c);
    core.p.push(x + rx, y + py * d * fy * b, z + rz);
    const l = shade * (0.72 + 0.28 * Math.max(0, py) - 0.12 * Math.max(0, -py));
    core.c.push(l, l, l);
  }
  g.dispose();
  // Spray cards: centred on the surface, facing out, hanging roughly upright, lit like the mass beneath them.
  const broad = ['ficus','broad','willow'].includes(kind);
  const rows = kind === 'cypress' || broad ? [0, 1] : [2, 3];
  for (let i = 0; i < (detail ? cards : 0); i++) {
    const th = rand() * 6.283, ph = Math.acos(1 - 2 * Math.pow(rand(), 0.8));
    const dx = Math.sin(ph) * Math.cos(th), dz = Math.sin(ph) * Math.sin(th);
    const dy = Math.max(-0.55, Math.cos(ph));
    const r0 = broad ? 0.9 + 0.12 * rand() : 0.82 + 0.25 * rand();
    const cx = x + dx * a * r0, cy = y + dy * b * r0, cz = z + dz * c * r0;
    const size = (0.38 + 0.22 * rand()) * Math.min(a, c) * (broad ? 0.62 : 1.25), h = size * (kind === 'willow' ? 1.8 + rand() : 0.8 + 0.3 * rand());
    // Card axes: across = horizontal, perpendicular to the outward direction; up = world up tilted outward.
    let ax = -dz, az = dx; const al = Math.hypot(ax, az) || 1; ax /= al; az /= al;
    // Broadleaf cards lie close to the crown (a clipped, dense surface); willow sprays hang down.
    const tilt = broad ? 1.6 + rand() : 0.25 + 0.35 * rand(), ux = dx * tilt, uy = kind === 'willow' ? -1 : 1, uz = dz * tilt, ul = Math.hypot(ux, uy, uz);
    const U = [ux / ul, uy / ul, uz / ul], A = [ax, 0, az];
    const col = Math.floor(rand() * 4), row = rows[Math.floor(rand() * 2)], u0 = col / 4, u1 = (col + 1) / 4, v0 = 1 - (row + 1) / 4, v1 = 1 - row / 4;
    const P = (s, t) => [cx + A[0] * s * size / 2 + U[0] * t * h, cy + U[1] * t * h, cz + A[2] * s * size / 2 + U[2] * t * h];
    const quad = [[P(-1, -0.15), u0, v0], [P(1, -0.15), u1, v0], [P(1, 0.85), u1, v1], [P(-1, -0.15), u0, v0], [P(1, 0.85), u1, v1], [P(-1, 0.85), u0, v1]];
    const l = shade * (0.7 + 0.35 * Math.max(0, dy) + 0.1 * rand());
    for (const [pt, u, v] of quad) { sprays.p.push(...pt); sprays.n.push(dx, dy, dz); sprays.c.push(l, l, l); sprays.uv.push(u, v); }
  }
}

function limb(out, a, b, r0, r1, sides = 6) {
  const d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length(); d.normalize();
  const u = new T.Vector3(0, 1, 0).cross(d); if (u.lengthSq() < 1e-4) u.set(1, 0, 0); u.normalize();
  const v = new T.Vector3().crossVectors(d, u);
  const ring = (c, r, t) => Array.from({ length: sides }, (_, i) => {
    const q = (i / sides) * Math.PI * 2, ox = u.x * Math.cos(q) + v.x * Math.sin(q), oy = u.y * Math.cos(q) + v.y * Math.sin(q), oz = u.z * Math.cos(q) + v.z * Math.sin(q);
    return [c[0] + ox * r, c[1] + oy * r, c[2] + oz * r, t, ox, oy, oz];
  });
  const A = ring(a, r0, 0), B = ring(b, r1, len);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    for (const [q, s] of [[A[i], i], [B[j], i + 1], [B[i], i], [A[i], i], [A[j], i + 1], [B[j], i + 1]]) {   // counter-clockwise seen from outside
      out.p.push(q[0], q[1], q[2]); out.n.push(q[4], q[5], q[6]); out.uv.push(s / sides, q[3] / 2.5);
    }
  }
}

function geometry(o) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(o.p, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(o.n, 3));
  if (o.c.length) g.setAttribute('color', new T.Float32BufferAttribute(o.c, 3));
  if (o.uv.length) g.setAttribute('uv', new T.Float32BufferAttribute(o.uv, 2));
  g.computeBoundingSphere();
  return g;
}

/**
 * A reference tree: 'cypress' (flat-topped, layered, spreading limbs) or 'pine' (rounder, taller, lumpy).
 * Returns { core, sprays, wood } geometries in metres for an 18 m tree.
 */
export function referenceConifer(kind, variant, detail = 1) {
  const rand = seeded({ cypress: 4100, pine: 9300, ficus: 7700, broad: 6100, willow: 5300 }[kind] + variant * 131);
  const core = bucket(), sprays = bucket(), wood = bucket();
  const masses = [];
  if (kind === 'ficus') {
    // The clipped street trees of Steiner Street (Indian laurel fig): a stout pale trunk, three or four short
    // limbs from about 2 m, and one dense, rounded, pollarded crown about 6 m across and 4.5 m deep.
    // Reference 18 m tall like the others: instances scale it to about 7 m.
    // Postcard pass: an umbrella, not a ball. The crown starts at about 3.3 m (the trunk and its fork show below
    // it, as in the 2022 photographs), spreads wider than it is deep and is uneven at the rim.
    masses.push([0, 12.6, 0, 9.4, 4.6, 9.0, 1.0, 150]);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * 6.283 + rand() * 0.8;
      masses.push([Math.cos(a) * 6.2, 11.4 + rand() * 1.8, Math.sin(a) * 6.2, 4.6, 3.2, 4.4, 0.9, 32]);
    }
    limb(wood, [0, -0.5, 0], [0.3, 5.2, 0.1], 1.05, 0.8, detail ? 8 : 4);
    for (let i = 0; i < (detail ? 4 : 3); i++) {
      const a = (i / (detail ? 4 : 3)) * 6.283 + 0.4;
      limb(wood, [0.3, 4.8, 0.1], [Math.cos(a) * 3.6, 10.2, Math.sin(a) * 3.6], 0.5, 0.32, detail ? 6 : 4);
    }
    for (const [x, y, z, a, b, c, shade, cards] of masses) mass(core, sprays, rand, kind, x, y, z, a, b, c, shade, cards, detail);
    return { core: geometry(core), sprays: geometry(sprays), wood: geometry(wood) };
  }
  if (kind === 'broad' || kind === 'willow') {
    // Park broadleaf trees: a rounded loose crown of five or six clumps on a short trunk. Willows (Hayes and Steiner
    // corner, Scott side): a leaning trunk and long hanging masses. Reference 18 m: instances scale them.
    const willow = kind === 'willow';
    const top = willow ? 13.5 : 12.5;
    masses.push([0, top, 0, willow ? 6.5 : 6.0, willow ? 4.5 : 4.4, willow ? 6.2 : 5.8, 1.0, willow ? 70 : 80]);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * 6.283 + rand() * 0.7, out = willow ? 6.2 : 4.6 + rand() * 1.5;
      masses.push([Math.cos(a) * out, top - (willow ? 4.6 : 2.0) - rand() * 1.5, Math.sin(a) * out, willow ? 2.6 : 3.8, willow ? 5.6 : 3.4, willow ? 2.6 : 3.6, 0.88, willow ? 30 : 26]);
    }
    const lean = willow ? [1.6, 0.6] : [(rand() - 0.5) * 0.8, (rand() - 0.5) * 0.8];
    limb(wood, [0, -0.5, 0], [lean[0], 7.5, lean[1]], willow ? 1.0 : 0.8, 0.6, detail ? 8 : 4);
    for (const [x, y, z, a, b, c, shade, cards] of masses) {
      mass(core, sprays, rand, kind, x, y, z, a, b, c, shade, cards, detail);
      if (detail) limb(wood, [lean[0], 7.2, lean[1]], [x * 0.6, y - b * 0.2, z * 0.6], 0.38, 0.14, 5);
    }
    return { core: geometry(core), sprays: geometry(sprays), wood: geometry(wood) };
  }
  if (kind === 'cypress') {
    // A broad flat top, then layers stepping down and out along four or five leaning limbs.
    masses.push([0, 14.8, 0, 5.8, 2.6, 5.2, 1.0, 46]);
    const limbs = 4 + Math.floor(rand() * 2);
    for (let i = 0; i < limbs; i++) {
      const a = (i / limbs) * 6.283 + rand() * 0.7, out = 3.4 + rand() * 2.4;
      masses.push([Math.cos(a) * out, 12.2 + rand() * 1.4, Math.sin(a) * out, 3.8 + rand(), 2.2, 3.4 + rand(), 0.95, 30]);
      const out2 = out + 1.6 + rand() * 1.6, a2 = a + (rand() - 0.5) * 0.7;
      masses.push([Math.cos(a2) * out2, 8.8 + rand() * 1.8, Math.sin(a2) * out2, 3.2 + rand(), 1.9, 3.0 + rand() * 0.8, 0.85, 24]);
      if (rand() < 0.55) masses.push([Math.cos(a2 + 0.5) * (out2 - 0.6), 6.2 + rand() * 1.2, Math.sin(a2 + 0.5) * (out2 - 0.6), 2.6, 1.5, 2.4, 0.78, 10]);
    }
  } else {
    // Monterey pine: a tall, lumpy, rounded crown of clumps round the leader.
    masses.push([0, 15.4, 0, 4.0, 2.8, 3.8, 1.0, 36]);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 6.283 + rand() * 0.6, h = 7.5 + rand() * 7, out = 2.8 + rand() * 3.2 * (1 - (h - 7.5) / 9);
      masses.push([Math.cos(a) * out, h, Math.sin(a) * out, 2.9 + rand() * 1.2, 2.3 + rand() * 0.8, 2.7 + rand(), 0.85 + rand() * 0.15, 22]);
    }
  }
  const lean = [(rand() - 0.5) * 1.4, (rand() - 0.5) * 1.4];
  const fork = [lean[0], kind === 'cypress' ? 3.6 + rand() * 1.5 : 8, lean[1]];
  limb(wood, [0, -0.5, 0], fork, kind === 'cypress' ? 0.9 : 0.6, kind === 'cypress' ? 0.66 : 0.42, detail ? 8 : 4);
  if (kind === 'pine') limb(wood, fork, [0, 15, 0], 0.42, 0.18, detail ? 6 : 3);
  for (const [x, y, z, a, b, c, shade, cards] of masses) {
    mass(core, sprays, rand, kind, x, y, z, a, b, c, shade, cards, detail);
    const base = kind === 'cypress' ? fork : [fork[0] * 0.5, Math.min(y - 1.5, 6 + rand() * 6), fork[2] * 0.5];
    if (detail) limb(wood, base, [x * 0.62, y - b * 0.3, z * 0.62], kind === 'cypress' ? 0.4 : 0.2, 0.14, 5);
    else rand();
  }
  return { core: geometry(core), sprays: geometry(sprays), wood: geometry(wood) };
}

/** Distance (metres) inside which a tree is drawn in full; beyond it the far tier stands in. */
export const NEAR_M = 65;
/** The street trees in front of the row (6 figs on Steiner, 3 willows at the Hayes corner) stay full out to the
 * postcard eye on the lawn (86 to 135 m away): 9 trees only. */
export const NEAR_STREET_M = 220;
const FAR_M = 2600;
// Where a core turns away from the eye, leaf-sized holes open in it, more toward the outline. The holes grow
// with distance so that they stay a few pixels wide, and close when a leaf is smaller than a pixel.
// Inside the outline the same noise paints sprays: bright tips over dark gaps, stretched level like cypress fans.
const FEATHER = `
        vec3 spray = cp * vec3(4.2, 9., 4.2) + 2. * cnN(cp * 1.7);
        float tips = smoothstep(.3, .72, .62 * cnN(spray) + .38 * cnN(spray * 2.4));
        diffuseColor.rgb *= mix(1., .42 + 1.05 * tips, fine);
        float facing = abs(dot(normalize(vNormal), normalize(vViewPosition)));
        float leafCell = 1. / max(.16, 5. * length(fwidth(cp)));
        if (facing < .62 * cnN(cp * leafCell + 31.) + .16 * cnN(cp * leafCell * 2.3)) discard;`;

/**
 * Every tree of the square, instanced. trees: [{ x, y, z, form: 'cypress' | 'pine' | 'ficus' | 'broad' | 'willow', height, crown
 * (diameter), turn }]. textures: { leaf, bark, broadleaf } (three textures, or null in Node: then the sprays are
 * left out). Two tiers: within NEAR_M the full tree (wood, core, spray cards); beyond it a light far tier (cores at
 * full crown size, a trunk, about 300 triangles), which holds the canopy from 800 m. update(eye) moves trees
 * between the tiers. feather: a core's outline breaks up into leaves (off on phones: a discard costs their GPUs).
 */
export function createConifers(...args) { return runSteps(conifersSteps(...args)); }
export function* conifersSteps(trees, { shadows = true, textures = {}, passCull = null, nearRange = NEAR_M, feather = true } = {}) {
  const nearFor = (kind) => (kind === 'ficus' || kind === 'willow' ? NEAR_STREET_M : nearRange);
  const group = new T.Group(); group.name = 'Alamo Square trees';
  const wood = new T.MeshStandardMaterial({ name: 'alamo:conifer-wood', color: new T.Color(1.0, 0.82, 0.64), roughness: 0.95, metalness: 0, map: textures.bark ?? null });
  const figWood = new T.MeshStandardMaterial({ name: 'alamo:fig-wood', color: 0xd9d2c2, roughness: 0.88, metalness: 0, map: textures.bark ?? null });
  // Dark greens that stay green in clear daylight (the aerial's canopy is about #3c5636).
  const cores = {
    cypress: new T.MeshStandardMaterial({ name: 'alamo:cypress-core', color: 0x5a7848, vertexColors: true, roughness: 1, metalness: 0 }),
    pine: new T.MeshStandardMaterial({ name: 'alamo:pine-core', color: 0x66814c, vertexColors: true, roughness: 1, metalness: 0 }),
    ficus: new T.MeshStandardMaterial({ name: 'alamo:fig-core', color: 0x71892f, vertexColors: true, roughness: 0.9, metalness: 0 }),
    broad: new T.MeshStandardMaterial({ name: 'alamo:broad-core', color: 0x46602f, vertexColors: true, roughness: 0.95, metalness: 0 }),
    willow: new T.MeshStandardMaterial({ name: 'alamo:willow-core', color: 0x6d7f3a, vertexColors: true, roughness: 0.95, metalness: 0 }),
  };
  // Clumps of light and shade across the cores (world space), so a core never reads as a smooth ball.
  for (const m of Object.values(cores)) {
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 crownSite;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ncrownSite = (instanceMatrix * vec4(position, 1.)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 crownSite;
        float cnH(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float cnN(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
          return mix(mix(mix(cnH(i), cnH(i + vec3(1,0,0)), f.x), mix(cnH(i + vec3(0,1,0)), cnH(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(cnH(i + vec3(0,0,1)), cnH(i + vec3(1,0,1)), f.x), mix(cnH(i + vec3(0,1,1)), cnH(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 cp = mod(crownSite, 997.);
        float fine = 1. - smoothstep(.02, .25, length(fwidth(cp)));
        diffuseColor.rgb *= .74 + .4 * cnN(cp * .9) + fine * .26 * (cnN(cp * 4.1) - .5);${feather ? FEATHER : ''}`);
    };
    m.customProgramCacheKey = () => m.name + (feather ? ':feather' : '');
    leafLook(m, { through: 1.0, sky: 3 });
  }
  const sprayMaterial = (color, map) => leafLook(new T.MeshStandardMaterial({ name: 'alamo:tree-sprays', color, vertexColors: true, map: map ?? null,
    alphaTest: 0.45, side: T.DoubleSide, roughness: 0.9, metalness: 0 }), { sky: 3 });
  const bl = textures.broadleaf ?? textures.leaf;
  const sprays = { cypress: sprayMaterial(new T.Color(1.15, 1.35, 0.8), textures.leaf), pine: sprayMaterial(new T.Color(1.3, 1.45, 0.85), textures.leaf), ficus: sprayMaterial(new T.Color(1.9, 1.8, 0.95), bl),
    broad: sprayMaterial(0xb3c283, bl), willow: sprayMaterial(0xe0e69a, bl) };
  const kinds = { cypress: 3, pine: 2, ficus: 1, broad: 2, willow: 1 };
  const o = new T.Object3D(), tint = new T.Color();
  const sets = [];
  let nearTriangles = 0, farTriangles = 0, lastX = Infinity, lastY = Infinity, lastZ = Infinity;
  // Beyond the near tier a tree is a picture of its near model, once the pictures are taken (tree-cards.js).
  const cards = feather && typeof document !== 'undefined' && !!textures.leaf;
  if (cards) group.add(treeCardCamera(() => { lastX = Infinity; }));
  for (const [kind, count] of Object.entries(kinds)) {
    const list = trees.filter((t) => t.form === kind);
    for (let v = 0; v < count; v++) {
      const mine = list.filter((_, i) => i % count === v);
      if (!mine.length) continue;
      yield;
      const near = referenceConifer(kind, v, 1);
      yield;
      const far = referenceConifer(kind, v, 0);
      yield;
      const make = (geo, material, part, tier) => {
        const m = new T.InstancedMesh(geo, material, mine.length);
        m.name = `Alamo Square ${kind} ${v} ${tier}:${part}`; m.count = 0; m.frustumCulled = false;
        m.castShadow = shadows; m.receiveShadow = true;
        mine.forEach((t, i) => { const k = 0.9 + 0.2 * ((Math.sin(t.x * 3.1 + t.z * 1.7) + 1) / 2); m.setColorAt(i, tint.setRGB(k, k * (0.98 + 0.05 * Math.sin(t.z)), k * 0.94)); });
        group.add(m);
        // View culling (src/render/pass-cull.ts): bounds per tree and normal frustum culling instead of none.
        if (passCull) cullInstances(m, passCull);
        return m;
      };
      const w = kind === 'ficus' ? figWood : wood;
      const nearMeshes = [make(near.wood, w, 'wood', 'near'), make(near.core, cores[kind], 'core', 'near')];
      if (sprays[kind].map) nearMeshes.push(make(near.sprays, sprays[kind], 'sprays', 'near'));
      const farMeshes = [make(far.wood, w, 'wood', 'far'), make(far.core, cores[kind], 'core', 'far')];
      let card = null, cardMesh = null;
      if (cards) {
        card = createTreeCard([{ geometry: near.wood, material: w, shade: 0.5 }, { geometry: near.core, material: cores[kind], mottled: true }, { geometry: near.sprays, material: sprays[kind] }], { name: 'alamo ' + kind + v, look: { sky: 3 } });
        cardMesh = make(card.geometry, card.material, 'card', 'far');
        cardMesh.castShadow = false;
      }
      const tris = (ms) => ms.reduce((s, m) => s + m.geometry.getAttribute('position').count / 3, 0);
      sets.push({ kind, list: mine, nearMeshes, farMeshes, cardMeshes: cardMesh ? [cardMesh] : [], card, nearTris: tris(nearMeshes), farTris: tris(farMeshes) });
    }
  }
  /** The meshes that draw tree t from this eye. */
  const tierOf = (set, t, eye, d) => {
    if (d < nearFor(set.kind)) return set.nearMeshes;
    return set.card?.ready() && usesCard(eye.y, t.y, t.height, Math.hypot(t.x - eye.x, t.z - eye.z)) ? set.cardMeshes : set.farMeshes;
  };
  function update(eye) {
    if (Math.hypot(eye.x - lastX, eye.y - lastY, eye.z - lastZ) < 4) return;
    lastX = eye.x; lastY = eye.y; lastZ = eye.z;
    nearTriangles = 0; farTriangles = 0;
    for (const set of sets) {
      let n = 0, f = 0, c = 0;
      for (const t of set.list) {
        const d = Math.hypot(t.x - eye.x, t.y + t.height * 0.5 - eye.y, t.z - eye.z);
        if (d > FAR_M) continue;
        const s = t.height / REF_H, wd = widthScale(t);
        o.position.set(t.x, t.y, t.z); o.rotation.set(0, t.turn, 0); o.scale.set(wd, s, wd); o.updateMatrix();
        const target = tierOf(set, t, eye, d), at = target === set.nearMeshes ? n++ : target === set.farMeshes ? f++ : c++;
        for (const m of target) m.setMatrixAt(at, o.matrix);
      }
      for (const m of set.nearMeshes) { m.count = n; m.instanceMatrix.needsUpdate = true; }
      for (const m of set.farMeshes) { m.count = f; m.instanceMatrix.needsUpdate = true; }
      for (const m of set.cardMeshes) { m.count = c; m.instanceMatrix.needsUpdate = true; }
      nearTriangles += n * set.nearTris; farTriangles += f * set.farTris + c * 2;
    }
  }
  // Colours follow each tree, not its slot: a slot's colour is set to the tree it shows.
  const baseUpdate = update;
  function coloured(eye) {
    const before = lastX;
    baseUpdate(eye);
    if (before === lastX) return;
    for (const set of sets) {
      let n = 0, f = 0, c = 0;
      for (const t of set.list) {
        const d = Math.hypot(t.x - eye.x, t.y + t.height * 0.5 - eye.y, t.z - eye.z);
        if (d > FAR_M) continue;
        const k = 0.9 + 0.2 * ((Math.sin(t.x * 3.1 + t.z * 1.7) + 1) / 2);
        tint.setRGB(k, k * (0.98 + 0.05 * Math.sin(t.z)), k * 0.94);
        const target = tierOf(set, t, eye, d), at = target === set.nearMeshes ? n++ : target === set.farMeshes ? f++ : c++;
        for (const m of target) if (m.instanceColor) { m.setColorAt(at, tint); m.instanceColor.needsUpdate = true; }
      }
    }
  }
  return { group, update: coloured, info: () => ({ nearTriangles, farTriangles, trees: trees.length }), get triangles() { return nearTriangles + farTriangles; } };
}
