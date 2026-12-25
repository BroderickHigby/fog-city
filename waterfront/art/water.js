// The Bay: one camera-centred disc at y = waterY that reaches nearly to the far plane, so there is
// never an ocean edge, only fog. Waves are three scrolling slope fetches in world space (they do
// not slide when the disc follows the camera). Reflections reuse the sky function; the sun gives a
// GGX streak whose roughness grows with distance, which is what draws the long, restrained warm
// path toward the low sun. Terrain above sea level hides the disc everywhere on land.
import * as T from 'three';
import { SKY_PARS, SKY_FUNCS, fogUniforms } from './sky.js';
import { BAY_PARS, BAY_WAVES, BAY_BODY, BAY_FOAM } from '../bay-water/shader.js';
import { bayWaterUniforms, attachBayWater } from '../bay-water/index.js';

const VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}
`;

const FRAGMENT = /* glsl */ `
#include <common>
#include <dithering_pars_fragment>
#include <logdepthbuf_pars_fragment>
${SKY_PARS}
uniform vec3 fogColor;
uniform float fogDensity;
uniform sampler2D tWater;
uniform vec4 uWaterOff;   // wrapped offsets, tile units: swell xy, chop zw
uniform vec4 uWaterOff2;  // ripple xy
uniform vec3 uWaterDeep;
uniform vec4 uWater;      // wave strength, roughness near, roughness far, sun specular
uniform vec4 uWater2;     // haze distance m, disc radius m, unused, unused
uniform sampler2D tHarborMirror;
uniform mat4 uHarborProjection;
uniform float uReflectHarbor;
uniform vec4 uReflectBounds;
uniform vec3 uSunLight;   // the directional light's colour * intensity
varying vec3 vWorld;
${SKY_FUNCS}

const mat2 ROT_A = mat2(0.8, -0.6, 0.6, 0.8);
const mat2 ROT_B = mat2(0.28, 0.96, -0.96, 0.28);
${BAY_PARS}

void main() {
  #include <logdepthbuf_fragment>
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / max(dist, 1e-3);
  vec2 p = vWorld.xz;
  float far = 1.0 - exp(-dist / 1100.0);

  vec2 s1 = texture2D(tWater, p * (1.0 / 63.0) + uWaterOff.xy).rg * 2.0 - 1.0;
  vec2 s2 = (texture2D(tWater, ROT_A * p * (1.0 / 17.0) + uWaterOff.zw).ba * 2.0 - 1.0) * ROT_A;
  vec2 s3 = (texture2D(tWater, ROT_B * p * (1.0 / 4.6) + uWaterOff2.xy).rg * 2.0 - 1.0) * ROT_B;
  // The Golden Gate strait (golden-gate-set): the tide runs hard through the narrows under the
  // bridge, so the chop is steeper, whitecaps break on it, and the water is a deeper blue-green.
  float gate = 1.0 - smoothstep(1300.0, 3200.0, length((p - vec2(-7480.0, -2500.0)) * vec2(1.0, 0.7)));
  // The Bay's detail (waterfront/bay-water): macro patches, long swell, wind streaks, wakes.
${BAY_WAVES}
  vec2 slope = (s1 * 0.5 + s2 * 0.34 + s3 * 0.24 * (1.0 - far)) * (0.16 * uWater.x * bayRough) * (1.0 + 0.85 * gate) + bayWakeSlope;
  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  N = normalize(mix(N, vec3(0.0, 1.0, 0.0), far * 0.55));

  vec3 R = reflect(-V, N);
  R.y = abs(R.y) + 0.004;
  R = normalize(R);
  vec3 refl = fcSkyBase(R);
  vec4 cl = fcLowClouds(R, -1.0);
  // a white cloud's radiance is far above the sky's: held down here, or each ripple that catches one is a hard fleck
  refl = mix(refl, min(cl.rgb, vec3(1.1)), cl.a * 0.6);
  vec4 bk = fcBank(R);
  refl = mix(refl, bk.rgb, bk.a);

  if (uReflectHarbor > 0.5 && p.x > uReflectBounds.x && p.x < uReflectBounds.z && p.y > uReflectBounds.y && p.y < uReflectBounds.w) {
    vec4 projected = uHarborProjection * vec4(vWorld, 1.0);
    if (projected.w > 0.1) {
      vec2 uv = projected.xy / projected.w;
      vec2 edgeDist = min(uv, 1.0 - uv);
      float captureEdge = smoothstep(0.01, 0.06, min(edgeDist.x,edgeDist.y));
      // Break up the reflected silhouette with the same normal that carries the sun streak.
      vec2 warp = vec2(dot(slope, vec2(viewMatrix[0][0],viewMatrix[2][0])), dot(slope,V.xz));
      vec4 harbor = texture2D(tHarborMirror, clamp(uv + warp * vec2(.13,.22),.001,.999));
      // Linear filtering against a transparent black background premultiplies edge texels.
      refl = mix(refl, harbor.rgb / max(harbor.a, .01), harbor.a * captureEdge * .91);
    }
  }

  float NdV = clamp(dot(N, V), 0.0, 1.0);
  float F = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);
  // Cool body colour shows through steep views. Windward wave faces catch diffuse skylight
  // beneath the narrow sun highlight, keeping the basin legible away from the sun.
  float diffuseWave = clamp(dot(slope, normalize(vec2(.71,-.42))) * 4.0,-.26,.26);
  vec3 body = uWaterDeep * (1.12 + diffuseWave * (1.0 - far)) * mix(vec3(1.0), vec3(0.74, 0.92, 1.0), gate);
${BAY_BODY}
  vec3 col = mix(body, refl, F * mix(1.0, 0.8, gate));
  // Whitecaps where two wave trains crest together, drawn out along the wind (from the west).
  float crest = dot(s1, vec2(0.8, 0.3)) * 0.6 + dot(s2, vec2(0.7, -0.4)) * 0.4;
  float streak = texture2D(tWater, vec2(p.x / 9.0, p.y / 31.0) + uWaterOff.zw * 0.5).r;
  float cap = smoothstep(0.24, 0.48, crest) * smoothstep(0.3, 0.7, streak) * gate * (1.0 - far * 0.3);
  col = mix(col, vec3(0.62, 0.65, 0.67) * clamp(length(uSunLight) * 0.3, 0.12, 1.0), cap * 0.65);
${BAY_FOAM}

  // Sun: GGX, rougher with distance (sub-pixel waves), so the glint becomes a long column.
  vec3 L = uSunDir;
  vec3 H = normalize(V + L);
  float NdH = clamp(dot(N, H), 0.0, 1.0);
  float rough = mix(uWater.y, uWater.z, far) * mix(1.0, mix(0.85, 1.15, bayPatch), uBayMix);
  float a2 = pow(rough, 4.0);
  float dd = NdH * NdH * (a2 - 1.0) + 1.0;
  float D = a2 / (PI * dd * dd);
  float Fs = 0.02 + 0.98 * pow(1.0 - clamp(dot(H, V), 0.0, 1.0), 5.0);
  float horizonFade = smoothstep(-0.02, 0.03, L.y);
  col += uSunLight * (uWater.w * D * Fs / (4.0 * max(NdV, 0.06)) * horizonFade * step(0.0, dot(N, L)));

  // Aerial perspective toward the horizon colour in this azimuth (warm toward the sun).
  col = mix(col, fcAir(-V), 1.0 - exp(-dist / uWater2.x));

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  float fogF = 1.0 - exp(-fogDensity * fogDensity * dist * dist);
  float edge = smoothstep(uWater2.y * 0.7, uWater2.y * 0.96, length(vWorld.xz - cameraPosition.xz));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, max(fogF, edge));
  #include <dithering_fragment>
}
`;

/**
 * The flat disc of the bay, radius 1 (scaled to about 14 km), centered under the camera. All shading is per pixel from
 * world position. A plain fan had 14 km long slivers that met under the camera, and their depth there was so inexact that
 * the bay covered a sidewalk 4 m above it (Folsom Street). Rings keep the triangles near the camera small.
 */
export function waterDisc(rings = [.0012, .012, .11, 1], around = 128) {
  const position = [0, 0, 0], index = [];
  for (const r of rings) for (let i = 0; i < around; i++) { const a = i / around * Math.PI * 2; position.push(r * Math.cos(a), 0, -r * Math.sin(a)); }
  for (let k = 0; k < rings.length; k++) for (let i = 0; i < around; i++) {
    const n = (i + 1) % around, a = 1 + k * around + i, b = 1 + k * around + n;
    if (!k) index.push(0, a, b); else index.push(a - around, a, b, a - around, b, b - around);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new T.Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return geometry.setIndex(index);
}

export function createWater(shared, slopeTexture) {
  const uniforms = {
    ...shared,
    ...fogUniforms(),
    tHarborMirror: {value:null},
    uHarborProjection: {value:new T.Matrix4()},
    uReflectHarbor: {value:0},
    uReflectBounds: {value:new T.Vector4(-4895,-1570,-3130,-1075)},
    tWater: { value: slopeTexture },
    uWaterOff: { value: new T.Vector4() },
    uWaterOff2: { value: new T.Vector4() },
    uWaterDeep: { value: new T.Vector3() },
    uWater: { value: new T.Vector4() },
    uWater2: { value: new T.Vector4(8000, 13000, 0, 0) },
    ...bayWaterUniforms(),
  };
  const material = new T.ShaderMaterial({
    name: 'fc-water',
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    fog: true,
    dithering: true,
    // Ground modelled exactly at sea level wins the depth tie instead of flickering with the water.
    polygonOffset: true,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: 4,
  });
  const geometry = waterDisc();
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'atmosphere-water';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1001;
  attachBayWater(mesh, uniforms);
  return { mesh, uniforms };
}

/** Share the moving sky, illumination and ripple phases. The sheltered lagoon
 * has gentler waves, a green bed and a separate nearby-landmark reflection. */
export function createLagoonMaterial(bay) {
  const material=bay.clone();
  material.name='Palace lagoon water';
  material.uniforms={
    ...bay.uniforms,
    tHarborMirror:{value:null},uHarborProjection:{value:new T.Matrix4()},uReflectHarbor:{value:0},
    uReflectBounds:{value:new T.Vector4(-4850,-970,-4685,-705)},
    uWaterDeep:{value:new T.Color(0x53756c)},uWater:{value:new T.Vector4(.44,.22,.29,.16)},
    uBayMix:{value:0}
  };
  return material;
}
