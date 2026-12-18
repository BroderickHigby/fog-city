// All the baths share one surface draw. Reflect the hall analytically in local
// metres so neither a mirror render nor another camera pass is needed.
import * as T from 'three';
import { waterSlopeTexture } from '../art/noise.js';

const LEVEL = -0.34;
const VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
#include <fog_pars_vertex>
attribute vec4 basin;
varying vec4 bounds;
varying vec2 p;
#ifdef WAKE
  attribute vec4 stroke;
  varying vec2 trail;
#else
  varying vec3 toEye;
#endif
void main() {
  bounds = basin;
  p = position.xz;
  #ifdef WAKE
    trail = p;
    p = stroke.xy + stroke.zw * trail.y + vec2(stroke.w, -stroke.z) * trail.x;
  #endif
  vec4 mvPosition = modelViewMatrix * vec4(p.x, position.y, p.y, 1.);
  #ifndef WAKE
    toEye = -mvPosition.xyz * mat3(modelViewMatrix);
  #endif
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}
`;

const COMMON = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
#include <fog_pars_fragment>
varying vec2 p;
varying vec4 bounds;
uniform sampler2D slopes;
uniform float seconds;
uniform vec3 sunLight, skyLight;
float daylight() { return clamp(.72 * skyLight.g + .12 * sunLight.g, .14, 1.15); }
`;
const FINISH = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

const WATER = /* glsl */ `
${COMMON}
varying vec3 toEye;
uniform vec3 sunDir;

float bar(float x, float period, float radius, float blur) {
  float d = abs(mod(x + .5 * period, period) - .5 * period);
  return (1. - smoothstep(max(0., radius - .5 * blur), radius + .5 * blur, d)) * min(1., 2. * radius / blur);
}

vec3 hall(vec3 r, float blur, float light) {
  // Height above water. The first two roof planes over the ray's entry
  // through the eaves bound its path in that bay, even across the ridge.
  vec2 dir = mix(vec2(-1.), vec2(1.), step(vec2(0.), r.xz));
  vec2 inv = dir / max(abs(r.xz), vec2(.0001));
  vec2 wall = (dir * vec2(37., 55.) - p) * inv;
  float eave = 14.34 / r.y;
  float x = clamp(p.x + r.x * eave, -37., 37.);
  vec3 bay = x < -13. ? vec3(-37., -25., -13.) :
             x < 12. ? vec3(-13., -.5, 12.) : vec3(12., 24.5, 37.);
  vec2 pitch = 7. / (bay.xz - bay.y);
  vec2 spans = (7. - pitch * (x - bay.y)) / max(vec2(.0001), r.y + pitch * r.x);
  float roof = eave + min(spans.x, spans.y);
  float seat = (22. - p.x) * inv.x;
  bool gallery = seat > 0. && seat * r.y < 12. && seat < min(wall.x, wall.y);
  float t = gallery ? seat : min(roof, min(wall.x, wall.y));
  vec3 h = vec3(p.x, 0., p.y) + r * t;
  vec3 iron = vec3(.012, .021, .019);
  vec3 glass = mix(vec3(.28, .37, .48), vec3(1.46, 1.08, .73), smoothstep(.07, .68, sunLight.g));
  float post = bar(h.z + 5., 10., .23, blur);
  vec3 reflected;
  if (gallery) {
    float u = h.z;
    float deck = bar(h.y - .34, 4.1, .29, blur);
    float frame = bar(u, 5., .16, blur);
    reflected = mix(vec3(.064, .052, .038), vec3(.54, .41, .25), max(deck, frame)) * light;
    vec2 lamp = mod(vec2(u, h.y - 1.33), vec2(5., 4.1)) - vec2(2.5, 2.05);
    reflected += vec3(1., .59, .23) * (.112 / (.022 + dot(lamp, lamp)));
  } else if (t == roof) {
    float truss = max(post, bar(h.x - bay.y, 12., .20, blur));
    float pane = max(bar(h.z, 1.25, .035, blur), bar(h.x, 1.5, .045, blur));
    vec3 sky = mix(vec3(.19, .29, .30), glass, .47 * (1. - smoothstep(.3, 2., abs(h.x - bay.y))));
    reflected = mix(sky, iron, max(truss, pane * .62)) * light;
  } else {
    float u = t == wall.x ? h.z : h.x;
    float frame = max(bar(u, 5., .16, blur), bar(h.y - 2.34, 6., .14, blur));
    float pane = max(bar(u, .833, .029, blur), bar(h.y - 2.34, .75, .024, blur));
    vec3 glazing = glass * mix(.34, 1., smoothstep(2.34, 6., h.y));
    reflected = mix(glazing, iron, max(frame, pane * .72)) * light;
    if (h.y < 2.34) reflected = vec3(.03, .063, .054) * light;
  }
  // Pendant globes below the trusses, one every ten metres.
  float cord = 10.52 / r.y;
  if (cord < t) {
    vec2 globe = p + r.xz * cord;
    globe.x -= globe.x < -13. ? -25. : globe.x < 12. ? -.5 : 24.5;
    globe.y = mod(globe.y, 10.) - 5.;
    reflected += vec3(1., .69, .36) * (.29 / (.061 + dot(globe, globe)));
  }
  // The two iron colonnades sit in front of the glass.
  for (int i = 0; i < 2; i++) {
    float d = ((i == 0 ? -13. : 12.) - p.x) * inv.x;
    if (d > 0. && d < t && d * r.y < 14.34) {
      float z = p.y + d * r.z;
      float width = .22 + .75 * smoothstep(11., 14., d * r.y);
      reflected = mix(reflected, iron * light, bar(z + 5., 10., width, blur));
    }
  }
  vec2 rim = (mix(bounds.xy, bounds.zw, step(vec2(0.), r.xz)) - p) * inv;
  float rail = r.y * min(rim.x, rim.y);
  reflected = mix(reflected, vec3(.62, .38, .12) * light, 1. - smoothstep(.02, .07, abs(rail - 1.28)));
  return mix(vec3(.052, .045, .03) * light, reflected, smoothstep(.30, .38, rail));
}

void main() {
  #include <logdepthbuf_fragment>
  vec2 s = texture2D(slopes, p * vec2(.095, .16) + seconds * vec2(.018, -.038), 1.2).rg - .5;
  vec2 chop = texture2D(slopes, p.yx * vec2(.37, .26) + seconds * vec2(.082, .025), 1.25).ab - .5;
  vec2 wave = s * .154 + chop * .092;
  #ifndef LOW
    wave += (texture2D(slopes, p * .71 - seconds * vec2(.09, .11), 1.35).rg - .5) * .026;
  #endif
  vec3 n = normalize(vec3(-wave.x, 1., -wave.y));
  vec3 v = normalize(toEye);
  vec3 r = reflect(-v, n);
  r.y = max(.006, abs(r.y));
  float light = daylight();
  float blur = .018 + min(.22, .66 * length(fwidth(p)));
  vec3 reflected = hall(r, blur, light);
  float incidence = clamp(dot(n, v), 0., 1.);
  float fresnel = .024 + .976 * pow(1. - incidence, 5.);
  vec2 edge = min(p - bounds.xy, bounds.zw - p);
  float rim = min(edge.x, edge.y);
  vec3 body = mix(vec3(.005, .036, .032), vec3(.011, .072, .061), smoothstep(.0, 1.3, rim));
  body *= light * (.94 + 3.8 * wave.x + .13 * s.y);
  vec3 color = mix(body, reflected, fresnel);
  float glint = max(0., dot(r, sunDir));
  color += sunLight * (.46 * pow(glint, 220.) + 2.7 * pow(glint, 1800.));
  float froth = (1. - smoothstep(.012, .14, rim)) * smoothstep(-.10, .34, chop.x + s.y);
  color += light * froth * vec3(.22, .29, .26);
  gl_FragColor = vec4(color, 1.);
${FINISH}`;

// Short bubbly wakes are a single instanced draw confined to the swimmers,
// instead of testing every swimmer at every water pixel.
const FOAM = /* glsl */ `
${COMMON}
varying vec2 trail;
void main() {
  #include <logdepthbuf_fragment>
  vec2 edge = min(p - bounds.xy, bounds.zw - p);
  if (min(edge.x, edge.y) < 0.) discard;
  vec2 bubbles = texture2D(slopes, p * .72 + seconds * vec2(.08, -.15)).gb - .5;
  float width = .25 + .16 * trail.y;
  float d = abs(trail.x + bubbles.x * .32);
  float arms = 1. - smoothstep(.02, .16, abs(d - width));
  float foam = .38 * (1. - smoothstep(.0, width, d)) + arms * .65;
  foam *= smoothstep(-.45, .06, trail.y) * (1. - smoothstep(.1, 2.2, trail.y));
  foam *= smoothstep(-.31, .30, bubbles.y + .14);
  gl_FragColor = vec4(vec3(.58, .84, .79) * daylight(), foam);
${FINISH}`;

export function addWater(group, pools, low) {
  let root = group;
  while (root.parent) root = root.parent;
  const bay = root.getObjectByName(low ? 'low-sky-water' : 'atmosphere-water')?.material.uniforms;
  const uniforms = {
    ...T.UniformsUtils.clone(T.UniformsLib.fog),
    seconds: {value: 0},
    slopes: bay?.tWater ?? {value: waterSlopeTexture(2, 128)},
    sunDir: bay?.uSunDir ?? {value: new T.Vector3(-.8, .48, .36)},
    sunLight: bay?.uSunLight ?? {value: new T.Vector3(3.4, 2.98, 2.5)},
    skyLight: bay?.uHemiSky ?? {value: new T.Vector3(.72, .93, 1.2)},
  };
  const material = new T.ShaderMaterial({
    name:'Sutro water', uniforms, fog:true, defines:low ? {LOW:1} : {},
    vertexShader:VERTEX, fragmentShader:WATER,
  });
  if (!bay?.tWater) material.addEventListener('dispose', () => uniforms.slopes.value.dispose());
  const geometry = new T.BufferGeometry(), points = [], bounds = [], indices = [];
  for (const pool of pools) {
    const [x0,z0,x1,z1] = pool, i = points.length / 3;
    points.push(x0,LEVEL,z0, x0,LEVEL,z1, x1,LEVEL,z1, x1,LEVEL,z0);
    bounds.push(...pool,...pool,...pool,...pool);
    indices.push(i,i+1,i+2, i,i+2,i+3);
  }
  geometry.setAttribute('position',new T.Float32BufferAttribute(points,3));
  geometry.setAttribute('basin',new T.Float32BufferAttribute(bounds,4));
  geometry.setIndex(indices);
  group.add(new T.Mesh(geometry,material));

  const count = 18;
  const strokes = new T.InstancedBufferAttribute(new Float32Array(count*4),4);
  const basins = new T.InstancedBufferAttribute(new Float32Array(count*4),4);
  const quads = new T.InstancedBufferGeometry();
  const y = LEVEL + .004;
  quads.setAttribute('position',new T.Float32BufferAttribute([-.86,y,-.45, -.86,y,2.2, .86,y,2.2, .86,y,-.45],3));
  quads.setIndex([0,1,2,0,2,3]);
  quads.setAttribute('stroke',strokes);
  quads.setAttribute('basin',basins);
  geometry.computeBoundingSphere();
  quads.boundingSphere = geometry.boundingSphere.clone();
  const wakes = new T.Mesh(quads,new T.ShaderMaterial({
    name:'Sutro wakes', uniforms, fog:true, transparent:true, depthWrite:false,
    defines:{WAKE:1}, vertexShader:VERTEX, fragmentShader:FOAM,
  }));
  group.add(wakes);
  wakes.visible = false;
  const last = [];
  return function update(seconds, camera, swimmers = []) {
    uniforms.seconds.value = seconds;
    let visible = 0;
    for (let i=0; i<Math.min(swimmers.length,count); i++) {
      const {x,z} = swimmers[i], prior = last[i];
      if (!prior) { last[i] = {x,z}; continue; }
      const dx = prior.x - x, dz = prior.z - z, distance = Math.hypot(dx,dz);
      prior.x = x; prior.z = z;
      if (distance < .00001 || distance > 2) continue;
      const pool = pools.find(([x0,z0,x1,z1]) => x>=x0 && x<=x1 && z>=z0 && z<=z1);
      if (!pool) continue;
      strokes.setXYZW(visible,x,z,dx/distance,dz/distance);
      basins.setXYZW(visible++, ...pool);
    }
    quads.instanceCount = visible;
    wakes.visible = visible > 0;
    if (visible) strokes.needsUpdate = basins.needsUpdate = true;
  };
}
