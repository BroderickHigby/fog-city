// Daylight air (#931): a soft haze that builds slowly with distance, stops at a cap and thins with height, added to
// three's fog chunks so every material with fog gets it (the city, the bridges, wires, rocks).
//
// Three's FogExp2 alone clears up to a point and then closes in fast (1 - exp(-(d z)^2)): any density that softens
// the end of a street turns downtown white from Twin Peaks. This term is linear in distance instead, so it starts
// at once and grows gently, and it is capped, so a landmark keeps at least (1 - CAP) of its own colour. The air is
// densest at sea level and halves every `half` metres up (mean density along the ray, closed form), so a hilltop view
// looks through thin air and a street looks along thick air. Its strength is the scene's fog density (so each
// weather's haze number still sets it) and it fades out as the fog colour darkens, so night keeps its clear lights.
// The scene fog keeps its own curve: the haze is the larger of the two, so fog weather is unchanged.
//
// The hills and the bay (art/landforms.js, art/water.js; look/air.js finishes them) already have their own aerial perspective and are left out.
// ?air=0 turns it off, to compare; ?airK=, ?airCap=, ?airHalf= try other numbers.
import * as T from 'three';

export const AIR = Object.freeze({
  /** Haze per metre, as a multiple of the scene's fog density. */
  perDensity: 7,
  /** The most the haze ever covers: a landmark keeps at least 1 - cap of its colour. */
  cap: 0.5,
  /** Height in metres over which the air thins to half. */
  half: 120,
  /** Fog-colour luminance band (display 0..1) over which the haze fades in: dark night air carries none. */
  light: [0.12, 0.35],
});

const f = (v) => Number(v).toFixed(5);

/** The GLSL pieces added to three's fog chunks. */
export function airGlsl({ perDensity, cap, half, light } = AIR) {
  const k = Math.LN2 / half;
  return {
    parsVertex: '\n#ifdef USE_FOG\n  varying vec3 vAirRel;\n#endif\n',
    vertex: '\n#ifdef USE_FOG\n  vAirRel = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;\n#endif\n',
    parsFragment: `
#ifdef USE_FOG
  varying vec3 vAirRel;
  float airAmount( vec3 rel, float camY, float density, vec3 tint ) {
    float dist = length( rel );
    float y1 = max( camY, 0.0 ), dy = rel.y;
    float t = ${f(k)} * dy;
    float mean = exp( - ${f(k)} * y1 ) * ( abs( t ) > 1e-4 ? ( 1.0 - exp( - t ) ) / t : 1.0 );
    float lum = dot( tint, vec3( 0.2126, 0.7152, 0.0722 ) );
    float day = smoothstep( ${f(light[0])}, ${f(light[1])}, lum );
    return ${f(cap)} * day * ( 1.0 - exp( - ${f(perDensity)} * density * max( mean, 0.0 ) * dist ) );
  }
#endif
`,
    fragment: `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    {
      float airOld = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
      float airNew = airAmount( vAirRel, cameraPosition.y, fogDensity, fogColor );
      if ( airNew > airOld ) gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, ( airNew - airOld ) / max( 1.0 - airOld, 1e-3 ) );
    }
  #endif
#endif
`,
  };
}

/** Haze share at a point, in plain numbers (specs). */
export function airShare(camY, pointY, dist, density, lum, { perDensity, cap, half, light } = AIR) {
  const k = Math.LN2 / half, y1 = Math.max(camY, 0), t = k * (pointY - camY);
  const mean = Math.exp(-k * y1) * (Math.abs(t) > 1e-4 ? (1 - Math.exp(-t)) / t : 1);
  const s = Math.min(1, Math.max(0, (lum - light[0]) / (light[1] - light[0])));
  const day = s * s * (3 - 2 * s);
  return cap * day * (1 - Math.exp(-perDensity * density * Math.max(mean, 0) * dist));
}

let installed = false;
/** Add the air to three's fog chunks, once, before any program compiles. */
export function installDaylightAir(params, chunks = T.ShaderChunk) {
  if (installed || params?.get?.('air') === '0') return installed;
  const num = (k, lo, hi, d) => { const v = Number(params?.get?.(k)); return Number.isFinite(v) && v >= lo && v <= hi ? v : d; };
  const g = airGlsl({ ...AIR, perDensity: num('airK', 0, 40, AIR.perDensity), cap: num('airCap', 0, 0.9, AIR.cap), half: num('airHalf', 20, 5000, AIR.half) });
  chunks.fog_pars_vertex += g.parsVertex;
  chunks.fog_vertex += g.vertex;
  chunks.fog_pars_fragment += g.parsFragment;
  chunks.fog_fragment += g.fragment;
  installed = true;
  return installed;
}
