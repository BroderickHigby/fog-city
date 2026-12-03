// Marina Boulevard itself (marina-blvd-3): the front gardens of the house row, the planted median and the
// lane paint of the divided blocks, and the kites over Marina Green. Made by ../marina-houses/index.js and
// driven by its update(), setWeather() and dispose() calls, so no shared file has a hook for it.
import * as T from 'three';
import { Builder, rgb } from '../marina-landmarks/geometry.js';
import { createShrubKit } from '../landscape/shrub-kit.js';
import { roadGround } from '../crossings/streets.mjs';
import { wearPaint } from '../city-surfaces/road-paint.js';
import { createPlantKit } from './plant-kit.js';
import { planGarden } from './gardens.mjs';
import { MEDIAN, medianBlocks, lanePaint, medianPlants } from './median.mjs';
import { KITES, WIND, kitePose } from './kites.mjs';
import { createMastLines } from './masts.js';

const PAINT = { white: new T.Color('#eceada'), yellow: new T.Color('#e9b649') };

// ---------------------------------------------------------------------------------------- median
function buildIsland(builder, block, ground) {
  const half = MEDIAN.width / 2, band = .17, concrete = rgb('#b4aea1'), face = rgb('#8f8a80'), soil = rgb('#46392c'), nose = rgb('#d2a52c');
  const from = MEDIAN.setback, to = block.length - MEDIAN.setback, n = Math.max(2, Math.round((to - from) / 4));
  const P = (s, t, lift) => { const [x, z] = block.at(s, t); return [x, ground(x, z) + MEDIAN.roadLift + lift, z]; };
  const up = [0, 1, 0], left = [-block.across[0], 0, -block.across[1]], right = [block.across[0], 0, block.across[1]];
  for (let i = 0; i < n; i++) {
    const s0 = from + (to - from) * i / n, s1 = from + (to - from) * (i + 1) / n, k = MEDIAN.kerb;
    builder.quadFacing(P(s0, -half, -.05), P(s1, -half, -.05), P(s1, -half, k), P(s0, -half, k), face, left);
    builder.quadFacing(P(s0, half, -.05), P(s1, half, -.05), P(s1, half, k), P(s0, half, k), face, right);
    builder.quadFacing(P(s0, -half, k), P(s1, -half, k), P(s1, -half + band, k), P(s0, -half + band, k), concrete, up);
    builder.quadFacing(P(s0, half - band, k), P(s1, half - band, k), P(s1, half, k), P(s0, half, k), concrete, up);
    builder.quadFacing(P(s0, -half + band, k - .02), P(s1, -half + band, k - .02), P(s1, half - band, k - .02), P(s0, half - band, k - .02), soil, up);
  }
  // Rounded noses with yellow paint on the kerb, as the photograph of the boulevard shows on its islands.
  for (const [s, dir] of [[from, -1], [to, 1]]) {
    const ring = [];
    for (let j = 0; j <= 6; j++) { const a = Math.PI * j / 6; ring.push([s + dir * Math.sin(a) * half, -half * Math.cos(a)]); }
    for (let j = 0; j < 6; j++) {
      const [sa, ta] = ring[j], [sb, tb] = ring[j + 1], k = MEDIAN.kerb;
      const [mx, mz] = block.at((sa + sb) / 2 - s, (ta + tb) / 2), out = [mx - block.origin[0], 0, mz - block.origin[1]];
      builder.quadFacing(P(sa, ta, -.05), P(sb, tb, -.05), P(sb, tb, k), P(sa, ta, k), nose, out);
      builder.triFacing(P(s, 0, k), P(sa, ta, k), P(sb, tb, k), nose, up);
    }
  }
}

function buildPaint(blocks, ground) {
  const buffer = { xyz: [], rgb: [], uv: [], half: [], indices: [] };
  for (const block of blocks) for (const stripe of lanePaint(block)) {
    const color = PAINT[stripe.color], step = 10;
    for (let s = stripe.s0; s < stripe.s1 - .001; s += step) {
      const e = Math.min(s + step, stripe.s1), mid = (s + e) / 2, halfLength = (e - s) / 2, first = buffer.xyz.length / 3;
      for (const [station, lateral] of [[s, -stripe.half], [s, stripe.half], [e, stripe.half], [e, -stripe.half]]) {
        const [x, z] = block.at(station, stripe.t + lateral);
        buffer.xyz.push(x, ground(x, z) + MEDIAN.paintLift, z);
        buffer.rgb.push(color.r, color.g, color.b);
        // Worn paint (city-surfaces/road-paint.js): metres from the stripe centre and its half size. A long
        // line is one piece of paint: only its sides wear as edges, so the half length is a large number.
        buffer.uv.push(lateral, station - mid);
        buffer.half.push(stripe.half, stripe.s1 - stripe.s0 > 2 ? 50 : halfLength);
      }
      buffer.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(buffer.xyz, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(buffer.rgb, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(buffer.uv, 2));
  g.setAttribute('paintHalf', new T.Float32BufferAttribute(buffer.half, 2));
  g.setIndex(buffer.indices);
  g.computeVertexNormals();
  // The same lit, worn paint as the city's lane lines (markings.js).
  const material = wearPaint(new T.MeshStandardMaterial({ name: 'fc:lane-paint', vertexColors: true, side: T.DoubleSide, transparent: true, opacity: .92,
    roughness: .7, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), { centred: true, wear: .2, spread: .22 });
  const mesh = new T.Mesh(g, material);
  mesh.name = 'Marina Boulevard lane paint'; mesh.receiveShadow = true;
  return mesh;
}

// ----------------------------------------------------------------------------------------- kites
function kiteGeometry(kite) {
  const s = kite.span, p = [], c = [], col = kite.colors.map((hex) => rgb(hex));
  const tri = (a, b, d, k) => { p.push(...a, ...b, ...d); for (let i = 0; i < 3; i++) c.push(...col[k % col.length]); };
  const quad = (a, b, d, e, k) => { tri(a, b, d, k); tri(a, d, e, k); };
  if (kite.kind === 'diamond') {
    const top = [0, .58 * s, 0], l = [-.5 * s, .14 * s, -.05 * s], r = [.5 * s, .14 * s, -.05 * s], bottom = [0, -.62 * s, 0], spine = [0, .14 * s, .07 * s];
    tri(top, l, spine, 0); tri(top, spine, r, 1); tri(l, bottom, spine, 1); tri(spine, bottom, r, 0);
  } else if (kite.kind === 'delta') {
    const nose = [0, .36 * s, 0], centre = [0, -.2 * s, .03 * s];
    for (const side of [-1, 1]) {
      const tip = [side * .5 * s, -.3 * s, -.1 * s], inner = [side * .17 * s, -.24 * s, 0], outer = [side * .34 * s, -.28 * s, -.05 * s];
      tri(nose, inner, centre, 1); tri(nose, outer, inner, 0); tri(nose, tip, outer, 2);
    }
    tri([0, .2 * s, 0], [0, -.2 * s, 0], [0, -.06 * s, .26 * s], 1);
  } else if (kite.kind === 'box') {
    const w = .34 * s, h = .5 * s;
    for (const [y0, k] of [[.22 * s, 0], [-.72 * s, 1]]) {
      const ring = [[-w, -w], [w, -w], [w, w], [-w, w]];
      for (let i = 0; i < 4; i++) { const a = ring[i], b = ring[(i + 1) % 4]; quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y0 + h, b[1]], [a[0], y0 + h, a[1]], k + i); }
    }
    for (const [x, z] of [[-w, -w], [w, -w], [w, w], [-w, w]]) quad([x - .012, -.72 * s, z], [x + .012, -.72 * s, z], [x + .012, .72 * s, z], [x - .012, .72 * s, z], 1);
  } else {   // sled: an arc of cells, open to the wind, with two keels
    const n = 6, chord = .55 * s;
    const at = (i) => { const a = (i / n - .5) * 1.5; return [Math.sin(a) * s * .55, 0, (Math.cos(a) - 1) * s * .55]; };
    for (let i = 0; i < n; i++) {
      const a = at(i), b = at(i + 1);
      quad([a[0], chord / 2, a[2]], [b[0], chord / 2, b[2]], [b[0], -chord / 2, b[2]], [a[0], -chord / 2, a[2]], i);
    }
    for (const i of [1, n - 1]) { const a = at(i); tri([a[0], chord / 2, a[2]], [a[0], -chord / 2, a[2]], [a[0] * .8, -chord * .1, a[2] + .32 * s], 1); }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(c, 3));
  g.computeVertexNormals();
  return g;
}

function createKites(scene, ground) {
  const root = new T.Group(); root.name = 'Marina Green kites'; scene.add(root);
  const cloth = new T.MeshStandardMaterial({ name: 'marina-boulevard:kite', vertexColors: true, side: T.DoubleSide, roughness: .78, metalness: 0,
    emissive: '#ffffff', emissiveIntensity: 0 });
  // Ripstop lets light through: a share of each colour glows from the back, so a kite seen from below is not black.
  cloth.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * kiteGlow;');
    shader.fragmentShader = 'uniform float kiteGlow;\n' + shader.fragmentShader;
    shader.uniforms.kiteGlow = glow;
  };
  const glow = { value: .3 };
  const lineMaterial = new T.LineBasicMaterial({ color: '#efece2', transparent: true, opacity: .72 });
  const stake = new Builder(), SEGMENTS = 8;
  // Every line is in one LineSegments and every tail in one mesh: three draw calls beside the kites themselves.
  const linePositions = new Float32Array(KITES.length * SEGMENTS * 6), lineGeometry = new T.BufferGeometry();
  lineGeometry.setAttribute('position', new T.BufferAttribute(linePositions, 3).setUsage(T.DynamicDrawUsage));
  const lines = new T.LineSegments(lineGeometry, lineMaterial);
  lines.frustumCulled = false; lines.name = 'kite lines'; root.add(lines);
  const tailPositions = [], tailColors = [], tailIndex = [];
  const tails = [], kites = KITES.map((kite, i) => {
    const mesh = new T.Mesh(kiteGeometry(kite), cloth);
    mesh.name = 'kite ' + kite.kind + ' ' + i; mesh.castShadow = false; mesh.frustumCulled = false;
    root.add(mesh);
    const anchor = kitePose(kite, i, 0).anchor, gy = ground(anchor[0], anchor[1]) + .3;
    // A ground stake with the reel on it holds each show kite, as at the festival.
    stake.cylinder(anchor[0], gy - .05, anchor[1], .035, .62, rgb('#5d5a52'), 6);
    stake.cylinder(anchor[0] + .09, gy + .3, anchor[1], .1, .07, rgb('#c9452f'), 8);
    const count = kite.kind === 'delta' ? 2 : kite.tail ? 1 : 0, nodes = 12;
    for (let k = 0; k < count; k++) {
      const first = tailPositions.length / 3;
      for (let j = 0; j < nodes; j++) {
        const colour = rgb(kite.colors[(j >> 1) % kite.colors.length]);
        tailColors.push(...colour, ...colour); tailPositions.push(0, 0, 0, 0, 0, 0);
        if (j) tailIndex.push(first + j * 2 - 2, first + j * 2 - 1, first + j * 2, first + j * 2 - 1, first + j * 2 + 1, first + j * 2);
      }
      tails.push({ kite, owner: i, side: count === 2 ? (k ? 1 : -1) : 0, nodes, first, phase: i * 1.7 + k });
    }
    return { kite, mesh, gy };
  });
  const tailGeometry = new T.BufferGeometry(), tailArray = new Float32Array(tailPositions);
  tailGeometry.setAttribute('position', new T.BufferAttribute(tailArray, 3).setUsage(T.DynamicDrawUsage));
  tailGeometry.setAttribute('color', new T.Float32BufferAttribute(tailColors, 3));
  tailGeometry.setAttribute('normal', new T.Float32BufferAttribute(tailPositions.map((v, n) => (n % 3 === 1 ? .35 : n % 3 === 0 ? -WIND[1] : WIND[0])), 3));
  tailGeometry.setIndex(tailIndex);
  const tailMesh = new T.Mesh(tailGeometry, cloth); tailMesh.frustumCulled = false; tailMesh.name = 'kite tails'; root.add(tailMesh);
  const stakes = new T.Mesh(stake.geometry(), new T.MeshStandardMaterial({ vertexColors: true, roughness: .8 }));
  stakes.name = 'kite stakes'; root.add(stakes);
  const local = new T.Vector3(), down = new T.Vector3(), euler = new T.Euler();
  const poses = new Array(kites.length);
  return {
    root,
    count: kites.length,
    setGlow(value) { glow.value = value; },
    update(t) {
      kites.forEach(({ kite, mesh, gy }, i) => {
        const pose = kitePose(kite, i, t); poses[i] = pose;
        mesh.position.set(pose.x, gy + pose.y, pose.z);
        mesh.rotation.copy(euler.set(pose.pitch, pose.yaw + Math.PI, pose.roll, 'YXZ'));
        // The line sags a little below the straight run from the reel to the bridle.
        const ax = pose.anchor[0], ay = gy + .34, az = pose.anchor[1];
        const at = (u) => { const sag = kite.line * .05 * 4 * u * (1 - u); return [ax + (pose.x - ax) * u, ay + (gy + pose.y - ay) * u - sag, az + (pose.z - az) * u]; };
        for (let j = 0; j < SEGMENTS; j++) linePositions.set([...at(j / SEGMENTS), ...at((j + 1) / SEGMENTS)], (i * SEGMENTS + j) * 6);
      });
      lineGeometry.attributes.position.needsUpdate = true;
      for (const tail of tails) {
        const pose = poses[tail.owner], { kite } = tail, mesh = kites[tail.owner].mesh, s = kite.span;
        // The tail leaves the bottom of the kite, streams downwind and hangs; a wave runs along it.
        local.set(tail.side * .3 * s, kite.kind === 'delta' ? -.28 * s : -.62 * s, 0).applyEuler(mesh.rotation).add(mesh.position);
        down.set(WIND[0] * .55, -.78, WIND[1] * .55).normalize();
        const step = kite.tail / (tail.nodes - 1), width = Math.max(.07, s * .045);
        for (let j = 0; j < tail.nodes; j++) {
          const wave = Math.sin(j * .9 - t * 5.2 + tail.phase) * .1 * j * step + Math.sin(j * .35 - t * 1.9 + tail.phase) * .06 * j * step;
          const x = local.x + down.x * j * step - WIND[1] * wave, y = local.y + down.y * j * step, z = local.z + down.z * j * step + WIND[0] * wave;
          tailArray.set([x, y + width, z, x, y - width, z], (tail.first + j * 2) * 3);
        }
      }
      tailGeometry.attributes.position.needsUpdate = true;
    },
    dispose() {
      root.traverse((o) => o.geometry?.dispose());
      cloth.dispose(); lineMaterial.dispose(); stakes.material.dispose(); root.removeFromParent();
    },
  };
}

// --------------------------------------------------------------------------------------- create
export function createMarinaBoulevard(scene, world, { lots = [], quality = 'high' } = {}) {
  const low = quality === 'low';
  const ground = (x, z) => roadGround(world, x, z);
  const root = new T.Group(); root.name = 'Marina Boulevard'; scene.add(root);

  // Median islands and lane paint of the divided blocks.
  const blocks = medianBlocks(), islands = new Builder();
  for (const block of blocks) if (block.island) buildIsland(islands, block, ground);
  const islandMaterial = new T.MeshStandardMaterial({ name: 'marina-boulevard:island', vertexColors: true, roughness: .92, metalness: 0 });
  const island = new T.Mesh(islands.geometry(), islandMaterial);
  island.name = 'Marina Boulevard median'; island.receiveShadow = true; island.castShadow = !low;
  const paint = buildPaint(blocks, ground);
  root.add(island, paint);

  // Front gardens and median planting: leaf-card shrubs and hedges from the landscape shrub kit, and
  // clipped garden trees from the vegetation models.
  const shrubs = createShrubKit(low ? { near: 14, mid: 45, far: 170 } : { near: 19, mid: 60, far: 240 });
  const trees = createPlantKit(['broadleaf-young'], low ? { near: 12, mid: 45, far: 200, shadows: false } : { near: 17, mid: 60, far: 320 });
  let planted = 0;
  for (const lot of lots) for (const plant of planGarden(lot)) {
    if (plant.kit === 'tree') trees.add(plant.kind, plant.x, plant.y, plant.z, plant.turn, plant.scale, plant.shade);
    else shrubs.add(plant.kind, plant.x, plant.y, plant.z, plant.turn, plant.scale);
    planted++;
  }
  blocks.forEach((block, index) => {
    for (const plant of medianPlants(block, index)) {
      const [x, z] = block.at(plant.s, plant.t);
      shrubs.add(plant.kind, x, ground(x, z) + MEDIAN.roadLift + MEDIAN.kerb - .03, z, plant.turn, plant.scale);
      planted++;
    }
  });
  root.add(shrubs.root, trees.root);

  const kites = low ? null : createKites(root, ground);
  const masts = createMastLines(scene);
  let weather = 'clear', lastKites = -1;
  const centre = [-4000, -1215];
  function update(viewer) {
    shrubs.update(viewer.x, viewer.z);
    trees.update(viewer.x, viewer.z);
    masts.update(viewer);
    if (!kites) return;
    const flying = weather !== 'night' && Math.hypot(viewer.x - centre[0], viewer.z - centre[1]) < 1700;
    kites.root.visible = flying;
    if (!flying) return;
    const now = performance.now() / 1000;
    if (now - lastKites < 1 / 40) return;
    lastKites = now; kites.update(now);
  }
  return {
    update,
    setWeather(id) { weather = id; masts.setWeather(id); kites?.setGlow(id === 'dusk' || id === 'blue-hour' ? .18 : id === 'fog' ? .22 : .3); },
    info: () => ({ blocks: blocks.length, islands: blocks.filter((b) => b.island).length, islandTriangles: islands.triangles,
      paintQuads: paint.geometry.index.count / 6, planted, trees: trees.info(), kites: kites?.count ?? 0, masts: masts.info().shown }),
    dispose() {
      shrubs.dispose(); trees.dispose(); kites?.dispose(); masts.dispose();
      island.geometry.dispose(); islandMaterial.dispose(); paint.geometry.dispose(); paint.material.dispose();
      root.removeFromParent();
    },
  };
}
