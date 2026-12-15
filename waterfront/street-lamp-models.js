// High-detail street lamp models for the roadside batches (public/models/street/*.glb).
//
// The procedural lamp-fixtures geometry draws on the first frame and stays as the fallback. When the
// GLBs arrive, each whole-route batch switches to the textured LOD1 mesh, and a small near batch draws
// LOD0 for the lamps closest to the camera. The LOD1 copy of a near lamp is collapsed in the vertex
// shader (attribute lampHide), so instance indices, matrices, the fall animation (falling-lamps.js),
// the breakable-lamp ids and the mesh names never change. Near instances copy their matrices from the
// far batch every frame, so a toppling pole falls in either LOD.
//
// View culling (src/render/pass-cull.ts, when the scene has a screen render): the far batch keeps its
// instance indices for every reader and writer (getMatrixAt and setMatrixAt address a source copy by
// lamp index), but at each screen render it draws only the lamps in view that are not in the near
// batch, and the near batch only its lamps in view. Neither batch casts a shadow, so the colour view is
// the only test (without its top plane on a wet road), with a size rule: a lamp under half a pixel on
// screen is left out (the night glare sprites still mark far lamps).
//
// Sun shadows: frames and lenses of both batches receive the sun's shadow (a pole in a building's shade
// is not sunlit; receiveShadow is a uniform). A third, shadow-only batch (waterfront-<style>-shadow)
// casts: the LOD1 frame (pole, arm and head, about 550 triangles) of each lamp that can shade the view,
// in the sun's shadow pass only (splitCounts: no instance in any other pass, where three issues no
// draw for none; while it holds no lamp it is no shadow caster at all). It shares the far frames'
// geometry, material and instance colour (white), so its colour program is theirs and its shadow
// program is three's instanced depth one with an instance colour and a map, which the furniture kit's
// tinted props and the painted cars already use: no program of its own. Cost: at most one shadow draw
// a style while such lamps are in the sun's light box, none without shadows (Low). With view culling
// it holds the SHADOW_LAMPS nearest lamps in the light box whose shadow is at least INSTANCE_PX on
// screen (pass-cull.ts shadowPx); without, the SHADOW_LAMPS nearest within SHADOW_RANGE_M. It copies
// the far frames' poses, so a fallen lamp's shadow lies with it.
//
// Night glare: a flat LED lens seen edge-on from the road is one pixel tall, so each lamp also gets a
// camera-facing additive point sprite at its lens (one THREE.Points per style, named
// waterfront-<style>-glare). It follows the emitter instance, so a fallen lamp loses it.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { INSTANCE_GLOW_PX, INSTANCE_PX, colorInside, markRange, passCullFor, screenPx, shadowInside, shadowPx, splitCounts } from '../src/render/pass-cull.ts';

export const LAMP_MODELS = { mast: 'models/street/lamp-cobra', lantern: 'models/street/lamp-marina-lantern' };
const NEAR = 10, NEAR_RANGE = 140;
/** At most this many lamps of a style cast the sun's shadow at once (the sun's light box holds 10 to 30). */
export const SHADOW_LAMPS = 48;
/** Without view culling, the lamps this near the camera cast (the light box reaches about 100 m). */
export const SHADOW_RANGE_M = 130;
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

/**
 * Of `n` candidate lamps (indices in `list`, squared distances by lamp index in `d2`), the `cap` nearest,
 * moved to the front of `list` (in place); returns how many cast. Pure, for the spec.
 */
export function nearestLamps(list, n, d2, cap) {
  if (n <= cap) return n;
  list.subarray(0, n).sort((a, b) => d2[a] - d2[b]);
  return cap;
}

// The shadow-only batch (see the header). `far` is the far frames' batch, `lamps` its number of lamps:
// the caster shares its geometry, material and (with a white instance colour) its shader program.
function shadowCaster(scene, style, far, lamps) {
  const cap = Math.max(1, Math.min(SHADOW_LAMPS, lamps));
  const mesh = new T.InstancedMesh(far.geometry, far.material, cap);
  mesh.name = `waterfront-${style}-shadow`;
  // castShadow only while it holds lamps: with none it stays out of the shadow pass altogether
  mesh.castShadow = false;
  // as the far frames (the colour pass binds their program with no instance: no uniform to switch back)
  mesh.receiveShadow = true;
  // the lamps it holds are chosen for the sun's light box below; three's own test would use their union
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const white = new T.Color(1, 1, 1);
  for (let i = 0; i < cap; i++) mesh.setColorAt(i, white);
  mesh.count = 0;
  let casting = 0;
  splitCounts(mesh, () => 0, () => casting);
  scene.add(mesh);
  const list = new Int32Array(Math.max(1, lamps)), d2 = new Float64Array(Math.max(1, lamps)), matrix = new T.Matrix4();
  return {
    mesh, list, d2,
    /** Cast for the first `n` lamps of `list` (the nearest `cap` of them), in their far-batch poses. */
    cast(n) {
      const k = nearestLamps(list, n, d2, cap), dst = mesh.instanceMatrix.array;
      let changed = k !== casting;
      for (let p = 0; p < k; p++) {
        far.getMatrixAt(list[p], matrix);
        const e = matrix.elements;
        for (let j = 0; j < 16; j++) if (dst[p * 16 + j] !== e[j]) { changed = true; dst[p * 16 + j] = e[j]; }
      }
      if (changed && k) markRange(mesh.instanceMatrix, 0, k * 16);
      casting = k;
      mesh.castShadow = k > 0;
      return k;
    },
  };
}

function swap(mesh, geometry, material) {
  mesh.geometry = geometry;
  if (material) mesh.material = material;
  mesh.boundingSphere = null;
  mesh.boundingBox = null;
  mesh.computeBoundingSphere();
}

function install(scene, style, batch, hi, lo, state) {
  lo.foot.geometry.computeBoundingSphere(); lo.lens.geometry.computeBoundingSphere();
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
    mesh.receiveShadow = part !== 'emitters';
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    scene.add(mesh);
    return mesh;
  });
  pole.receiveShadow = head.receiveShadow = true;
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
  // (after the tint: the caster's program is the far frames' one, with an instance colour)
  const shadow = shadowCaster(scene, style, pole, points.length);
  let chosen = [];
  // The nearest lamps to the camera move to LOD0. Without view culling their LOD1 copies hide
  // (lampHide, by lamp index); with it they are left out of the far list instead.
  let culling = false;
  const selectNear = (camera) => {
    camera.getWorldPosition(eye);
    const ranked = [];
    for (let i = 0; i < points.length; i++) {
      const d = (points[i].x - eye.x) ** 2 + (points[i].z - eye.z) ** 2;
      if (d < NEAR_RANGE * NEAR_RANGE) ranked.push([d, i]);
    }
    ranked.sort((a, b) => a[0] - b[0]);
    const next = ranked.slice(0, NEAR).map((r) => r[1]);
    const changed = next.length !== chosen.length || next.some((i, k) => i !== chosen[k]);
    if (changed && !culling) {
      for (const i of chosen) hide.array[i] = 0;
      for (const i of next) hide.array[i] = 1;
    }
    if (changed) chosen = next;
    return changed;
  };
  // The near batch draws `list` (lamp indices), copying the far batch's poses so a toppling pole falls in either LOD.
  const writeNear = (list) => {
    list.forEach((index, slot) => {
      far.forEach((mesh, k) => { mesh.getMatrixAt(index, matrix); near[k].setMatrixAt(slot, matrix); });
      near[0].setColorAt(slot, tintOf(index));
    });
    for (const mesh of near) { mesh.count = list.length; mesh.instanceMatrix.needsUpdate = true; }
    if (near[0].instanceColor) near[0].instanceColor.needsUpdate = true;
  };
  pole.onBeforeRender = (renderer, _scene, camera) => {
    // With view culling the screen render's flush has done this already, for the screen camera.
    if (culling) return;
    if (selectNear(camera)) hide.needsUpdate = true;
    writeNear(chosen);
    // Without view culling the nearest lamps cast (for the next shadow pass: this one has run).
    let n = 0;
    for (let i = 0; i < points.length; i++) {
      const d = (points[i].x - eye.x) ** 2 + (points[i].z - eye.z) ** 2;
      if (d < SHADOW_RANGE_M * SHADOW_RANGE_M) { shadow.list[n++] = i; shadow.d2[i] = d; }
    }
    shadow.cast(n);
    if (glare.visible) glare.follow(emitter);
  };
  const passCull = scene.isScene ? passCullFor(scene) : null;
  if (passCull) {
    // At the first screen render: index-addressed source copies of the far batch (matrices, and the frames'
    // tints) take over getMatrixAt / setMatrixAt, and the meshes' own arrays hold the culled list from then on.
    const count = pole.count;
    let source = null, tints = null;
    const startCulling = () => {
      culling = true;
      source = far.map((mesh) => Float32Array.from(mesh.instanceMatrix.array.subarray(0, count * 16)));
      tints = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) tintOf(i).toArray(tints, i * 3);
      far.forEach((mesh, k) => {
        mesh.getMatrixAt = (index, out) => out.fromArray(source[k], index * 16);
        mesh.setMatrixAt = (index, m) => { m.toArray(source[k], index * 16); };
      });
      pole.getColorAt = (index, out) => out.fromArray(tints, index * 3);
      pole.setColorAt = (index, c) => { c.toArray(tints, index * 3); };
      // No drawn far copy is a near lamp, so none needs hiding.
      hide.array.fill(0);
      markRange(hide, 0, hide.array.length);
    };
    const foot = lo.foot.geometry.boundingSphere, lensBounds = lo.lens.geometry.boundingSphere;
    const reach = Math.max(foot.radius, foot.center.distanceTo(lensBounds.center) + lensBounds.radius);
    const centre = new T.Vector3(), held = new Int32Array(count);
    let heldCount = -1;
    const inView = (views, index) => {
      matrix.fromArray(source[0], index * 16);
      centre.copy(foot.center).applyMatrix4(matrix);
      const r = reach * matrix.getMaxScaleOnAxis();
      // In view, and not smaller on screen than a glowing instance's threshold (the lens and its glow share the list).
      return colorInside(views, centre.x, centre.y, centre.z, r) > 0 && screenPx(views, centre.x, centre.y, centre.z, r) >= INSTANCE_GLOW_PX;
    };
    // Scratch reused every frame (no garbage per frame): the near flags, the near and far lists.
    const isNear = new Uint8Array(count), list = new Int32Array(count), nearList = [];
    passCull.add({ flush(views) {
      if (!culling) startCulling();
      selectNear(views.camera);
      nearList.length = 0;
      for (const index of chosen) if (inView(views, index)) nearList.push(index);
      writeNear(nearList);
      // The far list: lamps in view outside the near batch. Rewritten in full (a few hundred matrices at most) when it changes or a lamp moved.
      for (const index of chosen) isNear[index] = 1;
      let n = 0, same = true;
      for (let i = 0; i < count; i++) if (!isNear[i] && inView(views, i)) { if (held[n] !== i) same = false; list[n++] = i; }
      for (const index of chosen) isNear[index] = 0;
      let moved = false;
      for (const mesh of far) if (mesh.userData.sourceVersion !== mesh.instanceMatrix.version) moved = true;
      if (moved || !same || n !== heldCount) {
        far.forEach((mesh, k) => {
          const dst = mesh.instanceMatrix.array, src = source[k];
          for (let p = 0; p < n; p++) dst.set(src.subarray(list[p] * 16, list[p] * 16 + 16), p * 16);
          markRange(mesh.instanceMatrix, 0, n * 16);
          mesh.userData.sourceVersion = mesh.instanceMatrix.version;
        });
        const colors = pole.instanceColor?.array;
        if (colors) { for (let p = 0; p < n; p++) colors.set(tints.subarray(list[p] * 3, list[p] * 3 + 3), p * 3); markRange(pole.instanceColor, 0, n * 3); }
        held.set(list.subarray(0, n));
        heldCount = n;
      }
      for (const mesh of far) mesh.count = n;
      // The casters: lamps in the sun's light box whose shadow is big enough to see (none without shadows).
      let s = 0;
      if (views.shadowMode !== 'none') for (let i = 0; i < count; i++) {
        matrix.fromArray(source[0], i * 16);
        centre.copy(foot.center).applyMatrix4(matrix);
        const r = reach * matrix.getMaxScaleOnAxis();
        if (shadowInside(views, centre.x, centre.y, centre.z, r) === 0 || shadowPx(views, centre.x, centre.y, centre.z, r) < INSTANCE_PX) continue;
        shadow.list[s++] = i;
        shadow.d2[i] = centre.distanceToSquared(views.eye);
      }
      shadow.cast(s);
      if (glare.visible) glare.follow(emitter);
    } });
  }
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
