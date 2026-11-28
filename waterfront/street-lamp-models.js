// High-detail street lamp models for the roadside batches (public/models/street/*.glb).
//
// The procedural lamp-fixtures geometry draws on the first frame and stays as the fallback. When the
// GLBs arrive, each whole-route batch switches to the textured LOD1 mesh, and a small near batch draws
// LOD0 for the lamps closest to the camera. The LOD1 copy of a near lamp is collapsed in the vertex
// shader (attribute lampHide), so instance indices, matrices, the fall animation (falling-lamps.js),
// the breakable-lamp ids and the mesh names never change. Near instances copy their matrices from the
// far batch every frame, so a toppling pole falls in either LOD.
//
// Night glare: a flat LED lens seen edge-on from the road is one pixel tall, so each lamp also gets a
// camera-facing additive point sprite at its lens (one THREE.Points per style, named
// waterfront-<style>-glare). It follows the emitter instance, so a fallen lamp loses it.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const LAMP_MODELS = { mast: 'models/street/lamp-cobra', lantern: 'models/street/lamp-marina-lantern' };
const NEAR = 10, NEAR_RANGE = 140;
const LENS_GLOW = { clear: 0, fog: 0.55, dusk: 1.0 };
const GLARE = { clear: 0, fog: 0.5, dusk: 0.8 }, GLARE_NIGHT = 0.95;
// sprite size in metres, colour, and how far below the lens centre the sprite sits
const GLARE_STYLE = { mast: [2.6, '#fff0d8', 0.07], lantern: [2.0, '#ffd9a6', 0] };

// Hot core, soft halo. A DataTexture, so it also builds outside a browser.
function glareTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2);
    const edge = Math.max(0, 1 - r);
    const v = Math.min(1, Math.exp(-r * r * 40) + 0.45 * Math.exp(-r * r * 7) * edge);
    data.set([255, 255, 255, Math.round(255 * v)], (y * size + x) * 4);
  }
  const texture = new T.DataTexture(data, size, size, T.RGBAFormat);
  texture.colorSpace = T.SRGBColorSpace;
  texture.magFilter = T.LinearFilter; texture.minFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function glareSprites(scene, style, count, lensGeometry) {
  const [size, color, drop] = GLARE_STYLE[style] ?? GLARE_STYLE.mast;
  lensGeometry.computeBoundingBox();
  const centre = lensGeometry.boundingBox.getCenter(new T.Vector3());
  centre.y -= drop;
  const geometry = new T.BufferGeometry();
  const position = new T.BufferAttribute(new Float32Array(count * 3), 3);
  position.setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position', position);
  const material = new T.PointsMaterial({ map: glareTexture(), size, sizeAttenuation: true, color, transparent: true,
    opacity: 0, depthWrite: false, blending: T.AdditiveBlending, fog: false });
  // keep a far lamp at least a few pixels wide, and a near one from filling the screen
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <logdepthbuf_vertex>',
      'gl_PointSize = clamp( gl_PointSize, 5.0, 150.0 );\n\t#include <logdepthbuf_vertex>');
  };
  material.customProgramCacheKey = () => 'street-lamp-glare';
  const sprites = new T.Points(geometry, material);
  sprites.name = `waterfront-${style}-glare`;
  sprites.frustumCulled = false;
  sprites.visible = false;
  scene.add(sprites);
  const matrix = new T.Matrix4(), at = new T.Vector3();
  // Follow the emitter instances: falling-lamps.js scales a fallen lamp's emitter to zero.
  sprites.follow = (emitter) => {
    for (let i = 0; i < count; i++) {
      emitter.getMatrixAt(i, matrix);
      const e = matrix.elements;
      if (e[0] === 0 && e[1] === 0 && e[2] === 0) position.setXYZ(i, 0, -1e5, 0);
      else { at.copy(centre).applyMatrix4(matrix); position.setXYZ(i, at.x, at.y, at.z); }
    }
    position.needsUpdate = true;
  };
  return sprites;
}

function parts(gltf) {
  gltf.scene.updateMatrixWorld(true);
  const out = {};
  gltf.scene.traverse((o) => {
    if (!o.isMesh || (o.name !== 'foot' && o.name !== 'lens')) return;
    const geometry = o.geometry.clone();
    geometry.applyMatrix4(o.matrixWorld);
    geometry.computeBoundingSphere();
    out[o.name] = { geometry, material: o.material };
  });
  if (!out.foot || !out.lens) throw new Error('lamp model needs meshes named foot and lens');
  return out;
}

// Collapse an instance to its origin when its lampHide flag is set (degenerate triangles draw nothing).
function hideable(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float lampHide;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tif ( lampHide > 0.5 ) transformed = vec3( 0.0 );');
  };
  material.customProgramCacheKey = () => 'street-lamp-hide';
  material.needsUpdate = true;
  return material;
}

function swap(mesh, geometry, material) {
  mesh.geometry = geometry;
  if (material) mesh.material = material;
  mesh.boundingSphere = null;
  mesh.boundingBox = null;
  mesh.computeBoundingSphere();
}

function install(scene, style, batch, hi, lo, state) {
  const { pole, head, emitter, points } = batch;
  const hide = new T.InstancedBufferAttribute(new Float32Array(pole.count), 1);
  hide.setUsage(T.DynamicDrawUsage);
  lo.foot.geometry.setAttribute('lampHide', hide);
  lo.lens.geometry.setAttribute('lampHide', hide);
  // Both LODs share one atlas: only the LOD0 materials (and so one copy of each texture) are used.
  const frame = hi.foot.material, lens = hi.lens.material;
  const farFrame = hideable(frame.clone()), farLens = hideable(lens.clone());
  // The additive emitter keeps its material object (setWeather and the specs address it by name);
  // it now samples the lens emission map in the model's own UVs.
  const glow = emitter.material;
  glow.map = lens.emissiveMap;
  glow.needsUpdate = true;
  const nearGlow = glow.clone();
  hideable(glow);
  const old = [pole.geometry, head.geometry];
  swap(pole, lo.foot.geometry, farFrame);
  swap(head, lo.lens.geometry, farLens);
  swap(emitter, lo.lens.geometry, null);
  for (const g of new Set(old)) g.dispose();
  const far = [pole, head, emitter];
  const near = [[hi.foot.geometry, frame, 'frames'], [hi.lens.geometry, lens, 'lenses'], [hi.lens.geometry, nearGlow, 'emitters']].map(([g, m, part]) => {
    const mesh = new T.InstancedMesh(g, m, NEAR);
    mesh.name = `waterfront-${style}-${part}-near`;
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    scene.add(mesh);
    return mesh;
  });
  const glare = glareSprites(scene, style, pole.count, lo.lens.geometry);
  const eye = new T.Vector3(), matrix = new T.Matrix4();
  // A small per-lamp tint (a stable hash of the lamp index): a row of lamps 29 m apart then does not read
  // as copies of one texture. Brightness 0.90 to 1.04, with a slight warm or cool lean.
  const tint = new T.Color();
  const tintOf = (index) => {
    const h = Math.sin(index * 127.1 + 311.7) * 43758.5453, f = h - Math.floor(h), k = 0.90 + 0.14 * f;
    return tint.setRGB(k * (1 + 0.03 * (f - 0.5)), k, k * (1 - 0.04 * (f - 0.5)));
  };
  for (let i = 0; i < pole.count; i++) pole.setColorAt(i, tintOf(i));
  if (pole.instanceColor) pole.instanceColor.needsUpdate = true;
  let chosen = [];
  pole.onBeforeRender = (renderer, _scene, camera) => {
    camera.getWorldPosition(eye);
    const ranked = [];
    for (let i = 0; i < points.length; i++) {
      const d = (points[i].x - eye.x) ** 2 + (points[i].z - eye.z) ** 2;
      if (d < NEAR_RANGE * NEAR_RANGE) ranked.push([d, i]);
    }
    ranked.sort((a, b) => a[0] - b[0]);
    const next = ranked.slice(0, NEAR).map((r) => r[1]);
    if (next.length !== chosen.length || next.some((i, k) => i !== chosen[k])) {
      for (const i of chosen) hide.array[i] = 0;
      for (const i of next) hide.array[i] = 1;
      hide.needsUpdate = true;
      chosen = next;
    }
    chosen.forEach((index, slot) => {
      far.forEach((mesh, k) => { mesh.getMatrixAt(index, matrix); near[k].setMatrixAt(slot, matrix); });
      near[0].setColorAt(slot, tintOf(index));
    });
    for (const mesh of near) { mesh.count = chosen.length; mesh.instanceMatrix.needsUpdate = true; }
    if (near[0].instanceColor) near[0].instanceColor.needsUpdate = true;
    if (glare.visible) glare.follow(emitter);
  };
  const lenses = [lens, farLens];
  const apply = (id) => {
    for (const m of lenses) m.emissiveIntensity = LENS_GLOW[id] ?? 1;
    nearGlow.opacity = glow.opacity;
    nearGlow.visible = glow.visible;
    glare.material.opacity = id in GLARE ? GLARE[id] : GLARE_NIGHT;
    glare.visible = glare.material.opacity > 0;
  };
  state.styles.push(apply);
  apply(state.weather);
}

// Starts loading at once; returns a controller whose setWeather can be called before the models arrive.
// `load(url)` resolves to a glTF result ({scene}); by default GLTFLoader, and nothing at all outside a
// browser, so the node specs keep the procedural fixtures unless they pass their own loader.
export function createLampModels(scene, root, batches, { load } = {}) {
  const state = { weather: 'clear', styles: [] };
  const controller = {
    ready: Promise.resolve(false),
    setWeather(id) { state.weather = id; for (const apply of state.styles) apply(id); },
  };
  if (!load) {
    if (typeof window === 'undefined') return controller;
    const loader = new GLTFLoader();
    load = (url) => loader.loadAsync(url);
  }
  controller.ready = Promise.all(Object.entries(batches).map(async ([style, batch]) => {
    if (!LAMP_MODELS[style] || !batch.points.length) return false;
    const base = root + LAMP_MODELS[style];
    try {
      const [hi, lo] = (await Promise.all([load(base + '.glb'), load(base + '_lod1.glb')])).map(parts);
      install(scene, style, batch, hi, lo, state);
      return true;
    } catch (error) {
      console.warn('Street lamp model unavailable; keeping the procedural fixture', style, error);
      return false;
    }
  }));
  return controller;
}
