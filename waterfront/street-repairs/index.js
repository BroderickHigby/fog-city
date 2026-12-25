// Street repairs from the building-front survey (one hook in main.js): road paint, flush rails, delineator
// posts and the hedge opposite Pier 5. Layout in paint.mjs, places and references in sites.mjs, the used-road
// surfaces (worn green, setts, wear decals, hedge leaves) in wear.mjs.
import * as T from 'three';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { roadGround } from '../crossings/streets.mjs';
import { wearPaint } from '../city-surfaces/road-paint.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { northboundBikeLane, plazaBikeLane, donCheePocket, pier35Crosswalk, flushRails, pier5Hedge, jeffersonPaving, hedgeRuns, pier35StopLine, roadWear, redKerbs, seeded, castroCrosswalks } from './paint.mjs';
import { PIER5_HEDGE } from './sites.mjs';
import { hedgeHeight, hedgeLeaves } from './hedge-leaves.js';
import { greenLaneMaterial, settsMaterial, decalMaterial, hedgeTexture, LANE_GREEN, NOISE, worldVarying } from './wear.mjs';

const COLORS = {
  white: new T.Color('#eceada'), green: new T.Color(LANE_GREEN), red: new T.Color('#b0302a'),
  steel: new T.Color('#9a968d'), rust: new T.Color('#5c4234'), concrete: new T.Color('#74716a'), patch: new T.Color('#232325'),
  pale: new T.Color('#d6d0c2'), groove: new T.Color('#1b1a18'),
  rainbowRed: new T.Color('#c4262b'), orange: new T.Color('#e07a1f'), yellow: new T.Color('#e8c62e'), rainbowGreen: new T.Color('#2e8b47'), blue: new T.Color('#2b56a8'), violet: new T.Color('#6e3a92'),
};

/** One mesh for stripes and convex polygons, each at its own lift above `ground`. */
export function paintGeometry(stripes, polys, ground) {
  const xyz = [], rgb = [], uv = [], half = [], indices = [];
  // Every triangle wound counter-clockwise seen from above, so its front face (and normal) points up.
  const up = (i, j, k) => {
    const ax = xyz[3 * i], az = xyz[3 * i + 2], cross = (xyz[3 * j] - ax) * (xyz[3 * k + 2] - az) - (xyz[3 * j + 2] - az) * (xyz[3 * k] - ax);
    if (cross < 0) indices.push(i, j, k); else indices.push(i, k, j);
  };
  for (const { a, b, width, color, lift } of stripes) {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (len < 1e-3) continue;
    const nx = -dz / len, nz = dx / len, w = width / 2, c = COLORS[color] ?? COLORS.white, mid = len / 2, first = xyz.length / 3;
    for (const [t, side] of [[0, -1], [0, 1], [1, 1], [1, -1]]) {
      const x = a[0] + dx * t + nx * w * side, z = a[1] + dz * t + nz * w * side;
      xyz.push(x, ground(x, z) + lift, z); rgb.push(c.r, c.g, c.b); uv.push(w * side, len * t - mid); half.push(w, mid);
    }
    up(first, first + 1, first + 2); up(first, first + 2, first + 3);
  }
  for (const { points, color, lift } of polys) {
    const c = COLORS[color] ?? COLORS.white, first = xyz.length / 3;
    for (const [x, z] of points) { xyz.push(x, ground(x, z) + lift, z); rgb.push(c.r, c.g, c.b); uv.push(0, 0); half.push(1, 1); }
    for (let i = 1; i < points.length - 1; i++) up(first, first + i, first + i + 1);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('paintHalf', new T.Float32BufferAttribute(half, 2));
  g.setAttribute('normal', new T.Float32BufferAttribute(new Float32Array(xyz.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(indices);
  g.computeBoundingSphere();
  return g;
}
function paintMesh(geometry, name) {
  const material = wearPaint(new T.MeshStandardMaterial({ name: 'fc:lane-paint', vertexColors: true, side: T.DoubleSide, transparent: true, opacity: 0.94,
    roughness: 0.72, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), { centred: true, wear: 0.18, spread: 0.22 });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = name; mesh.receiveShadow = true;
  return mesh;
}
/** The green: deeper SFMTA green, worn along two wheel lines, chipped edges, darker kerb side (wear.mjs). */
function greenMesh(geometry) {
  const mesh = new T.Mesh(geometry, greenLaneMaterial());
  mesh.name = 'Embarcadero and Don Chee green bike lanes'; mesh.receiveShadow = true; mesh.renderOrder = 1;
  return mesh;
}
/** Ground inlays, one mesh: flush rails (concrete strip, groove, rust head, patched seam) and Jefferson's pale bands. */
function railMesh(geometry) {
  const material = new T.MeshStandardMaterial({ name: 'fc:flush-rail-bed', vertexColors: true, side: T.DoubleSide, roughness: 0.86, metalness: 0.05,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  // Weathered inlay: the flat strip colours vary with a world-space noise, so no strip reads as fresh paint.
  material.onBeforeCompile = (shader) => {
    worldVarying(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vSrWorld;\nvarying vec2 vSrUv;\n${NOISE}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= .82 + .3 * srNoise(vSrWorld.xz * 3.);');
  };
  material.customProgramCacheKey = () => 'fc-street-repairs-rail-bed-v1';
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Flush Belt Railroad rails in concrete strips, Jefferson pale concrete bands'; mesh.receiveShadow = true;
  return mesh;
}
/** White flexible delineators: 1.0 m post, two reflective bands, a white base plate (Pier 5 frame). */
function postMesh(posts, ground) {
  const geo = new T.CylinderGeometry(0.05, 0.055, 1.0, 8, 4).translate(0, 0.5 + 0.03, 0);
  const col = [], p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), band = (y > 0.74 && y < 0.83) || (y > 0.88 && y < 0.97);
    const c = band ? [0.62, 0.64, 0.68] : [0.95, 0.95, 0.92];
    col.push(...c);
  }
  geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  const base = new T.CylinderGeometry(0.13, 0.15, 0.04, 10).translate(0, 0.02, 0);
  base.setAttribute('color', new T.Float32BufferAttribute(new Array(base.attributes.position.count * 3).fill(0.82), 3));
  const merged = mergeTwo(geo, base);
  const mesh = new T.InstancedMesh(merged, new T.MeshStandardMaterial({ name: 'fc:delineator', vertexColors: true, roughness: 0.5 }), posts.length);
  const m = new T.Matrix4();
  posts.forEach(({ x, z }, i) => mesh.setMatrixAt(i, m.makeTranslation(x, ground(x, z) + 0.265, z)));
  mesh.name = 'Embarcadero bike lane delineators'; mesh.castShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}
function mergeTwo(a, b) {
  const g = new T.BufferGeometry(), n = a.attributes.position.count;
  for (const k of ['position', 'normal', 'color']) {
    const A = a.attributes[k].array, B = b.attributes[k].array, out = new Float32Array(A.length + B.length);
    out.set(A); out.set(B, A.length); g.setAttribute(k, new T.BufferAttribute(out, 3));
  }
  const ia = [...a.index.array], ib = [...b.index.array].map((i) => i + n);
  g.setIndex(ia.concat(ib));
  return g;
}

/**
 * main.js: addStreetRepairs(scene, { world, roads, routeCurbs, camera }). Returns { group, info() }.
 */
export function addStreetRepairs(scene, { world, roads, routeCurbs, camera }) {
  const group = new T.Group();
  group.name = 'Street repairs (Embarcadero bike lane, Pier 35 crosswalk, flush rails, Pier 5 hedge, road wear)';
  scene.add(group);
  const road = (x, z) => roadGround(world, x, z);
  const crosswalk = pier35Crosswalk(roads);
  const bike = northboundBikeLane(routeCurbs?.segments ?? [], { skip: crosswalk.band }), plaza = plazaBikeLane(roads);
  const pocket = donCheePocket(roads);
  const stop = pier35StopLine(roads);
  const stripes = [...bike.stripes, ...plaza.stripes, ...pocket.stripes, ...crosswalk.stripes, ...stop], polys = [...bike.polys, ...plaza.polys, ...pocket.polys];
  const green = stripes.filter((q) => q.color === 'green'), white = stripes.filter((q) => q.color !== 'green');
  group.add(greenMesh(paintGeometry(green, [], road)));
  // White paint and red kerbs share one worn-paint mesh; red kerbs sit on the kerb top (routeCurbs.contact).
  const kerbTop = (x, z) => routeCurbs?.contact?.(x, z);
  const red = redKerbs(routeCurbs?.segments ?? []).filter((q) => [q.a, q.b].every(([x, z]) => Number.isFinite(kerbTop(x, z))));
  const lineGeo = red.length ? mergeGeometries([paintGeometry(white, polys, road), paintGeometry(red, [], kerbTop)]) : paintGeometry(white, polys, road);
  const lines = paintMesh(lineGeo, 'Embarcadero bike lines, buffer hatch and stencils, Don Chee arrows, Pier 35 crosswalk and stop line, red kerbs');
  lines.renderOrder = 2;
  group.add(lines);
  const rails = flushRails(roads), jefferson = jeffersonPaving(roads);
  const inlays = [...rails, ...jefferson.stripes];
  if (inlays.length) group.add(railMesh(paintGeometry(inlays, [], road)));
  const rainbow = paintMesh(paintGeometry(castroCrosswalks(roads), [], road), 'Rainbow crosswalks at Castro and 18th Streets');
  rainbow.renderOrder = 3; // (over the white bars of the city's own crosswalks)
  group.add(rainbow);
  const posts = [...bike.posts, ...plaza.posts];
  if (posts.length) group.add(postMesh(posts, road));
  if (jefferson.quads.length) group.add(settsMesh(jefferson.quads, road, 0.271));
  const wear = roadWear(roads);
  if (wear.length) group.add(decalMesh(wear, road, 0.2705));
  const hedge = pier5Hedge(roads), runs = hedgeRuns(hedge);
  const hedgeGround = (x, z) => meshGroundHeight(world, x, z);
  if (runs.length) group.add(hedgeMesh(runs, hedgeGround), hedgeLeaves(runs, hedgeGround));
  return {
    group,
    info: () => ({ bikeStripes: bike.stripes.length, bikeBlocks: bike.blocks, stencils: bike.polys.length, posts: posts.length,
      pocketStripes: pocket.stripes.length, crosswalkBars: crosswalk.stripes.length, stopLine: stop.length, rails: rails.length,
      hedge: hedge.length, hedgeRuns: runs.length, setts: jefferson.quads.length, wear: wear.length, redKerbs: red.length }),
  };
}

/** Road wear decals: one quad each, shape and size in attributes (wear.mjs decalMaterial). */
function decalMesh(decals, ground, lift) {
  const xyz = [], rgba = [], uv = [], half = [], shape = [], idx = [], c = new T.Color();
  for (const d of decals) {
    const [fx, fz] = d.f, rx = -fz, rz = fx, [hx, hy] = d.half, first = xyz.length / 3;
    c.set(d.color);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const x = d.c[0] + rx * hx * a + fx * hy * b, z = d.c[1] + rz * hx * a + fz * hy * b;
      xyz.push(x, ground(x, z) + lift + (d.shape === 1 || d.shape === 2 ? 0.0012 : d.shape === 4 ? 0.0008 : 0), z);
      rgba.push(c.r, c.g, c.b, d.alpha); uv.push(hx * a, hy * b); half.push(hx, hy); shape.push(d.shape);
    }
    // Wound counter-clockwise seen from above.
    const cross = (rx * hx * 2) * (fz * hy * 2) - (rz * hx * 2) * (fx * hy * 2);
    if (cross < 0) idx.push(first, first + 1, first + 2, first, first + 2, first + 3);
    else idx.push(first, first + 2, first + 1, first, first + 3, first + 2);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(rgba, 4));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('decalHalf', new T.Float32BufferAttribute(half, 2));
  g.setAttribute('decalShape', new T.Float32BufferAttribute(shape, 1));
  g.setAttribute('normal', new T.Float32BufferAttribute(new Float32Array(xyz.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx); g.computeBoundingSphere();
  const mesh = new T.Mesh(g, decalMaterial());
  mesh.name = 'Embarcadero and Jefferson road wear (patches, manholes, drains, oil lines, faded old paint)';
  mesh.receiveShadow = true; mesh.renderOrder = 0.5;
  return mesh;
}

/**
 * The hedge opposite Pier 5 as one swept mesh, sized by PIER5_HEDGE (scale[2] wide; top at lift + scale[1],
 * about 2.9 m over the ground, give or take 0.1 m) with a clipped top,
 * rounded shoulders, a lit top, darker base, and gaps for paths (hedgeRuns). Leaf canvas from wear.mjs; near
 * the eye the leaves of hedge-leaves.js stand on it.
 */
function hedgeMesh(runs, ground) {
  const xyz = [], col = [], uv = [], idx = [], rnd = seeded(41), w = PIER5_HEDGE.scale[2] / 2;
  const profile = [[-w, 0, 0.9], [-w, -0.2, 1.05], [-w * 0.82, -0.05, 1.08], [-w * 0.3, 0, 1.2], [w * 0.3, 0, 1.2], [w * 0.82, -0.05, 1.08], [w, -0.2, 1.05], [w, 0, 0.9]];
  for (const run of runs) {
    // Resample at 0.5 m with a lumpy top line.
    const pts = [];
    for (let i = 1; i < run.length; i++) {
      const a = run[i - 1], b = run[i], n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / 0.5));
      for (let k = 0; k < n; k++) pts.push([a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n]);
    }
    pts.push([run.at(-1).x, run.at(-1).z]);
    let along = 0;
    const rings = pts.map(([x, z], i) => {
      const [px, pz] = pts[Math.max(0, i - 1)], [qx, qz] = pts[Math.min(pts.length - 1, i + 1)];
      const l = Math.hypot(qx - px, qz - pz) || 1, rx = -(qz - pz) / l, rz = (qx - px) / l;
      if (i) along += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
      return { x, z, rx, rz, y0: ground(x, z) + 0.05, h: hedgeHeight(along) - 0.03, along };
    });
    const first = xyz.length / 3, P = profile.length;
    for (const r of rings) {
      let v = 0;
      profile.forEach(([off, dh, light], k) => {
        const y = k === 0 || k === P - 1 ? r.y0 : r.y0 + r.h + dh;
        const out = off * (k === 0 || k === P - 1 ? 1.06 : 1);
        xyz.push(r.x + r.rx * out, y, r.z + r.rz * out);
        const t = light * light * (0.92 + 0.16 * rnd()) * 1.15;
        col.push(1.02 * t, 0.94 * t, 0.84 * t);
        if (k) v += Math.hypot(off - profile[k - 1][0], (k === 1 || k === P - 1 ? r.h : 0.1)) ;
        uv.push(r.along / 1.6, v / 1.6);
      });
    }
    for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < P - 1; k++) {
      const a = first + i * P + k, b = a + 1, c = a + P, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    // End caps.
    for (const ring of [0, rings.length - 1]) {
      const base = first + ring * P;
      for (let k = 1; k < P - 1; k++) idx.push(base, base + k, base + k + 1);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
  const map = hedgeTexture();
  const mat = new T.MeshStandardMaterial({ name: 'fc:pier5-hedge', map, bumpMap: map, bumpScale: 3, vertexColors: true, roughness: 0.92,
    metalness: 0, side: T.DoubleSide });
  const mesh = new T.Mesh(g, mat);
  mesh.name = 'Hedge opposite Pier 5'; mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}

function settsMesh(quads, ground, lift) {
  const xyz = [], uv = [], idx = [];
  for (const { corners, uv: q } of quads) {
    const first = xyz.length / 3;
    corners.forEach(([x, z], i) => { xyz.push(x, ground(x, z) + lift, z); uv.push(q[i][0], q[i][1]); });
    const [a, b, c] = corners, cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (cross < 0) idx.push(first, first + 1, first + 2, first, first + 2, first + 3);
    else idx.push(first, first + 2, first + 1, first, first + 3, first + 2);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals(); geo.computeBoundingSphere();
  const mesh = new T.Mesh(geo, settsMaterial());
  mesh.name = 'Jefferson Street granite setts, Powell to Jones'; mesh.receiveShadow = true;
  return mesh;
}
