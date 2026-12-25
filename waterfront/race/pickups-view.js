// Race Dax, milestone M3: the pickups drawn on the course (race plan 2.5). Owner, 2026-11-30: "change
// the icons during the race to be a NOS can". Each cell is a nitrous bottle of glossy anodised blue
// metal (gold cell: polished gold): a lathed body with a rounded shoulder and neck (24 sides), a white
// "NOS" label that wraps the body (twice round, so it shows as it turns), a chrome valve with a round
// gauge, a brass outlet with a short braided line, and a blue hand wheel on top. The metal reflects the
// scene's environment map (MeshStandardMaterial, metalness 0.9, roughness 0.25; the label is matt).
// Review 2026-11-30 (nitro-cans-2): the bottle stands at about roof height (its top 1.5 to 1.6 m over the
// road), not over the taxi. One InstancedMesh per type (two draws), under 900 triangles a bottle; the
// atlas and its roughness and metal map are canvases made at run time (no file).
// Seen from far: one more instanced draw for every cell, a thin soft vertical beam (additive, 6 m high,
// it fades as the chase camera comes within about 20 m of the car) and a soft glowing ring on the road
// that pulses slowly. The beam faces the camera in the vertex shader.
// A cell floats and turns slowly. A collected cell shoots up, spins and shrinks away in 0.3 s (fx.js
// adds the flash, the sparks and the vapour), and comes back with a short pop when it respawns.
import * as T from 'three';
import { soonDrawn } from '../air-perf/first-stretch.mjs';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cullStaticInstances, passCullFor } from '../../src/render/pass-cull.ts';
import { PICKUPS } from './pickups.mjs';

const HOVER = .9; // m: the instance origin over the road
const FLY = .3; // s of the collect effect
const POP = .25; // s of the respawn pop
const BOB = .05; // m: the slow float
const SPIN = Object.freeze({ boost: .75, gold: 1.05 }); // rad/s: a slow turn

/** The bottle's size (m). `foot` is its foot under the instance origin: foot 0.38 m and top 1.57 m over the road. */
export const BOTTLE = Object.freeze({ radius: .24, body: .8, shoulder: .17, neck: .065, neckTop: 1.0, valve: .11, wheel: .085, top: 1.19, foot: .38 - HOVER, sides: 24 });
/** The far cue: the beam (m) and when it fades near the camera (m from the camera); the ring (m). */
export const GLOW = Object.freeze({ beam: Object.freeze({ w: 1.1, h: 6 }), core: Object.freeze({ w: .35, alpha: .5 }), near: 12, far: 27, ring: 3.6, ringLift: .12, ringGain: .5, goldScale: 1.2, pulse: 2.4 });
/** The bottle's light (repair 2026-11-30). three r186 takes `scene.environmentIntensity` (0.34 by day, 0.10 at
 * night) in place of a material's envMapIntensity when the map comes from scene.environment, so the bottle sets
 * its own envMap: `env` at the day's intensity (`day`), scaled down with the scene's at night but not under
 * `floor`. `emissive`: the label's own light, so it reads at night. Switch: `env: 0` gives the scene's own value. */
export const BOTTLE_LIGHT = Object.freeze({ env: 1.25, day: .34, floor: .5, emissive: .3 });
/** The bottle's envMapIntensity for the scene's environmentIntensity `k`. */
export function bottleEnvIntensity(k, L = BOTTLE_LIGHT) {
  return Math.max(L.floor, L.env * Math.min(1, (k ?? L.day) / L.day));
}

// The atlas (u right, v up; the canvas is drawn with y down): the body wraps v .25..1; the strip
// under it holds solid swatches and the gauge face.
const SWATCH = Object.freeze({ chrome: [.125, .125], braid: [.625, .04], wheel: [.625, .125], brass: [.875, .06] });
const GAUGE = Object.freeze({ u0: .25, u1: .5, v0: 0, v1: .25 });
const BODY_V0 = .25;
const LABEL = Object.freeze({ x: 34, y: 50, w: 188, h: 100 });

/** The colour atlas, and its roughness (green) and metal (blue) map in the same layout. */
function atlas(kind) {
  const doc = globalThis.document;
  const c = doc?.createElement('canvas'), o = doc?.createElement('canvas');
  if (!c || !o) return { map: null, orm: null };
  c.width = o.width = 512; c.height = o.height = 256;
  const g = c.getContext('2d'), r = o.getContext('2d');
  const gold = kind === 'gold';
  const orm = (x, y, w, h, rough, metal) => { r.fillStyle = `rgb(255,${Math.round(rough * 255)},${Math.round(metal * 255)})`; r.fillRect(x, y, w, h); };
  // Body (canvas rows 0..192): the anodised paint, faintly brushed; a darker foot ring; a seam.
  g.fillStyle = gold ? '#e9b941' : '#2366dc'; g.fillRect(0, 0, 512, 192);
  for (let y = 0; y < 192; y += 3) { g.fillStyle = `rgba(${gold ? '255,240,200' : '200,225,255'},${(.03 + .03 * Math.sin(y * 1.7)).toFixed(3)})`; g.fillRect(0, y, 512, 1); }
  g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(0, 182, 512, 10); // the foot ring
  g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(0, 26, 512, 2); // a seam under the shoulder
  orm(0, 0, 512, 192, .25, .9);
  orm(0, 182, 512, 10, .4, .85);
  // The label, twice round: a white vinyl panel, "NOS" in heavy italic red with a dark edge, a rule.
  for (const x0 of [0, 256]) {
    const { x, y, w, h } = LABEL, lx = x0 + x;
    g.fillStyle = '#f4f6f9';
    g.beginPath(); g.roundRect(lx, y, w, h, 9); g.fill();
    g.fillStyle = gold ? '#7a4f00' : '#0d3fa8'; g.fillRect(lx + 10, y + h - 20, w - 20, 7);
    g.fillStyle = '#e8202a'; g.fillRect(lx + 10, y + 9, w - 20, 4);
    g.save();
    g.translate(lx + w / 2, y + 50);
    g.transform(1, 0, -.22, 1, 0, 0); // the italic lean
    g.font = '900 64px "Arial Black", "Helvetica Neue", Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round'; g.lineWidth = 8; g.strokeStyle = '#10131a'; g.strokeText('NOS', 0, 0);
    g.fillStyle = '#e8202a'; g.fillText('NOS', 0, 0);
    g.restore();
    orm(lx, y, w, h, .5, 0);
  }
  // Swatches (canvas rows 192..256): chrome, the gauge face, the hand wheel over the braided line, brass.
  g.fillStyle = '#eef1f4'; g.fillRect(0, 192, 128, 64); orm(0, 192, 128, 64, .12, 1);
  g.fillStyle = gold ? '#2366dc' : '#2f7bff'; g.fillRect(256, 192, 128, 40); orm(256, 192, 128, 40, .3, .85);
  g.fillStyle = '#9aa1aa'; g.fillRect(256, 232, 128, 24); orm(256, 232, 128, 24, .45, .8);
  g.fillStyle = '#d8aa45'; g.fillRect(384, 192, 128, 64); orm(384, 192, 128, 64, .22, 1);
  // The gauge face: a white dial, a dark rim, ticks, a red needle (128 x 64 of canvas: drawn round in it).
  orm(128, 192, 128, 64, .3, 0);
  g.save();
  g.translate(192, 224); g.scale(1, .5);
  g.fillStyle = '#16181c'; g.beginPath(); g.arc(0, 0, 62, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(0, 0, 50, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#16181c'; g.lineWidth = 5;
  for (let k = 0; k <= 6; k++) { const a = Math.PI * (.8 + k * 1.4 / 6); g.beginPath(); g.moveTo(Math.cos(a) * 36, Math.sin(a) * 36); g.lineTo(Math.cos(a) * 47, Math.sin(a) * 47); g.stroke(); }
  g.strokeStyle = '#e8202a'; g.lineWidth = 7; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(-.5) * 40, Math.sin(-.5) * 40); g.stroke();
  g.restore();
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace; map.anisotropy = 4;
  const ormMap = new T.CanvasTexture(o); // (linear data: green roughness, blue metal)
  return { map, orm: ormMap };
}

/** Every vertex of `geo` takes one atlas point (a solid swatch). */
function solid(geo, [u, v]) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v);
  return geo;
}

/** The lathe profile (radius, height from the foot): a rounded foot, the straight body, a round shoulder, the neck. */
function profile(B = BOTTLE) {
  const r = B.radius, pts = [[0, 0], [r * .8, 0], [r * .95, .012], [r, .045], [r, B.body]];
  // (the shoulder: a quarter ellipse from the body to the neck)
  const nr = B.neck + .012;
  for (const a of [.3, .62, .95, 1.27]) pts.push([nr + (r - nr) * Math.cos(a), B.body + B.shoulder * Math.sin(a)]);
  pts.push([nr, B.body + B.shoulder], [B.neck, B.body + B.shoulder + .025], [B.neck, B.neckTop]);
  return pts;
}

/** The bottle (foot at local y = BOTTLE.foot): body, valve, gauge, outlet and braided line, hand wheel. Smooth normals. */
export function bottleGeometry() {
  const B = BOTTLE, top = B.neckTop;
  const body = new T.LatheGeometry(profile().map(([x, y]) => new T.Vector2(x, y)), B.sides);
  {
    // (the atlas wraps the body by height: the label sits on the straight part)
    const pos = body.attributes.position, uv = body.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const y = pos.getY(i);
      uv.setXY(i, uv.getX(i), BODY_V0 + (1 - BODY_V0) * Math.min(1, y / (B.body + B.shoulder)) * .999);
    }
  }
  const parts = [body];
  // The valve block on the neck: chrome; the gauge on its front; the brass outlet to the side.
  const vy = top + B.valve / 2;
  parts.push(solid(new T.CylinderGeometry(.078, .078, B.valve, 12, 1).translate(0, vy, 0), SWATCH.chrome));
  parts.push(solid(new T.CylinderGeometry(.072, .072, .03, 14, 1).rotateX(Math.PI / 2).translate(0, vy, .09), SWATCH.chrome));
  const face = new T.CircleGeometry(.062, 14);
  {
    const uv = face.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, GAUGE.u0 + uv.getX(i) * (GAUGE.u1 - GAUGE.u0), GAUGE.v0 + uv.getY(i) * (GAUGE.v1 - GAUGE.v0));
  }
  parts.push(face.translate(0, vy, .106));
  parts.push(solid(new T.CylinderGeometry(.026, .026, .12, 8, 1, true).rotateZ(Math.PI / 2).translate(.13, vy - .01, 0), SWATCH.brass));
  // (the braided line: a short stub from the outlet, curving down the shoulder)
  const line = new T.CatmullRomCurve3([new T.Vector3(.18, vy - .01, 0), new T.Vector3(.26, vy - .04, 0), new T.Vector3(.3, vy - .14, .02), new T.Vector3(.31, vy - .26, .05)]);
  parts.push(solid(new T.TubeGeometry(line, 6, .026, 6, false), SWATCH.braid));
  // The hand wheel on top: a short spindle and a ribbed knob.
  parts.push(solid(new T.CylinderGeometry(.02, .02, .05, 6, 1, true).translate(0, top + B.valve + .025, 0), SWATCH.chrome));
  parts.push(solid(new T.CylinderGeometry(B.wheel, B.wheel, .035, 12, 1).translate(0, top + B.valve + .06, 0), SWATCH.wheel));
  parts.push(solid(new T.TorusGeometry(B.wheel, .016, 4, 12).rotateX(Math.PI / 2).translate(0, top + B.valve + .06, 0), SWATCH.wheel));
  const merged = mergeGeometries(parts);
  merged.translate(0, B.foot, 0);
  return merged;
}

function material(type) {
  const { map, orm } = atlas(type);
  // (metal that takes the scene's environment map; a faint glow so the label still reads at night)
  return new T.MeshStandardMaterial({ color: '#ffffff', map, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1,
    emissive: '#ffffff', emissiveMap: map, emissiveIntensity: BOTTLE_LIGHT.emissive, envMapIntensity: BOTTLE_LIGHT.env, side: T.DoubleSide });
}

/** The far cue's texture: the beam (u 0..0.5: soft across, bright at its foot, gone at its top) and the ring (u 0.5..1). */
function glowTexture() {
  const c = globalThis.document?.createElement('canvas');
  if (!c) return null;
  c.width = 256; c.height = 128;
  const g = c.getContext('2d'), img = g.createImageData(256, 128), d = img.data;
  for (let y = 0; y < 128; y++) for (let x = 0; x < 256; x++) {
    let a;
    if (x < 128) {
      const u = (x - 63.5) / 64, v = 1 - y / 127; // (v: 0 at the foot)
      const across = Math.exp(-(u * u) / .08) * .55 + Math.exp(-(u * u) / .012) * .6;
      a = x < 2 || x > 125 ? 0 : across * Math.pow(1 - v, 1.5) * Math.min(1, v / .03 + .2);
    } else {
      const r = Math.hypot(x - 191.5, y - 63.5) / 62;
      a = x < 130 || r >= 1 ? 0 : Math.exp(-((r - .74) ** 2) / .006) * .95 + Math.exp(-((r - .74) ** 2) / .05) * .3 + .1 * Math.max(0, 1 - r / .74);
    }
    const k = (y * 256 + x) * 4;
    d[k] = d[k + 1] = d[k + 2] = 255; d[k + 3] = Math.round(Math.min(1, a) * 255);
  }
  g.putImageData(img, 0, 0);
  return new T.CanvasTexture(c);
}
function glowGeometry() {
  const kind = (geo, k) => geo.setAttribute('aKind', new T.Float32BufferAttribute(new Float32Array(geo.attributes.position.count).fill(k), 1));
  const beam = new T.PlaneGeometry(GLOW.beam.w, GLOW.beam.h).translate(0, GLOW.beam.h / 2, 0);
  { const uv = beam.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * .5); }
  // (repair 2026-11-30: a narrow core of normal blending inside the beam, so it reads on a white fog sky)
  const core = new T.PlaneGeometry(GLOW.core.w, GLOW.beam.h).translate(0, GLOW.beam.h / 2, 0);
  { const uv = core.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * .5); }
  // (the ring 0.14 m over the road and tilted to its slope, so a hill does not cut it)
  const ring = new T.PlaneGeometry(GLOW.ring, GLOW.ring).rotateX(-Math.PI / 2).translate(0, GLOW.ringLift, 0);
  { const uv = ring.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, .5 + uv.getX(i) * .5); }
  return mergeGeometries([kind(beam, 1), kind(core, 2), kind(ring, 0)]);
}
/** Unlit; the beam turns to the camera, stays upright on a tilted cell and fades near it; the ring pulses.
 * One draw: premultiplied blending (ONE, ONE_MINUS_SRC_ALPHA), so the beam and ring add (alpha 0) and the
 * core lays its colour over the sky (alpha GLOW.core.alpha). */
function glowMaterial(uniforms) {
  const mat = new T.MeshBasicMaterial({ map: glowTexture(), transparent: true, blending: T.CustomBlending, blendEquation: T.AddEquation,
    blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneMinusSrcAlphaFactor,
    depthWrite: false, toneMapped: false, fog: false, side: T.DoubleSide, forceSinglePass: true }); // (light only: one pass and one program do)
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.uniforms.uCore = { value: GLOW.core.alpha };
    sh.vertexShader = 'attribute float aKind;\nuniform float uTime, uNear, uFar, uPulse, uRing;\nvarying float vGlow, vKind;\n' + sh.vertexShader.replace('#include <project_vertex>', `
      vec4 mvPosition;
      #ifdef USE_INSTANCING
        mat4 inst = instanceMatrix;
      #else
        mat4 inst = mat4(1.0);
      #endif
      vKind = aKind;
      if (aKind > .5) {
        mvPosition = modelViewMatrix * vec4(inst[3].xyz + vec3(0.0, transformed.y * length(inst[1].xyz), 0.0), 1.0);
        mvPosition.x += transformed.x * length(inst[0].xyz);
        vGlow = smoothstep(uNear, uFar, length(mvPosition.xyz));
      } else {
        mvPosition = modelViewMatrix * (inst * vec4(transformed, 1.0));
        vec3 w = (modelMatrix * inst[3]).xyz;
        vGlow = (.68 + .32 * sin(uTime * uPulse + w.x * .37 + w.z * .23)) * uRing;
      }
      gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = 'uniform float uCore;\nvarying float vGlow, vKind;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>
  float ga = gl_FragColor.a * vGlow;
  if (vKind > 1.5) { float ca = min(1.0, ga) * uCore; gl_FragColor = vec4(clamp(gl_FragColor.rgb * .55 + .1, 0.0, 1.0) * ca, ca); }
  else gl_FragColor = vec4(gl_FragColor.rgb * ga, 0.0);`);
  };
  mat.customProgramCacheKey = () => 'race-nos-glow-2';
  return mat;
}
/** Per type: the beam's and ring's colour (over 1: additive, it reads in full sun). */
const GLOW_COLOUR = Object.freeze({ boost: [.45, 1.0, 2.1], gold: [2.1, 1.55, .45] });

/** cells: from layoutPickups; ground(x, z). */
export function createPickupsView(scene, cells, ground) {
  const group = new T.Group();
  group.name = 'race:pickups';
  group.visible = false;
  scene.add(group);
  const registry = scene?.isScene ? passCullFor(scene) : null;
  const meshes = {};
  for (const type of Object.keys(PICKUPS.types)) {
    const list = cells.filter((c) => c.type === type);
    const mesh = new T.InstancedMesh(bottleGeometry(), material(type), Math.max(1, list.length));
    mesh.name = 'race:pickups:' + type;
    mesh.count = list.length;
    mesh.castShadow = false; mesh.receiveShadow = false;
    meshes[type] = { mesh, list, base: list.map((c) => new T.Vector3(c.x, ground(c.x, c.z) + HOVER, c.z)) };
    group.add(mesh);
  }
  const m = new T.Matrix4(), q = new T.Quaternion(), p = new T.Vector3(), sc = new T.Vector3(), up = new T.Vector3(0, 1, 0);
  const zero = new T.Matrix4().makeScale(0, 0, 0), col = new T.Color();
  // The far cue: one draw for every cell of both types (beam and ring), its own instance per cell.
  const uniforms = { uTime: { value: 0 }, uNear: { value: GLOW.near }, uFar: { value: GLOW.far }, uPulse: { value: GLOW.pulse }, uRing: { value: GLOW.ringGain } };
  // (each cell's tilt: the ground's slope from samples 1 m to each side)
  const slope = (x, z) => new T.Vector3((ground(x - 1, z) - ground(x + 1, z)) / 2, 1, (ground(x, z - 1) - ground(x, z + 1)) / 2).normalize();
  const glowCells = cells.map((c) => ({ id: c.id, type: c.type, x: c.x, y: ground(c.x, c.z) + .02, z: c.z, tilt: new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), slope(c.x, c.z)) }));
  const glow = new T.InstancedMesh(glowGeometry(), glowMaterial(uniforms), Math.max(1, glowCells.length));
  glow.name = 'race:pickups:glow';
  glow.castShadow = false; glow.receiveShadow = false; glow.renderOrder = 2;
  const glowShown = new Uint8Array(glowCells.length);
  const glowAt = new Map(glowCells.map((c, i) => [c.id, i]));
  const placeGlow = (i, show) => {
    const c = glowCells[i];
    glowShown[i] = show ? 1 : 0;
    if (!show) { glow.setMatrixAt(i, zero); return; }
    p.set(c.x, c.y, c.z); q.copy(c.tilt); sc.setScalar(c.type === 'gold' ? GLOW.goldScale : 1);
    glow.setMatrixAt(i, m.compose(p, q, sc));
  };
  glowCells.forEach((c, i) => { placeGlow(i, true); glow.setColorAt(i, col.setRGB(...(GLOW_COLOUR[c.type] ?? GLOW_COLOUR.boost))); });
  glow.count = glowCells.length;
  group.add(glow);
  soonDrawn(group);
  if (registry) cullStaticInstances(glow, registry);
  let culled = false;
  const gone = new Map(); // cell id -> seconds since it was collected
  const back = new Map(); // cell id -> seconds since it came back
  let seconds = 0;
  function place(entry, i, show, spin, lift = 0, scale = 1) {
    if (!show) { entry.mesh.setMatrixAt(i, zero); return; }
    const b = entry.base[i];
    q.setFromAxisAngle(up, spin);
    p.set(b.x, b.y + lift, b.z);
    sc.setScalar(scale);
    entry.mesh.setMatrixAt(i, m.compose(p, q, sc));
  }
  return {
    group, glow,
    /** Per drawn frame. `visible`: a race is on; `ready(id)`: the cell is there. */
    update(dt, visible, ready) {
      group.visible = visible;
      if (!visible) return;
      seconds += dt;
      uniforms.uTime.value = seconds;
      // (the bottle's own envMap, so its envMapIntensity counts; scaled with the scene's light)
      const env = scene?.environment ?? null;
      for (const { mesh } of Object.values(meshes)) {
        const mat = mesh.material;
        if (BOTTLE_LIGHT.env > 0) {
          if (mat.envMap !== env) { mat.envMap = env; mat.needsUpdate = true; }
          mat.envMapIntensity = bottleEnvIntensity(scene?.environmentIntensity);
        } else if (mat.envMap) { mat.envMap = null; mat.needsUpdate = true; }
      }
      for (const [type, entry] of Object.entries(meshes)) {
        const spinRate = SPIN[type] ?? SPIN.boost;
        entry.list.forEach((cell, i) => {
          const there = ready(cell.id);
          const gi = glowAt.get(cell.id);
          if (gi !== undefined && glowShown[gi] !== (there ? 1 : 0)) placeGlow(gi, there);
          const spin = seconds * spinRate + cell.id * .7;
          if (!there) {
            const t = gone.has(cell.id) ? gone.get(cell.id) + dt : FLY;
            gone.set(cell.id, t);
            back.delete(cell.id);
            // (the bottle shoots up, spins fast and shrinks away)
            if (t < FLY) { const f = t / FLY; place(entry, i, true, spin + f * 9, f * 1.4, (1 + .35 * f) * (1 - f * f)); }
            else place(entry, i, false);
            return;
          }
          let scale = 1;
          if (gone.has(cell.id)) { gone.delete(cell.id); back.set(cell.id, 0); }
          if (back.has(cell.id)) {
            const t = back.get(cell.id) + dt;
            if (t >= POP) back.delete(cell.id); else back.set(cell.id, t);
            const f = Math.min(1, t / POP);
            scale = f < .7 ? f / .7 * 1.15 : 1.15 - .15 * (f - .7) / .3;
          }
          // (it floats: a slow bob)
          place(entry, i, true, spin, Math.sin(seconds * 1.7 + cell.id) * BOB, scale);
        });
        if (!culled) entry.mesh.instanceMatrix.needsUpdate = true;
      }
      if (!culled && registry) {
        // (the pass culling takes the meshes once their first matrices are in)
        for (const entry of Object.values(meshes)) cullStaticInstances(entry.mesh, registry);
        culled = true;
      }
    },
    /** A cell was just collected: the fly-up starts now. */
    collected(id) { gone.set(id, 0); },
    info: () => ({ visible: group.visible, boost: meshes.boost.list.length, gold: meshes.gold.list.length,
      triangles: (meshes.boost.mesh.geometry.index?.count ?? meshes.boost.mesh.geometry.attributes.position.count) / 3, model: 'nos-bottle-metal',
      top: +(BOTTLE.foot + HOVER + BOTTLE.top).toFixed(2), glow: glowShown.reduce((a, b) => a + b, 0) }),
  };
}
