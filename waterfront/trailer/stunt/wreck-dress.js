// The stunt layer's wreck dressing, render part (trailer only, &stunt=1; stunt test 1 verdict, wreck items 3 and 4).
// On Dax's own Riptide Spider (race.test({ daxSeat: true }).view), nothing else:
//  - damage that grows hit by hit (wreck-dress.mjs damageSchedule): scrapes to the primer and bare metal, dirt, and
//    dents pushed into the panels, by zone (the left side, the right side, the top, the front); a shader patch on his
//    own paint, carbon and black trim materials, in the model's own frame;
//  - the windscreen cracks and crazes at the first hard hit on a side or the roof, with a hole punched through it;
//  - a modelled underside: floor pan, centre tunnel, exhaust and silencers, heat shields, fuel tank, sump, the arms and
//    half shafts to each wheel, all dirty (the GLB's own underbody was one flat black plate);
//  - the model's own door mirrors (on the door tops, |x| 0.93 to 1.0, z -0.35 to -0.15) are cut away at the moment the
//    flying mirror leaves (wreck-debris.mjs). (Wreck test 2 added a second pair beside them, x 1.04, z -0.55: that pair,
//    lit without the sky in its clear coat, was the "bright glossy red" mirror of verdict note 1. It is gone.)
import * as T from 'three';
import { roleAnisotropy } from '../../look/texture-roles.mjs';

const PATCHED = new WeakSet();

/** The shared noise and zone code (GLSL): value noise, fbm, and the damage of a point in the model's frame. */
const NOISE = /* glsl */ `
float wdH(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float wdN(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wdH(i), wdH(i + vec3(1,0,0)), f.x), mix(wdH(i + vec3(0,1,0)), wdH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(wdH(i + vec3(0,0,1)), wdH(i + vec3(1,0,1)), f.x), mix(wdH(i + vec3(0,1,1)), wdH(i + vec3(1,1,1)), f.x), f.y), f.z); }
float wdF(vec3 p){ return .5 * wdN(p) + .25 * wdN(p * 2.03) + .125 * wdN(p * 4.01) + .0625 * wdN(p * 8.1); }
// the share of damage a point takes: (left, right, top, front) weights by where it sits and which way it faces
float wdZone(vec3 p, vec3 n, vec4 d){
  float left = d.x * smoothstep(.2, .7, -n.x) * smoothstep(.3, .75, -p.x);
  float right = d.y * smoothstep(.2, .7, n.x) * smoothstep(.3, .75, p.x);
  float top = d.z * smoothstep(.15, .6, n.y) * smoothstep(.45, .8, p.y);
  float front = d.w * smoothstep(-1.2, -2.2, p.z);
  return clamp(max(max(left, right), max(top, front)), 0.0, 1.0);
}`;

function patchBody(mat, U) {
  if (!mat || PATCHED.has(mat)) return;
  PATCHED.add(mat);
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
uniform mat4 wdInv; uniform vec4 wdDmg; varying vec3 wdP; varying vec3 wdNrm;
${NOISE}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{ vec3 mp = (wdInv * modelMatrix * vec4(transformed, 1.0)).xyz; vec3 mn = normalize(mat3(wdInv * modelMatrix) * objectNormal);
  float z = wdZone(mp, mn, wdDmg);
  // dents: the panel pushed in, in soft broad dips and a few sharper creases
  float dent = z * (.045 * smoothstep(.35, .75, wdF(mp * 2.2)) + .02 * smoothstep(.55, .8, wdN(mp * 7.0)));
  transformed -= objectNormal * dent;
  wdP = mp; wdNrm = mn; }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec4 wdDmg; uniform float wdDirt; uniform vec2 wdMir; varying vec3 wdP; varying vec3 wdNrm;
${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
// (a door mirror gone: the model's own housing and arm cut away on that side)
if (((wdP.x < -.935 && wdMir.x > .5) || (wdP.x > .935 && wdMir.y > .5)) && wdP.y > .76 && wdP.y < .97 && wdP.z > -.45 && wdP.z < -.08) discard;
float wdZ = wdZone(wdP, normalize(wdNrm), wdDmg);
// scrapes: streaks along the way the body slid (along the car's width on the top, along its length on the sides)
vec3 wdS = abs(wdNrm.y) > .5 ? vec3(wdP.x * 1.5, wdP.y, wdP.z * 30.0) : vec3(wdP.x, wdP.y * 30.0, wdP.z * 1.5);
// (streaks in patches: a patch mask at low frequency, the streaks inside it; more patches with more damage)
float wdPatch = smoothstep(.62 - .26 * wdZ, .7 - .26 * wdZ, wdF(wdP * 2.6 + 3.0)) * step(.02, wdZ);
// (final takes, verdict note 4, "pure white lines, like chalk": the width varies along and across, from hairlines to
// broad gouges; each mark goes through the clear coat to grey primer (light and dark) or on to bare metal, which is a
// metal (it reflects, it is not a white paint); the colours are linear, so a light grey is .17, not .5)
float wdWide = wdN(wdP * vec3(3.1, 3.1, 3.1) + 11.0);
float wdStr = wdF(wdS * 6.0);
float wdScr = wdPatch * smoothstep(.64 - .16 * wdWide, .69 - .13 * wdWide, wdStr);
float wdHalo = wdPatch * smoothstep(.5, .64, wdStr) * (1.0 - wdScr);
float wdLayer = wdN(wdS * 2.2 + 5.0);
float wdMet = wdScr * smoothstep(.52, .66, wdLayer) * smoothstep(.66, .74, wdStr + .08 * wdWide);
vec3 wdPrimer = mix(vec3(.075, .075, .072), vec3(.19, .185, .175), wdN(wdS * 5.0 + 2.0));
vec3 wdMetal = vec3(.56, .56, .58);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * .6 + vec3(.03, .025, .02), wdPatch * .4 * wdZ);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * .78 + .02, wdHalo * .6);
diffuseColor.rgb = mix(diffuseColor.rgb, wdPrimer, wdScr * .9);
diffuseColor.rgb = mix(diffuseColor.rgb, wdMetal, wdMet);
// dirt and road grime: low blotches and a film over the lower body, more with every hit
float wdD = wdDirt * (.35 + .65 * smoothstep(.35, .7, wdF(wdP * 3.1 + 7.0))) * (.55 + .45 * smoothstep(.9, .2, wdP.y));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.36, .31, .25), clamp(wdD * .6 + wdZ * .2, 0.0, .75));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, .82, clamp(wdScr + wdHalo * .5 + wdD * .8, 0.0, 1.0));
roughnessFactor = mix(roughnessFactor, .36, wdMet);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
metalnessFactor = mix(metalnessFactor, 1.0, wdMet);`);
    if (sh.fragmentShader.includes('#include <lights_physical_fragment>')) {
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
material.clearcoat *= 1.0 - clamp(wdScr + wdHalo * .6 + wdD, 0.0, 1.0);
#endif`);
    }
  };
  mat.customProgramCacheKey = () => 'wreck-dress-body';
  mat.needsUpdate = true;
}

/** The cracked windscreen: a web of cracks from two impact points, a milky craze, and a hole punched through. */
function crackTexture() {
  const W = 512, c = document.createElement('canvas');
  c.width = c.height = W;
  const g = c.getContext('2d');
  let s = 91;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.clearRect(0, 0, W, W);
  const web = (cx, cy, rays, reach) => {
    g.strokeStyle = 'rgba(255,255,255,.95)';
    const ends = [];
    for (let k = 0; k < rays; k++) {
      let a = (k / rays) * Math.PI * 2 + r() * .3, x = cx, y = cy, len = reach * (.5 + r() * .7);
      g.lineWidth = 2.2; g.beginPath(); g.moveTo(x, y);
      for (let d = 0; d < len; d += 14) { a += (r() - .5) * .35; x += Math.cos(a) * 14; y += Math.sin(a) * 14; g.lineTo(x, y); }
      g.stroke(); ends.push([cx, cy, a, len]);
    }
    // the rings between the rays
    for (let ring = 1; ring <= 4; ring++) {
      g.lineWidth = 1.4; g.beginPath();
      const rad = ring * reach * .17 * (.8 + r() * .4);
      for (let k = 0; k <= 36; k++) { const a = (k / 36) * Math.PI * 2, j = rad * (.85 + r() * .3); const x = cx + Math.cos(a) * j, y = cy + Math.sin(a) * j; k ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    }
    // the crushed centre
    g.fillStyle = 'rgba(255,255,255,.8)'; g.beginPath(); g.arc(cx, cy, reach * .07, 0, Math.PI * 2); g.fill();
  };
  web(W * .3, W * .35, 18, W * .55);
  web(W * .72, W * .6, 13, W * .4);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.NoColorSpace;
  tex.anisotropy = roleAnisotropy('prop',4);
  return tex;
}

function patchGlass(mat, U) {
  if (!mat || PATCHED.has(mat)) return;
  PATCHED.add(mat);
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 wdInv; varying vec3 wdP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nwdP = (wdInv * modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float wdGlass; uniform sampler2D wdCrack; varying vec3 wdP;
${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
if (wdGlass > .5) {
  // (the windscreen in the model's frame: x across -0.77..0.77, z back -1.51..0.02)
  vec2 wdUV = vec2((wdP.x + .8) / 1.6, (wdP.z + 1.55) / 1.6);
  float crack = texture2D(wdCrack, wdUV).r;
  float hole = smoothstep(.2, .14, length((wdUV - vec2(.3, .35)) * vec2(1.0, 1.3)) + .06 * wdN(wdP * 30.0));
  if (hole > .5) discard;
  float craze = .35 + .3 * wdN(wdP * 18.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .9, .92), clamp(crack * .9 + craze * .35, 0.0, 1.0));
  diffuseColor.a = clamp(max(diffuseColor.a, craze * .6) + crack * .85, 0.0, 1.0);
}`);
  };
  mat.customProgramCacheKey = () => 'wreck-dress-glass';
  mat.needsUpdate = true;
}

/** The underside, in the model's frame (y up from the road under the tyres, -z the front). */
function buildUnderside() {
  const g = new T.Group();
  g.name = 'wreck-dress-underside';
  const dirtTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d'); let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    x.fillStyle = '#c4c4c4'; x.fillRect(0, 0, 128, 128);
    for (let k = 0; k < 900; k++) { const v = 90 + r() * 120 | 0; x.fillStyle = `rgba(${v},${v * .92 | 0},${v * .8 | 0},.35)`; x.fillRect(r() * 128, r() * 128, 1 + r() * 5, 1 + r() * 3); }
    const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(3, 3); t.colorSpace = T.SRGBColorSpace; return t;
  })();
  const M = (color, rough, metal = 0, map = dirtTex) => new T.MeshStandardMaterial({ color, roughness: rough, metalness: metal, map });
  const pan = M(0x6e675e, .9, .15), tunnel = M(0x5c564f, .85, .25), rust = M(0x8f5d3a, .75, .35), shield = M(0xb8b4ac, .4, .8),
    black = M(0x2a2a2b, .7, 0), arm = M(0x505357, .55, .5), steel = M(0x8d9094, .35, .8);
  const box = (m, w, h, d, x, y, z) => { const o = new T.Mesh(new T.BoxGeometry(w, h, d), m); o.position.set(x, y, z); g.add(o); return o; };
  const rod = (m, r, a, b) => {
    const A = new T.Vector3(...a), B = new T.Vector3(...b), L = A.distanceTo(B);
    const o = new T.Mesh(new T.CylinderGeometry(r, r, L, 10), m);
    o.position.copy(A).add(B).multiplyScalar(.5); o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), B.clone().sub(A).normalize()); g.add(o); return o;
  };
  // floor pan with its ribs, between the axles; the sills along each side
  box(pan, 1.6, .02, 2.3, 0, .066, -.05);
  for (const z of [-.8, -.35, .1, .55]) box(pan, 1.5, .025, .06, 0, .05, z);
  for (const x of [-.82, .82]) box(tunnel, .14, .07, 2.4, x, .1, -.05);
  // the centre tunnel and the gearbox
  box(tunnel, .34, .1, 2.6, 0, .07, -.05);
  box(arm, .32, .2, .5, 0, .13, -.95);
  // the sump and front subframe
  box(arm, .5, .1, .45, 0, .1, -1.45);
  box(arm, 1.3, .06, .12, 0, .14, -1.1); box(arm, 1.3, .06, .12, 0, .14, -1.6);
  // the exhaust: two pipes down the tunnel, the cat, two silencers across the rear, the tips
  for (const x of [-.09, .09]) rod(rust, .032, [x, .025, -1.3], [x, .025, 1.1]);
  const cat = rod(rust, .07, [0, .03, -.75], [0, .03, -.35]); cat.scale.set(1.6, 1, 1);
  for (const x of [-.45, .45]) { const s = rod(rust, .11, [x - .25, .1, 1.5], [x + .25, .1, 1.5]); s.scale.set(1, 1, 1.4); rod(steel, .045, [x * .8, .12, 1.6], [x * .8, .16, 2.02]); }
  rod(rust, .03, [-.09, .05, 1.1], [-.45, .1, 1.45]); rod(rust, .03, [.09, .05, 1.1], [.45, .1, 1.45]);
  // heat shields over the pipes and the cat
  box(shield, .5, .012, 1.6, 0, .045, -.15);
  // the fuel tank, ahead of the rear axle, and its straps
  box(black, .95, .2, .42, 0, .16, .78);
  for (const z of [.66, .9]) box(steel, 1.0, .015, .04, 0, .055, z);
  // the differential and the half shafts to the rear hubs; the front and rear wishbones to each hub
  box(arm, .34, .22, .3, 0, .2, 1.33);
  for (const s of [-1, 1]) {
    rod(steel, .028, [s * .16, .22, 1.33], [s * .72, .355, 1.33]);
    for (const [hz, fz, bz, hy] of [[-1.33, -1.6, -1.1, .335], [1.33, 1.08, 1.58, .355]]) {
      rod(arm, .022, [s * .32, .15, fz], [s * .7, hy - .1, hz]);
      rod(arm, .022, [s * .32, .15, bz], [s * .7, hy - .1, hz]);
      rod(steel, .02, [s * .35, .28, hz + (hz < 0 ? .1 : -.1)], [s * .7, hy + .02, hz]); // (the track rod / toe link)
    }
    // the springs' lower seats and the anti-roll bar
    rod(arm, .018, [s * .55, .2, -1.55], [0, .2, -1.55]);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

/**
 * view: Dax's car view (race.test({ daxSeat: true }).view); schedule: damageSchedule(); mirrorsAt: [left t, right t]
 * (wreck-fx.js info().mirrorsAt). Returns { update(t), info() } or null when the car is not loaded.
 */
export function createWreckDress(view, { schedule, mirrorsAt = [null, null], glowOffAt = null }) {
  const root = view?.body;
  if (!root) return null;
  // the model's own frame: the GLB node 'body' (no transform of its own)
  let model = null;
  root.traverse((o) => { if (!model && o.name === 'body' && !o.isMesh) model = o; });
  if (!model) root.traverse((o) => { if (!model && o.name === 'body') model = o; });
  model ??= root;
  const U = { wdInv: { value: new T.Matrix4() }, wdDmg: { value: new T.Vector4() }, wdDirt: { value: 0 }, wdGlass: { value: 0 }, wdMir: { value: new T.Vector2() }, wdCrack: { value: crackTexture() } };
  let paint = null, bodyMats = 0, glassMats = 0;
  root.traverse((o) => {
    if (!o.isMesh || o.userData.smokePaint) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      const n = m?.name ?? '';
      if (/^(paint|carbon|trim_black|underbody|plastic)$/.test(n)) { patchBody(m, U); bodyMats++; if (n === 'paint') paint ??= m; }
      if (/glass/.test(n)) { m.transparent = true; patchGlass(m, U); glassMats++; }
      // (the GLB's flat black underbody plate: a dirty mid grey, so it shows its shape in the light)
      if (n === 'underbody' && !m.userData.wreckDress) { m.userData.wreckDress = true; m.color.set(0x524c46); m.roughness = .92; }
    }
  });
  const under = buildUnderside();
  model.add(under);
  const glow = view.lighting?.glow ?? null;
  const mirrors = [true, true];
  let last = null;
  return {
    update(t) {
      const d = schedule.at(t);
      model.updateWorldMatrix(true, false);
      U.wdInv.value.copy(model.matrixWorld).invert();
      U.wdDmg.value.set(d.left, d.right, d.top, d.front);
      U.wdDirt.value = d.dirt;
      U.wdGlass.value = d.glass;
      mirrors.forEach((m, i) => { mirrors[i] = mirrorsAt[i] === null || t < mirrorsAt[i]; });
      U.wdMir.value.set(mirrors[0] ? 0 : 1, mirrors[1] ? 0 : 1);
      // (his tail and stop lamps' flares, taxi-lighting/glow.js: their camera-facing flare is what read as a "bright glossy
      // red" mirror (near f264 to f330) and a "glowing" hubcap (near f360) as the car rolled; the lamps break with the kerb clip)
      if (glow && glowOffAt !== null) glow.visible = t < glowOffAt;
      last = d;
    },
    info: () => ({ bodyMats, glassMats, underside: under.children.length, damage: last && Object.fromEntries(Object.entries(last).map(([k, v]) => [k, +v.toFixed(2)])), mirrors: [...mirrors], lampGlow: glow ? glow.visible : null }),
  };
}
