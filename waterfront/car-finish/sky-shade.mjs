// The shade a car throws on the road by hiding the sky: near black under the floor, half at the edge of
// the body, gone 0.9 m out (in photos the road behind a car keeps its color; only the floor is black). The road
// shaders do not know the car is there, so in a street's shadow, in fog and at night a car without it looks as
// if it hangs over the road. One soft quad per car; its shader works out how much sky the body hides at each point. In direct sun the sky is only a
// part of the light, so outside the car's own shadow the shade is weaker there.
// Not on Low (phones): there the cars keep the plain dark patches.
import * as T from 'three';
import { pageQuality } from '../load-time/quality.js';

export const skyShadeOn = pageQuality.level !== 'low'
  && (typeof location === 'undefined' || new URLSearchParams(location.search).get('skyShade') !== '0');

/** How far past the body the quad reaches, m. */
export const SHADE_MARGIN = .9;
const SIDE = .5, GAP = .2, CORNER = .35; // height of the body side as the sky sees it over a rounded sill, of the floor over the road, corner radius (m)

/** The part of the light on a sunlit road that comes from the sky and not from the sun or moon. */
export const SKY_SHARE = Object.freeze({ clear: .4, morning: .45, golden: .5, dusk: .6, 'blue-hour': .85, night: .9, fog: .9 });
const share = { value: SKY_SHARE.clear };
export function setShadeWeather(weather) { share.value = SKY_SHARE[weather] ?? SKY_SHARE.clear; }

/**
 * The part of the sky (0 to 1) hidden at a road point (x, z) metres from the middle of a car with half
 * width hw and half length hl, thrown `lift` metres up by a crash (its tires then hide nothing). The shader below is the same sum.
 */
export function hiddenSky(x, z, hw, hl, lift = 0) {
  const qx = Math.abs(x) - hw + CORNER, qz = Math.abs(z) - hl + CORNER;
  const d = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - CORNER;
  const h = (d > 0 ? SIDE : GAP) + lift;
  const edge = Math.min(1, Math.max(0, (SHADE_MARGIN - d) / (SHADE_MARGIN * .6)));
  const sky = .5 * (1 - d / Math.hypot(d, h)) * edge * edge * (3 - 2 * edge);
  const r = Math.hypot((Math.abs(x) - .85 * hw) / (.3 * hw), (Math.abs(z) - .61 * hl) / (.17 * hl));
  const t = Math.min(1, Math.max(0, 1 - r));
  return 1 - (1 - sky) * (1 - .6 * t * t * (3 - 2 * t) / (1 + 4 * lift));
}

const HIDDEN = /* glsl */`
varying vec4 vShade; // place in the car's frame and its half size, m
uniform float fcSkyShare;
uniform float fcLift; // how high a crash has thrown the car, m
float hiddenSky(vec2 p, vec2 size) {
  vec2 q = abs(p) - size + ${CORNER};
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - ${CORNER};
  float h = (d > 0.0 ? ${SIDE} : ${GAP}) + fcLift;
  float sky = 0.5 * (1.0 - d / length(vec2(d, h))) * smoothstep(0.0, 1.0, (${SHADE_MARGIN} - d) / ${(SHADE_MARGIN * .6).toFixed(3)});
  float tire = 1.0 - length((abs(p) - vec2(0.85, 0.61) * size) / (vec2(0.3, 0.17) * size));
  return 1.0 - (1.0 - sky) * (1.0 - 0.6 * smoothstep(0.0, 1.0, tire) / (1.0 + 4.0 * fcLift));
}
`;

/** The quad's material. The mesh must lie on the road (its x across the car), sized by shadeSize. */
export function skyShadeMaterial() {
  const material = new T.ShadowMaterial({ color: 0x000000, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -1 });
  material.name = 'car:sky-shade';
  material.userData.lift = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fcSkyShare = share;
    shader.uniforms.fcLift = material.userData.lift;
    shader.vertexShader = 'varying vec4 vShade;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      mat4 shadeTo = modelMatrix;
      #ifdef USE_INSTANCING
        shadeTo = shadeTo * instanceMatrix;
      #endif
      // (a plane drawn flat has z, one turned by its mesh has y)
      vec2 shadeAt = vec2(position.x * length(shadeTo[0].xyz), position.y * length(shadeTo[1].xyz) + position.z * length(shadeTo[2].xyz));
      vShade = vec4(shadeAt, abs(shadeAt) - ${SHADE_MARGIN});`);
    shader.fragmentShader = HIDDEN + shader.fragmentShader.replace('opacity * ( 1.0 - getShadowMask() )',
      'opacity * hiddenSky(vShade.xy, vShade.zw) * mix(1.0, fcSkyShare, getShadowMask())');
  };
  material.customProgramCacheKey = () => 'car-sky-shade-3';
  return material;
}

/** One car's own quad, flat on the ground of the group it is added to. */
export function skyShadeQuad(width, length) {
  const mesh = new T.Mesh(new T.PlaneGeometry(width + 2 * SHADE_MARGIN, length + 2 * SHADE_MARGIN), skyShadeMaterial());
  mesh.name = 'car:sky-shade';
  mesh.receiveShadow = true;
  mesh.renderOrder = -1; // before the lamps' light on the road
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}
