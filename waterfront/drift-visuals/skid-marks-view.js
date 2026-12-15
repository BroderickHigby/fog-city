// Drift visuals: the rubber marks drawn (skid-marks.mjs lays them). One instanced draw of SKID.count flat
// quads, a ring (the oldest goes first). Each mark lies on the road along its own slope. Its birth time and
// strength ride in the instance colour (r: born, g: strength), so the pass-cull registry can compact the
// instances per view and they keep their data; the shader fades each one out over SKID.life seconds from one
// uniform (no per-frame write per mark). Dark rubber, not lit: rubber is dark in any light.
// The ends of each mark fade over SKID.overlap m, the length by which it overlaps the next one, in its optical
// depth: a mark's alpha a at a point that lies a share w into its end region is 1 - (1 - a)^w. Two marks that
// meet then cover their overlap with exactly the darkness of one (the shares add to 1), so a line has no
// darker seam and no gap at its joints, and its first and last ends come in soft (vehicle-effects, 2026-12-15).
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { cullStaticInstances } from '../../src/render/pass-cull.ts';
import { SKID, demoDrift } from './skid-marks.mjs';

/** A band of rubber: dark across its middle, soft at its two edges, fine lines along it from the tread. */
export function markTexture() {
  const c = globalThis.document?.createElement('canvas');
  if (!c) return null;
  c.width = 64; c.height = 8;
  const g = c.getContext('2d'), img = g.createImageData(64, 8);
  let seed = 41;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const grooves = Array.from({ length: 64 }, () => .78 + .22 * rnd());
  for (const at of [12, 23, 32, 41, 52]) { grooves[at] *= .55; grooves[at + 1] *= .7; }
  for (let x = 0; x < 64; x++) {
    const u = (x + .5) / 64, edge = Math.min(1, Math.min(u, 1 - u) / .16);
    const a = edge * edge * (3 - 2 * edge) * grooves[x];
    for (let y = 0; y < 8; y++) { const i = (y * 64 + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(a * 255); }
  }
  g.putImageData(img, 0, 0);
  const t = new T.CanvasTexture(c);
  t.anisotropy = roleAnisotropy('ground',4);
  return t;
}

export function createSkidMarksView(scene, registry = null) {
  const geo = new T.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2); // flat: x across, z along
  const now = { value: 0 };
  const material = new T.MeshBasicMaterial({ color: '#0a0a0b', map: markTexture(), transparent: true, opacity: .72, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  material.name = 'drift:skid-marks';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { fcSkidNow: now, fcSkidHold: { value: SKID.hold }, fcSkidLife: { value: SKID.life }, fcSkidPull: { value: SKID.pull }, fcSkidFeather: { value: SKID.overlap } });
    // (a decal's depth bias: each vertex pulled toward the camera, so the band shows over the drawn asphalt, junctions and paint)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float fcSkidPull;\nvarying float vFcSkidLen;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  { vec4 fcMv = mvPosition; fcMv.xyz *= max(0.0, 1.0 - fcSkidPull / max(length(fcMv.xyz), 0.5)); gl_Position = projectionMatrix * fcMv; }')
      // (the mark's length, m: the length of its instance matrix's along axis)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFcSkidLen = 1.0;\n#ifdef USE_INSTANCING\n  vFcSkidLen = length(instanceMatrix[2].xyz);\n#endif');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float fcSkidNow, fcSkidHold, fcSkidLife, fcSkidFeather;\nvarying float vFcSkidLen;')
      .replace('#include <color_fragment>', `#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
  float fcAge = fcSkidNow - vColor.r;
  diffuseColor.a *= vColor.g * (1.0 - smoothstep(fcSkidHold, fcSkidLife, fcAge)) * step(-0.05, fcAge);
#endif
#ifdef USE_MAP
  { float fcEnd = min(vMapUv.y, 1.0 - vMapUv.y) * vFcSkidLen;
    float fcW = smoothstep(0.0, fcSkidFeather, fcEnd);
    diffuseColor.a = 1.0 - pow(max(1.0 - clamp(diffuseColor.a, 0.0, 1.0), 1e-4), fcW); }
#endif`);
  };
  material.customProgramCacheKey = () => 'drift:skid-marks:3';
  const mesh = new T.InstancedMesh(geo, material, SKID.count);
  mesh.name = 'drift:skid-marks';
  mesh.renderOrder = 1;
  mesh.castShadow = mesh.receiveShadow = false;
  const zero = new T.Matrix4().makeScale(0, 0, 0), dead = new T.Color(-1e6, 0, 0);
  for (let i = 0; i < SKID.count; i++) { mesh.setMatrixAt(i, zero); mesh.setColorAt(i, dead); }
  scene?.add(mesh);
  const culled = registry ? cullStaticInstances(mesh, registry) : false;
  if (!culled) mesh.frustumCulled = false;
  const m = new T.Matrix4(), along = new T.Vector3(), across = new T.Vector3(), normal = new T.Vector3(), up = new T.Vector3(0, 1, 0), c = new T.Color();
  let at = 0, laid = 0;
  const view = {
    mesh,
    /** New marks (skid-marks.mjs layMarks) into the ring. */
    add(list) {
      for (const k of list) {
        along.set(k.ax, k.ay, k.az);
        across.crossVectors(up, along).normalize();
        normal.crossVectors(along, across).normalize();
        // (basis: x across the band, y the road's normal, z along it; scaled to width and length)
        m.set(across.x * k.width, normal.x, along.x * k.len, k.x,
          across.y * k.width, normal.y, along.y * k.len, k.y,
          across.z * k.width, normal.z, along.z * k.len, k.z,
          0, 0, 0, 1);
        mesh.setMatrixAt(at, m);
        mesh.setColorAt(at, c.setRGB(k.born, k.strength, 0));
        at = (at + 1) % SKID.count;
        laid++;
      }
      if (list.length) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; }
    },
    /** Per frame: the marks' clock (the same seconds `born` was given in). */
    frame(seconds) { now.value = seconds; },
    info: () => ({ laid, live: Math.min(laid, SKID.count), culled }),
  };
  // (?perf&skidDemo=x,y,z,heading: a drift's marks laid at once, for a review camera)
  view.add(demoDrift(globalThis.location?.search ?? ''));
  return view;
}
