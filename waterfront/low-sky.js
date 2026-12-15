import * as T from 'three';
import { waterSlopeTexture } from './art/noise.js';
import { DEFAULT_WEATHER, PRESETS } from './art/presets.js';
import { STARLIGHT } from './art/starlight.js';
import { SKY_GLOW, skyGradient, skyRadiance } from './art/sky.js';
import { displayHexToScene, hexToLinear, acesFilmic, acesFilmicInverse, linearToSrgb, srgbToLinear } from './art/tonemap.js';
// Reduced-detail weather for integrated GPUs. The same world, curb and car
// physics run on both presets.
//
// (low-sky, 2026-12-15: Low gets Medium's light and sky, without clouds, shadows or a sky mirror)
// - Light: the sun and the sky light carry the preset's radiance in their colours and have the full
//   atmosphere's names, so the look (look/index.js) gives them the same per-weather intensities as on
//   Medium. Before, the look missed the sun (it casts no shadow) and wrote its multiplier over the sky
//   light's preset intensity: Low's shade had about 0.6 of Medium's sky light and its sun 0.75 of the sun.
// - Sky: the full atmosphere's sky without clouds (art/sky.js fcSkyBase): the six stops blended in OkLab along
//   the monotone cubic in sqrt(elevation), warm under the sun and cool away from it, the broad forward scattering,
//   the sun's glow (reddened on the horizon, yellower higher up) and its disc, tone mapped as on Medium, melting
//   into the fog colour at the horizon.
//   (low-sky-cost, 2026-12-15) Everything in it that changes slowly across the sky is a table baked once per
//   weather from art/sky.js skyRadiance itself (the full sky's own CPU mirror, held to its GLSL by art/sky.spec):
//   48 x 64 half floats, 24 KB, over x = |sin(half the azimuth from the sun)| and t = sqrt(sin(elevation)), so
//   the texels crowd round the sun's azimuth and the horizon, where the sky changes fastest. A sky pixel reads
//   it once and adds what is too sharp for a table: the aureole and core round the sun (one inversesqrt each)
//   and the disc. Before, each sky pixel ran the whole OkLab cubic (two monotone tangents, the matrix, three
//   lobes): 327 scalar ops and 15 transcendental calls with tone mapping, fog band and dither; now 145 and 11,
//   plus one fetch from a table that stays in the texture cache (the piecewise-linear Low dome before the OkLab
//   rewrite: 162 and 15). On screen it is the full sky to within 0.37 of an 8-bit step (low-sky.spec), and a
//   change to the full sky's colours or gradient reaches Low with no second copy to keep in step.
//   Not mirrored: the disc's one-pixel rim and limb darkening (they need fwidth; Low keeps its smooth rim) and
//   the triangular dither (Low: half a step). The dome is drawn at the far plane after the city, so only the
//   uncovered sky pixels run it (before, it ran on every pixel of the screen first and the city painted over it).
// - Haze: the fog colour is the horizon's colour across the camera's view, as the atmosphere makes it,
//   and the Bay fades toward the same colour over its own haze distance, so far roofs and water meet
//   the sky behind them.

const RAD = Math.PI / 180;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
// sqrt(k) of art/sky.js's two sharp Henyey-Greenstein lobes (fcLowLobe takes sqrt(k))
const LOBE = Object.freeze({ aureole: Math.sqrt(SKY_GLOW.aureole), core: Math.sqrt(SKY_GLOW.core) });
/** A number as a GLSL float literal. */
const glf = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));
/** art/sky.js skyLobe as the Low dome evaluates it: (sk / sqrt(sk^2 + om))^3 = (k / (k + om))^1.5. */
const lowLobe = (sk, om) => { const r = sk / Math.sqrt(sk * sk + om); return r * r * r; };

/**
 * The Low dome's sky table, RGBA half floats (48 x 64 x 8 bytes = 24 KB). Column i is x = i / (width - 1) =
 * |sin(half the azimuth from the sun)|, row j is t = j / (height - 1) = sqrt(sin(elevation)). rgb: the full sky's
 * radiance (art/sky.js skyRadiance) less the sun's aureole and core; a: how far the glow's tint has turned from
 * the horizon's to the high sky's (art/sky.js liftTop).
 */
export const LOW_SKY_TABLE = Object.freeze({ width: 48, height: 64 });
const TW = LOW_SKY_TABLE.width, TH = LOW_SKY_TABLE.height;
// texel centres: (x * (width - 1) + 0.5) / width, (t * (height - 1) + 0.5) / height
const TABLE_SCALE = [(TW - 1) / TW, (TH - 1) / TH], TABLE_BIAS = [0.5 / TW, 0.5 / TH];

/** The unit direction of table texel (x, t) for a sun at compass direction sunFlat. */
function tableDirection(sunFlat, x, t) {
  // cos and sin of the azimuth from the sun (one side of it: the sky is mirror-symmetric about the sun's azimuth)
  const c = 1 - 2 * x * x, s = 2 * x * Math.sqrt(Math.max(1 - x * x, 0));
  const y = t * t, h = Math.sqrt(Math.max(1 - y * y, 0)), [fx, fz] = sunFlat;
  return [(fx * c - fz * s) * h, y, (fz * c + fx * s) * h];
}

/** What the shader adds to the table: the aureole and core in the glow's tint (lift: the table's alpha). */
function sunLobes(st, d, lift) {
  const om = Math.max(1 - (d[0] * st.sunDir[0] + d[1] * st.sunDir[1] + d[2] * st.sunDir[2]), 0);
  const g = st.glow[1] * lowLobe(LOBE.aureole, om) + st.glow[2] * lowLobe(LOBE.core, om);
  return st.sunTint.map((v, i) => (v + (st.mie[i] - v) * lift) * g);
}

/** Bake the sky table for state st (RGBA half floats, LOW_SKY_TABLE texels). */
function bakeSkyTable(st) {
  const half = new Uint16Array(TW * TH * 4), toHalf = T.DataUtils.toHalfFloat;
  for (let j = 0; j < TH; j++) {
    const t = j / (TH - 1), lift = smooth(0, SKY_GLOW.liftTop, t * t);
    for (let i = 0; i < TW; i++) {
      const d = tableDirection(st.sunFlat, i / (TW - 1), t), sky = skyRadiance(st, d), sun = sunLobes(st, d, lift), o = (j * TW + i) * 4;
      for (let k = 0; k < 3; k++) half[o + k] = toHalf(sky[k] - sun[k]);
      half[o + 3] = toHalf(lift);
    }
  }
  return half;
}

/** The table at (x, t) as the GPU filters it: bilinear between texel centres, clamped to the edge. */
function sampleSkyTable(half, x, t) {
  const fx = clamp01(x) * (TW - 1), fy = clamp01(t) * (TH - 1);
  const i = Math.min(Math.floor(fx), TW - 2), j = Math.min(Math.floor(fy), TH - 2), ax = fx - i, ay = fy - j;
  const at = (ii, jj, k) => T.DataUtils.fromHalfFloat(half[(jj * TW + ii) * 4 + k]);
  return [0, 1, 2, 3].map((k) => (at(i, j, k) * (1 - ax) + at(i + 1, j, k) * ax) * (1 - ay) + (at(i, j + 1, k) * (1 - ax) + at(i + 1, j + 1, k) * ax) * ay);
}

// the baked state per preset object, kept while the preset's sun and sky are unchanged (a weather switch back bakes nothing)
const baked = new WeakMap();

/**
 * A weather preset as the Low dome's numbers: scene-linear radiance under the names art/sky.js reads (as
 * atmosphere.js resolvePreset gives them), and its sky table (`table`, RGBA half floats). Read only.
 */
export function lowSkyState(p) {
  const key = JSON.stringify([p.sun, p.sky]), hit = baked.get(p);
  if (hit?.key === key) return hit.st;
  const s = p.sky, az = p.sun.azimuth * RAD, el = p.sun.elevation * RAD;
  const band0 = Math.sin(s.band[0] * RAD);
  const st = {
    sunDir: [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)],
    sunTint: hexToLinear(s.glow.tint),
    zenith: displayHexToScene(s.zenith), mid: displayHexToScene(s.mid),
    horizon: displayHexToScene(s.horizon), horizonSun: displayHexToScene(s.horizonSun),
    haze: displayHexToScene(s.haze), hazeSun: displayHexToScene(s.hazeSun),
    warmPow: s.warmPow, hazeStop: Math.sin(s.stops[0] * RAD), midStop: Math.sin(s.stops[1] * RAD),
    glowWide: s.glow.wide, glowMid: s.glow.mid, glowTight: s.glow.tight,
    sunFlat: [Math.sin(az), -Math.cos(az)],
    glow: [s.glow.wide, s.glow.mid, s.glow.tight, p.sun.disc],
    disc: [Math.cos(p.sun.radius * RAD), Math.cos(p.sun.radius * RAD * 0.7)],
    band: [band0, Math.max(Math.sin(s.band[1] * RAD), band0 + 1e-4)],
    stars: s.stars ?? 0,
  };
  // the glow's tint high in the sky and the broad forward-scatter gain, as the full sky uploads them
  st.mie = skyGradient(st).mie;
  st.table = bakeSkyTable(st);
  baked.set(p, { key, st });
  return st;
}

/** Scene radiance of the Low dome toward unit direction d, without the disc and stars (the GLSL below on the CPU). */
export function lowSkyRadiance(st, d) {
  const c = (d[0] * st.sunFlat[0] + d[2] * st.sunFlat[1]) / Math.sqrt(Math.max(1 - d[1] * d[1], 1e-8));
  const sky = sampleSkyTable(st.table, Math.sqrt(Math.max(0.5 - 0.5 * c, 0)), Math.sqrt(Math.max(d[1], 0)));
  const sun = sunLobes(st, d, sky[3]);
  return [sky[0] + sun[0], sky[1] + sun[1], sky[2] + sun[2]];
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
uniform sampler2D uSkyTable; // the sky less the aureole and core (rgb), the glow tint's lift (a): lowSkyState
uniform vec4 uSkyMie;   // the glow's tint high in the sky (art/sky.js skyGradient); unused
uniform vec4 uSunFlat;  // the sun's compass direction (x, z), unit; starlight; unused
uniform vec4 uGlow;     // unused (the wide glow is in the table); mid and tight glow; sun disc radiance
uniform vec4 uDisc;     // cos(outer radius), cos(inner radius); fog band start and end, sin(elevation)
varying vec3 vDir;
// art/sky.js fcLobe, (k / (k + om))^1.5, as (sqrt(k) / sqrt(k + om))^3: one inversesqrt for its division and sqrt
float fcLowLobe(float sk, float om) { float r = sk * inversesqrt(sk * sk + om); return r * r * r; }
${STARLIGHT}
void main() {
  vec3 d = normalize(vDir);
  // art/sky.js fcSkyBase from the table (lowSkyState): x = |sin(half the azimuth from the sun)|, from the cosine
  // of that azimuth; t = sqrt(sin(elevation)). Below the horizon it reads the horizon (the fog band covers it).
  float c = dot(d.xz, uSunFlat.xy) * inversesqrt(max(1.0 - d.y * d.y, 1e-8));
  vec4 sky = texture2D(uSkyTable, vec2(sqrt(max(0.5 - 0.5 * c, 0.0)), sqrt(max(d.y, 0.0)))
    * vec2(${TABLE_SCALE.map(glf)}) + vec2(${TABLE_BIAS.map(glf)}));
  // the aureole and core round the disc, too sharp for the table, in the glow's colour (reddened on the horizon,
  // yellower higher up), then the disc
  float mu = dot(d, uSunDir), om = max(1.0 - mu, 0.0);
  vec3 col = sky.rgb + mix(uSunTint, uSkyMie.rgb, sky.a) * (uGlow.y * fcLowLobe(${glf(LOBE.aureole)}, om) + uGlow.z * fcLowLobe(${glf(LOBE.core)}, om));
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
   uSkyMie:v4(),uGlow:v4(),uDisc:v4()};
 // the sky table (lowSkyState): linear, no mipmaps, clamped at its edges; filled per weather
 su.uSkyTable={value:new T.DataTexture(new Uint16Array(TW*TH*4),TW,TH,T.RGBAFormat,T.HalfFloatType,T.UVMapping,
   T.ClampToEdgeWrapping,T.ClampToEdgeWrapping,T.LinearFilter,T.LinearFilter)};
 // a smooth gradient sampled 1:1 by screen direction: magFilter and minFilter both Linear, mipmaps add nothing
 su.uSkyTable.value.minFilter=T.LinearFilter;su.uSkyTable.value.name='low-sky-table';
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
  su.uSkyMie.value.fromArray(st.mie);
  su.uSkyTable.value.image.data.set(st.table); su.uSkyTable.value.needsUpdate = true;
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
