import * as T from 'three';
import { pageQuality } from './load-time/quality.js';

// Fallback display planes in the interior frame (centre and size in metres; the plane faces +Z).
const CLUSTER = { position: [-.37, 1.006, -.542], size: [.34, .108] };
const METER = { position: [.12, 1.021, -.623], size: [.19, .061] };
const numbers = (value, n) => Array.isArray(value) && value.length === n && value.every(Number.isFinite) ? value : null;

// A cab model may place its own displays: cab.extras.displays = { cluster: {...}, meter: {...} }, each
// { position: [x, y, z] (glTF model frame), size: [w, h] (optional), rotation: [rx, ry, rz] (optional,
// radians, XYZ Euler, plane faces +Z before it) }. Missing or malformed fields keep the numbers above.
// The canvas keeps its 3.15 aspect, so a size far from that stretches the drawing.
function display(body, spec, fallback, origin, aspect, glass = null) {
  const canvas = document.createElement('canvas');
  canvas.width = 384; canvas.height = Math.round(canvas.width / aspect);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const position = numbers(spec?.position, 3), size = numbers(spec?.size, 2), rotation = numbers(spec?.rotation, 3);
  const [width, height] = size && size[0] > 0 && size[1] > 0 ? size : fallback.size;
  const geometry = new T.PlaneGeometry(width, height);
  const mesh = new T.Mesh(geometry, glass ? cabinDisplayMaterial(glass, texture, geometry) : new T.MeshBasicMaterial({map:texture, toneMapped:false}));
  mesh.receiveShadow = Boolean(glass);
  if (position) mesh.position.fromArray(position).sub(origin);
  else mesh.position.fromArray(fallback.position);
  if (rotation) mesh.rotation.set(...rotation);
  body.add(mesh);
  return { texture, ctx: canvas.getContext('2d'), canvas };
}

// Cabin surfaces (2026-12-15). The crossover cab's dash, doors, seats and steering wheel use two
// glTF materials, `interior` (moulded plastics, mats, the centre screen) and `upholstery` (leather:
// seats, dash top pad, door inserts, rim), on one 2048 px atlas (about 2 mm a texel). On Medium and High one
// shader hook shared by both (one program, cache key CABIN_PROGRAM) gives them, with no new draw, texture or pass:
//  - micro-shadowing: the atlas's baked occlusion also shades the sun and lamps, as it shades the sky
//    (Chan 2018, "Material advances in Call of Duty: WWII"). The sun's shadow map has 3 to 5 cm texels
//    here, so without it footwells, seat creases and the space under the dash stay sunlit;
//  - grain: a moulded stipple on the plastics and a pebble grain on the leather, in the model's own
//    frame (it moves with the doors and the wheel). It bends the normal only where a grain cell covers
//    a few pixels; smaller grain widens the highlight instead (rougher, never a shimmer);
//  - leather sheen: a soft Charlie sheen lobe, so seat bolsters and the rim catch the light at grazing angles;
//  - the centre screen emits its picture at a fixed luminance: by day it reads as a screen behind dark
//    glass, at dusk it glows like the cluster and meter displays.
export const CABIN_MODEL = 'waterfront-electric-crossover';
export const CABIN_PROGRAM = 'fc-cab-cabin-v1';
// The lit area of the centre screen in the crossover's interior atlas (glTF uv, v down: u0, v0, u1, v1).
export const CABIN_SCREEN_UV = Object.freeze([0.8081, 0.9038, 0.9507, 0.9434]);
// grain: cycles per metre, slope, roughness variance once the grain is too fine to draw, ridged (1: creases
// between pebbles); micro: share of the baked occlusion applied to direct light; sheen: tint strength and
// roughness; screen: emitted radiance (scene-linear, times the atlas colour; the cluster's white reads 0.8).
// display: the cluster and meter planes, lit glass over a picture that emits (rect: all of it).
export const CABIN_SURFACES = Object.freeze({
  interior: Object.freeze({ grain: [830, 0.07, 0.012, 0], micro: 0.55, sheen: [0, 0.5], screen: 1.15 }),
  upholstery: Object.freeze({ grain: [450, 0.1, 0.02, 1], micro: 0.55, sheen: [0.22, 0.55], screen: 0 }),
  display: Object.freeze({ grain: [0, 0, 0, 0], micro: 0, sheen: [0, 0.5], screen: 1.15, rect: Object.freeze([-1, -1, 2, 2]) }),
});
const CABIN_MATERIALS = ['interior', 'upholstery'];
// The display planes sample the atlas's normal and ORM maps at one flat, glossy, unoccluded spot (the centre
// screen's glass, uniform over 280 x 70 texels and in the 512 px start-up mips too), so they share the
// cabin's program and its textures. Their own picture is mapped back to the whole plane by its transform.
// (Binary fractions, so the plane's 0 and 1 map to the same float32 values and back without error.)
export const DISPLAY_TEXEL = Object.freeze([1800 / 2048, 1890 / 2048]);
const DISPLAY_SPAN = 1 / 4096;

/** Micro-shadowing of direct light (mirrors the shader): 1 when unoccluded, 0 in a closed cavity. */
export function microShadow(dotNL, ao, strength = 1) {
  const a = 1 + (ao - 1) * strength;
  return Math.min(1, Math.max(0, dotNL + 2 * a * a - 1));
}
/** Share of the grain drawn as bumps (mirrors the shader), from the pixels one grain cell covers. */
export function grainSeen(pixelsPerCell) {
  const t = Math.min(1, Math.max(0, (pixelsPerCell - 1.5) / 2.5));
  return t * t * (3 - 2 * t);
}

/** The GLSL the hook adds: { vertex: { anchor: text }, fragment: { anchor: text } }, each text put after its anchor. */
export function cabinShader() {
  return {
    vertex: {
      '#include <common>': 'varying vec3 vFcCabObj;',
      '#include <begin_vertex>': 'vFcCabObj = transformed;',
    },
    fragment: {
      '#include <lights_physical_pars_fragment>': CABIN_PARS,
      '#include <emissivemap_fragment>': CABIN_SCREEN,
      '#include <normal_fragment_maps>': CABIN_GRAIN,
      '#include <lights_physical_fragment>': CABIN_LIGHT,
      '#include <lights_fragment_end>': CABIN_SHEEN,
    },
  };
}

const CABIN_PARS = /* glsl */`
uniform vec4 fcCabA; // grain cycles per metre, grain slope, unresolved-grain roughness variance, sheen strength
uniform vec4 fcCabB; // micro-shadow share, screen radiance, sheen roughness, ridged grain
uniform vec4 fcCabScreen; // the lit screen in the atlas (u0, v0, u1, v1)
#ifndef USE_NORMALMAP_OBJECTSPACE
uniform mat3 normalMatrix;
#endif
varying vec3 vFcCabObj;
float fcCabMicroAO = 1.0;
float fcCabRoughExtra = 0.0;
vec3 fcCabSheenTint = vec3( 0.0 );
float fcCabHash( vec3 p ) {
  p = fract( p * 0.1031 );
  p += dot( p, p.zyx + 31.32 );
  return fract( ( p.x + p.y ) * p.z );
}
// value noise in [0, 1] (w) and its gradient (xyz), after Inigo Quilez
vec4 fcCabNoise( vec3 x ) {
  vec3 i = floor( x );
  vec3 f = x - i;
  vec3 u = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 );
  vec3 du = 30.0 * f * f * ( f * ( f - 2.0 ) + 1.0 );
  float a = fcCabHash( i );
  float b = fcCabHash( i + vec3( 1.0, 0.0, 0.0 ) );
  float c = fcCabHash( i + vec3( 0.0, 1.0, 0.0 ) );
  float d = fcCabHash( i + vec3( 1.0, 1.0, 0.0 ) );
  float e = fcCabHash( i + vec3( 0.0, 0.0, 1.0 ) );
  float g = fcCabHash( i + vec3( 1.0, 0.0, 1.0 ) );
  float h = fcCabHash( i + vec3( 0.0, 1.0, 1.0 ) );
  float k = fcCabHash( i + vec3( 1.0, 1.0, 1.0 ) );
  float k1 = b - a, k2 = c - a, k3 = e - a, k4 = a - b - c + d, k5 = a - c - e + h, k6 = a - b - e + g;
  float k7 = - a + b + c - d + e - g - h + k;
  vec3 grad = du * vec3( k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z,
    k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x,
    k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y );
  return vec4( grad, a + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z );
}
float fcCabCharlieD( float roughness, float dotNH ) {
  float invAlpha = 1.0 / max( roughness * roughness, 0.01 );
  float sin2h = max( 1.0 - dotNH * dotNH, 0.0078125 );
  return ( 2.0 + invAlpha ) * pow( sin2h, invAlpha * 0.5 ) / ( 2.0 * PI );
}
float fcCabNeubeltV( float dotNV, float dotNL ) {
  return saturate( 1.0 / max( 4.0 * ( dotNL + dotNV - dotNL * dotNV ), 1e-4 ) );
}
// directional albedo of the sheen lobe (Estevez and Kulla's fit, as three's IBLSheenBRDF)
float fcCabSheenAlbedo( float dotNV, float roughness ) {
  float r2 = roughness * roughness;
  float a = roughness < 0.25 ? -339.2 * r2 + 161.4 * roughness - 25.9 : -8.48 * r2 + 14.3 * roughness - 9.95;
  float b = roughness < 0.25 ? 44.0 * r2 - 23.7 * roughness + 3.26 : 1.97 * r2 - 3.27 * roughness + 0.72;
  float dg = exp( a * dotNV + b ) + ( roughness < 0.25 ? 0.0 : 0.1 * ( roughness - 0.25 ) );
  return saturate( dg * RECIPROCAL_PI );
}
void RE_Direct_FcCabin( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
  IncidentLight fcLight = directLight;
  fcLight.color *= saturate( dotNL + 2.0 * fcCabMicroAO * fcCabMicroAO - 1.0 );
  RE_Direct_Physical( fcLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  if ( fcCabA.w > 0.0 ) {
    vec3 halfDir = directLight.direction + geometryViewDir;
    halfDir *= inversesqrt( max( dot( halfDir, halfDir ), 1e-8 ) );
    float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
    float dotNH = saturate( dot( geometryNormal, halfDir ) );
    reflectedLight.directSpecular += fcLight.color * dotNL * fcCabSheenTint * fcCabCharlieD( fcCabB.z, dotNH ) * fcCabNeubeltV( dotNV, dotNL );
  }
}
#undef RE_Direct
#define RE_Direct RE_Direct_FcCabin
`;

// The centre screen: its picture is light it emits, behind dark glass (the atlas keeps the glass glossy).
const CABIN_SCREEN = /* glsl */`
#ifdef USE_MAP
{
  vec2 fcIn = step( fcCabScreen.xy, vMapUv ) * step( vMapUv, fcCabScreen.zw ) * step( 1e-4, fcCabB.y );
  totalEmissiveRadiance += diffuseColor.rgb * ( fcIn.x * fcIn.y * fcCabB.y );
  diffuseColor.rgb *= 1.0 - 0.85 * fcIn.x * fcIn.y;
}
#endif
`;

// Grain in the model's frame. fwidth of a smooth varying is safe; nothing below takes derivatives in a branch.
const CABIN_GRAIN = /* glsl */`
{
  float fcPixel = max( length( fwidth( vFcCabObj ) ) * 0.7071, 1e-6 );
  float fcCells = 1.0 / max( fcCabA.x * fcPixel, 1e-6 );
  float fcSeen = fcCabA.x > 0.0 ? smoothstep( 1.5, 4.0, fcCells ) : 0.0;
  fcCabRoughExtra = fcCabA.z * ( 1.0 - fcSeen );
  if ( fcSeen > 0.0 ) {
    vec4 fcN = fcCabNoise( vFcCabObj * fcCabA.x );
    vec3 fcGrad = fcN.xyz * mix( 1.0, -2.0 * sign( fcN.w - 0.5 ), fcCabB.w );
    vec3 fcSlope = normalMatrix * fcGrad * ( fcCabA.y * fcSeen );
    normal = normalize( normal - ( fcSlope - dot( fcSlope, normal ) * normal ) );
  }
}
`;

// Before the lights: the grain's share of roughness, the occlusion for micro-shadowing, the sheen tint.
const CABIN_LIGHT = /* glsl */`
material.roughness = min( sqrt( material.roughness * material.roughness + fcCabRoughExtra ), 1.0 );
#ifdef USE_AOMAP
  fcCabMicroAO = 1.0 + ( ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity ) * fcCabB.x;
#endif
fcCabSheenTint = fcCabA.w * mix( vec3( 1.0 ), diffuseColor.rgb / max( max3( diffuseColor.rgb ), 1e-3 ), 0.4 );
`;

// Sky and environment light on the sheen lobe (the occlusion map then shades it with the rest of the indirect light).
const CABIN_SHEEN = /* glsl */`
#if defined( RE_IndirectDiffuse ) && defined( RE_IndirectSpecular )
if ( fcCabA.w > 0.0 ) {
  reflectedLight.indirectDiffuse += ( irradiance + iblIrradiance ) * fcCabSheenTint * fcCabSheenAlbedo( saturate( dot( geometryNormal, geometryViewDir ) ), fcCabB.z ) * RECIPROCAL_PI;
}
#endif
`;

function cabinUniforms(kind) {
  const s = CABIN_SURFACES[kind];
  return {
    fcCabA: { value: new T.Vector4(s.grain[0], s.grain[1], s.grain[2], s.sheen[0]) },
    fcCabB: { value: new T.Vector4(s.micro, s.screen, s.sheen[1], s.grain[3]) },
    fcCabScreen: { value: new T.Vector4(...(s.rect ?? CABIN_SCREEN_UV)) },
  };
}

/** Install the cabin hook on one material; returns its uniforms (also material.userData.cabin). */
export function finishCabinMaterial(material, kind) {
  if (!CABIN_SURFACES[kind]) return null;
  const uniforms = cabinUniforms(kind);
  const { vertex, fragment } = cabinShader();
  const patch = (source, chunks) => Object.entries(chunks).reduce((text, [anchor, add]) => text.replace(anchor, () => anchor + '\n' + add), source);
  material.onBeforeCompile = (shader, renderer) => {
    // (keep any page-wide hook, src/render/materials.ts installFog: its shared uniforms)
    T.Material.prototype.onBeforeCompile.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = patch(shader.vertexShader, vertex);
    shader.fragmentShader = patch(shader.fragmentShader, fragment);
  };
  material.customProgramCacheKey = () => CABIN_PROGRAM;
  material.userData.cabin = { kind, uniforms };
  material.needsUpdate = true;
  return uniforms;
}

/** Hook the crossover's `interior` and `upholstery` materials under root (other cabs keep their own).
 * Returns a Map from material name to the hooked material (empty when nothing was hooked).
 * Medium and High only: Low keeps its program count and shading (it has no sun shadow at all). */
export function finishCabinSurfaces(root, level = pageQuality.level) {
  const done = new Map();
  if (level === 'low') return done;
  const cab = root?.getObjectByName?.('cab');
  if (cab?.userData?.fcModel !== CABIN_MODEL) return done;
  root.traverse((o) => {
    const material = o.isMesh ? o.material : null;
    if (!material?.isMeshStandardMaterial || !CABIN_MATERIALS.includes(material.name) || done.get(material.name) === material) return;
    if (!material.map || !material.normalMap || !material.aoMap) return;
    finishCabinMaterial(material, material.name);
    done.set(material.name, material);
  });
  return done;
}

/** A display plane's material: a copy of the hooked `interior` with the display's canvas as its picture. */
export function cabinDisplayMaterial(interior, texture, geometry) {
  const material = interior.clone();
  material.name = 'cabin_display';
  material.map = texture;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, DISPLAY_TEXEL[0] + DISPLAY_SPAN * uv.getX(i), DISPLAY_TEXEL[1] + DISPLAY_SPAN * uv.getY(i));
  uv.needsUpdate = true;
  texture.repeat.set(1 / DISPLAY_SPAN, 1 / DISPLAY_SPAN);
  texture.offset.set(-DISPLAY_TEXEL[0] / DISPLAY_SPAN, -DISPLAY_TEXEL[1] / DISPLAY_SPAN);
  finishCabinMaterial(material, 'display');
  return material;
}

export function createCabInterior(body, displays, origin = new T.Vector3()) {
  // body is the interior frame inside the sprung body group that holds cab.glb (vehicle.js)
  const glass = finishCabinSurfaces(body.parent).get('interior') ?? null;
  const cluster = display(body,displays?.cluster,CLUSTER,origin,3.15,glass);
  const meter = display(body,displays?.meter,METER,origin,3.15,glass);
  let shownSpeed = -1, shownRpm = -1, shownFare;
  // Both dials sweep 240 degrees. Keep the lower marks inside the 122 px display.
  const angle = fraction => Math.PI * (5 + 8 * fraction) / 6;
  function instruments(mph, rpm) {
    const { ctx, canvas, texture } = cluster;
    ctx.fillStyle = '#090c0e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const [cx, fraction, step, legend] of [[106, mph / 120, 20, 'MPH'], [278, rpm / 6000, 1, '×1000 RPM']]) {
      ctx.save();
      ctx.translate(cx, 70);
      const face = ctx.createRadialGradient(0, 0, 0, 0, 0, 64);
      face.addColorStop(0, '#273037');
      face.addColorStop(.88, '#0e1216');
      face.addColorStop(.94, '#040607');
      face.addColorStop(.96, '#859096');
      face.addColorStop(1, '#20262b');
      ctx.fillStyle = face;
      ctx.beginPath();
      ctx.arc(0, 0, 64, 0, 2 * Math.PI);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#d8ede6';
      ctx.font = 'bold 12px sans-serif';
      for (let tick = 0; tick <= 24; tick++) {
        const a = angle(tick / 24), dx = Math.cos(a), dy = Math.sin(a);
        const major = tick % 4 === 0;
        const inner = major ? 49 : 54;
        ctx.strokeStyle = major ? '#eaf7ed' : '#889e9d';
        ctx.lineWidth = major ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(dx * inner, dy * inner);
        ctx.lineTo(dx * 58, dy * 58);
        ctx.stroke();
        if (major) ctx.fillText(String(step * tick / 4), dx * 37, dy * 37 + 4);
      }
      ctx.font = '10px sans-serif';
      ctx.fillText(legend, 0, 35);
      ctx.rotate(angle(fraction));
      ctx.fillStyle = '#ff6840';
      ctx.beginPath();
      ctx.moveTo(-11, -2.5);
      ctx.lineTo(54, 0);
      ctx.lineTo(-11, 2.5);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, 2 * Math.PI);
      ctx.fillStyle = '#222930';
      ctx.fill();
      ctx.strokeStyle = '#879398';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
    texture.needsUpdate = true;
  }
  const eye = new T.Vector3(), target = new T.Vector3(), up = new T.Vector3(), q = new T.Quaternion(), lookRotation = new T.Euler(0,0,0,'YXZ');
  return {
    update(speed, fare, rpm = 850) {
      const mph=Math.min(120,Math.round(Math.abs(speed)*2.237));
      // Ignore sub-pixel needle movements to avoid uploading a texture every frame.
      const revs = T.MathUtils.clamp(Math.round(rpm / 25) * 25, 0, 6000);
      if (mph !== shownSpeed || revs !== shownRpm) {
        instruments(mph, revs);
        shownSpeed = mph;
        shownRpm = revs;
      }
      if (fare===shownFare) return;
      shownFare=fare;
      const {ctx,canvas,texture}=meter;
      ctx.fillStyle='#161917';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle='#dd924d';ctx.textAlign='center';ctx.font='bold 63px monospace';
      ctx.fillText(fare,canvas.width/2,canvas.height*.73);texture.needsUpdate=true;
    },
    view(camera, look) {
      body.getWorldQuaternion(q);
      eye.set(.27,1.34,.21); body.localToWorld(eye);
      lookRotation.set(-.095-look.pitch,-look.yaw,0,'YXZ');
      target.set(0,0,-1).applyEuler(lookRotation).applyQuaternion(q).add(eye);
      camera.position.copy(eye);camera.up.copy(up.set(0,1,0).applyQuaternion(q));camera.lookAt(target);
      if(camera.fov!==71){camera.fov=71;camera.updateProjectionMatrix();}
    },
  };
}
