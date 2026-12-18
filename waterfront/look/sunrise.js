// Trailer light (trailer requests R5): a sunrise sky for the clear weather and a low fog layer. Both opt-in by
// URL, both read once by createLook before the atmosphere and any shader is made; normal play never sees them.
//
//   ?sky=sunrise        the clear weather becomes a sunrise: warm low sky toward the sun, cool blue overhead,
//                       peach-lit clouds, the sun 0.5 to 6 degrees up. Its time is ?time=HH:MM, or the moment the
//                       sun is 3 degrees up on the day (?day=, December under ?trailer: look/day.js).
//   ?lowFog=1|<top m>   a marine layer lying in the low ground, under 90 m (or the given top), thinning over
//   [&lowFogDensity=]   its last 35 m. Any weather; its colour is the scene's fog colour toward white.
//
// The low fog is a term added to three's fog chunks (any material with fog): the mean density along the ray
// through a layer whose density is 1 below top - soft and falls linearly to 0 at top (closed form), times
// lowFogDensity per metre.
import * as T from 'three';
import { sunriseClock } from './sun.js';

export const SUNRISE = Object.freeze({
  sun: { color: '#ffb47a', intensity: 2.6, disc: 34, radius: 0.4 },
  hemi: { sky: '#9fb2d6', ground: '#7a6656', intensity: 1.35 },
  envIntensity: 0.42,
  sky: {
    zenith: '#34589a', mid: '#7896c4', horizon: '#a9acc2', horizonSun: '#f6a874',
    haze: '#b9b6c9', hazeSun: '#fbcf9f', warmPow: 2.8, stops: [4, 22],
    glow: { tint: '#ffbc84', wide: 0.5, mid: 0.85, tight: 4.2 },
    band: [0, 1.4], ground: '#3f4048',
  },
  clouds: {
    low: { cover: 0.24, altitude: 1500, softness: 0.24, opacity: 0.9, lit: '#ffc7a0', shade: '#7c809f' },
    high: { cover: 0.3, altitude: 8300, softness: 0.3, opacity: 0.55, lit: '#ffd3b2', shade: '#9a9fbd' },
    bank: { amount: 0.75, height: 1.4, azimuth: 268, width: 70, color: '#d9c9cb', rim: 0.6 },
    wind: { low: [5, -1], high: [9, 2], bank: 0.0006 },
  },
  fog: { density: 0.00011 },
  /** The sun's band and its colour 8 degrees up (look/day.js sunWarm). */
  elevation: [0.5, 6], sunWarm: '#ffa868',
});

export const LOW_FOG = Object.freeze({ top: 90, soft: 35, density: 0.0026 });

/** True when the page asks for the sunrise sky. */
export const sunriseFromParams = (params) => params?.get?.('sky') === 'sunrise';

/** The low fog a page asks for ({ top, soft, density }) or null. */
export function lowFogFromParams(params) {
  const raw = params?.get?.('lowFog');
  if (raw === null || raw === undefined || raw === '0' || raw === 'off') return null;
  const n = Number(raw), d = Number(params.get('lowFogDensity'));
  const top = Number.isFinite(n) && n > 5 ? Math.min(400, n) : LOW_FOG.top;
  return { top, soft: Math.min(LOW_FOG.soft, top * 0.6), density: Number.isFinite(d) && d > 0 ? Math.min(0.05, d) : LOW_FOG.density };
}

/**
 * The clear preset of `presets` becomes the sunrise, and the clear row of `dayTable` (look/settings.js day) gets
 * its time, band and sun colour. Returns the clock time used. `time`: ?time, `dayOfYear`: look/day.js dayFromParams.
 */
export function applySunrise(presets, dayTable, { time = null, dayOfYear = null } = {}) {
  const p = presets?.clear;
  if (!p) return null;
  const base = p.__lookSun ?? p.sun;
  presets.clear = { ...p, ...structuredClone({ hemi: SUNRISE.hemi, sky: SUNRISE.sky, clouds: SUNRISE.clouds, fog: SUNRISE.fog }),
    envIntensity: SUNRISE.envIntensity, sun: { ...base, ...SUNRISE.sun }, __lookSun: { ...base, ...SUNRISE.sun } };
  const day = dayOfYear ?? dayTable?.clear?.day ?? 150;
  const h = sunriseClock(day, 3) ?? 6.5;
  const clock = time ?? `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
  if (dayTable) dayTable.clear = { ...(dayTable.clear ?? {}), time: clock, elevation: SUNRISE.elevation, sunWarm: SUNRISE.sunWarm };
  return clock;
}

// ------------------------------------------------------------------------ the low fog (shader chunks)
const f = (v) => Number(v).toFixed(5);
export function lowFogGlsl({ top, soft, density }) {
  return {
    parsVertex: '\n#ifdef USE_FOG\n  varying vec3 vLowFogRel;\n#endif\n',
    vertex: '\n#ifdef USE_FOG\n  vLowFogRel = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;\n#endif\n',
    parsFragment: `
#ifdef USE_FOG
  varying vec3 vLowFogRel;
  float lowFogF( float y ) {
    float top = ${f(top)}, soft = ${f(soft)};
    if ( y <= top - soft ) return y;
    if ( y >= top ) return top - 0.5 * soft;
    float r = top - y;
    return ( top - soft ) + ( soft * soft - r * r ) / ( 2.0 * soft );
  }
  float lowFogAmount( vec3 rel, float camY ) {
    float y1 = camY, y2 = camY + rel.y, dy = y2 - y1, dist = length( rel );
    float mean = abs( dy ) > 0.01 ? ( lowFogF( y2 ) - lowFogF( y1 ) ) / dy : clamp( ( ${f(top)} - y1 ) / ${f(soft)}, 0.0, 1.0 );
    return 1.0 - exp( - ${f(density)} * max( mean, 0.0 ) * dist );
  }
#endif
`,
    fragment: `
#ifdef USE_FOG
  gl_FragColor.rgb = mix( gl_FragColor.rgb, min( vec3( 1.0 ), mix( fogColor, vec3( 1.0 ), 0.4 ) * 1.04 ), lowFogAmount( vLowFogRel, cameraPosition.y ) );
#endif
`,
  };
}

/** The same mean density along a ray in plain numbers (specs): optical depth / density, metres. */
export function lowFogDepth(camY, pointY, dist, { top, soft }) {
  const F = (y) => (y <= top - soft ? y : y >= top ? top - 0.5 * soft : (top - soft) + (soft * soft - (top - y) ** 2) / (2 * soft));
  const dy = pointY - camY;
  const mean = Math.abs(dy) > 0.01 ? (F(pointY) - F(camY)) / dy : Math.min(1, Math.max(0, (top - camY) / soft));
  return Math.max(0, mean) * dist;
}

let installed = null;
/** Add the low fog to three's fog chunks (once, before any program compiles). Returns the settings or null. */
export function installLowFog(cfg, chunks = T.ShaderChunk) {
  if (!cfg || installed) return installed;
  const g = lowFogGlsl(cfg);
  chunks.fog_pars_vertex += g.parsVertex;
  chunks.fog_vertex += g.vertex;
  chunks.fog_pars_fragment += g.parsFragment;
  chunks.fog_fragment += g.fragment;
  installed = { ...cfg };
  return installed;
}
