// The heavy ray gun: raygun.glb (baked wear, dirt and scratches) with what a picture cannot hold: the blue fire in its chamber,
// the glass round it, and the drum that comes out. The origin is the right grip, -Z forward, metres.
import * as T from 'three';

const BORE = .118, FROM = -.136, TO = -.288, MIDDLE = (FROM + TO) / 2, LONG = FROM - TO;
const clamp = (x) => Math.max(0, Math.min(1, x)), soft = (x) => { const k = clamp(x); return k * k * (3 - 2 * k); };
/** How far the drum is out of the gun (0..1) at `t` of the change: out by .35, a new one in by .8. */
export const drumOut = (t) => (t === null ? 0 : t < .5 ? soft((t - .12) / .23) : soft((.8 - t) / .2));
/** The empty drum is thrown away and the hand fetches a full one: 0..1..0 while it is out. */
const away = (t) => (t === null ? 0 : Math.sin(Math.PI * clamp((t - .33) / .29)));
const OUT = new T.Vector3(0, -.19, .02), HIP = new T.Vector3(-.05, -.11, .06);

const FIRE = `varying vec2 vAt; varying vec3 vN, vV;
  void main() { vAt = uv; vec4 p = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }`;
const FIRE_LIGHT = `uniform float uPower, uTime; varying vec2 vAt; varying vec3 vN, vV;
  float wave(float x, float s) { return .5 + .5 * sin(x * 31. + s * 7.) * sin(x * 13. - s * 4.3); }
  void main() {
    float facing = clamp(abs(dot(normalize(vN), normalize(vV))), 0., 1.), end = smoothstep(0., .1, vAt.y) * smoothstep(1., .9, vAt.y);
    float ring = pow(.5 + .5 * cos(vAt.y * 6.2832 * 9.), 6.), run = wave(vAt.y, uTime) * wave(vAt.y * .7 + vAt.x, -uTime * 1.3);
    float core = pow(facing, 3.2), glow = pow(facing, 1.2);
    vec3 light = vec3(.01, .17, 1.) * glow * (.55 + .5 * run) + vec3(.10, .55, 1.) * ring * glow * .9 + vec3(.12, .42, .7) * core * (.3 + .6 * run);
    gl_FragColor = vec4(light * uPower, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // (it covers the orange rings behind it in the middle, or the two together would be white, and lets them glow at both ends)
    float cover = smoothstep(.10, .34, vAt.y) * smoothstep(.90, .66, vAt.y) * smoothstep(0., .35, facing);
    gl_FragColor = vec4(gl_FragColor.rgb * mix(end * .25, 1., cover), cover * .9);
  }`;

// The city's reflections are turned down to about a third (they are set for walls and roads), and worn steel shows nothing but
// what it reflects: at that strength it is a black shape. So the metal of the gun, and only the metal, takes the sky at its
// real strength; it still follows the hour, because the scene's own strength is multiplied. Paint and rubber stay as they are.
const SKY = 3.1, STEEL = 1.45;
// The blue fire lights the gun round it: a light that only this material knows, so that no light is added to the scene (that
// would build every material of the city again). It stands on the nearest point of the chamber's middle line.
const COIL_LIGHT = `
  { vec3 here = -vViewPosition, along = uCoilB - uCoilA, to = uCoilA + along * clamp(dot(here - uCoilA, along) / dot(along, along), 0., 1.) - here;
    float d2 = dot(to, to); IncidentLight coil; coil.direction = normalize(to); coil.visible = true;
    coil.color = vec3(.05, .26, 1.) * uCoil * .0052 / (d2 + .0012) * smoothstep(.34, .1, sqrt(d2));
    RE_Direct(coil, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    reflectedLight.directDiffuse += coil.color * clamp(dot(geometryNormal, coil.direction) * .8 + .2, 0., 1.) * .16; }`; // (soot and scratches scatter a little of it: polished steel alone would show it only as a glint)
function dressMetal(material, coil) {
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, coil);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uCoilA, uCoilB; uniform float uCoil;')
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
  // (behind the steel cap is the stock: black rubber, which the low sun must not turn into brass)
  float rubber = smoothstep(.283, .3, dot(-vViewPosition - uCoilA, normalize(uCoilA - uCoilB)));
  metalnessFactor *= 1. - .75 * rubber; diffuseColor.rgb = min(diffuseColor.rgb * mix(1., ${STEEL}, metalnessFactor) * (1. - .35 * rubber), vec3(1.));`)
      .replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>' + COIL_LIGHT)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n  radiance *= mix(1., ${SKY}, metalnessFactor);`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.directSpecular *= 1. - .8 * rubber;');
  };
  material.customProgramCacheKey = () => 'uprising:steel';
}

function haloMap() {
  const N = 64, px = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) { const r = Math.hypot(i % N - 31.5, Math.floor(i / N) - 31.5) / 32, k = Math.pow(Math.max(0, 1 - r), 2.2) * 255; px.set([k, k, k, 255], i * 4); }
  const map = new T.DataTexture(px, N, N); map.magFilter = T.LinearFilter; map.needsUpdate = true; return map;
}

/** model: the glTF's scene. Returns the same handles as createRayModel(), with the drum's. */
export function dressHeavy(model) {
  const shell = new T.Group(), glows = [], own = [];
  shell.add(model); model.updateMatrixWorld(true);
  const coil = { uCoilA: { value: new T.Vector3() }, uCoilB: { value: new T.Vector3() }, uCoil: { value: 0 } };
  const placeCoil = (renderer, scene, camera) => { for (const [u, z] of [[coil.uCoilA, FROM], [coil.uCoilB, TO]]) u.value.set(0, BORE, z).applyMatrix4(shell.matrixWorld).applyMatrix4(camera.matrixWorldInverse); };
  const muzzle = new T.Vector3(); model.getObjectByName('muzzle')?.getWorldPosition(muzzle);
  const cell = model.getObjectByName('cell'), home = cell.position.clone();
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.frustumCulled = false;
    const m = o.material; m.side = T.FrontSide;
    if (m.emissiveMap) { if (!glows.includes(m)) { m.userData.glow = m.emissiveIntensity; glows.push(m); } o.castShadow = false; } else { dressMetal(m, coil); o.onBeforeRender = placeCoil; }
    for (const map of [m.map, m.normalMap, m.roughnessMap]) if (map) map.anisotropy = 8;
  });
  // The fire: one tube, brightest where one looks through the most of it, with rings that stand and light that runs.
  const power = { value: 1 }, time = { value: 0 };
  const fire = new T.Mesh(new T.CylinderGeometry(.0435, .0435, LONG, 24, 1, true).rotateX(Math.PI / 2), new T.ShaderMaterial({ uniforms: { uPower: power, uTime: time }, vertexShader: FIRE, fragmentShader: FIRE_LIGHT, transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor }));
  const glass = new T.Mesh(new T.CylinderGeometry(.0495, .0495, LONG, 32, 1, true).rotateX(Math.PI / 2), new T.MeshStandardMaterial({ color: 0x0b1016, metalness: 0, roughness: .06, transparent: true, opacity: .16, depthWrite: false, envMapIntensity: 1.6 }));
  for (const [mesh, name, order] of [[fire, 'uprising:coil', 1], [glass, 'uprising:glass', 2]]) { mesh.position.set(0, BORE, MIDDLE); mesh.name = name; mesh.renderOrder = order; mesh.frustumCulled = false; shell.add(mesh); own.push(mesh); }
  // The light that spills out between the rails: seen from behind him, where the rings of the frame hide the tube itself.
  const halo = new T.Sprite(new T.SpriteMaterial({ map: haloMap(), color: 0x2f7dff, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
  halo.position.set(0, BORE, MIDDLE); halo.scale.setScalar(.27); halo.name = 'uprising:halo'; halo.renderOrder = 3; halo.frustumCulled = false; shell.add(halo);
  return {
    shell, muzzle,
    charge(energy) { power.value = .15 + 2.6 * energy; halo.material.opacity = .05 + .3 * energy; coil.uCoil.value = .1 + .9 * energy; time.value = (time.value + .016 + energy * .02) % 1000; for (const m of glows) m.emissiveIntensity = m.userData.glow * (.22 + 1.25 * energy); },
    /** The change of the drum, 0..1, or null. */
    change(t) { const k = drumOut(t); cell.position.copy(home).addScaledVector(OUT, k).addScaledVector(HIP, away(t)); cell.visible = !(t > .42 && t < .53); },
    /** The place of the drum's own origin (world). */
    cellAt(out) { cell.updateWorldMatrix(true, false); return out.setFromMatrixPosition(cell.matrixWorld); },
    dispose() { shell.removeFromParent(); halo.material.map.dispose(); halo.material.dispose(); for (const m of own) { m.geometry.dispose(); m.material.dispose(); } model.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); const m = o.material; for (const map of [m.map, m.normalMap, m.roughnessMap, m.emissiveMap]) map?.dispose(); m.dispose(); } }); },
  };
}
