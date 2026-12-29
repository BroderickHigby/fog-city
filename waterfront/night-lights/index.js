// Night lights for the city: floodlit landmarks, street-light pools and lamp heads on every
// street, a soft wash on the Maritime Museum lettering, and a faint sky glow over downtown.
// Close street lighting lands on the road materials. Distant cards, glows and
// landmark washes share their night level with the street via fcNight
// (src/render/materials.ts), so it needs no weather hook: off by day, partly on in fog, on at
// dusk and full at night.
//
//   import { attachNightLights } from './night-lights/index.js';
//   attachNightLights(scene, { roads });          // once, after the city loads
//
// Returns { info(), dispose() }. Data and pure rules: ./plan.mjs (spec: plan.spec-node.mjs).
import * as T from 'three';
import { fcUniforms } from '../../src/render/materials.ts';
import { FLOODLIT, LAMP_CELL, LAMP_HEIGHT, LAMP_REACH, lampPlan, nightLevel, duskShare, DUSK_HAZE } from './plan.mjs';
import { LETTER_ENDS, LETTERING, endPoint } from '../aquatic-park/lettering.js';
import { SHOREFRONT_Y } from '../aquatic-park/site.mjs';
import { AIR_LITE } from '../air-perf/lite.js';

const POOL_RANGE = 1100, HEAD_RANGE = 7000;
/** The pool on the road (radius, m) and the cone of light under each lamp head (width at the head and at the road, m). */
// POOL_LIFT: how far over the fitted road the pool lies. It was 0.3 m everywhere, so the light was drawn over the
// lower third of every wheel and cars looked sunk into the road (owner, 2026-12-04: "fix the tires being under the
// asphalt"). An unfitted pool keeps 0.3 m: its height is only a guess between the street's ends.
export const POOL_LIFT = 0.2; // (the drawn road stands 0.157 m over the ground mesh: 4 cm clear of it)
export const POOL_RADIUS = 15, POOL_ACROSS = 8.5, CONE_TOP = 0.7, CONE_FOOT = 7;
// landmarks stream in and out: look for new copies often at first, then now and then (milliseconds)
const SCAN_FAST = 1500, SCAN_SLOW = 6000, FAST_FOR = 90000;
const DOWNTOWN = new T.Vector3(-420, 0, 420), DOWNTOWN_RADIUS = 1400;

const lin = (hex) => new T.Color(hex); // three converts sRGB hex to linear working colour

// fog fade shared by every card: the scene's exp2 fog, in the shader as exp(-(d*density)^2)
const FADE = /* glsl */ `
uniform float uFog;
float nlFade(vec3 wp) { float d = length(wp - cameraPosition) * uFog; return exp(-d * d); }
`;
const OUT = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;

/** Up to 8 band heights for a flood (unused slots far above any landmark). */
export function bandArray(bands = []) {
  const out = new Array(8).fill(1e6);
  (bands ?? []).slice(0, 8).forEach((b, i) => { out[i] = b; });
  return out;
}

/**
 * air-perf 2: the primitives of one landmark part (a split glTF mesh) as one geometry in the part's own space,
 * positions and normals as floats (the build's models carry quantized attributes), for one flood draw.
 */
export function mergedFloodGeometry(unit, prims) {
  unit.updateWorldMatrix(true, false);
  const inv = new T.Matrix4().copy(unit.matrixWorld).invert(), rel = new T.Matrix4(), nrm = new T.Matrix3(), v = new T.Vector3();
  const withNormals = prims.every((o) => o.geometry.attributes.normal);
  let vertices = 0, indices = 0;
  for (const o of prims) { const g = o.geometry; vertices += g.attributes.position.count; indices += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(vertices * 3), nor = withNormals ? new Float32Array(vertices * 3) : null;
  const index = new (vertices > 65535 ? Uint32Array : Uint16Array)(indices);
  let vb = 0, ib = 0;
  for (const o of prims) {
    o.updateWorldMatrix(true, false);
    rel.multiplyMatrices(inv, o.matrixWorld); nrm.getNormalMatrix(rel);
    const g = o.geometry, p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(rel); pos.set([v.x, v.y, v.z], (vb + i) * 3);
      if (nor) { v.fromBufferAttribute(n, i).applyMatrix3(nrm).normalize(); nor.set([v.x, v.y, v.z], (vb + i) * 3); }
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) index[ib + i] = g.index.getX(i) + vb;
    else for (let i = 0; i < p.count; i++) index[ib + i] = vb + i;
    ib += g.index ? g.index.count : p.count; vb += p.count;
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(pos, 3));
  if (nor) out.setAttribute('normal', new T.BufferAttribute(nor, 3));
  out.setIndex(new T.BufferAttribute(index, 1));
  out.computeBoundingSphere();
  return out;
}

function floodMaterial(spec, base, top, shared) {
  return new T.ShaderMaterial({
    name: 'night-flood-' + spec.id,
    uniforms: { uColor: { value: lin(spec.color).multiplyScalar(spec.strength) }, uLevel: shared.level, uFog: shared.fog,
      uRange: { value: new T.Vector2(base, Math.max(top, base + 1)) }, uFoot: { value: spec.foot }, uCrown: { value: spec.crown },
      uSparkle: { value: spec.sparkle ?? 0 }, uTime: fcUniforms.fcTime,
      // stage bands (ferry-bridge-look): ledges in metres above the unit's foot, each lighting the stage above it
      uBands: { value: bandArray(spec.bands) }, uBandCount: { value: Math.min(8, spec.bands?.length ?? 0) },
      uBandLow: { value: spec.bandLow ?? 1 }, uBandLength: { value: spec.bandLength ?? 4 },
      // dusk (retakes-v1): the flood's share of its night strength (and its colour) while the sky still lights the stone
      uDark: shared.dark, uDusk: { value: spec.dusk ?? 1 },
      // (dusk-tower) the share through the lit dusk haze (`duskFar`), by the same fog amount the surfaces get
      uDuskFar: { value: spec.duskFar ?? spec.dusk ?? 1 }, uHaze: { value: new T.Vector2(DUSK_HAZE[0], DUSK_HAZE[1]) }, uFogParams: fcUniforms.fcFogParams,
      uDuskTint: { value: spec.duskColor ? lin(spec.duskColor).multiply(new T.Color(1 / Math.max(lin(spec.color).r, 1e-3), 1 / Math.max(lin(spec.color).g, 1e-3), 1 / Math.max(lin(spec.color).b, 1e-3))) : new T.Color(1, 1, 1) } },
    vertexShader: /* glsl */ `
      varying vec3 vWorld; varying vec3 vNormal; varying float vH;
      uniform vec2 uRange;
      void main() {
        vec3 p = position;
        #ifdef HAS_NORMAL
          vNormal = normalize(mat3(modelMatrix) * normal);
          p += normal * 0.04;               // a hair outside the surface: wins the depth test
        #else
          vNormal = vec3(0.0);
        #endif
        vec4 w = modelMatrix * vec4(p, 1.0);
        vH = clamp((w.y - uRange.x) / (uRange.y - uRange.x), 0.0, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: FADE + /* glsl */ `
      uniform vec3 uColor; uniform float uLevel, uFoot, uCrown, uSparkle, uTime;
      uniform float uBands[8]; uniform int uBandCount; uniform float uBandLow, uBandLength; uniform vec2 uRange;
      uniform float uDark, uDusk, uDuskFar; uniform vec3 uDuskTint; uniform vec2 uHaze; uniform vec4 uFogParams;
      // the fog amount from the camera to wp (src/render/materials.ts fcFogAmount, its exp2 branch; uFog is the density)
      float nlHaze(vec3 wp) {
        vec3 rel = wp - cameraPosition; float dist = length(rel);
        float b = uFogParams.x, t = b * rel.y;
        float base = uFog * exp(-clamp(b * (cameraPosition.y - uFogParams.y), -20.0, 20.0));
        float optical = abs(t) > 1e-4 ? base * (1.0 - exp(-t)) / t * dist : base * dist;
        float dk = dist * uFogParams.w;
        return 1.0 - exp(-max(optical + dk * dk, 0.0));
      }
      varying vec3 vWorld; varying vec3 vNormal; varying float vH;
      void main() {
        float k = mix(uFoot, uCrown, smoothstep(0.0, 1.0, vH));
        if (uBandCount > 0) {
          float above = vWorld.y - uRange.x, foot = 0.0;
          for (int i = 0; i < 8; i++) { if (i < uBandCount && uBands[i] <= above) foot = uBands[i]; }
          k *= mix(uBandLow, 1.0, exp(-(above - foot) / uBandLength));
        }
        vec3 v = normalize(cameraPosition - vWorld);
        float facing = 1.0;
        if (dot(vNormal, vNormal) > 0.5) {
          float nv = abs(dot(vNormal, v));
          facing = 0.35 + 0.65 * nv;        // round forms read round: bright face, dim limbs
          facing *= 1.0 - 0.45 * max(vNormal.y, 0.0); // floods aim up: tops of ledges stay darker
        }
        float s = 1.0;
        if (uSparkle > 0.0) {
          float wave = sin(vWorld.x * 0.045 - vWorld.z * 0.038 + uTime * 1.3) * 0.5 + 0.5;
          float grain = fract(sin(dot(floor(vWorld * 0.9), vec3(12.99, 78.23, 37.71))) * 43758.5);
          s = 0.35 + 0.65 * wave * (0.55 + 0.45 * grain);
        }
        float share = uDark > 0.999 ? 1.0 : mix(uDusk, uDuskFar, smoothstep(uHaze.x, uHaze.y, nlHaze(vWorld)));
        vec3 dusk = mix(uDuskTint * share, vec3(1.0), uDark);
        gl_FragColor = vec4(uColor * dusk * (uLevel * k * facing * s * nlFade(vWorld)), 1.0);
        ${OUT}
      }`,
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false,
    // the wash sits on the landmark's own surface: pull it toward the camera so it never loses the depth test
    // (without this, far or layered surfaces showed dark blotches: City Hall's dome, 2026-11-30)
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8, depthFunc: T.LessEqualDepth,
    defines: {},
  });
}

function poolMaterial(shared) {
  return new T.ShaderMaterial({
    name: 'night-street-pools',
    uniforms: { uColor: { value: lin('#ffc98a').multiplyScalar(0.7) }, uLevel: shared.level, uFog: shared.fog },
    vertexShader: /* glsl */ `
      attribute vec3 corner; varying vec3 vC; varying vec3 vWorld;
      void main() { vC = corner; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: FADE + /* glsl */ `
      uniform vec3 uColor; uniform float uLevel; varying vec3 vC; varying vec3 vWorld;
      void main() {
        float a;
        if (vC.z > 0.5) {
          // the lamp's cone in the night air: brightest under the head, thinning toward the road and its edges
          float across = 1.0 - smoothstep(0.15, 1.0, abs(vC.x));
          a = 0.11 * across * across * (1.0 - vC.y) * (1.0 - vC.y) * smoothstep(0.0, 0.06, vC.y);
        } else {
          // the pool on the road: a wide soft disc with a brighter heart under the lamp
          float r = length(vC.xy);
          a = (0.62 * exp(-r * r * 3.2) + 0.5 * exp(-r * r * 11.0)) * (1.0 - smoothstep(0.7, 1.0, r));
        }
        float dist = distance(vWorld, cameraPosition);
        float farFade = 1.0 - smoothstep(700.0, 1100.0, dist);
        // Close up the asphalt itself receives the light. Reserve stand-in
        // pools and shafts for the skyline, beyond the modelled fixtures.
        float fade = vC.z > .5 ? smoothstep(160.,280.,dist) : smoothstep(62.,106.,dist);
        gl_FragColor = vec4(uColor * (a * uLevel * farFade * fade * .24 * nlFade(vWorld)), 1.0);
        ${OUT}
      }`,
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false, side: T.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
}

// `posts`: each head has its lamp under it (city-lamps/), so it is lit close up too, as large as the guided route's
// lamp glare (street-lamp-models.js). Without posts a near head would hang in the air, and only far ones show.
function headMaterial(shared, posts = false) {
  return new T.ShaderMaterial({
    name: 'night-street-heads',
    uniforms: { uColor: { value: lin('#ffdcaa') }, uLevel: shared.level, uFog: shared.fog, uScale: shared.pixelScale },
    vertexShader: /* glsl */ `
      uniform float uScale; varying float vFade; varying float vFar; varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz;
        #ifdef NL_CUT
          // (one draw for every lamp head: a head past the cells' range leaves the picture, as its cell did)
          if (length(w.xz - cameraPosition.xz) > NL_CUT) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); gl_PointSize = 0.0; vFar = 0.0; return; }
        #endif
        vec4 mv = viewMatrix * w;
        float d = max(-mv.z, 0.1);
        #ifdef NL_POSTS
          gl_PointSize = clamp(mix(2.6, 1.4, smoothstep(160.0, 280.0, d)) * uScale / d, 2.2, 110.0);
        #else
          gl_PointSize = clamp(1.4 * uScale / d, 2.2, 28.0);
        #endif
        vFar = smoothstep(150.0, 900.0, d);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: FADE + /* glsl */ `
      uniform vec3 uColor; uniform float uLevel; varying float vFar; varying vec3 vWorld;
      void main() {
        vec2 c = gl_PointCoord * 2.0 - 1.0; float r = dot(c, c);
        float a = exp(-r * 9.0) + 0.25 * exp(-r * 2.5);
        // far heads stay dimmer per point: many of them make the city's glow
        float k = mix(1.3, 0.75, vFar);
        #ifdef NL_POSTS
          // close up, the route's glare: a hot core in a soft halo that ends inside the sprite
          float near = 1.0 - smoothstep(160.0, 280.0, distance(vWorld, cameraPosition));
          a = mix(a, exp(-r * 40.0) + 0.45 * exp(-r * 7.0) * max(0.0, 1.0 - sqrt(r)), near);
        #else
          k *= smoothstep(160.,280.,distance(vWorld,cameraPosition));
        #endif
        gl_FragColor = vec4(uColor * (a * k * uLevel * max(nlFade(vWorld), 0.15)), 1.0);
        ${OUT}
      }`,
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false,
    defines: { ...(AIR_LITE && { NL_CUT: (HEAD_RANGE + LAMP_CELL * 0.71).toFixed(1) }), ...(posts && { NL_POSTS: 1 }) },
  });
}

function ledMaterial(shared) {
  return new T.ShaderMaterial({
    name: 'night-bay-lights',
    uniforms: { uColor: { value: lin('#f4f7ff').multiplyScalar(1.2) }, uLevel: shared.level, uFog: shared.fog, uScale: shared.pixelScale, uTime: fcUniforms.fcTime },
    vertexShader: /* glsl */ `
      uniform float uScale, uTime; varying float vS; varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz;
        vec4 mv = viewMatrix * w;
        gl_PointSize = clamp(0.9 * uScale / max(-mv.z, 0.1), 1.6, 9.0);
        // The Bay Lights: slow bands of light moving along the span, each LED a little different
        float wave = sin(w.x * 0.03 - w.z * 0.025 + uTime * 1.1) * 0.5 + 0.5;
        float grain = fract(sin(dot(position, vec3(12.99, 78.23, 37.71))) * 43758.5);
        vS = 0.3 + 0.7 * wave * (0.5 + 0.5 * grain);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: FADE + /* glsl */ `
      uniform vec3 uColor; uniform float uLevel; varying float vS; varying vec3 vWorld;
      void main() {
        vec2 c = gl_PointCoord * 2.0 - 1.0; float a = exp(-dot(c, c) * 4.0);
        gl_FragColor = vec4(uColor * (a * vS * uLevel * max(nlFade(vWorld), 0.2)), 1.0);
        ${OUT}
      }`,
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false,
  });
}

function skyGlowMaterial(shared) {
  return new T.ShaderMaterial({
    name: 'night-sky-glow',
    uniforms: { uColor: { value: lin('#ff9e5c').multiplyScalar(0.045) }, uLevel: shared.level, uCentre: { value: DOWNTOWN.clone() }, uRadius: { value: DOWNTOWN_RADIUS } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = position; vec3 w = cameraPosition + position * 9000.0; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor, uCentre; uniform float uLevel, uRadius; varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec2 to = uCentre.xz - cameraPosition.xz; float D = length(to);
        float width = D > uRadius ? atan(uRadius / D) * 1.3 : 3.2;
        vec2 h = normalize(d.xz + 1e-5);
        float az = acos(clamp(dot(h, to / max(D, 1.0)), -1.0, 1.0));
        float side = D > uRadius ? exp(-az * az / (width * width)) : 1.0;
        float tall = 0.04 + (D > uRadius ? atan(400.0 / D) : 0.16);
        float up = max(d.y + 0.02, 0.0);
        float g = (0.3 + 0.7 * side) * exp(-up / tall) * step(-0.08, d.y);
        gl_FragColor = vec4(uColor * (g * uLevel), 1.0);
        ${OUT}
      }`,
    side: T.BackSide, transparent: true, depthWrite: false, depthTest: true, blending: T.AdditiveBlending, fog: false,
  });
}

/** Pools and heads for one cell of lamps. */
function lampCell(lamps, poolMat, headMat, ground = null, standing = null) {
  // (owner, 2026-12-04: "at nighttime, we need to still have street lights that show up and shine down ... bright enough
  // that there aren't any black spots". The pool was a tight 7.5 m disc: a hot blob with black road between lamps 36 m
  // apart. Now a soft oval 30 m long, so neighbouring pools meet, and each lamp shows its cone of light in the air: two
  // crossed cards from the head down to the road, in the same draw.)
  const R = POOL_RADIUS, per = 12; // vertices per lamp: the pool's 4, two cone cards' 8
  const pos = new Float32Array(lamps.length * per * 3), corner = new Float32Array(lamps.length * per * 3), index = [];
  const heads = new Float32Array(lamps.length * 3);
  // `fit`: the road's own height and slopes under each pool (ground(x, z)), read the first time the cell is shown.
  // Without it the height runs straight between the street's end nodes: on a hill street whose profile bends, or one
  // with a cross fall, the pool hung in the air as a bright sheet.
  const place = (fit) => lamps.forEach((l, i) => {
    // pool centre toward the roadway from the pole
    const cx = l.x - l.nx * 3.4, cz = l.z - l.nz * 3.4, b = i * per;
    let lift = 0.3, y0 = l.y + l.gx * (cx - l.x) + l.gz * (cz - l.z), across = l.gx * l.nx + l.gz * l.nz, along = -l.gx * l.nz + l.gz * l.nx;
    if (fit) {
      const h = (u, v) => ground(cx + u * l.nx - v * l.nz, cz + u * l.nz + v * l.nx), mid = h(0, 0);
      if (Number.isFinite(mid)) {
        const a0 = h(-3, 0), a1 = h(3, 0), l0 = h(0, -9), l1 = h(0, 9);
        y0 = mid; lift = POOL_LIFT;
        if (Number.isFinite(a0) && Number.isFinite(a1)) across = Math.max(-.2, Math.min(.2, (a1 - a0) / 6));
        if (Number.isFinite(l0) && Number.isFinite(l1)) along = Math.max(-.35, Math.min(.35, (l1 - l0) / 18));
      }
    }
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([u, v], k) => {
      // (long along the street, POOL_ACROSS m across it: a round pool this size lay over the sidewalks and into the
      // house fronts)
      const x = cx + u * POOL_ACROSS * l.nx - v * R * l.nz, z = cz + u * POOL_ACROSS * l.nz + v * R * l.nx;
      pos.set([x, y0 + lift + across * u * POOL_ACROSS + along * v * R, z], (b + k) * 3);
      corner.set([u, v, 0], (b + k) * 3);
    });
    // (a lamp of another shape says where its light is: city-lamps/chinatown.js)
    const reach = l.reach ?? LAMP_REACH, height = l.lens ?? LAMP_HEIGHT;
    const hx = l.x - l.nx * reach, hz = l.z - l.nz * reach, foot = y0 + 0.35, top = Math.max(foot + 4, (fit ? y0 : l.y) + height - 0.15);
    // the head on the post's own lens, once the ground there is read
    const at = fit ? ground(l.x, l.z) : NaN;
    heads.set([hx, (Number.isFinite(at) ? at : l.y) + height, hz], i * 3);
    // the cone: one card across the street and one along it, CONE_TOP m wide at the head, CONE_FOOT m at the road
    [[l.nx, l.nz], [-l.nz, l.nx]].forEach(([ax, az], card) => {
      const q = b + 4 + card * 4;
      [[-1, 0], [1, 0], [1, 1], [-1, 1]].forEach(([u, v], k) => {
        const w = (v ? CONE_FOOT : CONE_TOP) / 2, fx = v ? hx - l.nx * 1.2 : hx, fz = v ? hz - l.nz * 1.2 : hz;
        pos.set([fx + ax * u * w, v ? foot : top, fz + az * u * w], (q + k) * 3);
        corner.set([u, v, 1], (q + k) * 3);
      });
    });
    // a lamp with no post (city-lamps/) shows no head and no cone, its road stays lit; a knocked-over one gives no light
    if (l.post === false || l.out) {
      heads.set([hx, -1e4, hz], i * 3);
      for (let k = l.out ? 0 : 4; k < per; k++) pos.set([hx, -1e4, hz], (b + k) * 3);
    }
  });
  place(false);
  lamps.forEach((l, i) => { const b = i * per; index.push(b, b + 2, b + 1, b, b + 3, b + 2); for (const q of [b + 4, b + 8]) index.push(q, q + 2, q + 1, q, q + 3, q + 2); });
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3));
  g.setAttribute('corner', new T.BufferAttribute(corner, 3));
  g.setIndex(index); g.computeBoundingSphere();
  g.boundingSphere.radius += 12; // (room for the fit, which leaves the sphere alone: a dark lamp's corners go far below)
  const pools = new T.Mesh(g, poolMat);
  const hg = new T.BufferGeometry();
  hg.setAttribute('position', new T.BufferAttribute(heads, 3)); hg.computeBoundingSphere();
  const points = new T.Points(hg, headMat);
  for (const o of [pools, points]) { o.matrixAutoUpdate = false; o.castShadow = false; o.receiveShadow = false; o.renderOrder = 4; o.userData.passCullSafe = true; }
  pools.name = 'night-street-pools'; points.name = 'night-street-heads';
  /** Lay the pools on the road as it is (once, when the cell is first shown). */
  const fit = () => {
    if (!ground) return;
    if (standing) for (const l of lamps) standing(l);
    place(true); g.attributes.position.needsUpdate = true; hg.attributes.position.needsUpdate = true;
  };
  return { pools, points, centre: g.boundingSphere.center.clone(), fit, fitted: !ground };
}

/** A curved warm band behind the MARITIME MUSEUM letters, both ends of the bathhouse. */
function letteringWash(shared) {
  const pos = [], uvs = [], index = [];
  const half = 5.2, steps = 24, y0 = SHOREFRONT_Y + LETTERING.centre - 1.05, y1 = SHOREFRONT_Y + LETTERING.centre + 1.05;
  for (const end of LETTER_ENDS) {
    const base = pos.length / 3;
    for (let i = 0; i <= steps; i++) {
      const arc = -half + (2 * half * i) / steps, p = endPoint(end, arc, 0.07);
      pos.push(p.x, y0, p.z, p.x, y1, p.z);
      uvs.push(arc / half, -1, arc / half, 1);
      if (i) { const a = base + (i - 1) * 2; index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  g.setIndex(index); g.computeBoundingSphere();
  const m = new T.ShaderMaterial({
    name: 'night-lettering-wash',
    uniforms: { uColor: { value: lin('#fff0d6').multiplyScalar(0.55) }, uLevel: shared.level, uFog: shared.fog },
    vertexShader: /* glsl */ `varying vec2 vUv; varying vec3 vWorld; void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: FADE + /* glsl */ `
      uniform vec3 uColor; uniform float uLevel; varying vec2 vUv; varying vec3 vWorld;
      void main() {
        float a = (1.0 - smoothstep(0.55, 1.0, abs(vUv.x))) * (1.0 - smoothstep(0.35, 1.0, abs(vUv.y + 0.15)));
        gl_FragColor = vec4(uColor * (a * uLevel * nlFade(vWorld)), 1.0);
        ${OUT}
      }`,
    side: T.DoubleSide, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  const mesh = new T.Mesh(g, m);
  mesh.name = 'night-lettering-wash'; mesh.renderOrder = 4; mesh.matrixAutoUpdate = false; mesh.userData.passCullSafe = true;
  return mesh;
}

export function attachNightLights(scene, { roads = null, ground = null, roadLight, standing = null } = {}) {
  const shared = { level: { value: 0 }, dark: { value: 1 }, fog: { value: 0 }, pixelScale: { value: 600 } };
  const group = new T.Group();
  group.name = 'night-lights';
  scene.add(group);
  const floods = []; // { spec, mesh, target }
  const ranges = new WeakMap();
  const cells = [];
  let frame = 0, level = -1, built = false, lastFrame = -1, scanAt = 0;
  const startedAt = performance.now();

  // the driver: one empty draw that runs first each render and sets the frame's uniforms
  const driver = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }));
  driver.geometry.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
  driver.frustumCulled = false; driver.renderOrder = -1e9; driver.name = 'night-lights-driver';
  driver.onBeforeRender = (renderer, _scene, camera) => {
    const next = nightLevel(fcUniforms.fcNight.value);
    shared.level.value = next;
    shared.dark.value = duskShare(fcUniforms.fcNight.value);
    shared.fog.value = scene.fog?.isFogExp2 ? scene.fog.density : 0;
    // (the mirror of the player's car is a small cube picture, whose cameras have a negative angle)
    const mirror = renderer.getRenderTarget()?.isWebGLCubeRenderTarget ? renderer.getRenderTarget() : null;
    const h = mirror?.height ?? renderer.getDrawingBufferSize(tmpSize).y;
    shared.pixelScale.value = camera.isPerspectiveCamera ? h / (2 * Math.tan((Math.abs(camera.fov) * Math.PI) / 360)) : 600;
    if (mirror) return;
    const f = renderer.info.render.frame;
    if (camera.isPerspectiveCamera && f !== lastFrame) { lastFrame = f; tick(camera, next); }
  };
  const tmpSize = new T.Vector2();
  group.add(driver);

  const sky = new T.Mesh(new T.SphereGeometry(1, 32, 16), skyGlowMaterial(shared));
  sky.name = 'night-sky-glow'; sky.frustumCulled = false; sky.renderOrder = 1003; sky.visible = false;
  group.add(sky);

  const wash = letteringWash(shared);
  wash.visible = false;
  group.add(wash);

  const poolMat = poolMaterial(shared), headMat = headMaterial(shared, Boolean(standing)), ledMat = ledMaterial(shared);
  const buildLamps = () => {
    if (built || !roads) return;
    built = true;
    const byCell = new Map();
    for (const l of lampPlan(roads)) { if (!byCell.has(l.cell)) byCell.set(l.cell, []); byCell.get(l.cell).push(l); }
    roadLight?.setLamps(byCell);
    for (const lamps of byCell.values()) {
      const c = lampCell(lamps, poolMat, headMat, ground, standing);
      c.pools.visible = c.points.visible = false;
      group.add(c.pools);
      if (!AIR_LITE) group.add(c.points);
      cells.push({ ...c, lamps, count: lamps.length });
    }
    // air-perf 2: every cell's lamp heads in one draw (some 70 point draws at dusk before). The cells still
    // decide what is shown: the shader drops heads past the cells' range (NL_CUT).
    if (AIR_LITE && cells.length) {
      const all = new Float32Array(cells.reduce((n, c) => n + c.points.geometry.attributes.position.array.length, 0));
      let at = 0;
      for (const c of cells) { c.headAt = at; all.set(c.points.geometry.attributes.position.array, at); at += c.points.geometry.attributes.position.array.length; }
      const hg = new T.BufferGeometry();
      hg.setAttribute('position', new T.BufferAttribute(all, 3)); hg.computeBoundingSphere();
      heads = new T.Points(hg, headMat);
      heads.matrixAutoUpdate = false; heads.renderOrder = 4; heads.userData.passCullSafe = true; heads.name = 'night-street-heads';
      heads.frustumCulled = false; heads.visible = false;
      group.add(heads);
    }
  };
  let heads = null;
  /** Lay a cell's lamps on the road as it is, without the lights of missing and fallen lamps. */
  function fitCell(c) {
    c.fitted = true;
    c.fit();
    if (!heads) return;
    const own = c.points.geometry.attributes.position.array, all = heads.geometry.attributes.position;
    all.array.set(own, c.headAt);
    all.addUpdateRange(c.headAt, own.length);
    all.needsUpdate = true;
  }

  const scan = () => {
    const want = new Map(FLOODLIT.map((s) => [s.root, FLOODLIT.filter((x) => x.root === s.root)]));
    const units = AIR_LITE ? new Map() : null; // unit -> { spec, prims } (air-perf 2: one flood draw per unit)
    scene.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.userData.nightFlood || o.userData.nightFloodDone) return;
      let a = o.parent, root = null;
      for (let i = 0; a && i < 6 && !root; i++, a = a.parent) if (want.has(a.name)) root = a.name;
      if (!root) return;
      const base = o.name.replace(/(_\d+|\.\d+)$/, '');
      const spec = want.get(root).find((s) => s.meshes.includes(base));
      if (!spec || !o.geometry?.attributes?.position) return;
      // the height range of the whole unit in world space (a split glTF mesh is a group of primitives)
      const unit = o.parent && o.parent.name === base && !o.parent.isMesh ? o.parent : o;
      if (!ranges.has(unit)) { unit.updateWorldMatrix(true, true); ranges.set(unit, new T.Box3().setFromObject(unit)); }
      const bb = ranges.get(unit);
      if (units && unit !== o && !spec.points) {
        if (!units.has(unit)) units.set(unit, { spec, prims: [] });
        units.get(unit).prims.push(o);
        o.userData.nightFloodDone = true;
        return;
      }
      const mat = floodMaterial(spec, bb.min.y, bb.max.y, shared);
      if (o.geometry.attributes.normal) mat.defines.HAS_NORMAL = '';
      const flood = new T.Mesh(o.geometry, mat);
      flood.name = 'night-flood-' + spec.id;
      flood.userData.nightFlood = true; flood.userData.passCullSafe = true;
      flood.castShadow = flood.receiveShadow = false;
      flood.renderOrder = 5; flood.visible = level > 0.01;
      o.add(flood);
      o.userData.nightFloodDone = true;
      floods.push({ spec, mesh: flood, target: o });
      if (spec.points) {
        const src = o.geometry.attributes.position, step = Math.max(1, Math.round(src.count / spec.points));
        const pts = new Float32Array(Math.ceil(src.count / step) * 3);
        for (let i = 0, k = 0; i < src.count; i += step, k += 3) pts.set([src.getX(i), src.getY(i), src.getZ(i)], k);
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.BufferAttribute(pts, 3)); g.computeBoundingSphere();
        const leds = new T.Points(g, ledMat);
        leds.name = 'night-leds-' + spec.id; leds.userData.nightFlood = true; leds.userData.passCullSafe = true;
        leds.renderOrder = 5; leds.visible = level > 0.01;
        o.add(leds);
        floods.push({ spec, mesh: leds, target: o });
      }
    });
    if (units) for (const [unit, { spec, prims }] of units) {
      const bb = ranges.get(unit);
      const geometry = mergedFloodGeometry(unit, prims);
      const mat = floodMaterial(spec, bb.min.y, bb.max.y, shared);
      if (geometry.attributes.normal) mat.defines.HAS_NORMAL = '';
      const flood = new T.Mesh(geometry, mat);
      flood.name = 'night-flood-' + spec.id;
      flood.userData.nightFlood = true; flood.userData.passCullSafe = true;
      flood.castShadow = flood.receiveShadow = false;
      flood.renderOrder = 5; flood.visible = level > 0.01;
      unit.add(flood);
      floods.push({ spec, mesh: flood, target: unit, merged: true });
    }
  };

  function tick(camera, next) {
    roadLight?.update(camera.position, next);
    frame++;
    const now = performance.now();
    if (now >= scanAt) { scan(); scanAt = now + (now - startedAt < FAST_FOR ? SCAN_FAST : SCAN_SLOW); }
    if (frame === 2) setTimeout(buildLamps, 0);
    const on = next > 0.01;
    if (on !== level > 0.01) { for (const f of floods) f.mesh.visible = on; sky.visible = on; wash.visible = on; }
    level = next;
    if (frame % 15 === 1 || !on) {
      const p = camera.position;
      for (const c of cells) {
        const d = Math.hypot(c.centre.x - p.x, c.centre.z - p.z) - LAMP_CELL * 0.71;
        c.pools.visible = on && d < POOL_RANGE;
        if (c.pools.visible && !c.fitted) fitCell(c); // (six height reads a lamp, once)
        c.points.visible = on && d < HEAD_RANGE;
      }
      if (heads) heads.visible = cells.some((c) => c.points.visible);
    }
  }

  const api = {
    /** Finds what the floodlights shine on now, not in the first picture (30 ms of it at the Ferry Building). */
    look() { scan(); scanAt = performance.now() + SCAN_FAST; },
    /** Lamps changed (knocked over, stood up again, or their ground came in): their cells are laid again when next shown. */
    relight(lamps = null) {
      const keys = lamps && new Set(lamps.map((l) => l.cell));
      for (const c of cells) if (!keys || keys.has(c.lamps[0].cell)) c.fitted = !ground;
      roadLight?.relight?.();
    },
    info: () => ({ level: shared.level.value, dark: shared.dark.value, floods: floods.map((f) => ({ id: f.spec.id, target: f.target.name, visible: f.mesh.visible, tris: ((f.merged ? f.mesh : f.target).geometry.index?.count ?? (f.merged ? f.mesh : f.target).geometry.attributes.position.count) / 3 })),
      cells: cells.length, lamps: cells.reduce((n, c) => n + c.count, 0), poolsShown: cells.filter((c) => c.pools.visible).length, headsShown: cells.filter((c) => c.points.visible).length }),
    dispose() {
      for (const f of floods) { f.mesh.removeFromParent(); f.mesh.material.dispose(); if (f.merged) { f.mesh.geometry.dispose(); f.target.traverse((o) => { o.userData.nightFloodDone = false; }); } f.target.userData.nightFloodDone = false; }
      for (const c of cells) { c.pools.geometry.dispose(); c.points.geometry.dispose(); }
      heads?.geometry.dispose();
      for (const m of [poolMat, headMat, ledMat, sky.material, wash.material]) m.dispose();
      sky.geometry.dispose(); wash.geometry.dispose(); driver.geometry.dispose(); driver.material.dispose();
      group.removeFromParent();
    },
  };
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('perf')) globalThis.__nightLights = api;
  return api;
}
