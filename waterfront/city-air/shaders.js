// Shader additions that make the generic city read from 100 to 800 m in the air.
// Each one wraps a shared material's onBeforeCompile (the facade kit and the window atlas
// wrap the same way) and edits only lines it finds exactly; a missing anchor leaves the
// material as it was and warns once.
//  - building: parcel roof finishes (cap sheet, torch-down, white membrane, gravel) with their
//    roughness; on a roof inside a parapet (a tray, roof-detail.mjs) the sky the parapets hide,
//    grime at their foot, roll seams and ponding rings; a wall palette nearer North Beach's
//    whites and creams, and window rows that stay visible far away (box-filtered openings
//    instead of the flat average).
//  - road: asphalt darkens with distance as aerial photographs show it, and two-way
//    arterials carry a filtered double yellow centre line where the stripe meshes stop.
//  - far: the far skyline's roofs get the same finish variety by world cell.

/** Exact lines of src/render/materials.ts this module edits. */
export const AIR_ANCHORS = Object.freeze({
  trim: '  vec3 fcTrimColor = mix( diffuseColor.rgb * 1.14, vec3( 0.53, 0.49, 0.42 ), 0.12 );',
  far: '    w = mix( w, avg, far );',
  roadEnd: '#include <roughnessmap_fragment>',
  rough: '#include <roughnessmap_fragment>',
  ao: '#include <aomap_fragment>',
  farFacade: '  float farWall = 1.0 - smoothstep(.12, .38, abs(fn.y));',
});

const AIR_PARS = /* glsl */ `
// The share of a pixel footprint [x - w/2, x + w/2] inside the periodic band [a, b) of unit period.
float fcAirPulse( float x, float w, float a, float b ) {
  w = max( w, 1e-4 );
  float x0 = x - 0.5 * w, x1 = x + 0.5 * w;
  float F1 = floor( x1 ) * ( b - a ) + clamp( fract( x1 ), a, b ) - a;
  float F0 = floor( x0 ) * ( b - a ) + clamp( fract( x0 ), a, b ) - a;
  return clamp( ( F1 - F0 ) / w, 0.0, 1.0 );
}
// Roof tray (roof-detail.mjs applyRoofTrays): half length, half width, parapet height and
// thickness (m) from the roof flag's spare bytes; all zero on a roof without one.
vec4 fcAirTray( vec4 f ) {
  vec4 b = floor( f * 255.0 + 0.5 );
  if ( abs( b.w - 254.0 ) > 0.5 ) return vec4( 0.0 );
  float y5 = floor( b.y / 32.0 ), z2 = floor( b.z / 4.0 ), k = b.z - z2 * 4.0;
  return vec4( ( b.x * 8.0 + y5 ) * 0.1, ( ( b.y - y5 * 32.0 ) * 64.0 + z2 ) * 0.1,
               k < 2.5 ? 0.5 + 0.25 * k : 1.3, k < 2.5 ? 0.32 : 0.45 );
}
// The sky a long wall of height h hides from a flat roof x metres from its foot is the view
// factor F = 0.5 ( 1 - x / sqrt( x^2 + h^2 ) ): 0.5 at the foot, 0.15 at x = h. G is its
// integral (F = 0.5 under the wall), so ( G( x + p/2 ) - G( x - p/2 ) ) / p is its exact mean
// over a pixel p metres wide: the band fades to its average far away instead of shimmering.
vec4 fcAirWallG( vec4 x, float h ) {
  vec4 above = -0.5 * h * h / max( x + sqrt( x * x + h * h ), vec4( 1e-4 ) );
  return mix( 0.5 * ( x - h ), above, step( 0.0, x ) );
}
// The four parapets of a tray (q: metres in its frame from the centre; p: metres a pixel).
// Two walls meeting at a corner hide three quarters of the sky, not all of it.
float fcAirTrayOcclusion( vec2 q, vec4 tray, float p ) {
  vec2 a = abs( q );
  vec4 x = vec4( tray.xy - a, tray.xy + a ) - tray.w;
  p = max( p, 0.02 );
  vec4 f = ( fcAirWallG( x + 0.5 * p, tray.z ) - fcAirWallG( x - 0.5 * p, tray.z ) ) / p;
  return min( f.x + f.y + f.z + f.w, 0.75 );
}
// north-beach-air: parcel roof finish (linear colour), from aerial photographs, and its
// roughness: satin membrane, granular cap sheet, smoother bitumen, matte gravel. On a tray
// roof (q: metres in the parcel's frame, qw: their pixel footprint) roll seams run along the
// long axis and the larger roofs keep a dried ponding ring; both are box-filtered.
vec3 fcAirRoof( float s, vec2 p, float pixelM, vec2 q, vec2 qw, vec4 tray, out float rough ) {
  float k = fract( s * 7.31 + 0.137 );
  vec3 c = k < 0.16 ? vec3( 0.34, 0.345, 0.34 )          // white or pale grey membrane
         : k < 0.46 ? vec3( 0.225, 0.222, 0.215 )        // light grey cap sheet
         : k < 0.70 ? vec3( 0.135, 0.133, 0.128 )        // aged grey cap sheet
         : k < 0.84 ? vec3( 0.062, 0.062, 0.064 )        // torch-down / tar
         : k < 0.95 ? vec3( 0.165, 0.138, 0.105 )        // tan gravel
                    : vec3( 0.135, 0.068, 0.048 );       // red-brown coating
  rough = k < 0.16 ? 0.6 : k < 0.46 ? 0.88 : k < 0.70 ? 0.9 : k < 0.84 ? 0.78 : k < 0.95 ? 0.95 : 0.7;
  c *= 0.9 + 0.2 * fract( s * 53.7 );
  // Stains and patches a few metres across; gravel grain while it is still resolved.
  float stain = fcNoise( p / 5.5 + s * 17.0 ) * 0.6 + fcNoise( p / 1.7 + s * 5.0 ) * 0.4;
  c *= 0.82 + 0.3 * stain;
  float grain = fcNoise( p * 3.1 ) - 0.5;
  c *= 1.0 + grain * 0.12 * ( 1.0 - smoothstep( 0.05, 0.2, pixelM ) );
  if ( tray.x > 0.0 && k < 0.84 ) {
    // Membrane sheets are welded every 2.9 m; cap sheet and torch-down rolls lap every 0.92 m.
    float period = k < 0.16 ? 2.9 : 0.92;
    float seam = fcAirPulse( q.y / period + fract( s * 5.3 ), qw.y / period, 0.0, ( k < 0.16 ? 0.1 : 0.07 ) / period );
    c *= 1.0 - seam * ( k < 0.16 ? 0.12 : 0.09 );
    if ( k < 0.70 && tray.x * tray.y > 40.0 ) {
      // Water left in a sag dries to a darker patch with a tide ring of silt.
      vec2 c0 = ( vec2( fract( s * 31.7 ), fract( s * 17.3 ) ) - 0.5 ) * max( tray.xy - 1.5, vec2( 0.0 ) );
      float r = min( 1.2 + 2.6 * fract( s * 11.9 ), 0.4 * min( tray.x, tray.y ) );
      float e = length( ( q - c0 ) / vec2( r * 1.5, r ) ) + 0.3 * ( fcNoise( q * 0.8 + s * 9.0 ) - 0.5 );
      float fe = max( qw.x, qw.y ) / r;
      float inside = 1.0 - smoothstep( 1.0 - fe, 1.0 + fe, e );
      float ring = ( 1.0 - smoothstep( 0.0, 0.1 + fe, abs( e - 1.0 ) ) ) * 0.1 / ( 0.1 + fe );
      c *= 1.0 - 0.06 * inside - 0.12 * ring;
    }
  }
  return c;
}
// Walls: many North Beach flats are white, cream or grey; the rest keep a muted colour.
vec3 fcAirWall( vec3 c, float s, float family ) {
  // Residential (3) and the pre-1945 masonry flats (0) that most of North Beach is; brick, deco and glass keep theirs.
  if ( family > 0.5 && ( family < 2.5 || family > 3.5 ) ) return c;
  float k = fract( s * 13.71 + 0.31 );
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  vec3 grey = vec3( l );
  if ( k < 0.24 ) return mix( c, vec3( 0.40, 0.39, 0.365 ) * ( 0.9 + 0.16 * fract( s * 91.3 ) ), 0.7 );
  if ( k < 0.42 ) return mix( c, vec3( 0.34, 0.335, 0.32 ), 0.7 );
  if ( k < 0.50 ) return mix( c, vec3( 0.24, 0.175, 0.12 ), 0.65 );
  return mix( c, grey, 0.35 ) * 0.84;
}
`;

// Roofs: the finish, and on a tray roof the parapets' shade. The derivatives are taken here,
// outside any branch.
const AIR_COLOR = /* glsl */ `
  vec4 fcAirTrayM = vec4( 0.0 );
  float fcAirOcc = 0.0, fcAirRough = 0.0;
  vec2 fcAirUvW = fwidth( vFcUv );
  if ( fcCharacter > 0.5 ) {
    if ( vFcFacade.w > 0.5 ) {
      fcAirTrayM = fcAirTray( vFcFacade );
      diffuseColor.rgb = fcAirRoof( fcSeed, vFcBuildingWorld.xz, fcPixelM, vFcUv, fcAirUvW, fcAirTrayM, fcAirRough );
      if ( fcAirTrayM.x > 0.0 ) {
        fcAirOcc = fcAirTrayOcclusion( vFcUv, fcAirTrayM, fcPixelM );
        // Grime washes to the parapet's foot and stays: the same profile darkens the finish, in patches.
        diffuseColor.rgb *= 1.0 - 0.34 * fcAirOcc * ( 0.6 + 0.8 * fcNoise( vFcBuildingWorld.xz / 2.3 + fcSeed * 7.0 ) );
      }
    }
    else diffuseColor.rgb = fcAirWall( diffuseColor.rgb, fcSeed, fcFamily );
  }
`;

// The finish's roughness, after the material's own.
const AIR_ROUGHNESS = /* glsl */ `
  if ( fcAirRough > 0.0 ) roughnessFactor = fcAirRough;`;

// The parapets hide sky, so they take indirect light only (the sun's shadow map does the rest),
// the way three's own aoMap does.
const AIR_OCCLUSION = /* glsl */ `
  if ( fcAirOcc > 0.0 ) {
    reflectedLight.indirectDiffuse *= 1.0 - fcAirOcc;
    #if defined( USE_ENVMAP ) && defined( STANDARD )
    reflectedLight.indirectSpecular *= computeSpecularOcclusion( saturate( dot( geometryNormal, geometryViewDir ) ), 1.0 - fcAirOcc, material.roughness );
    #endif
  }`;

// Far away a window is the exact box-filtered share of its pixel, per axis: rows and columns
// stay as dark bands at 300 to 800 m instead of fading to one flat wall tone.
const AIR_FAR_WINDOWS = /* glsl */ `    w = mix( w, fcAirPulse( g.x, fw.x * 1.5, win.x, win.y ) * fcAirPulse( g.y, fw.y * 1.5, win.z, win.w ), far );`;

function wrap(material, key, edit) {
  if (!material || typeof material.onBeforeCompile !== 'function') return false;
  const before = material.onBeforeCompile, cache = material.customProgramCacheKey;
  let warned = false;
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    const out = edit(shader.fragmentShader);
    if (out === null) {
      if (!warned) { warned = true; console.warn(`[city-air] ${key}: shader anchor not found; left as it was`); }
      return;
    }
    shader.fragmentShader = out;
  };
  material.customProgramCacheKey = () => `${cache.call(material)}|${key}`;
  material.needsUpdate = true;
  return true;
}

/** Building fragment edit. Pure: null unless every anchor is present. */
export function patchBuildingAir(src) {
  const a = AIR_ANCHORS;
  if (!src.includes(a.trim) || !src.includes(a.far) || !src.includes('float fcNoise(') || !src.includes(a.rough) || !src.includes(a.ao)) return null;
  return src
    .replace('void main() {', `${AIR_PARS}\nvoid main() {`)
    .replace(a.trim, `${AIR_COLOR}\n${a.trim}`)
    .replace(a.far, AIR_FAR_WINDOWS)
    .replace(a.rough, `${a.rough}${AIR_ROUGHNESS}`)
    .replace(a.ao, `${a.ao}${AIR_OCCLUSION}`);
}

const ROAD_AIR = /* glsl */ `
  #ifdef FC_AIR_ROAD_UV
  {
    // Aerial photographs: asphalt reads darker than the near surface suggests.
    float px = max( length( dFdx( vFcWorld.xz ) ), length( dFdy( vFcWorld.xz ) ) );
    float airK = smoothstep( 0.05, 0.45, px );
    float lum = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) );
    float asphalt = 1.0 - smoothstep( 0.2, 0.45, lum );
    diffuseColor.rgb *= 1.0 - 0.24 * airK * asphalt;
    // Double yellow on two-way arterials (8.5 to 15 m ribbons), only where the stripe meshes
    // (markings.js, near the car) no longer reach: filtered coverage, no shimmer.
    vec2 ruv = vFcRoadUv;
    vec3 dpx = dFdx( vFcWorld ), dpy = dFdy( vFcWorld );
    vec2 dux = dFdx( ruv ), duy = dFdy( ruv );
    float det = dux.x * duy.y - duy.x * dux.y;
    float widthM = abs( det ) > 1e-9 ? clamp( length( ( dpx * duy.y - dpy * dux.y ) / det ), 4.0, 60.0 ) : 12.0;
    float acrossM = ( ruv.x - 0.5 ) * widthM;
    float fm = max( fwidth( acrossM ), 0.02 );
    float lane = step( 8.5, widthM ) * ( 1.0 - step( 15.5, widthM ) ) * step( 9.0, ruv.y );
    float yellow = 0.0;
    yellow += clamp( ( min( -0.04, acrossM + 0.5 * fm ) - max( -0.15, acrossM - 0.5 * fm ) ) / fm, 0.0, 1.0 );
    yellow += clamp( ( min( 0.15, acrossM + 0.5 * fm ) - max( 0.04, acrossM - 0.5 * fm ) ) / fm, 0.0, 1.0 );
    yellow *= lane * smoothstep( 0.1, 0.22, px ) * 0.85;
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.62, 0.42, 0.07 ), clamp( yellow, 0.0, 1.0 ) );
  }
  #endif
`;

/** Road fragment edit (UV ribbons). Pure. */
export function patchRoadAir(src) {
  if (!src.includes('varying vec2 vFcRoadUv;') || !src.includes('varying vec3 vFcWorld;') || !src.includes(AIR_ANCHORS.roadEnd)) return null;
  return src.replace(AIR_ANCHORS.roadEnd, `#define FC_AIR_ROAD_UV\n${ROAD_AIR}\n${AIR_ANCHORS.roadEnd}`);
}

const FAR_AIR = /* glsl */ `
  {
    // Far roofs: no parcel ids here, so a soft 30 m value noise varies the finish (no hard cell edges).
    float roofW = smoothstep( 0.9, 0.97, abs( fn.y ) );
    vec2 q = vFarWorld.xz / 30.0, i = floor( q ), f = fract( q ), u = f * f * ( 3.0 - 2.0 * f );
    #define FC_AIR_H(v) fract( sin( dot( v, vec2( 127.1, 311.7 ) ) ) * 43758.5453 )
    float s = mix( mix( FC_AIR_H( i ), FC_AIR_H( i + vec2( 1.0, 0.0 ) ), u.x ), mix( FC_AIR_H( i + vec2( 0.0, 1.0 ) ), FC_AIR_H( i + 1.0 ), u.x ), u.y );
    float tone = 0.8 + 0.4 * s;
    FC_AIR_FAR_LAND
    diffuseColor.rgb *= mix( 1.0, tone, roofW );
  }
`;

/** Far fragment edit. Pure. */
export function patchFarAir(src) {
  if (!src.includes(AIR_ANCHORS.farFacade)) return null;
  // Ground in the far cells (ground-cover.js marks it with fcFarN) keeps its own colour.
  const land = src.includes('float fcFarLand') ? 'roofW *= 1.0 - fcFarLand;' : '';
  return src.replace(AIR_ANCHORS.farFacade, `${AIR_ANCHORS.farFacade}\n${FAR_AIR.replace('FC_AIR_FAR_LAND', land)}`);
}

/** Install on the shared building materials and the UV road materials. */
export function installCityAir(shared) {
  const done = [];
  for (const m of [shared?.building, shared?.buildingFlat]) if (wrap(m, 'wf:air-building:v2', patchBuildingAir)) done.push(m.name);
  for (const m of [shared?.roadUv]) if (wrap(m, 'wf:air-road:v1', patchRoadAir)) done.push(m.name);
  return done;
}
/** Install on the far skyline material (a MeshStandardMaterial; the GPU node path is left alone). */
export function installFarAir(material) {
  return material?.isMeshStandardMaterial ? wrap(material, 'wf:air-far:v1', patchFarAir) : false;
}
