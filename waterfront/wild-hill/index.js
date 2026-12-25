// A wild hill close to: tall clumps of dry grass out to the skyline, chert outcrops, foot trails with timber steps and
// the earth banks of its road. Twin Peaks (twin-peaks/) and Corona Heights (corona-heights/) are made of it. The blades
// at the player's feet are the shared field's (landscape/blades.js, rule in rules.mjs).
//
// Cost: nothing until the viewer is within BUILD_M (FAR_M for a hill's own ground). Then one step a frame: 4 draws for the
// rocks, one for each trail and bank, up to 3 for steps and extras, and two draws for each CLUMP_CELL square in view
// (about 8 squares; a clump has 27 triangles, a bush 600).
import * as T from 'three';
import { BANK_M, bankLift, CLUMP_CELL, CLUMP_STEP, hash, inside, smoothLine } from './rules.mjs';
import { grassNoiseGLSL } from '../../src/render/grass-noise.ts';
import { Mesher } from '../alamo-square/mesher.js';
import { PAT, meshSteps } from '../alamo-square/materials.js';
import { COL } from '../alamo-square/park-kit.js';
import { bushGeometry, bushMaterial } from '../landscape/bush.js';

export const BUILD_M = 900, DROP_M = 1300, FAR_M = 2600, CLUMP_REACH = Object.freeze({ high: 130, low: 60 });

/** Nine bent blades, open like a fan: position (x, z off the root at the tip's height), `side` across the blade. */
export function clumpGeometry() {
  const position = [], side = [], index = [];
  for (let k = 0; k < 9; k++) {
    const a = k * 2.39996, lean = 0.16 + 0.34 * hash(k, 1, 1), tall = 0.62 + 0.38 * hash(k, 2, 1), foot = 0.05 + 0.1 * hash(k, 3, 1);
    const c = Math.cos(a), s = Math.sin(a), at = position.length / 3;
    for (const [t, w] of [[0, 1], [0.55, 0.8], [1, 0]]) for (const e of w ? [-1, 1] : [0]) {
      const out = foot + lean * t * t;
      position.push(c * out, tall * t, s * out); side.push(-s * e * w, c * e * w);
    }
    index.push(at, at + 1, at + 2, at + 1, at + 3, at + 2, at + 2, at + 3, at + 4);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('side', new T.Float32BufferAttribute(side, 2));
  g.setIndex(index);
  return g;
}

function clumpMaterial(reach) {
  const material = new T.MeshStandardMaterial({ name: 'twin-peaks:clumps', roughness: 1, metalness: 0, side: T.DoubleSide });
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 side;\nvarying float vUp;\nvarying float vBlade;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 clumpRoot = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz;
        float clumpFar = distance(clumpRoot, cameraPosition);
        // A blade stays about a pixel wide; past the reach a clump sinks into the drawn ground, never pops.
        transformed.xz += side * max(.012, clumpFar * .0009);
        transformed *= 1. - smoothstep(${(reach * 0.72).toFixed(1)}, ${reach.toFixed(1)}, clumpFar);
        vUp = position.y; vBlade = fract(float(gl_VertexID / 5) * .618 + clumpRoot.x);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vUp;\nvarying float vBlade;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= mix(.8, 1.9, smoothstep(0., .8, vUp)) * (.8 + .45 * vBlade);`)
      // A blade lets the light through: both faces take the ground's light.
      .replace('#include <normal_fragment_begin>', 'float faceDirection = gl_FrontFacing ? 1. : -1.;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= 0.; reflectedLight.indirectSpecular *= 0.;');
  };
  material.customProgramCacheKey = () => 'twin-peaks-clumps-v2-' + reach;
  return material;
}

/** Drawn half length and half width of an outcrop of radius 1 (site.mjs keeps its colliders inside). */
export const LONG = 1.25, WIDE = 0.8;
/**
 * An outcrop: a large crag and two smaller ones against it. Each is a ball cut flat by a dozen planes, most of them
 * along the tilted beds or straight across them, as chert breaks; the cut faces stay a little rough.
 */
export function rockGeometry(shape) {
  const position = [], lumps = [[0, 0, 1, 2], [0.72, 0.18, 0.58, 1], [-0.62, -0.26, 0.5, 1]], tilt = 0.32 + 0.1 * hash(shape, 1, 9);
  lumps.forEach(([lx, lz, size, detail], l) => {
    const planes = Array.from({ length: 13 }, (_, i) => {
      const salt = shape * 8 + l, a = (i * 2.39996 + hash(i, salt, 1)), bed = i % 4 === 0;
      const y = bed ? 1 : (hash(i, salt, 2) - 0.35) * 0.75, n = bed ? [-tilt + (hash(i, salt, 3) - 0.5) * 0.3, y, 0.12 + (hash(i, salt, 4) - 0.5) * 0.3] : [Math.cos(a), y, Math.sin(a)];
      const len = Math.hypot(...n);
      return [n[0] / len, n[1] / len, n[2] / len, bed ? 0.62 + 0.2 * hash(i, salt, 5) : 0.6 + 0.36 * hash(i, salt, 5)];
    });
    const ball = new T.IcosahedronGeometry(1, detail), p = ball.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      let r = 1;
      for (const [nx, ny, nz, d] of planes) { const on = x * nx + y * ny + z * nz; if (on > 0) r = Math.min(r, d / on); }
      r *= 0.94 + 0.1 * hash(Math.round(x * 97), Math.round(y * 97) * 211 + Math.round(z * 97), shape + 3);
      position.push(x * r * size * LONG * 0.85 + lx, y * r * size - (l ? 0.1 : 0.05), z * r * size * WIDE * 1.12 + lz);
    }
  });
  // Exactly one high, from the ground up.
  let peak = 0;
  for (let i = 1; i < position.length; i += 3) peak = Math.max(peak, position[i]);
  for (let i = 1; i < position.length; i += 3) position[i] /= peak;
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.computeVertexNormals();
  return g;
}

export function rockMaterial() {
  const material = new T.MeshStandardMaterial({ name: 'twin-peaks:chert', roughness: 0.96, metalness: 0, envMapIntensity: 0.4 });
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBed;\nvarying vec3 vRock;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 rockAt = instanceMatrix * vec4(position, 1.);\nvBed = vec3(rockAt.xz, (position.y - position.x * .34 + position.z * .12) * length(instanceMatrix[1].xyz));\nvRock = vec3(rockAt.xyz);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vBed;\nvarying vec3 vRock;\n${grassNoiseGLSL('rock')}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float rockPixel = max(length(dFdx(vRock)), length(dFdy(vRock)));
        vec2 face = vec2(vRock.x + vRock.z, vRock.y);
        // Ribbon chert: beds a hand thick, bent and broken, with darker shale between some of them.
        float bed = vBed.z / .11 + 1.6 * rockNoise(vBed.xy * .9) + .5 * rockNoise(face * 3.), of = floor(bed), in1 = fract(bed);
        float shade = rockNoise(vec2(of * 3.7, 11.)), near1 = 1. - smoothstep(.025, .09, rockPixel);
        float blotch = rockNoise(face * 1.1 + 3.), crack = rockNoise(face * vec2(7., 2.5) + of);
        vec3 chert = mix(vec3(.105, .058, .042), vec3(.235, .132, .088), mix(blotch, shade, .4 * near1));
        chert = mix(chert, vec3(.27, .205, .14), .6 * smoothstep(.55, .85, rockNoise(face * .8 + 21.)));
        chert *= 1. - near1 * shade * (.42 * (1. - smoothstep(.0, .3, in1)) + .3 * smoothstep(.6, .8, crack));
        // Gray and mustard lichen on the faces that look up.
        float up = clamp((viewMatrix * vec4(0., 1., 0., 0.)).y, 0., 1.);
        chert = mix(chert, vec3(.24, .22, .15), .45 * smoothstep(.55, .8, rockNoise(vRock.xz * 2.3 + 4.)) * smoothstep(.2, .7, vBed.z) * up);
        diffuseColor.rgb = chert * (.8 + .4 * rockNoise(face * 14.));`);
  };
  material.flatShading = true;
  material.customProgramCacheKey = () => 'twin-peaks-chert-v2';
  return material;
}

/** A trail as a ribbon on the ground: `edge` runs -1 to 1 across it, the shader frays both sides. */
export function trailGeometry({ line, width }, ground, lift = 0.05) {
  const points = smoothLine(line, 1.25), wide = width * 0.75, position = [], edge = [], index = [], across = 6;
  points.forEach(([x, z, dx, dz], i) => {
    for (let k = 0; k <= across; k++) {
      const e = k / across * 2 - 1, px = x - dz * e * wide, pz = z + dx * e * wide;
      position.push(px, ground(px, pz) + lift, pz); edge.push(e * 1.5);
      if (i && k) { const d = i * (across + 1) + k, c = d - 1, b = d - across - 1, a = b - 1; index.push(a, b, c, b, d, c); }
    }
  });
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setAttribute('edge', new T.Float32BufferAttribute(edge, 1));
  g.setIndex(index); g.computeVertexNormals();
  if (g.attributes.normal.getY(0) < 0) { for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]]; g.setIndex(index); g.computeVertexNormals(); }
  return g;
}

function trailMaterial(kind) {
  const material = new T.MeshStandardMaterial({ name: 'twin-peaks:trail-' + kind, roughness: 1, metalness: 0, envMapIntensity: 0.3, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float edge;\nvarying float vEdge;\nvarying vec2 vTrail;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEdge = edge; vTrail = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vEdge;\nvarying vec2 vTrail;\n${grassNoiseGLSL('trail')}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float soil = trailNoise(vTrail * .7), grit = trailNoise(vTrail * 11.), lump = trailNoise(vTrail * 3.1);
        float fray = (lump - .5) * .5 + (soil - .5) * .4;
        ${kind === 'earth' ? `vec3 tone = mix(vec3(.235, .15, .088), vec3(.36, .262, .165), soil) * (.78 + .44 * grit);
        tone = mix(tone, vec3(.19, .085, .052), .5 * smoothstep(.6, .8, lump));
        diffuseColor.a = 1. - smoothstep(.72, 1.05, abs(vEdge) + fray);`
    : `vec3 tone = mix(vec3(.135, .126, .112), vec3(.185, .172, .15), soil) * (.92 + .16 * grit);
        // Sealed cracks, and earth washed over the sides.
        tone *= 1. - .35 * (1. - smoothstep(.0, .02, abs(trailNoise(vTrail * .33 + 9.) - .5)));
        tone = mix(tone, vec3(.27, .195, .12) * (.8 + .4 * grit), .85 * smoothstep(.45, .95, abs(vEdge) + fray));
        diffuseColor.a = 1. - smoothstep(.95, 1.2, abs(vEdge) + fray * .6);`}
        diffuseColor.rgb = tone;`);
  };
  material.customProgramCacheKey = () => 'twin-peaks-trail-v2-' + kind;
  return material;
}

/** The hill's foot over the street data's sidewalk: `back` runs 0 at the curb to 1 on the open hill, `end` fades its ends. */
export function bankGeometry(line, ground) {
  const position = [], back = [], end = [], index = [], rows = [0.2, 0.9, 1.6, 2.45, 3.1, 3.9, 4.7, BANK_M], STRIP_M = 2.35, at = (p, d) => ground(p[0] + p[2] * d, p[1] + p[3] * d);
  // The curb strip is flat from the curb to its back: where the hill starts to rise behind the curb it stands well
  // over the ground between the two, so the bank takes the higher of both (the neighbors' too: strips are 3 m long).
  const flat = (i, d) => Math.max(...[i - 1, i, i + 1].map((j) => { const p = line[Math.max(0, Math.min(line.length - 1, j))], t = Math.min(1, d / STRIP_M); return at(p, 0) * (1 - t) + at(p, STRIP_M) * t; }));
  line.forEach(([x, z, ux, uz], i) => {
    rows.forEach((d, k) => {
      const px = x + ux * d, pz = z + uz * d;
      const y = ground(px, pz);
      position.push(px, Math.max(y + bankLift(d), d < 2.5 ? Math.min(flat(i, d), y + 0.6) + 0.44 : 0), pz); back.push(d); end.push(Math.min(i, line.length - 1 - i) / 3);
      if (i && k) { const w = rows.length, d1 = i * w + k, c = d1 - 1, b = d1 - w, a = b - 1; index.push(a, b, c, b, d1, c); }
    });
  });
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setAttribute('back', new T.Float32BufferAttribute(back, 1)); g.setAttribute('end', new T.Float32BufferAttribute(end, 1));
  g.setIndex(index); g.computeVertexNormals();
  if (g.attributes.normal.getY(0) < 0) { for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]]; g.setIndex(index); g.computeVertexNormals(); }
  return g;
}
function bankMaterial() {
  const material = new T.MeshStandardMaterial({ name: 'twin-peaks:bank', roughness: 1, metalness: 0, envMapIntensity: 0.3, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float back;\nattribute float end;\nvarying vec2 vBank;\nvarying vec2 vTrail;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBank = vec2(back, end); vTrail = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vBank;\nvarying vec2 vTrail;\n${grassNoiseGLSL('trail')}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float soil = trailNoise(vTrail * .7), grit = trailNoise(vTrail * 11.), lump = trailNoise(vTrail * 2.6);
        vec3 earth = mix(vec3(.2, .115, .07), vec3(.33, .235, .15), soil) * (.78 + .44 * grit);
        earth = mix(earth, vec3(.18, .08, .05), .5 * smoothstep(.55, .8, lump));
        // Dry grass from here up, in the hill's own straw (golden-gate-set/ground.js).
        vec3 straw = mix(vec3(.345, .25, .104), vec3(.215, .152, .06), trailNoise(vTrail * .31 + 1.3)) * (.62 + .72 * trailNoise(vTrail * .85)) * (.85 + .3 * grit);
        float grass = smoothstep(.9, 2.3, vBank.x + (lump - .5) * 2.2);
        diffuseColor.rgb = mix(earth, straw, grass);
        diffuseColor.a = smoothstep(.0, 1., vBank.y + (lump - .5) * .8) * (1. - smoothstep(${(BANK_M - 1.6).toFixed(1)}, ${BANK_M.toFixed(1)}, vBank.x + (soil - .5) * 1.5));`);
  };
  material.customProgramCacheKey = () => 'twin-peaks-bank-v1';
  return material;
}

const LEAF = [[0.105, 0.13, 0.046], [0.085, 0.112, 0.045], [0.135, 0.15, 0.062], [0.17, 0.175, 0.105], [0.2, 0.155, 0.07]];

/** Timber steps where a foot trail is steeper than one in four: [x, y, z, dx, dz]. */
export function trailSteps(trails, ground) {
  const out = [];
  for (const t of trails) if (t.kind === 'earth') {
    const line = smoothLine(t.line, 0.8);
    for (let i = 1; i + 1 < line.length; i++) {
      const [x, z, dx, dz] = line[i], rise = Math.abs(ground(x + dx, z + dz) - ground(x - dx, z - dz)) / 2;
      if (rise > 0.25) out.push([x, ground(x, z), z, dx, dz]);
    }
  }
  return out;
}

/**
 * One wild hill, built near the viewer. `hill`: { name, id (its cover), off (its address switch), outline, bounds, trails,
 * rocks, banks, rules (wildHill of rules.mjs), mask() and bushes() (promises), first(group) and extra(meshers, group)
 * (step functions for what only this hill has; `first` runs at FAR_M, the rest at BUILD_M), step (m between its clumps) }.
 */
export function createWildHill(scene, ground, hill, { quality = 'high', addCover, shadows = quality !== 'low' } = {}) {
  const { name, bounds, outline, trails, rocks, banks = [], rules } = hill;
  const off = typeof location !== 'undefined' && new URLSearchParams(location.search).get(hill.off) === '0';
  const reach = CLUMP_REACH[quality === 'low' ? 'low' : 'high'], spacing = quality === 'low' ? 2.6 : hill.step ?? CLUMP_STEP;
  let maskAt = null, asked = false, covered = false, root = null, detail = null, job = null, early = null, clump = null, clumpLook = null, bush = null, bushLook = null, bushes = [];
  const cells = new Map(), _m = new T.Matrix4(), _q = new T.Quaternion(), _p = new T.Vector3(), _s = new T.Vector3(), _c = new T.Color(), _up = new T.Vector3(0, 1, 0);
  const away = (v) => Math.hypot(Math.max(bounds[0] - v.x, 0, v.x - bounds[2]), Math.max(bounds[1] - v.z, 0, v.z - bounds[3]));

  function ask() {
    asked = true;
    hill.mask().then((reader) => { maskAt = reader; }).catch((error) => console.warn(name + ' ground', error));
  }
  function* build() {
    bushes = (yield* wait(hill.bushes())).filter(([x, , z]) => inside(outline, x, z));
    const group = new T.Group(); group.name = name;
    detail = new T.Group(); detail.name = name + ' grass'; group.add(detail);
    const chert = rockMaterial();
    for (let shape = 0; shape < 4; shape++) {
      const own = rocks.filter((r) => r[6] === shape);
      if (!own.length) continue;
      const mesh = new T.InstancedMesh(rockGeometry(shape), chert, own.length);
      own.forEach(([x, , z, r, tall, turn], i) => mesh.setMatrixAt(i, _m.compose(_p.set(x, ground(x, z) - 0.12 * tall, z), _q.setFromAxisAngle(_up, turn), _s.set(r, tall * 1.1, r))));
      mesh.name = name + ' chert'; mesh.castShadow = shadows; mesh.receiveShadow = true; mesh.computeBoundingSphere();
      group.add(mesh); yield;
    }
    for (const trail of trails) {
      const mesh = new T.Mesh(trailGeometry(trail, ground), trailMaterial(trail.kind));
      mesh.name = name + ' trail'; mesh.receiveShadow = true; mesh.renderOrder = 1; group.add(mesh); yield;
    }
    const foot = bankMaterial();
    for (const line of banks) { const mesh = new T.Mesh(bankGeometry(line, ground), foot); mesh.name = name + ' bank'; mesh.receiveShadow = true; group.add(mesh); yield; }
    const kit = () => new Mesher([bounds[0], 0, bounds[1]]), m = { paint: kit(), metal: kit() };
    for (const [x, y, z, dx, dz] of trailSteps(trails, ground)) {
      const c = [[-0.62, -0.08], [0.62, -0.08], [0.62, 0.08], [-0.62, 0.08]].map(([a, b]) => [x - dz * a + dx * b, z + dx * a + dz * b]), top = y + 0.13;
      m.paint.quadFacing(...c.map((p) => [p[0], top, p[1]]), COL.wood, [0, 1, 0], PAT.boards);
      c.forEach((p, i) => { const q = c[(i + 1) % 4]; m.paint.quadFacing([p[0], y - 0.3, p[1]], [q[0], y - 0.3, q[1]], [q[0], top, q[1]], [p[0], top, p[1]], COL.wood, [(p[0] + q[0]) / 2 - x, 0, (p[1] + q[1]) / 2 - z]); });
    }
    yield;
    if (hill.extra) yield* hill.extra(m, group);
    yield;
    const { createMaterials } = yield* wait(import('../alamo-square/materials.js'));
    yield* meshSteps(group, m, createMaterials(), name, { shadows });
    scene.add(group);
    return group;
  }
  function* wait(promise) { let value, error, done = false; promise.then((v) => { value = v; done = true; }, (e) => { error = e; done = true; }); while (!done) yield; if (error) throw error; return value; }

  /** The clumps' squares round the viewer: one new square a frame, the far ones dropped. */
  function dress(v) {
    let nearest = null, best = Infinity;
    const r = reach + CLUMP_CELL, gap = (cx, cz) => Math.hypot(Math.max(cx * CLUMP_CELL - v.x, 0, v.x - (cx + 1) * CLUMP_CELL), Math.max(cz * CLUMP_CELL - v.z, 0, v.z - (cz + 1) * CLUMP_CELL));
    for (let cx = Math.floor((v.x - r) / CLUMP_CELL); cx <= (v.x + r) / CLUMP_CELL; cx++) for (let cz = Math.floor((v.z - r) / CLUMP_CELL); cz <= (v.z + r) / CLUMP_CELL; cz++) {
      const d = gap(cx, cz);
      if (d < reach && d < best && !cells.has(cx + ',' + cz)) { best = d; nearest = [cx, cz]; }
    }
    if (nearest) {
      const list = rules.clumpsOf(...nearest, maskAt, spacing);
      let mesh = null;
      if (list.length) {
        clump ??= clumpGeometry(); clumpLook ??= clumpMaterial(reach);
        mesh = new T.InstancedMesh(clump, clumpLook, list.length);
        list.forEach(([x, z, tall, turn, r1, g1, b1, lift], i) => { mesh.setMatrixAt(i, _m.compose(_p.set(x, ground(x, z) - 0.03 + lift, z), _q.setFromAxisAngle(_up, turn), _s.set(tall * 1.15, tall, tall * 1.15))); mesh.setColorAt(i, _c.setRGB(r1, g1, b1)); });
        mesh.name = name + ' clumps'; mesh.receiveShadow = true; mesh.computeBoundingSphere();
        detail.add(mesh);
      }
      const near = bushes.filter(([x, , z]) => Math.floor(x / CLUMP_CELL) === nearest[0] && Math.floor(z / CLUMP_CELL) === nearest[1]);
      let brush = null;
      if (near.length) {
        bush ??= bushGeometry(); bushLook ??= bushMaterial(reach);
        brush = new T.InstancedMesh(bush, bushLook, near.length);
        near.forEach(([x, , z, h, seed], i) => {
          const wide = h * (0.95 + 0.3 * hash(seed, i, 31)), c = LEAF[hash(seed, i, 32) < 0.72 ? seed % 3 : 3 + seed % 2], t = 0.8 + 0.4 * hash(seed, i, 33);
          brush.setMatrixAt(i, _m.compose(_p.set(x, ground(x, z) - 0.12, z), _q.setFromAxisAngle(_up, seed), _s.set(wide, h * 0.95, wide))); brush.setColorAt(i, _c.setRGB(c[0] * t, c[1] * t, c[2] * t));
        });
        brush.name = name + ' bushes'; brush.receiveShadow = true; brush.computeBoundingSphere();
        detail.add(brush);
      }
      cells.set(nearest.join(), { mesh, brush, at: nearest });
    }
    for (const [key, cell] of cells) if (gap(...cell.at) > reach + CLUMP_CELL) { for (const m of [cell.mesh, cell.brush]) if (m) { detail.remove(m); m.dispose(); } cells.delete(key); }
  }
  return {
    update(viewer) {
      if (off) return;
      const d = away(viewer);
      if (hill.first && !early && d < FAR_M) early = hill.first(scene, ground, wait);
      if (early && !job && !early.done) { try { early.done = early.next().done; } catch (error) { console.warn(name, error); early.done = true; } }
      if (d < BUILD_M && !asked) ask();
      if (maskAt && !covered) { covered = true; addCover?.(hill.id, bounds, rules.wildCover(maskAt)); }
      if (d < BUILD_M && !root && !job) job = build();
      if (job) {
        try { const step = job.next(); if (step.done) { root = step.value; job = null; } } catch (error) { console.warn(name, error); job = null; root = new T.Group(); }
      }
      if (!root) return;
      root.visible = d < DROP_M;
      if (d < reach && maskAt && detail) dress(viewer);
    },
    settled: () => !job && (!early || Boolean(early.done)),
    info: () => ({ built: Boolean(root), cells: cells.size, clumps: [...cells.values()].reduce((s, c) => s + (c.mesh?.count ?? 0), 0) }),
  };
}
