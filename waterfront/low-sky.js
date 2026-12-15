import * as T from 'three';
import { waterSlopeTexture } from './art/noise.js';
import { DEFAULT_WEATHER, PRESETS } from './art/presets.js';
import { STARLIGHT } from './art/starlight.js';
import { SKY_GLOW, SKY_OKLAB, skyGradient, setSkyGradient, fromSkyQ, skySlope } from './art/sky.js';
import { displayHexToScene, hexToLinear, acesFilmic, acesFilmicInverse, linearToSrgb, srgbToLinear } from './art/tonemap.js';
// Reduced-detail weather for integrated GPUs. The same world, curb and car
// physics run on both presets.
//
// (low-sky, 2026-12-15: Low gets Medium's light and sky, without clouds, shadows or a sky mirror)
// - Light: the sun and the sky light carry the preset's radiance in their colours and have the full
//   atmosphere's names, so the look (look/index.js) gives them the same per-weather intensities as on
//   Medium. Before, the look missed the sun (it casts no shadow) and wrote its multiplier over the sky
//   light's preset intensity: Low's shade had about 0.6 of Medium's sky light and its sun 0.75 of the sun.
// - Sky: the full atmosphere's sky without clouds (art/sky.js fcSkyBase, mirrored below and in lowSkyRadiance):
//   the six stops blended in OkLab along the same monotone cubic in sqrt(elevation), warm under the sun and cool
//   away from it, the broad forward scattering, the sun's glow (reddened on the horizon, yellower higher up) and
//   its disc, tone mapped as on Medium, melting into the fog colour at the horizon. The OkLab helpers, stops and
//   glow constants come from art/sky.js; what is the same for every pixel (the stop positions and their
//   reciprocals) is worked out once per weather, and the glow lobes take one inversesqrt each, so a sky pixel
//   makes as many transcendental calls as the old piecewise-linear Low dome (9), with about twice its arithmetic
//   (the cubic's two monotone tangents and OkLab's matrix: some 330 scalar ops with tone mapping and dither, from
//   160), no texture, the same two draws and programs. Not mirrored: the disc's one-pixel
//   rim and limb darkening (they need fwidth; Low keeps its smooth rim) and the triangular dither (Low: half a step).
//   The dome is drawn at the far plane after the city, so only the uncovered sky pixels run it
//   (before, it ran on every pixel of the screen first and the city painted over it).
// - Haze: the fog colour is the horizon's colour across the camera's view, as the atmosphere makes it,
//   and the Bay fades toward the same colour over its own haze distance, so far roofs and water meet
//   the sky behind them.

const RAD = Math.PI / 180;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
// sqrt(k) of art/sky.js's three Henyey-Greenstein lobes (fcLowLobe takes sqrt(k)); exp(-9 y) as exp2
const LOBE = Object.freeze({ broad: Math.sqrt(SKY_GLOW.broad), aureole: Math.sqrt(SKY_GLOW.aureole), core: Math.sqrt(SKY_GLOW.core) });
const EXP9 = 9 * Math.LOG2E;
/** A number as a GLSL float literal. */
const glf = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));
/** art/sky.js skyLobe as the Low dome evaluates it: (sk / sqrt(sk^2 + om))^3 = (k / (k + om))^1.5. */
const lowLobe = (sk, om) => { const r = sk / Math.sqrt(sk * sk + om); return r * r * r; };

/** A weather preset as the Low dome's numbers: scene-linear radiance, as art/sky.js reads the sky. */
export function lowSkyState(p) {
  const s = p.sky, az = p.sun.azimuth * RAD, el = p.sun.elevation * RAD;
  const band0 = Math.sin(s.band[0] * RAD);
  // the stops' positions in t = sqrt(sin(elevation)) and the segments' lengths, clamped as fcSkyBase clamps them
  const t1 = Math.max(Math.sqrt(Math.sin(s.stops[0] * RAD)), 1e-3), t2 = Math.sqrt(Math.sin(s.stops[1] * RAD));
  const h1 = Math.max(t2 - t1, 1e-3), h2 = Math.max(1 - t2, 1e-3);
  const st = {
    // the names art/sky.js skyGradient reads (as atmosphere.js resolvePreset gives them)
    sunDir: [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)],
    sunTint: hexToLinear(s.glow.tint),
    zenith: displayHexToScene(s.zenith), mid: displayHexToScene(s.mid),
    horizon: displayHexToScene(s.horizon), horizonSun: displayHexToScene(s.horizonSun),
    haze: displayHexToScene(s.haze), hazeSun: displayHexToScene(s.hazeSun),
    glowMid: s.glow.mid,
    sunFlat: [Math.sin(az), -Math.cos(az)],
    warmPow: s.warmPow,
    knots: [t1, t2, h1, h2], inv: [1 / t1, 1 / h1, 1 / h2],
    glow: [s.glow.wide, s.glow.mid, s.glow.tight, p.sun.disc],
    disc: [Math.cos(p.sun.radius * RAD), Math.cos(p.sun.radius * RAD * 0.7)],
    band: [band0, Math.max(Math.sin(s.band[1] * RAD), band0 + 1e-4)],
    stars: s.stars ?? 0,
  };
  // the six stops in OkLab's cube-root LMS and the scatter values, as the full sky uploads them
  const g = skyGradient(st);
  st.q = g.q; st.mie = g.mie;
  return st;
}

/** Scene radiance of the Low dome toward unit direction d, without the disc and stars (the GLSL below on the CPU). */
export function lowSkyRadiance(st, d) {
  const y = Math.max(d[1], 0);
  const cosAz = Math.min(1, Math.max(-1, (d[0] * st.sunFlat[0] + d[2] * st.sunFlat[1]) / Math.max(Math.hypot(d[0], d[2]), 1e-4)));
  const warm = Math.log2(Math.max(0.5 + 0.5 * cosAz, 1e-4)) * st.warmPow;
  const [Q0, Q1, Q2, Q3, Q4, Q5] = st.q, [t1, t2, h1, h2] = st.knots, [i0, i1, i2] = st.inv;
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k), sec = (a, b, k) => a.map((v, i) => (b[i] - v) * k);
  const q0 = mix(Q0, Q1, 2 ** warm), q1 = mix(Q2, Q3, 2 ** (warm * 1.4));
  const s0 = sec(q0, q1, i0), s1 = sec(q1, Q4, i1), s2 = sec(Q4, Q5, i2);
  const m1 = skySlope(s0, s1), m2 = skySlope(s1, s2);
  const t = Math.sqrt(y);
  let [a, b, ma, mb, t0, h, inv] = [q0, q1, s0, m1, 0, t1, i0];
  if (t >= t2) [a, b, ma, mb, t0, h, inv] = [Q4, Q5, m2, s2, t2, h2, i2];
  else if (t >= t1) [a, b, ma, mb, t0, h, inv] = [q1, Q4, m1, m2, t1, h1, i1];
  const u = clamp01((t - t0) * inv), u2 = u * u, u3 = u2 * u;
  const col = fromSkyQ(a.map((v, i) => (2 * u3 - 3 * u2 + 1) * v + (3 * u2 - 2 * u3) * b[i] + h * ((u3 - 2 * u2 + u) * ma[i] + (u3 - u2) * mb[i])));
  const mu = d[0] * st.sunDir[0] + d[1] * st.sunDir[1] + d[2] * st.sunDir[2], om = Math.max(1 - mu, 0), m = Math.max(mu, 0);
  const lit = 1 + st.mie[3] * lowLobe(LOBE.broad, om) / (1 + y);
  const k = clamp01(y / SKY_GLOW.liftTop), lift = k * k * (3 - 2 * k);
  const glow = st.glow[0] * m * m * m * 2 ** (-EXP9 * y) + st.glow[1] * lowLobe(LOBE.aureole, om) + st.glow[2] * lowLobe(LOBE.core, om);
  return col.map((c, i) => c * lit + (st.sunTint[i] + (st.mie[i] - st.sunTint[i]) * lift) * glow);
}

/**
 * The scene fog colour for a camera looking along compass azimuth `az` with horizontal field `hfov`
 * (radians): the horizon's display colour averaged across the view, weighted to the middle, as
 * atmosphere.js makes it. sRGB 0..1. aces false: no tone mapping (colours clamp at 1).
 */
export function lowFogColour(st, az, hfov, exposure = 1, aces = true) {
  let r = 0, g = 0, b = 0, wsum = 0;
  for (let i = -3; i <= 3; i++) {
    const t = i / 3, w = 1 - 0.55 * Math.abs(t), a = az + t * hfov * 0.5;
    const lin = lowSkyRadiance(st, [Math.sin(a), 0, -Math.cos(a)]);
    const disp = aces ? acesFilmic(lin, exposure) : lin.map((x) => Math.min(1, x));
    r += linearToSrgb(disp[0]) * w; g += linearToSrgb(disp[1]) * w; b += linearToSrgb(disp[2]) * w; wsum += w;
  }
  return [r / wsum, g / wsum, b / wsum];
}

const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
#ifdef FC_REVERSED_DEPTH
  p.z = 0.0;
#else
  p.z = p.w;
#endif
  gl_Position = p;
}`;

const SKY_FRAGMENT = /* glsl */ `
uniform vec3 uSunDir, uSunTint, fogColor;
uniform vec3 uSkyQ[6];  // art/sky.js's six stops in OkLab's cube-root LMS, horizon to zenith (setSkyGradient)
uniform vec4 uSkyMie;   // the glow's tint high in the sky; the broad forward-scatter gain (setSkyGradient)
uniform vec4 uStops;    // t1, t2: the haze and mid stops in t = sqrt(sin(elevation)); h1, h2: the segments above them
uniform vec4 uShape;    // 1/t1, 1/h1, 1/h2, warm power
uniform vec4 uSunFlat;  // the sun's compass direction (x, z), unit; starlight; unused
uniform vec4 uGlow;     // wide, mid and tight glow; sun disc radiance
uniform vec4 uDisc;     // cos(outer radius), cos(inner radius); fog band start and end, sin(elevation)
varying vec3 vDir;
${SKY_OKLAB}
// art/sky.js fcLobe, (k / (k + om))^1.5, as (sqrt(k) / sqrt(k + om))^3: one inversesqrt for its division and sqrt
float fcLowLobe(float sk, float om) { float r = sk * inversesqrt(sk * sk + om); return r * r * r; }
${STARLIGHT}
void main() {
  vec3 d = normalize(vDir);
  float y = max(d.y, 0.0);
  // art/sky.js fcSkyBase, with what is the same for every pixel worked out per weather (lowSkyState): the six
  // stops in OkLab, the low two warm toward the sun, on a monotone cubic in t = sqrt(elevation)
  float side = 0.5 + 0.5 * clamp(dot(d.xz, uSunFlat.xy) * inversesqrt(max(dot(d.xz, d.xz), 1e-8)), -1.0, 1.0);
  float warm = log2(max(side, 1e-4)) * uShape.w;
  vec3 q0 = mix(uSkyQ[0], uSkyQ[1], exp2(warm)), q1 = mix(uSkyQ[2], uSkyQ[3], exp2(warm * 1.4));
  vec3 s0 = (q1 - q0) * uShape.x, s1 = (uSkyQ[4] - q1) * uShape.y, s2 = (uSkyQ[5] - uSkyQ[4]) * uShape.z;
  vec3 m1 = fcSkySlope(s0, s1), m2 = fcSkySlope(s1, s2);
  float t = sqrt(y);
  vec3 a = q0, b = q1, ma = s0, mb = m1;
  float t0 = 0.0, h = uStops.x, inv = uShape.x;
  if (t >= uStops.y) { a = uSkyQ[4]; b = uSkyQ[5]; ma = m2; mb = s2; t0 = uStops.y; h = uStops.w; inv = uShape.z; }
  else if (t >= uStops.x) { a = q1; b = uSkyQ[4]; ma = m1; mb = m2; t0 = uStops.x; h = uStops.z; inv = uShape.y; }
  float u = clamp((t - t0) * inv, 0.0, 1.0), u2 = u * u, u3 = u2 * u;
  vec3 col = fcSkyRgb((2.0 * u3 - 3.0 * u2 + 1.0) * a + (3.0 * u2 - 2.0 * u3) * b + h * ((u3 - 2.0 * u2 + u) * ma + (u3 - u2) * mb));
  // forward scattering in the sky's own hue, then the sun's glow in its colour (reddened on the horizon,
  // yellower higher up) and its disc
  float mu = dot(d, uSunDir), om = max(1.0 - mu, 0.0), m = max(mu, 0.0);
  col *= 1.0 + uSkyMie.w * fcLowLobe(${glf(LOBE.broad)}, om) / (1.0 + y);
  vec3 tint = mix(uSunTint, uSkyMie.rgb, smoothstep(0.0, ${glf(SKY_GLOW.liftTop)}, y));
  col += tint * (uGlow.x * m * m * m * exp2(${glf(-EXP9)} * y) + uGlow.y * fcLowLobe(${glf(LOBE.aureole)}, om) + uGlow.z * fcLowLobe(${glf(LOBE.core)}, om));
  col += uSunTint * (uGlow.w * smoothstep(uDisc.x, uDisc.y, mu) * smoothstep(-0.004, 0.012, d.y));
  if (uSunFlat.z > 0.0) col += fcStars(d) * uSunFlat.z;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // the horizon melts into the scene fog colour, in display space as three.js fogs the city
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 1.0 - smoothstep(uDisc.z, uDisc.w, d.y));
  // half a display step of fixed noise: no bands in the long dusk gradients
  gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
}`;

export function createLowSky(scene,renderer){
 // The look finds these two by the atmosphere's names and sets their intensities (its per-weather multipliers).
 const hemi=new T.HemisphereLight(0xffffff,0x000000,1),sun=new T.DirectionalLight(0xffffff,1);
 hemi.name='atmosphere-hemisphere';sun.name='atmosphere-sun';
 sun.position.set(-900,420,-460);scene.add(hemi,sun);
 const fog=new T.FogExp2(0x808890,.0002);scene.fog=fog;scene.background=fog.color;
 const wu={...T.UniformsUtils.clone(T.UniformsLib.fog),deep:{value:new T.Color()},horizon:{value:new T.Color()},upper:{value:new T.Color()},sunDir:{value:new T.Vector3()},sunTint:{value:new T.Color()},
   time:{value:0},waves:{value:1},haze:{value:0},slope:{value:waterSlopeTexture(2)},spec:{value:0}};
 // Share the full atmosphere's water inputs with local pools. Keep sunTint
 // unscaled for the sea and sky, which apply their own highlight strengths.
 Object.assign(wu,{tWater:wu.slope,uSunDir:wu.sunDir,uSunLight:{value:new T.Color()},uHemiSky:{value:new T.Color()}});
 const sea=new T.Mesh(new T.PlaneGeometry(24000,24000),new T.ShaderMaterial({
   uniforms:wu, fog:true, polygonOffset:true,polygonOffsetFactor:0,polygonOffsetUnits:4,
   vertexShader:`varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
   fragmentShader:`varying vec3 w;uniform vec3 deep,horizon,upper,sunDir,sunTint;uniform float time,waves,fogDensity,haze,spec;uniform sampler2D slope;
    void main(){
      vec3 view=normalize(cameraPosition-w);
      vec2 p=w.xz;
      vec2 a=texture2D(slope,p/42.+vec2(.014,.008)*time).rg-.5;
      vec2 b=texture2D(slope,mat2(.8,-.6,.6,.8)*p/9.+vec2(-.025,.013)*time).ba-.5;
      float dist=length(cameraPosition-w);
      vec3 n=normalize(vec3((a.x+b.x*.55)*waves*.24,1.,(a.y+b.y*.55)*waves*.24));
      vec3 refl=reflect(-view,n);float fresnel=.025+.975*pow(1.-max(dot(n,view),0.),5.);
      vec3 color=mix(deep*(1.12+.16*a.x),mix(horizon,upper,smoothstep(0.,.7,abs(refl.y))),fresnel);
      color+=sunTint*spec*pow(max(dot(n,normalize(view+sunDir)),0.),230.)*.7;
      // the air out to the horizon in view: the Bay's own haze distance and the scene fog, one exponential
      color=mix(color,horizon,1.-exp2(-dist*(haze+fogDensity*fogDensity*dist*1.442695)));
      gl_FragColor=vec4(color,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
 }));
 sea.name='low-sky-water';
 sea.rotation.x=-Math.PI/2;scene.add(sea);
 const v3=()=>({value:new T.Vector3()}),v4=()=>({value:new T.Vector4()});
 const su={...T.UniformsUtils.clone(T.UniformsLib.fog),uSunDir:wu.sunDir,uSunFlat:v4(),uSunTint:v3(),
   uSkyQ:{value:Array.from({length:6},()=>new T.Vector3())},uSkyMie:v4(),uStops:v4(),uShape:v4(),uGlow:v4(),uDisc:v4()};
 const sky=new T.Mesh(new T.SphereGeometry(1,24,12),new T.ShaderMaterial({
  name:'low-sky',side:T.BackSide,depthWrite:false,depthTest:true,depthFunc:T.LessEqualDepth,fog:true,uniforms:su,
  defines:renderer?.capabilities?.reversedDepthBuffer===true?{FC_REVERSED_DEPTH:''}:{},
  vertexShader:SKY_VERTEX,fragmentShader:SKY_FRAGMENT}));
 // at the far plane, after the city's opaque draws (as art/sky.js): early depth rejection skips every covered pixel
 sky.name='low-sky';sky.frustumCulled=false;sky.matrixAutoUpdate=false;sky.renderOrder=1002;scene.add(sky);
 let st=null,weatherId=DEFAULT_WEATHER,viewAz=0,viewFov=1,fogKey='';
 const ahead=new T.Vector3();
 function setFog(az,hfov){
  const exposure=renderer?.toneMappingExposure ?? 1, aces=renderer?.toneMapping!==T.NoToneMapping;
  const key=`${weatherId}|${az.toFixed(3)}|${hfov.toFixed(3)}|${exposure}|${aces}`;
  if(key===fogKey) return;
  fogKey=key;viewAz=az;viewFov=hfov;
  const c=lowFogColour(st,az,hfov,exposure,aces), lin=c.map(srgbToLinear);
  fog.color.setRGB(c[0],c[1],c[2],T.SRGBColorSpace);
  // the Bay fades toward the radiance that shows as that colour
  wu.horizon.value.fromArray(aces?acesFilmicInverse(lin,exposure):lin);
 }
 function setWeather(id){
  weatherId = Object.hasOwn(PRESETS, id) ? id : DEFAULT_WEATHER;
  const p = PRESETS[weatherId];
  st = lowSkyState(p);
  su.uSunFlat.value.set(st.sunFlat[0], st.sunFlat[1], st.stars, 0); su.uSunTint.value.fromArray(st.sunTint);
  setSkyGradient(su, st);
  su.uStops.value.fromArray(st.knots); su.uShape.value.set(st.inv[0], st.inv[1], st.inv[2], st.warmPow);
  su.uGlow.value.fromArray(st.glow); su.uDisc.value.set(st.disc[0], st.disc[1], st.band[0], st.band[1]);
  fog.density = p.fog.density;
  sun.position.fromArray(st.sunDir).multiplyScalar(1000);
  // preset radiance in the colours, as atmosphere.js sets them; the look owns the intensities
  sun.color.set(p.sun.color).multiplyScalar(p.sun.intensity);
  hemi.color.set(p.hemi.sky).multiplyScalar(p.hemi.intensity);
  hemi.groundColor.set(p.hemi.ground).multiplyScalar(p.hemi.intensity);
  wu.deep.value.fromArray(displayHexToScene(p.water.deep));wu.upper.value.fromArray(st.mid);
  wu.sunDir.value.copy(sun.position).normalize();wu.sunTint.value.set(p.sun.color);
  wu.uSunLight.value.copy(sun.color);
  wu.uHemiSky.value.copy(hemi.color);
  wu.waves.value=p.water.waves;wu.spec.value=p.water.spec;wu.haze.value=Math.LOG2E/Math.max(p.water.haze,1);
  fogKey='';setFog(viewAz,viewFov);
 }
 setWeather(DEFAULT_WEATHER);
 return {waterY:0,setWeather,
  get weather(){return weatherId;},
  /** Unit vector toward the sun, world space (read only). */
  sunDirection:wu.sunDir.value,
  update(dt,camera,seconds){
   wu.time.value=Number.isFinite(seconds)?seconds:wu.time.value+dt;
   if(!camera?.getWorldDirection) return;
   camera.getWorldDirection(ahead);
   const vfov=(camera.fov ?? 60)*RAD, hfov=2*Math.atan(Math.tan(vfov/2)*(camera.aspect ?? 1));
   setFog(Math.atan2(ahead.x,-ahead.z),hfov);
  }};
}
