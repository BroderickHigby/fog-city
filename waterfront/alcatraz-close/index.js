// Alcatraz close up: the detail a boat or a drone sees at 50 to 900 m (alcatraz-3, 2026-11-30).
//
// waterfront/art/landforms.js calls attachAlcatrazClose(mesh, uniforms) once. Nothing else is
// needed: on the landforms' first render the layer joins the scene, and each frame it shows or
// hides by the camera's distance and follows night and fog. What shows only within NEAR_M is made
// when somebody comes near, one step a frame (2026-12-24: its pictures took 0.25 s of a slow
// computer's first frame, for a start 4.3 km away).
//   - cellhouse fronts: recessed tall windows with steel sash and bars, pilasters, cornice,
//     weathered cream concrete (a few windows lit at night)
//   - the 1969 occupation words round the water tower: PEACE AND FREEDOM . WELCOME .
//     HOME OF THE FREE . INDIAN LAND
//   - the dock panel on Building 64: INDIANS WELCOME, the UNITED STATES PENITENTIARY board, INDIAN LAND
//   - surf where the bay meets the rock, western gulls circling and standing on the cliffs
//   - fog that wraps the island on fog days
//   ?alcatrazClose=0   the island as before this layer
//   window.__alcatrazClose.info()   parts, triangles, visibility
import * as T from 'three';
import { ALCATRAZ_CENTRE } from '../art/alcatraz.js';
import { cellhouseFacades, dockSign, towerBand, surfBand, seabirds, fogRing } from './parts.mjs';
import { concreteSteps, paintWindows, paintTowerWords, paintDockSign, paintPuff } from './paint.js';

const WHITE = new T.Color(1, 1, 1);
const NEAR_M = 950;      // facades, signs, birds: inside this distance from the island centre
const MAKE_M = 1700;     // and they are made from here on (no street is nearer than 1,780 m)
const SURF_M = 2600;
const FOG_M = 3200;

function param(name) {
  try { return new URLSearchParams(globalThis.location?.search ?? '').get(name); } catch { return null; }
}

function geometry(d) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(d.position, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(d.normal, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(d.uv, 2));
  g.setAttribute('color', new T.Float32BufferAttribute(d.color, 3));
  g.setIndex(d.index);
  g.computeBoundingSphere();
  return g;
}

function texture(canvas, { srgb = true, repeat = false, aniso = 8 } = {}) {
  const t = new T.CanvasTexture(canvas);
  if (srgb) t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = T.LinearMipmapLinearFilter;
  return t;
}

// Overlays sit 0.3 to 1.2 m proud of the far island's walls; pull them forward in depth too.
const PROUD = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 };

function surfMaterial() {
  return new T.ShaderMaterial({
    name: 'alcatraz-surf',
    transparent: true, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), uTime: { value: 0 }, uLight: { value: new T.Color(1, 1, 1) } },
    vertexShader: /* glsl */`
      #include <fog_pars_vertex>
      varying vec2 vUv; varying float vExp; varying vec2 vXZ;
      void main() {
        vUv = uv; vExp = color.r; vXZ = position.xz;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <fog_pars_fragment>
      uniform float uTime; uniform vec3 uLight;
      varying vec2 vUv; varying float vExp; varying vec2 vXZ;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float d = max(vUv.y, 0.0);                         // 0 at the waterline, 1 at the outer edge
        float along = vUv.x;
        // Swells run in toward the rock; each breaks into a white line, then a lace of foam.
        float wave = fract(d * (2.2 + vExp) + uTime * (.11 + .05 * vExp) + n2(vec2(along * .05, 0.0)) * 1.7);
        float line = smoothstep(.0, .06, wave) * (1.0 - smoothstep(.06, .32, wave));
        float lace = n2(vXZ * .55 + vec2(uTime * .3, -uTime * .2)) * n2(vXZ * 1.9 - uTime * .15);
        float edge = 1.0 - smoothstep(.04, .3, d + (lace - .5) * .12);   // the wash against the rock
        float foam = max(edge * (.75 + .25 * lace), line * (.35 + .65 * lace) * (1.0 - d * .8));
        foam *= (.55 + .45 * vExp) * (1.0 - smoothstep(.75, 1.0, d));
        foam = smoothstep(.12, .7, foam);
        gl_FragColor = vec4(uLight * vec3(.93, .95, .95), foam * .85);
        #include <fog_fragment>
      }`,
    vertexColors: true,
  });
}

function birdGeometry() {
  // A western gull: white body and head, grey mantle, black wing tips. Wings flap in the shader.
  const pos = [], col = [], idx = [], wing = [];
  const v = (x, y, z, c, w = 0) => { pos.push(x, y, z); col.push(...c); wing.push(w); return pos.length / 3 - 1; };
  const white = [.95, .95, .93], grey = [.55, .58, .6], black = [.08, .08, .09], bill = [.85, .7, .2];
  const nose = v(0, 0, -.42, bill), tail = v(0, .02, .38, white), top = v(0, .1, 0, white), bot = v(0, -.08, 0, white), l = v(-.09, 0, 0, white), r = v(.09, 0, 0, white);
  for (const [a, b] of [[top, l], [l, bot], [bot, r], [r, top]]) idx.push(nose, a, b, tail, b, a);
  for (const s of [-1, 1]) {
    const root0 = v(s * .07, .03, -.12, grey), root1 = v(s * .07, .03, .14, grey);
    const mid0 = v(s * .45, .03, -.1, grey, .5), mid1 = v(s * .45, .03, .16, grey, .5);
    const tip0 = v(s * .78, .02, .02, black, 1), tip1 = v(s * .72, .02, .2, black, 1);
    idx.push(root0, mid0, mid1, root0, mid1, root1, mid0, tip0, tip1, mid0, tip1, mid1);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setAttribute('aWing', new T.Float32BufferAttribute(wing, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function birdMaterial(clock) {
  const m = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uClock = clock;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aWing;\nattribute vec2 aFlap;\nuniform float uClock;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float beat = sin(uClock * (7.0 + aFlap.y) + aFlap.y * 13.0) * aFlap.x;
        transformed.y += beat * aWing * .55;
        transformed.x *= 1.0 - aWing * (1.0 - aFlap.x) * .78;   // perched: wings folded along the body`);
  };
  m.customProgramCacheKey = () => 'alcatraz-gull';
  return m;
}

/** The parts that show only within NEAR_M, in steps (air-perf/steps.mjs): added to `near`, named in `parts`. */
function* closeSteps(near, parts, clock) {
  // Cellhouse fronts.
  const concrete = yield* concreteSteps(), windows = paintWindows();
  yield;
  const wallMat = new T.MeshStandardMaterial({ map: texture(concrete.color, { repeat: true }), bumpMap: texture(concrete.bump, { srgb: false, repeat: true }), bumpScale: 1.4,
    roughness: .93, metalness: 0, vertexColors: true, ...PROUD });
  const glassMap = texture(windows.color, { aniso: 8 });
  const glassMat = new T.MeshStandardMaterial({ map: glassMap, roughness: .4, metalness: 0, ...PROUD });
  const litMat = new T.MeshStandardMaterial({ map: glassMap, emissiveMap: texture(windows.glow), emissive: new T.Color('#ff9f45'), emissiveIntensity: 0,
    roughness: .4, metalness: 0, ...PROUD });
  const f = cellhouseFacades();
  for (const [name, d, mat] of [['cellhouse-walls', f.wall, wallMat], ['cellhouse-glass', f.glass, glassMat], ['cellhouse-lit', f.lit, litMat]]) {
    const mesh = new T.Mesh(geometry(d), mat);
    mesh.name = name; mesh.receiveShadow = true;
    near.add(mesh); parts[name] = mesh;
  }
  yield;

  // The dock sign.
  const sign = dockSign();
  const signMat = new T.MeshStandardMaterial({ map: texture(paintDockSign()), roughness: .85, emissive: new T.Color('#ffe2b0'), emissiveIntensity: 0 });
  signMat.emissiveMap = signMat.map;
  const body = new T.Mesh(geometry(sign.body), new T.MeshStandardMaterial({ color: '#e7e4da', map: wallMat.map, roughness: .9, vertexColors: true }));
  const front = new T.Mesh(geometry(sign.front), signMat);
  body.name = 'dock-sign-body'; front.name = 'dock-sign';
  near.add(body, front); parts['dock-sign'] = front;
  yield;

  // The water tower words.
  const words = new T.Mesh(geometry(towerBand()), new T.MeshStandardMaterial({ map: texture(paintTowerWords()), transparent: false, alphaTest: .45, roughness: .8, ...PROUD }));
  words.name = 'water-tower-words';
  near.add(words); parts['water-tower-words'] = words;
  yield;

  // Gulls.
  const birds = seabirds(), total = birds.fly.length + birds.sit.length;
  const gulls = new T.InstancedMesh(birdGeometry(), birdMaterial(clock), total);
  const flap = new Float32Array(total * 2);
  birds.fly.forEach((b, k) => { flap[k * 2] = 1; flap[k * 2 + 1] = b.phase; });
  birds.sit.forEach((b, k) => { const i = birds.fly.length + k; flap[i * 2] = 0; flap[i * 2 + 1] = b.heading; });
  gulls.geometry.setAttribute('aFlap', new T.InstancedBufferAttribute(flap, 2));
  gulls.name = 'alcatraz-gulls'; gulls.frustumCulled = false;
  birds.sit.forEach((b, k) => {
    e.set(0, b.heading, 0); q.setFromEuler(e); s.setScalar(1.15); p.set(b.x, b.y + .12, b.z);
    gulls.setMatrixAt(birds.fly.length + k, m4.compose(p, q, s));
  });
  near.add(gulls); parts.gulls = gulls;
  return { litMat, signMat, birds, gulls };
}

const m4 = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), s = new T.Vector3(), p = new T.Vector3();

function buildLayer() {
  const root = new T.Group();
  root.name = 'alcatraz-close';
  const near = new T.Group(), parts = {}, clock = { value: 0 };
  root.add(near);

  // Surf.
  const surfMat = surfMaterial();
  const surf = new T.Mesh(geometry(surfBand()), surfMat);
  surf.name = 'alcatraz-surf'; surf.renderOrder = 1002;   // after the bay (1001)
  root.add(surf); parts.surf = surf;

  // Fog wrap.
  const puffTex = texture(paintPuff(), { aniso: 1 });
  const fogGroup = new T.Group(), puffs = fogRing();
  fogGroup.name = 'alcatraz-fog';
  const fogMat = new T.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, fog: false, opacity: 0, color: '#ffffff' });
  for (const pf of puffs) {
    const sp = new T.Sprite(fogMat);
    sp.scale.set(pf.w, pf.h, 1);
    sp.position.set(pf.x, pf.y + pf.h * .2, pf.z);
    sp.renderOrder = 1003;
    sp.userData = pf;
    fogGroup.add(sp);
  }
  root.add(fogGroup); parts.fog = fogGroup;

  const centre = new T.Vector3(ALCATRAZ_CENTRE[0], 20, ALCATRAZ_CENTRE[1]);
  let pinned = null, steps = null, made = false, close = null;
  const state = { visible: false, distance: Infinity, night: 0, fog: 0 };
  function update(camera, scene, uniforms) {
    const t = pinned ?? performance.now() / 1000;
    const dist = camera.position.distanceTo(centre);
    state.distance = dist;
    if (!made && dist < MAKE_M) {
      steps ??= closeSteps(near, parts, clock);
      // (a camera that is already close, after a jump or for a picture, gets all of it at once)
      let step;
      do step = steps.next(); while (!step.done && dist < NEAR_M);
      if (step.done) { made = true; close = step.value ?? null; }
    }
    near.visible = dist < NEAR_M;
    surf.visible = dist < SURF_M;
    const sun = uniforms?.uSunLight?.value, g = sun ? (sun.g ?? sun.y) : 1;
    const night = 1 - Math.min(1, Math.max(0, (g - .12) / .78));
    state.night = night;
    if (close) {
      close.litMat.emissiveIntensity = .75 * night;
      close.signMat.emissiveIntensity = .16 * night;  // the dock floodlight
    }
    surfMat.uniforms.uTime.value = t;
    surfMat.uniforms.uLight.value.setScalar(.35 + .65 * Math.min(1, g * 1.4));
    clock.value = t;
    if (near.visible && close) {
      const { birds, gulls } = close;
      birds.fly.forEach((b, k) => {
        // Circling at angle a: the nose (-z) points along the motion, banked into the turn.
        const a = b.phase + t * b.speed, yaw = b.speed > 0 ? Math.PI - a : -a;
        p.set(b.x + Math.cos(a) * b.radius, b.y + Math.sin(t * .3 + b.bob) * 2.5, b.z + Math.sin(a) * b.radius);
        e.set(0, yaw, -Math.sign(b.speed) * .3, 'YXZ'); q.setFromEuler(e); s.setScalar(1.2);
        gulls.setMatrixAt(k, m4.compose(p, q, s));
      });
      gulls.instanceMatrix.needsUpdate = true;
    }
    // Fog: only on fog days. The puffs drift slowly round the island and take the fog's colour.
    const density = scene.fog?.density ?? 0;
    const fog = Math.min(1, Math.max(0, (density - .0025) / .0035));
    state.fog = fog;
    fogGroup.visible = fog > .01 && dist < FOG_M;
    if (fogGroup.visible) {
      fogMat.opacity = .62 * fog;
      if (scene.fog?.color) fogMat.color.copy(scene.fog.color).lerp(WHITE, .25);
      for (const sp of fogGroup.children) {
        const pf = sp.userData, sway = Math.sin(t * .04 + pf.phase) * 14;
        sp.position.x = pf.x + sway; sp.position.z = pf.z + Math.cos(t * .03 + pf.phase) * 10;
      }
    }
    root.visible = dist < Math.max(SURF_M, FOG_M);
    state.visible = near.visible;
  }
  const info = () => {
    const tris = {};
    for (const [k, m] of Object.entries(parts)) {
      if (m.isGroup) { tris[k] = m.children.length * 2; continue; }
      const n = (m.geometry.index?.count ?? 0) / 3;
      tris[k] = m.isInstancedMesh ? n * m.count : n;
    }
    return { ...state, triangles: tris, total: Object.values(tris).reduce((a, b) => a + b, 0) };
  };
  return { root, update, info, pin: (seconds) => { pinned = seconds; } };
}

/** Hook the close layer to the landforms mesh. Returns null in Node or when switched off. */
export function attachAlcatrazClose(landMesh, uniforms) {
  if (typeof document === 'undefined' || param('alcatrazClose') === '0') return null;
  let layer = null, added = false;
  const before = landMesh.onBeforeRender;
  landMesh.onBeforeRender = function (renderer, scene, camera, ...rest) {
    before?.call(this, renderer, scene, camera, ...rest);
    // Cube cameras (the environment map) are square with a 90 degree view: skip them.
    if (camera.isPerspectiveCamera && camera.aspect === 1 && camera.fov === 90) return;
    if (!layer) {
      layer = buildLayer();
      globalThis.__alcatrazClose = { info: layer.info, setTime: layer.pin };
      const t = Number(param('alcatrazTime'));
      if (Number.isFinite(t) && param('alcatrazTime') !== null) layer.pin(t);
    }
    if (!added && scene?.isScene) { scene.add(layer.root); added = true; }
    layer.update(camera, scene, uniforms);
  };
  return true;
}
