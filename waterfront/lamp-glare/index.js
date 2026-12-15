// Roadside lamp glare (lamp-glare): one THREE.Points for the glare of every roadside lamp (the route's cobra heads, the
// Marina lanterns, the Ferry Building's twin pendants), and the eased turn-on of the roadside lamps' light. Rules, curves
// and shader: ./plan.mjs (spec: lamp-glare.spec-node.mjs).
//
//   const glare = createLampGlare(scene, { mast: n, lantern: n, ferry: 2 * n });  // slots per kind
//   glare.follow('mast', (slot) => { slot.set(i, x, y, z); slot.hide(i); });     // each render while lit
//   glare.onLight((light) => { ... });     // lampLight(fcNight) whenever the night value changes
//   glare.setWeather('dusk');              // at once, for a lamps id (before the first render; the specs)
//
// Each screen render (scene.onBeforeRender, chained) reads the shared night uniform: the levels follow the city's eased
// fcNight, so the lamps come on with the dusk instead of when the weather is picked. One draw while any lamp is lit,
// none by day. It replaces the cobra and lantern glare draws (one each), so the pendants' halo costs no draw.
import * as T from 'three';
import { fcUniforms } from '../../src/render/materials.ts';
import { HEAD_HALO } from '../night-lights/plan.mjs';
import { GLARE_KINDS, glareShaders, lampLight, lampsNight } from './plan.mjs';

/** An empty slot's height: far below the city (the vertex shader drops it). */
export const PARKED_Y = -1e5;

/** The glare material: additive, no depth write, fog in the shader (as the far heads). */
export function glareMaterial() {
  const { vertexShader, fragmentShader } = glareShaders();
  const kinds = Object.values(GLARE_KINDS).sort((a, b) => a.index - b.index);
  return new T.ShaderMaterial({
    name: 'roadside-lamp-glare',
    uniforms: {
      uLevel: { value: 0 }, uFog: { value: 0 }, uScale: { value: 600 },
      uHalo: { value: new T.Vector4(HEAD_HALO.angle, HEAD_HALO.lens, HEAD_HALO.scatter, HEAD_HALO.falloff) },
      // (three converts the display hex to the linear working colour)
      uColors: { value: kinds.map((k) => { const c = new T.Color(k.color); return new T.Vector3(c.r, c.g, c.b); }) },
      uKinds: { value: kinds.map((k) => new T.Vector4(k.core, k.strength, 0, 0)) },
    },
    vertexShader, fragmentShader,
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false,
  });
}

export function createLampGlare(scene, counts = {}) {
  const ranges = {};
  let total = 0;
  for (const kind of Object.keys(GLARE_KINDS)) {
    const n = Math.max(0, Math.floor(counts[kind] ?? 0));
    ranges[kind] = { start: total, count: n };
    total += n;
  }
  const slotsUsed = Math.max(1, total);
  const position = new T.BufferAttribute(new Float32Array(slotsUsed * 3), 3);
  position.setUsage(T.DynamicDrawUsage);
  for (let i = 0; i < slotsUsed; i++) position.setXYZ(i, 0, PARKED_Y, 0);
  // each slot's GLARE_KINDS index as 0, 0.5, 1 (one byte a slot, as the far heads' source)
  const kinds = new Uint8Array(slotsUsed);
  for (const [kind, { start, count }] of Object.entries(ranges)) kinds.fill(Math.round((255 * GLARE_KINDS[kind].index) / 2), start, start + count);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', position);
  geometry.setAttribute('kind', new T.BufferAttribute(kinds, 1, true));
  const material = glareMaterial();
  const points = new T.Points(geometry, material);
  points.name = 'waterfront-lamp-glare';
  points.frustumCulled = false;
  points.matrixAutoUpdate = false;
  points.visible = false;
  scene.add(points);

  const size = new T.Vector2();
  points.onBeforeRender = (renderer, drawn, camera) => {
    const u = material.uniforms;
    u.uFog.value = drawn?.fog?.isFogExp2 ? drawn.fog.density : 0;
    // pixels per unit at a distance of one, in the target being drawn (the screen, or the composer's or a reflection's)
    const target = renderer?.getRenderTarget?.() ?? null;
    const h = target ? target.height : renderer?.getDrawingBufferSize ? renderer.getDrawingBufferSize(size).y : 600;
    u.uScale.value = camera?.isPerspectiveCamera ? h / (2 * Math.tan((camera.fov * Math.PI) / 360)) : 600;
  };

  let dirty = false;
  const array = position.array;
  const slots = {};
  for (const [kind, { start, count }] of Object.entries(ranges)) {
    const set = (i, x, y, z) => {
      if (!(i >= 0 && i < count)) return;
      const o = (start + i) * 3, fx = Math.fround(x), fy = Math.fround(y), fz = Math.fround(z);
      if (array[o] !== fx || array[o + 1] !== fy || array[o + 2] !== fz) { array[o] = fx; array[o + 1] = fy; array[o + 2] = fz; dirty = true; }
    };
    slots[kind] = { count, set, hide: (i) => set(i, 0, PARKED_Y, 0) };
  }
  const followers = new Map(), listeners = [];
  /** Write every followed slot (and upload only what changed). */
  const follow = () => {
    for (const [kind, fn] of followers) fn(slots[kind]);
    if (dirty) { position.needsUpdate = true; dirty = false; }
  };

  let night = NaN, light = lampLight(0);
  const apply = (n) => {
    night = n;
    light = lampLight(n);
    material.uniforms.uLevel.value = light.glare;
    points.visible = total > 0 && light.glare > 1e-3;
    for (const fn of listeners) fn(light);
    if (points.visible) follow();
  };
  /** Once a render: the lamps' levels from the shared night uniform (eased by the city), and the sprites' places. */
  const tick = () => {
    const n = fcUniforms.fcNight.value;
    if (n !== night) apply(n);
    else if (points.visible) follow();
  };
  if (scene?.isScene) {
    // (chained: pass-cull and others keep theirs; cheap when nothing changed)
    const before = scene.onBeforeRender;
    scene.onBeforeRender = function (...args) { tick(); return before?.apply(this, args); };
  }

  return {
    points, material, ranges,
    /** Register the writer of a kind's slots: called each render while the glare is lit. */
    follow(kind, fn) { if (slots[kind]?.count) followers.set(kind, fn); if (points.visible) follow(); },
    /** Register a listener for the lamps' levels (lampLight); it gets the current levels at once. */
    onLight(fn) { listeners.push(fn); fn(light); },
    /** The lamps' current levels. */
    light: () => light,
    /** At once, for a lamps id ('clear', 'fog', 'dusk'); the next render eases from the night uniform again. */
    setWeather(id) { apply(lampsNight(id)); },
    tick,
  };
}
