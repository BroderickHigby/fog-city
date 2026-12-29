// Detail the Golden Gate Bridge model does not carry, built in the model's own metres at load.
// The GLB is not changed (its hash lock stays valid).
//
// Far level, always drawn (one draw call, 2 triangles per rope or cable piece):
//  - every suspender rope and both main cables again as screen-space lines that never get
//    thinner than about one pixel. Below one pixel a line loses opacity instead of breaking
//    into dots, so the rope curtain reads as fine continuous lines from the shore and fades
//    out with distance.
// Near level, drawn within NEAR_M of the bridge (two draw calls):
//  - tower legs: stepped vertical cell panels on the three open faces of each leg, one set per
//    tower stage, so each stage stands as a plumb shaft and steps in at the strut above it;
//  - cable saddle housings on the tower tops;
//  - a cable band where each suspender rope meets a main cable.
// Past NEAR_M each near piece is under a third of a pixel, so the switch cannot be seen.
import * as THREE from 'three';

export const NEAR_M = 2600;
const ROPE_W = 0.22, CABLE_W = 0.92;
/** Tower stages from the model: level (m), inner and outer leg face (|x|), half depth (|z|), flood map u. */
export const STAGES = [
  { y: 12, inner: 12.5, outer: 22.5, zd: 8.0, u: .291 },
  { y: 73, inner: 12.0, outer: 21.4, zd: 7.5, u: .260 },
  { y: 116, inner: 12.0, outer: 20.3, zd: 6.6, u: .216 },
  { y: 160, inner: 11.8, outer: 19.3, zd: 6.0, u: .197 },
  { y: 199, inner: 11.6, outer: 18.5, zd: 5.4, u: .198 },
  { y: 224, inner: 11.6, outer: 17.9, zd: 4.8, u: .209 },
];
export const TOWER_Z = [0, -1280];
const TOWER_TOP = 227;

/** Axis-aligned box as plain triangles with normals, and uv for the tower flood map. */
function pushBox(out, x0, x1, y0, y1, z0, z1, u = 0) {
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1), az = Math.min(z0, z1), bz = Math.max(z0, z1);
  const quad = (a, b, c, d, n) => {
    for (const p of [a, b, c, a, c, d]) {
      out.position.push(p[0], p[1], p[2]);
      out.normal.push(n[0], n[1], n[2]);
      out.uv.push(u, 1 - p[1] / TOWER_TOP);
    }
  };
  quad([bx, y0, az], [bx, y1, az], [bx, y1, bz], [bx, y0, bz], [1, 0, 0]);
  quad([ax, y0, bz], [ax, y1, bz], [ax, y1, az], [ax, y0, az], [-1, 0, 0]);
  quad([ax, y1, az], [ax, y1, bz], [bx, y1, bz], [bx, y1, az], [0, 1, 0]);
  quad([ax, y0, bz], [ax, y0, az], [bx, y0, az], [bx, y0, bz], [0, -1, 0]);
  quad([ax, y0, bz], [bx, y0, bz], [bx, y1, bz], [ax, y1, bz], [0, 0, 1]);
  quad([bx, y0, az], [ax, y0, az], [ax, y1, az], [bx, y1, az], [0, 0, -1]);
}

/** Stepped cell panels on the tower legs. Returns { position, normal, uv } arrays. */
export function towerPanels() {
  const out = { position: [], normal: [], uv: [] };
  for (const z0 of TOWER_Z) for (const sx of [1, -1]) for (let i = 0; i + 1 < STAGES.length; i++) {
    const a = STAGES[i], b = STAGES[i + 1];
    const y0 = a.y + .4, y1 = b.y - 1.6, u = (a.u + b.u) / 2;
    const inner = Math.max(a.inner, b.inner), wide = b.outer - inner, mid = (inner + b.outer) / 2;
    // Two steps on each face: a wide panel, then a narrower one that stands further out.
    for (const [share, proud, drop] of [[.66, .5, 0], [.34, .95, 1.4]]) {
      const hx = wide * share / 2;
      for (const sz of [1, -1]) {
        pushBox(out, sx * (mid - hx), sx * (mid + hx), y0, y1 - drop, z0 + sz * (b.zd - .15), z0 + sz * (a.zd + proud), u);
      }
      const hz = b.zd * share;
      pushBox(out, sx * (b.outer - .15), sx * (a.outer + proud), y0, y1 - drop, z0 - hz, z0 + hz, u);
    }
  }
  return out;
}

/** Cable saddle housings on the four leg tops: a stepped cap over each cable. */
export function saddleHousings() {
  const out = { position: [], normal: [], uv: [] };
  for (const z0 of TOWER_Z) for (const sx of [1, -1]) {
    pushBox(out, sx * 12.2, sx * 17.6, TOWER_TOP, TOWER_TOP + 2.6, z0 - 4.2, z0 + 4.2);
    pushBox(out, sx * 13.2, sx * 16.8, TOWER_TOP + 2.6, TOWER_TOP + 4.4, z0 - 3.0, z0 + 3.0);
    pushBox(out, sx * 14.3, sx * 15.7, TOWER_TOP + 4.4, TOWER_TOP + 5.3, z0 - 1.6, z0 + 1.6);
  }
  return out;
}

/**
 * Read the ropes and the two cable centre lines out of the model's cable mesh.
 * A rope is a thin slanted box from the cable (|x| near 15) to the deck chord (|x| near 13.3).
 */
export function readCables(position) {
  const tops = [], feet = [], rings = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i), ax = Math.abs(x);
    if (ax > 13.1 && ax < 13.5) feet.push([x, y, z]);
    else if (Math.abs(ax - 15) < .14) tops.push([x, y, z]);
    else if (ax > 14.4 && ax < 15.6) rings.push([x, y, z]);
  }
  const cluster = (points, gap) => {
    const groups = [];
    for (const side of [1, -1]) {
      const run = points.filter((p) => Math.sign(p[0]) === side).sort((p, q) => p[2] - q[2]);
      let g = null;
      for (const p of run) {
        if (!g || p[2] - g.last > gap) { g = { n: 0, sum: [0, 0, 0], last: p[2], side }; groups.push(g); }
        g.n++; g.sum[0] += p[0]; g.sum[1] += p[1]; g.sum[2] += p[2]; g.last = p[2];
      }
    }
    return groups.map((g) => ({ side: g.side, at: g.sum.map((s) => s / g.n) }));
  };
  const top = cluster(tops, 1), foot = cluster(feet, 1);
  const ropes = [];
  for (const t of top) {
    const f = foot.find((c) => c.side === t.side && Math.abs(c.at[2] - t.at[2]) < 1);
    if (f && t.at[1] - f.at[1] > .5) ropes.push({ top: t.at, foot: f.at });
  }
  const cables = [1, -1].map((side) => cluster(rings, 1.5).filter((c) => c.side === side).map((c) => c.at));
  return { ropes, cables };
}

/** The lines are cut off this far in front of the eye (m): the model's own cables and ropes are many pixels wide there. Without the
 *  cut a piece with one end behind the eye grew into a sheet as high as the screen for whoever is on the bridge. */
export const LINE_FROM_M = 30;
export const LINE_VERTEX = `
      vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
      vec4 ggOther = modelViewMatrix * vec4(aOther, 1.0);
      float ggHere = -mvPosition.z - ${LINE_FROM_M.toFixed(1)}, ggThere = -ggOther.z - ${LINE_FROM_M.toFixed(1)};
      if (ggHere < 0.0 && ggThere > 0.0) mvPosition = mix(mvPosition, ggOther, ggHere / (ggHere - ggThere));
      else if (ggThere < 0.0 && ggHere > 0.0) ggOther = mix(ggOther, mvPosition, ggThere / (ggThere - ggHere));
      gl_Position = projectionMatrix * mvPosition;
      if (ggHere <= 0.0 && ggThere <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vGgCover = 0.0; }
      else {
        vec4 ggFar = projectionMatrix * ggOther;
        vec2 ggA = gl_Position.xy / max(gl_Position.w, 1e-3), ggB = ggFar.xy / max(ggFar.w, 1e-3);
        vec2 ggDir = (ggB - ggA) * ggView;
        ggDir = normalize(ggDir + vec2(1e-5, 0.0));
        float ggTrue = aSide.y * projectionMatrix[1][1] * ggView.y * .5 / max(gl_Position.w, 1e-3);
        float ggPx = max(ggTrue, ggLine.x);
        // Coverage, not width, carries a line thinner than a pixel. The 2.2 keeps a rope readable
        // to about 2.5 km; past that it fades out, as the real ropes do from the Marina.
        vGgCover = clamp(ggTrue / ggLine.x * 2.2, 0.0, 1.0);
        gl_Position.xy += vec2(-ggDir.y, ggDir.x) * aSide.x * ggPx / ggView * gl_Position.w;
        vNormal = normalize(-mvPosition.xyz);
      }`;

/** Ropes and cables as lines of constant minimum width on screen. */
function lineMesh(cabling, color, air) {
  const position = [], other = [], side = [], index = [];
  const piece = (a, b, width) => {
    const at = position.length / 3;
    for (const [p, q, s] of [[a, b, 1], [a, b, -1], [b, a, -1], [b, a, 1]]) {
      position.push(...p); other.push(...q); side.push(s, width);
    }
    index.push(at + 1, at + 3, at + 2, at + 1, at + 2, at);
  };
  for (const r of cabling.ropes) piece(r.top, r.foot, ROPE_W);
  for (const line of cabling.cables) for (let i = 0; i + 1 < line.length; i++) piece(line[i], line[i + 1], CABLE_W);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  const up = new Float32Array(position.length);
  for (let i = 1; i < up.length; i += 3) up[i] = 1;   // the shader lights a line as a round rope facing the eye
  g.setAttribute('normal', new THREE.Float32BufferAttribute(up, 3));
  g.setAttribute('aOther', new THREE.Float32BufferAttribute(other, 3));
  g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 2));
  g.setIndex(index);
  g.computeBoundingSphere();
  const uniforms = { ggView: { value: new THREE.Vector2(1120, 660) }, ggLine: { value: new THREE.Vector2(1.15, 0) }, ...air.uniforms };
  // Blended, with depth: a thin line mixes with what is behind it. The blend leaves the frame's
  // own alpha alone, so nothing behind the canvas can show through a faint line.
  const m = new THREE.MeshStandardMaterial({
    name: 'paint_bridge_line', color, roughness: .62, metalness: 0, side: THREE.DoubleSide, transparent: true, depthWrite: true,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'attribute vec3 aOther;\nattribute vec2 aSide;\nuniform vec2 ggView;\nuniform vec2 ggLine;\nvarying float vGgCover;\n'
      + shader.vertexShader.replace('#include <project_vertex>', LINE_VERTEX);
    const lit = shader.fragmentShader
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n      normal = normalize(vNormal);')
      .replace('#include <opaque_fragment>', air.mix + '\n      if (vGgCover < .15) discard;\n      gl_FragColor.a = vGgCover;');
    shader.fragmentShader = 'varying float vGgCover;\n' + air.pars + (air.fog ? air.fog(lit) : lit);
  };
  m.customProgramCacheKey = () => 'gg-line-v3';
  m.forceSinglePass = true; // (a line has no back: two passes were two programs for one picture)
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'gg-detail-lines';
  mesh.frustumCulled = false;
  mesh.userData.inTurn = true;
  mesh.userData.ggLineUniforms = uniforms;
  return mesh;
}

function solid(name, parts, material, withUv) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(parts.position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(parts.normal, 3));
  if (withUv) g.setAttribute('uv', new THREE.Float32BufferAttribute(parts.uv, 2));
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, material);
  mesh.name = name;
  return mesh;
}

/**
 * Add the detail to a loaded bridge model. `paint` is the model's span paint material and
 * `air` holds the shared haze uniforms and shader text from render.js (and optionally `fog`, which
 * rewrites the scene fog of a fragment shader, and `frame`, called once a frame before the lines draw).
 * Returns the counts for QA, or null when the model is not the expected one.
 */
export function addBridgeDetail(model, paint, air) {
  if (!model || model.userData.ggDetail) return model?.userData.ggDetail ?? null;
  let cableMesh = null, towerSteel = null;
  model.traverse((o) => {
    if (!o.isMesh) return;
    if (!cableMesh && (/^cables/.test(o.name) || o.parent?.name === 'cables')) cableMesh = o;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (!towerSteel && /^light_tower_flood/.test(m?.name ?? '')) towerSteel = m;
  });
  const position = cableMesh?.geometry.getAttribute('position');
  if (!position || !paint || !towerSteel) return null;
  const cabling = readCables(position);
  if (cabling.ropes.length < 100 || cabling.cables.some((c) => c.length < 20)) return null;
  const host = cableMesh.parent;

  const far = lineMesh(cabling, paint.color.clone(), air);
  const near = new THREE.Group();
  near.name = 'gg-detail-near';
  const bands = { position: [], normal: [], uv: [] };
  for (const r of cabling.ropes) pushBox(bands, r.top[0] - .62, r.top[0] + .62, r.top[1] - .5, r.top[1] + .72, r.top[2] - .3, r.top[2] + .3);
  const caps = saddleHousings();
  for (const k of ['position', 'normal', 'uv']) bands[k].push(...caps[k]);
  near.add(solid('gg-detail-bands', bands, paint, false));
  near.add(solid('gg-detail-tower-panels', towerPanels(), towerSteel, true));

  const eye = new THREE.Vector3(), size = new THREE.Vector2();
  far.onBeforeRender = (renderer, scene, camera) => {
    air.frame?.();
    renderer.getDrawingBufferSize(size);
    far.userData.ggLineUniforms.ggView.value.copy(size);
    host.worldToLocal(eye.setFromMatrixPosition(camera.matrixWorld));
    // Distance to the line between the two towers.
    const dz = eye.z - Math.max(TOWER_Z[1], Math.min(TOWER_Z[0], eye.z));
    near.visible = Math.hypot(eye.x, dz) < NEAR_M;
  };
  host.add(far, near);
  const triangles = (m) => m.geometry.index ? m.geometry.index.count / 3 : m.geometry.getAttribute('position').count / 3;
  model.userData.ggDetail = {
    ropes: cabling.ropes.length, cablePoints: cabling.cables.map((c) => c.length),
    farTriangles: triangles(far), nearTriangles: near.children.reduce((s, m) => s + triangles(m), 0), nearWithinM: NEAR_M,
  };
  return model.userData.ggDetail;
}
