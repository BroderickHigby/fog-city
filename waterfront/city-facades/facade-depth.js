// Window depth and glass for the generic city buildings (the shared building shader of
// src/render/materials.ts). It wraps the material's onBeforeCompile, as the facade kit, the window
// atlas and city-air do, and edits only lines it finds exactly; a missing anchor leaves the
// material as it was and warns once. Same draws, same programs (only the cache key grows), no
// textures and no new uniforms: the sun and sky come from the lights the shader already has.
//  - Recess: the glass sits a few centimetres behind the wall face (deep in stone and brick, shallow
//    in wood sash, nearly flush in curtain walls). Inside each opening the view ray meets either a
//    reveal (jamb, head soffit or sill), drawn in the wall's material with its own normal so the
//    lights shade it, or the glass behind it. The sun reaches the glass and the reveals only where
//    its ray leaves the recess through the opening, so a sunlit facade gets the head and jamb
//    shadows of real windows. The sash bars sit on the glass and move with it.
//  - Glass: the reflection follows Fresnel (Schlick, F0 0.04; reflective curtain-wall glass 0.2). It shows
//    the live sky (the hemisphere light's colour, the haze at the horizon), the far side of the
//    street below its roof line and the ground, with a slight tilt per window. The room behind the
//    glass is lit as a room is: much darker than the wall outside.
import * as THREE from 'three';
import { patchSidingFinish } from './siding-finish.js';

/** Exact lines of src/render/materials.ts (and three's chunks) this module edits. */
export const DEPTH_ANCHORS = Object.freeze({
  main: 'void main() {',
  reflect: '    vec3 reflected = reflect( -eye, wallNormal );',
  reflection: '    fcDayReflection = sky * stockTint * mix( 0.22, skyLight, skyline ) * transmission * veil;',
  transmit: '    glass *= 1.0 - min( 0.82, veil * 2.35 );',
  pane: '    vec2 pane = ( f - win.xz ) / max( win.yw - win.xz, vec2( 0.05 ) );',
  glassMix: '    diffuseColor.rgb = mix( diffuseColor.rgb, glass, w * 0.94 );',
  emissive: '#include <emissivemap_fragment>',
  lights: '#include <lights_fragment_begin>',
  sun: 'getDirectionalLightInfo( directionalLight, directLight );',
});

/**
 * Glass depth behind the wall face in metres, by parcel family (materials.ts fcFamily: 0 historic
 * stone, 1 deco office, 2 brick, 3 residential, 4 curtain wall; unclassified walls take OTHER).
 * Stone and brick walls are thick; wood sash sits near the face; curtain-wall glass is nearly flush.
 */
export const RECESS_M = Object.freeze({ stone: 0.2, deco: 0.15, brick: 0.18, home: 0.09, modern: 0.035, other: 0.12, shop: 0.08 });
/** A parcel varies its depth by up to this share either way. */
export const RECESS_SPREAD = 0.15;
/** Reflectance at normal incidence: float glass, and the reflective coated glass of curtain walls. */
export const GLASS_F0 = Object.freeze({ clear: 0.04, coated: 0.2 });
/** The clear preset's hemisphere sky colour (art/presets.js 1.6 x #b4c8e6, look 0.93): the sky reflection's reference. */
export const CLEAR_HEMI_SKY = Object.freeze([0.679, 0.859, 1.177]);
/**
 * Light inside, as a share of the sky and ground light on an outside wall: rooms are lit through their
 * windows, not by the sun on the facade, so a room looks the same on a sunlit and a shaded front. Shops
 * add their own lamps. The rest of the room picture is lit as a surface just behind the glass (the
 * patch of sun that comes in), which keeps the recess shade on it.
 */
export const INDOOR_LIGHT = Object.freeze({ room: 0.6, shop: 1.2, sunPatch: 0.08 });
/** Steepest view the recess follows (tangent of 72 degrees off the wall's normal): down a street some glass stays in view. */
export const MAX_SLOPE = 3;
/** Albedo of a reveal at the wall face and at the glass: less sky reaches into the recess. */
export const REVEAL_SHADE = Object.freeze({ face: 0.94, glass: 0.66 });
/** Assumed street between facades (m), and the far side's roof line from this building's height h: clamp(h * share + add, min, max). */
export const STREET_M = 24;
export const FAR_SIDE = Object.freeze({ heightShare: 0.5, heightAdd: 4, min: 8, max: 30 });

/** Recess depth (m) for a family and parcel seed, as the shader computes it. */
export function recessDepth(family, seed, { character = true, shop = false } = {}) {
  const keys = ['stone', 'deco', 'brick', 'home', 'modern'];
  const k = !character || !(family >= -0.5 && family <= 4.5) ? 'other' : keys[Math.min(4, Math.max(0, Math.round(family)))];
  const base = shop ? RECESS_M.shop : RECESS_M[k];
  const s = Number.isFinite(seed) ? Math.min(1, Math.max(0, seed)) : 0;
  const frac = (s * 23.71) % 1;
  return base * (1 - RECESS_SPREAD + 2 * RECESS_SPREAD * frac);
}

/**
 * What the view ray meets inside an opening, in metres on the wall (u along it, v up), for an eye
 * direction given as its parts along the wall (`along`, `up`) and out of it (`out`, > 0).
 * Returns { face: 'glass' | 'left' | 'right' | 'sill' | 'head', depth } (no anti-aliasing).
 */
export function revealHit([u, v], [x0, y0, x1, y1], depth, { along, up, out }) {
  const en = Math.max(out, 0.05);
  const sx = Math.max(-MAX_SLOPE, Math.min(MAX_SLOPE, along / en)), sy = Math.max(-MAX_SLOPE, Math.min(MAX_SLOPE, up / en));
  const ex = sx > 0 ? u - x0 : x1 - u, ey = sy > 0 ? v - y0 : y1 - v;
  const zx = ex / Math.max(Math.abs(sx), 1e-4), zy = ey / Math.max(Math.abs(sy), 1e-4);
  const z = Math.min(zx, zy);
  if (z >= depth) return { face: 'glass', depth };
  if (zx <= zy) return { face: sx > 0 ? 'left' : 'right', depth: zx };
  return { face: sy > 0 ? 'sill' : 'head', depth: zy };
}

/** Schlick's Fresnel reflectance for a cosine of incidence. */
export function fresnel(f0, cos) {
  const c = Math.min(1, Math.max(0, cos));
  return f0 + (1 - f0) * (1 - c) ** 5;
}

const f = (x) => Number(x).toFixed(4);

const PARS = /* glsl */ `
// facade-depth: window recess and glass (waterfront/city-facades/facade-depth.js).
float fcDepthSun = 1.0;                       // direct sun that reaches this pixel inside a recess
float fcDepthFace = 0.0;                      // share of the pixel that shows a reveal, not glass
vec3 fcDepthFaceN = vec3( 0.0, 1.0, 0.0 );    // that reveal's world normal
float fcDepthShade = 1.0;                     // that reveal's albedo: darker deeper in the recess
// Lit share of a point whose ray to the sun leaves the wall at p: inside [lo, hi], soft by pen.
float fcDepthLit( vec2 p, vec2 lo, vec2 hi, float pen ) {
  vec2 a = smoothstep( lo - pen, lo + pen, p ) * ( 1.0 - smoothstep( hi - pen, hi + pen, p ) );
  return a.x * a.y;
}
`;

const RECESS = /* glsl */ `
    // facade-depth: the glass sits fcRd metres behind the wall face (metres on the wall: u along it, v up).
    vec3 fcDn = wallNormal * ( dot( wallNormal, eye ) < 0.0 ? -1.0 : 1.0 );
    float fcEn = max( dot( eye, fcDn ), 0.05 );
    vec2 fcSv = clamp( vec2( dot( eye, tangent ), eye.y ) / fcEn, vec2( -${f(MAX_SLOPE)} ), vec2( ${f(MAX_SLOPE)} ) );
    float fcRd = shop ? ${f(RECESS_M.shop)} : mix( ${f(RECESS_M.other)}, ${f(RECESS_M.stone)} * fcStone + ${f(RECESS_M.deco)} * fcDeco + ${f(RECESS_M.brick)} * fcBrick + ${f(RECESS_M.home)} * fcHome + ${f(RECESS_M.modern)} * fcModern, fcCharacter );
    fcRd *= ( ${f(1 - RECESS_SPREAD)} + ${f(2 * RECESS_SPREAD)} * fract( fcSeed * 23.71 ) ) * ( 1.0 - far );
    float fcNx = clamp( ( f.x - ( win.x + win.y ) * 0.5 ) / max( rx, 0.001 ), -1.0, 1.0 );
    vec2 fcLo = win.xz * cell;
    vec2 fcHi = vec2( win.y, arch > 0.5 ? win.w - ry + ry * sqrt( max( 0.0, 1.0 - fcNx * fcNx ) ) : win.w ) * cell;
    vec2 fcPm = f * cell;
    vec2 fcPx = max( fw * cell, vec2( 0.002 ) );
    // The reveal the ray moves toward, how far the pixel is from it and the depth where the ray meets it.
    vec2 fcEdge = vec2( fcSv.x > 0.0 ? fcPm.x - fcLo.x : fcHi.x - fcPm.x, fcSv.y > 0.0 ? fcPm.y - fcLo.y : fcHi.y - fcPm.y );
    vec2 fcZ = max( fcEdge, vec2( 0.0 ) ) / max( abs( fcSv ), vec2( 1e-4 ) );
    vec2 fcK = 1.0 - smoothstep( -fcPx, fcPx, fcEdge - abs( fcSv ) * fcRd );
    fcK *= step( 0.0005, fcRd );
    if ( fcZ.x < fcZ.y ) fcK.y *= 1.0 - fcK.x; else fcK.x *= 1.0 - fcK.y;
    float fcGlassK = clamp( 1.0 - fcK.x - fcK.y, 0.0, 1.0 );
    fcDepthFace = 1.0 - fcGlassK;
    float fcFaceZ = ( fcK.x * fcZ.x + fcK.y * fcZ.y ) / max( fcK.x + fcK.y, 1e-3 );
    fcDepthShade = mix( ${f(REVEAL_SHADE.face)}, ${f(REVEAL_SHADE.glass)}, clamp( fcFaceZ / max( fcRd, 1e-3 ), 0.0, 1.0 ) );
    // Jambs face along u toward the opening's middle, the sill up and the head soffit down.
    fcDepthFaceN = normalize( tangent * ( ( fcSv.x > 0.0 ? 1.0 : -1.0 ) * fcK.x ) + vec3( 0.0, fcSv.y > 0.0 ? 1.0 : -1.0, 0.0 ) * fcK.y + fcDn * 0.002 );
    vec2 fcGlassAt = fcPm - fcSv * fcRd;
    float fcSunGlass = 1.0;
#if NUM_DIR_LIGHTS > 0
    {
      vec3 fcL = normalize( ( vec4( directionalLights[ 0 ].direction, 0.0 ) * viewMatrix ).xyz );
      float fcLn = dot( fcL, fcDn );
      vec2 fcLs = clamp( vec2( dot( fcL, tangent ), fcL.y ) / max( fcLn, 0.05 ), vec2( -20.0 ), vec2( 20.0 ) );
      // Where each surface's ray to the sun crosses the wall face; lit if that is inside the opening.
      // A reveal is not tested against its own edge: the lights shade it by its normal.
      vec2 fcXAt = vec2( fcSv.x > 0.0 ? fcLo.x : fcHi.x, fcPm.y - fcSv.y * fcZ.x );
      vec2 fcYAt = vec2( fcPm.x - fcSv.x * fcZ.y, fcSv.y > 0.0 ? fcLo.y : fcHi.y );
      vec2 fcFreeLoX = vec2( fcSv.x > 0.0 ? 1e4 : 0.0, 0.0 ), fcFreeHiX = vec2( fcSv.x > 0.0 ? 0.0 : 1e4, 0.0 );
      vec2 fcFreeLoY = vec2( 0.0, fcSv.y > 0.0 ? 1e4 : 0.0 ), fcFreeHiY = vec2( 0.0, fcSv.y > 0.0 ? 0.0 : 1e4 );
      fcSunGlass = fcDepthLit( fcGlassAt + fcLs * fcRd, fcLo, fcHi, 0.01 + 0.05 * fcRd + fcPx.x );
      float fcSunX = fcDepthLit( fcXAt + fcLs * fcZ.x, fcLo - fcFreeLoX, fcHi + fcFreeHiX, 0.01 + 0.05 * fcZ.x + fcPx.x );
      float fcSunY = fcDepthLit( fcYAt + fcLs * fcZ.y, fcLo - fcFreeLoY, fcHi + fcFreeHiY, 0.01 + 0.05 * fcZ.y + fcPx.y );
      float fcSunIn = fcSunGlass * fcGlassK + fcSunX * fcK.x + fcSunY * fcK.y;
      fcDepthSun = mix( 1.0, fcSunIn * smoothstep( 0.0, 0.06, fcLn ), w * ( 1.0 - far ) );
    }
#endif
`;

const REFLECTION = /* glsl */ `
    // facade-depth: Fresnel reflection of the live sky, the street's far side and the ground.
    float fcCos = clamp( dot( eye, fcDn ), 0.0, 1.0 );
    float fcF = mix( ${f(GLASS_F0.clear)}, ${f(GLASS_F0.coated)}, coating );
    fcF += ( 1.0 - fcF ) * pow( 1.0 - fcCos, 5.0 );
    // Old panes are never quite flat: each window looks a little up, down or aside.
    vec3 fcR = normalize( reflected + ( tangent * ( fract( h * 7.13 ) - 0.5 ) + vec3( 0.0, fract( h * 3.71 ) - 0.5, 0.0 ) ) * mix( 0.07, 0.015, fcModern ) );
    vec3 fcHemiSky = vec3( ${CLEAR_HEMI_SKY.map(f).join(', ')} ), fcHemiGround = vec3( 0.39, 0.295, 0.198 );
#if NUM_HEMI_LIGHTS > 0
    fcHemiSky = hemisphereLights[ 0 ].skyColor;
    fcHemiGround = hemisphereLights[ 0 ].groundColor;
#endif
    vec3 fcGain = fcHemiSky / vec3( ${CLEAR_HEMI_SKY.map(f).join(', ')} );
    // The shader's own sky colours (materials.ts), scaled by today's sky light against the clear day's; the haze at the horizon.
    vec3 fcHorizon = vec3( 0.58, 0.70, 0.85 ) * fcGain;
#ifdef USE_FOG
    fcHorizon = mix( fcHorizon, fogColor, 0.55 );
#endif
    vec3 fcSkyR = mix( fcHorizon, vec3( 0.25, 0.46, 0.75 ) * fcGain, smoothstep( 0.15, 0.78, fcR.y ) ) * skyLight;
    vec3 fcSunC = vec3( 0.0 );
#if NUM_DIR_LIGHTS > 0
    fcSunC = directionalLights[ 0 ].color;
#endif
    // The far side of the street, ${STREET_M} m away: lower than this building, lit by sky and sun.
    float fcLocalY = max( vFcBuildingWorld.y - vFcBuilding.y, 0.0 );
    float fcFarRoof = clamp( vFcBuilding.z * ${f(FAR_SIDE.heightShare)} + ${f(FAR_SIDE.heightAdd)}, ${f(FAR_SIDE.min)}, ${f(FAR_SIDE.max)} );
    float fcHitY = fcLocalY + fcR.y * ${f(STREET_M)} / max( dot( fcR, fcDn ), 0.02 );
    float fcSkyK = smoothstep( fcFarRoof - 6.0, fcFarRoof + 6.0, fcHitY );
    float fcGroundK = 1.0 - smoothstep( -1.0, 1.5, fcHitY );
    vec3 fcStreetR = 0.32 * ( 0.5 * ( fcHemiSky + fcHemiGround ) + 0.45 * fcSunC ) * RECIPROCAL_PI * skyLight;
    vec3 fcGroundR = 0.18 * ( 0.9 * fcHemiSky + 0.5 * fcSunC ) * RECIPROCAL_PI;
    vec3 fcSeen = fcSkyR * fcSkyK + fcGroundR * fcGroundK + fcStreetR * clamp( 1.0 - fcSkyK - fcGroundK, 0.0, 1.0 );
    fcDayReflection = fcSeen * stockTint * transmission * fcF;
`;

const TRANSMIT = /* glsl */ `
    // facade-depth: the room behind the glass is lit as a room, and the glass shows it less where it mirrors more.
    fcDayReflection += glass * ( shop ? ${f(INDOOR_LIGHT.shop)} : ${f(INDOOR_LIGHT.room)} ) * 0.5 * ( fcHemiSky + fcHemiGround ) * RECIPROCAL_PI * ( 1.0 - fcF );
    glass *= ${f(INDOOR_LIGHT.sunPatch)} * ( 1.0 - fcF );
`;

const PANE = /* glsl */ `
    pane -= fcSv * fcRd / cell / max( win.yw - win.xz, vec2( 0.05 ) );   // facade-depth: the sash bars sit on the glass
`;

const FACES = /* glsl */ `
    // facade-depth: reveals are the wall's own material (only inside the opening: the casing keeps its finish).
    fcDepthFace *= w * ( 1.0 - far );
    glass = mix( glass, diffuseColor.rgb * fcDepthShade, fcDepthFace );
    fcWin *= 1.0 - fcDepthFace;
    fcLit *= 1.0 - 0.7 * fcDepthFace;
    fcFrameMetal *= 1.0 - fcDepthFace;
`;

const NORMAL = /* glsl */ `
  if ( fcDepthFace > 0.001 ) normal = normalize( mix( normal, normalize( mat3( viewMatrix ) * fcDepthFaceN ), fcDepthFace ) );
`;

const SUN = /* glsl */ `
		directLight.color *= fcDepthSun;`;

/** The GLSL this module adds, by insertion point (for tests). */
export const DEPTH_GLSL = Object.freeze({ PARS, RECESS, REFLECTION, TRANSMIT, PANE, FACES, NORMAL, SUN });

/**
 * Building fragment edit. Pure: null unless every anchor is present. `lightsChunk` is three's
 * lights_fragment_begin source (the recess shade dims the direct sun only).
 */
export function patchFacadeDepth(src, lightsChunk) {
  const a = DEPTH_ANCHORS;
  if (typeof src !== 'string' || typeof lightsChunk !== 'string' || !lightsChunk.includes(a.sun)) return null;
  for (const key of ['main', 'reflect', 'reflection', 'transmit', 'pane', 'glassMix', 'emissive']) if (!src.includes(a[key])) return null;
  let out = src;
  if (out.includes(a.lights)) out = out.replace(a.lights, lightsChunk.replace(a.sun, `${a.sun}${SUN}`));
  else if (out.includes(a.sun)) out = out.replace(a.sun, `${a.sun}${SUN}`);
  else return null;
  return out
    .replace(a.main, `${PARS}\n${a.main}`)
    .replace(a.reflect, `${RECESS}\n${a.reflect}`)
    .replace(a.reflection, REFLECTION)
    .replace(a.transmit, TRANSMIT)
    .replace(a.pane, `${a.pane}\n${PANE}`)
    .replace(a.glassMix, `${FACES}\n${a.glassMix}`)
    .replace(a.emissive, `${NORMAL}\n${a.emissive}`);
}

export const DEPTH_KEY = 'wf:facade-depth:v1';
const installed = new WeakSet();

function wrap(material) {
  if (!material || typeof material.onBeforeCompile !== 'function' || installed.has(material)) return false;
  installed.add(material);
  const before = material.onBeforeCompile, cache = material.customProgramCacheKey;
  let warned = false;
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    const out = patchFacadeDepth(shader.fragmentShader, THREE.ShaderChunk.lights_fragment_begin);
    if (out === null) {
      if (!warned) { warned = true; console.warn('[facade-depth] building shader anchor not found; windows left as they were'); }
      return;
    }
    // (lap siding's paint where the map is the open sky: city-facades/siding-finish.js)
    shader.fragmentShader = patchSidingFinish(out) ?? out;
  };
  material.customProgramCacheKey = () => `${cache.call(material)}|${DEPTH_KEY}`;
  material.needsUpdate = true;
  return true;
}

/** Install on the shared building materials (before their first compile). Returns the materials changed. */
export function installFacadeDepth(shared) {
  const done = [];
  for (const m of [shared?.building, shared?.buildingFlat]) if (wrap(m)) done.push(m.name);
  return done;
}
