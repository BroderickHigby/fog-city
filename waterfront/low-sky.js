import * as T from 'three';
import { waterSlopeTexture } from './art/noise.js';
import { DEFAULT_WEATHER, PRESETS } from './art/presets.js';
import { STARLIGHT } from './art/starlight.js';
import { displayHexToScene, hexToLinear, acesFilmic, acesFilmicInverse, linearToSrgb, srgbToLinear } from './art/tonemap.js';
// Reduced-detail weather for integrated GPUs. The same world, curb and car
// physics run on both presets.
//
// (low-sky, 2026-12-15: Low gets Medium's light and sky, without clouds, shadows or a sky mirror)
// - Light: the sun and the sky light carry the preset's radiance in their colours and have the full
//   atmosphere's names, so the look (look/index.js) gives them the same per-weather intensities as on
//   Medium. Before, the look missed the sun (it casts no shadow) and wrote its multiplier over the sky
//   light's preset intensity: Low's shade had about 0.6 of Medium's sky light and its sun 0.75 of the sun.
// - Sky: the full atmosphere's gradient (art/sky.js fcSkyBase, mirrored below and in lowSkyRadiance):
//   four stops, warm under the sun and cool away from it, the sun's glow and disc, tone mapped as on
//   Medium, melting into the fog colour at the horizon. Before: one warm-to-blue blend all round.
//   The dome is drawn at the far plane after the city, so only the uncovered sky pixels run it
//   (before, it ran on every pixel of the screen first and the city painted over it).
// - Haze: the fog colour is the horizon's colour across the camera's view, as the atmosphere makes it,
//   and the Bay fades toward the same colour over its own haze distance, so far roofs and water meet
//   the sky behind them.

const RAD = Math.PI / 180;
const clamp01 = (x) => Math.min(1, Math.max(0, x));

/** A weather preset as the Low dome's numbers: scene-linear radiance, as art/sky.js reads the sky. */
export function lowSkyState(p) {
  const s = p.sky, az = p.sun.azimuth * RAD, el = p.sun.elevation * RAD;
  const t1 = Math.sqrt(Math.sin(s.stops[0] * RAD)), t2 = Math.sqrt(Math.sin(s.stops[1] * RAD));
  const band0 = Math.sin(s.band[0] * RAD);
  return {
    sunDir: [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)],
    sunFlat: [Math.sin(az), -Math.cos(az)],
    sunTint: hexToLinear(s.glow.tint),
    zenith: displayHexToScene(s.zenith), mid: displayHexToScene(s.mid),
    horizon: displayHexToScene(s.horizon), horizonSun: displayHexToScene(s.horizonSun),
    haze: displayHexToScene(s.haze), hazeSun: displayHexToScene(s.hazeSun),
    warmPow: s.warmPow,
    // piecewise linear in t = sqrt(sin(elevation)): 1/t1, t1, 1/(t2 - t1), t2; top = 1/(1 - t2)
    stops: [1 / t1, t1, 1 / (t2 - t1), t2], top: 1 / (1 - t2),
    glow: [s.glow.wide, s.glow.mid, s.glow.tight, p.sun.disc],
    disc: [Math.cos(p.sun.radius * RAD), Math.cos(p.sun.radius * RAD * 0.7)],
    band: [band0, Math.max(Math.sin(s.band[1] * RAD), band0 + 1e-4)],
    stars: s.stars ?? 0,
  };
}

/** Scene radiance of the Low dome toward unit direction d, without the disc and stars (the GLSL below on the CPU). */
export function lowSkyRadiance(st, d) {
  const y = Math.max(d[1], 0);
  const cosAz = Math.min(1, Math.max(-1, (d[0] * st.sunFlat[0] + d[2] * st.sunFlat[1]) / Math.max(Math.hypot(d[0], d[2]), 1e-4)));
  const warm = Math.log2(Math.max(0.5 + 0.5 * cosAz, 1e-4)) * st.warmPow;
  const w0 = 2 ** warm, w1 = 2 ** (warm * 1.4), t = Math.sqrt(y);
  const f1 = clamp01(t * st.stops[0]), f2 = clamp01((t - st.stops[1]) * st.stops[2]), f3 = clamp01((t - st.stops[3]) * st.top);
  const m = Math.max(d[0] * st.sunDir[0] + d[1] * st.sunDir[1] + d[2] * st.sunDir[2], 0), lm = Math.log2(Math.max(m, 1e-6));
  const glow = st.glow[0] * m * m * m * 2 ** (-9 * Math.LOG2E * y) + st.glow[1] * 2 ** (lm * 42) + st.glow[2] * 2 ** (lm * 720);
  const out = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const c0 = st.horizon[i] + (st.horizonSun[i] - st.horizon[i]) * w0, c1 = st.haze[i] + (st.hazeSun[i] - st.haze[i]) * w1;
    let c = c0 + (c1 - c0) * f1;
    c += (st.mid[i] - c) * f2;
    c += (st.zenith[i] - c) * f3;
    out[i] = c + st.sunTint[i] * glow;
  }
  return out;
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
uniform vec3 uSunDir, uSunTint, uZenith, uMid, uHorizon, uHorizonSun, uHaze, uHazeSun, fogColor;
uniform vec2 uSunFlat;  // the sun's compass direction (x, z), unit
uniform vec4 uStops;    // 1/t1, t1, 1/(t2-t1), t2 for t = sqrt(sin(elevation)): the haze and mid stops
uniform vec4 uShape;    // warm power, 1/(1-t2), starlight, unused
uniform vec4 uGlow;     // wide, mid and tight glow; sun disc radiance
uniform vec4 uDisc;     // cos(outer radius), cos(inner radius); fog band start and end, sin(elevation)
varying vec3 vDir;
${STARLIGHT}
void main() {
  vec3 d = normalize(vDir);
  float y = max(d.y, 0.0);
  // art/sky.js fcSkyBase without branches: horizon and haze stops warm toward the sun, then mid and zenith,
  // piecewise linear in sqrt(elevation) (no flat spots at the stops, so no bands)
  float side = 0.5 + 0.5 * clamp(dot(d.xz, uSunFlat) * inversesqrt(max(dot(d.xz, d.xz), 1e-8)), -1.0, 1.0);
  float warm = log2(max(side, 1e-4)) * uShape.x;
  float t = sqrt(y);
  vec3 col = mix(mix(uHorizon, uHorizonSun, exp2(warm)), mix(uHaze, uHazeSun, exp2(warm * 1.4)), clamp(t * uStops.x, 0.0, 1.0));
  col = mix(col, uMid, clamp((t - uStops.y) * uStops.z, 0.0, 1.0));
  col = mix(col, uZenith, clamp((t - uStops.w) * uShape.y, 0.0, 1.0));
  // the sun's wide, mid and tight glow (pow(m, 3), pow(m, 42), pow(m, 720)) and its disc
  float mu = dot(d, uSunDir), m = max(mu, 0.0), lm = log2(max(m, 1e-6));
  col += uSunTint * (uGlow.x * m * m * m * exp2(-12.984255 * y) + uGlow.y * exp2(lm * 42.0) + uGlow.z * exp2(lm * 720.0)
    + uGlow.w * smoothstep(uDisc.x, uDisc.y, mu) * smoothstep(-0.004, 0.012, d.y));
  if (uShape.z > 0.0) col += fcStars(d) * uShape.z;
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
 const su={...T.UniformsUtils.clone(T.UniformsLib.fog),uSunDir:wu.sunDir,uSunFlat:{value:new T.Vector2(0,-1)},uSunTint:v3(),
   uZenith:v3(),uMid:v3(),uHorizon:v3(),uHorizonSun:v3(),uHaze:v3(),uHazeSun:v3(),uStops:v4(),uShape:v4(),uGlow:v4(),uDisc:v4()};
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
  su.uSunFlat.value.fromArray(st.sunFlat); su.uSunTint.value.fromArray(st.sunTint);
  su.uZenith.value.fromArray(st.zenith); su.uMid.value.fromArray(st.mid);
  su.uHorizon.value.fromArray(st.horizon); su.uHorizonSun.value.fromArray(st.horizonSun);
  su.uHaze.value.fromArray(st.haze); su.uHazeSun.value.fromArray(st.hazeSun);
  su.uStops.value.fromArray(st.stops); su.uShape.value.set(st.warmPow, st.top, st.stars, 0);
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
