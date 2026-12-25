// Night light for the Pier 39 entrance plaza: pole lanterns of the promenade's kind on the plaza
// (plan.mjs), a warm pool of light on the paving under each, a glare point at each lens, and the
// entrance shops' windows, nameboards and fascia lit from inside. No real-time light and no shadow:
// additive cards and an emissive term, all scaled by the shared night uniform fcNight
// (src/render/materials.ts), so it is off by day, partly on in fog and at dusk, and full at night.
//
//   import { attachPier39Night } from './pier39-night/index.js';
//   attachPier39Night(scene, { ground, assetRoot: CITY_ASSET_ROOT });   // after createPier39
//
// Returns { group, ready, info(), dispose() }.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { fcUniforms } from '../../src/render/materials.ts';
import { usedAt } from '../load-time/used-at.mjs';
import { LANTERN, SHOP_GLOW, lanternPlan } from './plan.mjs';

const SHOPS_NAME = 'Pier 39 entrance buildings';

/** Additive discs on the paving: bright under the lantern, gone at the rim. */
function poolMesh(spots, ground) {
  const pos = [], rim = [], idx = [], seg = 28, r = LANTERN.radius;
  for (const [x, z] of spots) {
    const base = pos.length / 3, y = ground(x, z) + 0.06;
    pos.push(x, y, z); rim.push(0);
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      pos.push(px, ground(px, pz) + 0.06, pz); rim.push(1);
      idx.push(base, base + 1 + ((i + 1) % seg), base + 1 + i);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('aRim', new T.Float32BufferAttribute(rim, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const m = new T.ShaderMaterial({
    name: 'pier39-night-pools',
    uniforms: { uColor: { value: new T.Color(LANTERN.pool).multiplyScalar(LANTERN.strength) }, fcNight: fcUniforms.fcNight },
    vertexShader: 'attribute float aRim; varying float vRim; void main() { vRim = aRim; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uColor; uniform float fcNight; varying float vRim;
      void main() { float k = 1.0 - smoothstep(0.0, 1.0, vRim); gl_FragColor = vec4(uColor * (k * k * fcNight), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
  });
  const mesh = new T.Mesh(g, m);
  mesh.name = 'pier39-night-pools';
  mesh.renderOrder = 4;
  return mesh;
}

/** One camera-facing glare point at each lens. */
function glarePoints(points) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(points.flat(), 3));
  g.computeBoundingSphere();
  const m = new T.ShaderMaterial({
    name: 'pier39-night-glare',
    uniforms: { uColor: { value: new T.Color('#ffe2b8') }, fcNight: fcUniforms.fcNight, uSize: { value: 1.6 } },
    vertexShader: `uniform float uSize; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = clamp(uSize * projectionMatrix[1][1] * 360.0 / -mv.z, 2.0, 96.0); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float fcNight;
      void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float v = exp(-r * r * 30.0) + 0.4 * exp(-r * r * 6.0) * max(0.0, 1.0 - r);
      gl_FragColor = vec4(uColor * v * fcNight, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false,
  });
  const pts = new T.Points(g, m);
  pts.name = 'pier39-night-glare';
  pts.renderOrder = 6;
  return pts;
}

/** Add fcNight-scaled light from inside to a lit material (its own colour times `k`). */
export function glowAtNight(material, k) {
  if (!material || material.userData.pier39Night) return false;
  material.userData.pier39Night = k;
  const before = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    shader.uniforms.fcNight = fcUniforms.fcNight;
    // (the share is a uniform, not a number in the text: the signs then share one program, and each new one stops the page)
    shader.uniforms.uShopGlow = { value: k };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float fcNight;\nuniform float uShopGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.86, 0.66) * fcNight * uShopGlow;');
  };
  material.customProgramCacheKey = () => (key ? key.call(material) : '') + '|pier39-night:glow';
  material.needsUpdate = true;
  return true;
}

export function attachPier39Night(scene, { ground = () => 0, assetRoot = '/', load = null } = {}) {
  const group = new T.Group();
  group.name = 'pier39-night';
  scene.add(group);
  const spots = lanternPlan();
  const pools = poolMesh(spots, ground);
  group.add(pools);
  const state = { lanterns: 0, shopsLit: 0, error: null, glare: null, meshes: [] };

  // The shop fronts (built by pier39/entrance-buildings.js before this runs; looked up by name).
  const shops = scene.getObjectByName(SHOPS_NAME);
  shops?.traverse((o) => {
    const k = SHOP_GLOW[o.name];
    if (o.isMesh && k && glowAtNight(o.material, k)) state.shopsLit++;
  });

  const loadModel = load ?? ((url) => new GLTFLoader().loadAsync(url).then((g) => g.scene));
  usedAt([LANTERN.model], spots.map(([x, z]) => [x, z]));
  const ready = loadModel(assetRoot + LANTERN.model).then((root) => {
    root.updateMatrixWorld(true);
    const parts = [];
    root.traverse((o) => { if (o.isMesh) parts.push(o); });
    const lens = parts.find((o) => /lens|light/i.test(o.name + (o.material?.name ?? '')));
    const lensY = lens ? new T.Box3().setFromObject(lens).getCenter(new T.Vector3()).y : LANTERN.lens;
    const pose = new T.Object3D();
    for (const part of parts) {
      const material = part.material.clone();
      if (/light/i.test(material.name)) {
        // the lens: dark by day, a warm lamp at night
        material.emissive = new T.Color('#ffd7a0');
        material.onBeforeCompile = (shader) => {
          shader.uniforms.fcNight = fcUniforms.fcNight;
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform float fcNight;')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance = emissive * fcNight * 2.2;');
        };
        material.customProgramCacheKey = () => 'pier39-night:lens';
      }
      const mesh = new T.InstancedMesh(part.geometry, material, spots.length);
      mesh.name = 'pier39-night-lantern:' + part.name;
      spots.forEach(([x, z], i) => {
        pose.position.set(x, ground(x, z), z);
        pose.rotation.set(0, (i % 2) * Math.PI / 2, 0);
        pose.updateMatrix();
        mesh.setMatrixAt(i, pose.matrix.clone().multiply(part.matrixWorld));
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      state.meshes.push(mesh);
    }
    state.glare = glarePoints(spots.map(([x, z]) => [x, ground(x, z) + lensY, z]));
    group.add(state.glare);
    state.lanterns = spots.length;
  }).catch((error) => { state.error = String(error?.message ?? error); });

  // Off by day: the cards are hidden while the night uniform is (nearly) zero.
  const night = () => fcUniforms.fcNight.value > 0.01;
  const tick = () => { const on = night(); pools.visible = on; if (state.glare) state.glare.visible = on; };
  scene.onBeforeRender = ((prev) => function (...args) { tick(); return prev?.apply(this, args); })(scene.onBeforeRender);
  tick();

  return {
    group,
    ready,
    info: () => ({ lanterns: state.lanterns, spots: spots.length, shopsLit: state.shopsLit, error: state.error, night: night() }),
    dispose() {
      group.removeFromParent();
      pools.geometry.dispose(); pools.material.dispose();
      if (state.glare) { state.glare.geometry.dispose(); state.glare.material.dispose(); }
      for (const m of state.meshes) { m.material.dispose(); m.dispose(); }
    },
  };
}
