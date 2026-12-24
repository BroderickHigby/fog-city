// Materials for the Painted Ladies and the park furniture. The surface detail is drawn in the shader from the
// pattern id and pattern coordinates (metres) that mesher.js stores per vertex, so the houses need no image
// files: lapped siding, fish-scale and diamond shingles, rustic channel boards, panelled doors, brick, asphalt
// shingles, lattice, relief friezes. Each pattern bends the normal (a bump from its height) and shades the
// paint; both fade out when a pixel covers more than a few centimetres, so nothing shimmers from the air.
// Glass glows warm at night where the vertex light says a room is lit (fcNight, src/render/materials.ts).
import * as T from 'three';
import { fcUniforms } from '../../src/render/materials.ts';
import { Mesher } from './mesher.js';
import { streetPoint, ALONG } from './site.mjs';
import { runSteps } from '../air-perf/steps.mjs';

export const PAT = Object.freeze({
  plain: 0, siding: 1, fishScale: 2, diamond: 3, boards: 4, brick: 5, channel: 6, shingle: 7,
  stone: 8, lattice: 9, relief: 10, panel: 11, spindle: 12, asphalt: 13, turf: 14, gravel: 15,
});

const PATTERN_GLSL = /* glsl */ `
varying vec2 vPatUv;
varying float vPat;
varying vec3 vPatWorld;
float patHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float patNoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(patHash(i), patHash(i + vec2(1, 0)), f.x), mix(patHash(i + vec2(0, 1)), patHash(i + vec2(1, 1)), f.x), f.y);
}
// Height (metres, small) and shade of the pattern at q (metres on the face).
vec2 patSurface(int pat, vec2 q){
  float h = 0.0, s = 1.0;
  if (pat == 1) {            // lapped siding, 11.5 cm courses: thick lower lip, shadow line under it
    float f = fract(q.y / 0.115);
    h = 0.010 * smoothstep(0.0, 0.12, f) * (1.0 - f);
    s = 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.14, f)) - 0.04 * patNoise(vec2(q.x * 0.8, floor(q.y / 0.115)));
  } else if (pat == 2) {     // fish-scale shingles, 13 cm rows, 15 cm wide, half-offset rows
    float row = floor(q.y / 0.13), fy = fract(q.y / 0.13);
    float fx = fract(q.x / 0.15 + 0.5 * mod(row, 2.0)) - 0.5;
    float d = length(vec2(fx, (fy - 0.62) * 1.15));
    float inside = fy > 0.62 ? 1.0 : 1.0 - smoothstep(0.44, 0.5, d);
    h = 0.008 * inside * (0.4 + 0.6 * fy);
    s = mix(0.70, 1.0, inside) * (0.96 + 0.08 * patHash(vec2(row, floor(q.x / 0.15))));
  } else if (pat == 3) {     // diamond (point-down) shingles, 14 cm rows
    float row = floor(q.y / 0.14), fy = fract(q.y / 0.14);
    float fx = fract(q.x / 0.14 + 0.5 * mod(row, 2.0)) - 0.5;
    float inside = 1.0 - smoothstep(0.42, 0.5, abs(fx) + (1.0 - fy) * 0.5);
    h = 0.007 * inside * fy;
    s = mix(0.72, 1.0, inside);
  } else if (pat == 4) {     // vertical boards and door panels: 10 cm boards with V-grooves
    float f = fract(q.x / 0.10);
    s = 1.0 - 0.28 * (1.0 - smoothstep(0.0, 0.12, f)) - 0.10 * (1.0 - smoothstep(0.0, 0.25, 1.0 - f));
    h = 0.004 * smoothstep(0.0, 0.12, f);
  } else if (pat == 5) {     // brick, 7.5 cm courses, 21 cm bricks
    float row = floor(q.y / 0.075), fy = fract(q.y / 0.075);
    float fx = fract(q.x / 0.21 + 0.5 * mod(row, 2.0));
    float mortar = max(1.0 - smoothstep(0.0, 0.12, fy), 1.0 - smoothstep(0.0, 0.05, min(fx, 1.0 - fx)));
    h = 0.006 * (1.0 - mortar);
    s = mix(0.95 + 0.18 * (patHash(vec2(row, floor(q.x / 0.21 + 0.5 * mod(row, 2.0)))) - 0.5), 1.45, mortar);
  } else if (pat == 6) {     // rustic channel boards on the ground storey, 20 cm with a deep groove
    float f = fract(q.y / 0.20);
    h = 0.012 * smoothstep(0.0, 0.1, f) * smoothstep(1.0, 0.75, f);
    s = 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.1, f));
  } else if (pat == 7 || pat == 13) {  // asphalt shingles, 14 cm courses, 33 cm tabs
    float row = floor(q.y / 0.14), fy = fract(q.y / 0.14);
    float tab = floor(q.x / 0.33 + 0.5 * mod(row, 2.0));
    float fx = fract(q.x / 0.33 + 0.5 * mod(row, 2.0));
    float slot = 1.0 - smoothstep(0.0, 0.03, min(fx, 1.0 - fx)) * 1.0;
    h = 0.006 * smoothstep(0.0, 0.1, fy) * (1.0 - fy * 0.7);
    s = (0.86 + 0.26 * patHash(vec2(row, tab))) * (1.0 - 0.38 * smoothstep(0.82, 1.0, fy)) * (1.0 - 0.25 * slot * step(0.5, fy));
    s *= 0.9 + 0.2 * patNoise(q * 3.1);
  } else if (pat == 8) {     // stone and concrete: grain and soft blotches
    float n = patNoise(q * 9.0) * 0.6 + patNoise(q * 1.7) * 0.4;
    h = 0.004 * n; s = 0.86 + 0.24 * n;
  } else if (pat == 9) {     // lattice: 12 cm squares of shade between 3 cm laths
    vec2 f = fract(q / 0.12);
    float lath = max(1.0 - smoothstep(0.0, 0.14, min(f.x, 1.0 - f.x)), 1.0 - smoothstep(0.0, 0.14, min(f.y, 1.0 - f.y)));
    h = 0.012 * lath; s = mix(0.28, 1.05, lath);
  } else if (pat == 10) {    // relief frieze: a row of rosettes and swags, 30 cm repeat
    vec2 f = vec2(fract(q.x / 0.30) - 0.5, fract(q.y / 0.30) - 0.5);
    float r = length(f);
    float rose = 1.0 - smoothstep(0.16, 0.22, r);
    float swag = 1.0 - smoothstep(0.03, 0.07, abs(f.y + 0.18 - 0.9 * f.x * f.x));
    h = 0.010 * max(rose, swag * 0.7); s = 0.80 + 0.25 * max(rose, swag);
  } else if (pat == 11) {    // raised panels, 45 cm x 30 cm
    vec2 f = vec2(fract(q.x / 0.45), fract(q.y / 0.30));
    float e = min(min(f.x, 1.0 - f.x) * 0.45, min(f.y, 1.0 - f.y) * 0.30);
    float bevel = smoothstep(0.01, 0.035, e);
    h = 0.008 * bevel; s = 0.80 + 0.22 * bevel;
  } else if (pat == 12) {    // spindle screen: 7 cm turned spindles with shade between
    float f = fract(q.x / 0.07) - 0.5;
    float bead = 0.5 + 0.5 * cos(q.y * 50.0);
    float spindle = 1.0 - smoothstep(0.18 + 0.08 * bead, 0.30 + 0.08 * bead, abs(f));
    h = 0.010 * spindle; s = mix(0.30, 1.05, spindle);
  } else if (pat == 14) {    // turf: blades and patches (park ground pieces drawn as solids)
    float n = patNoise(q * 1.3) * 0.5 + patNoise(q * 7.0) * 0.3 + patNoise(q * 31.0) * 0.2;
    h = 0.006 * n; s = 0.80 + 0.36 * n;
  } else if (pat == 15) {    // gravel and decomposed granite
    float n = patNoise(q * 23.0) * 0.6 + patNoise(q * 3.0) * 0.4;
    h = 0.004 * n; s = 0.86 + 0.26 * n;
  }
  return vec2(h, s);
}
vec3 patBump(vec3 surfPos, vec3 surfNorm, vec2 dHdxy, float faceDir){
  vec3 sx = dFdx(surfPos), sy = dFdy(surfPos), n = surfNorm;
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * faceDir;
  vec3 grad = sign(det) * (dHdxy.x * r1 + dHdxy.y * r2);
  return normalize(abs(det) * n - grad);
}
`;

/** The street lamps in front of the row (world positions of the heads; set by row.js) and the street height there. */
const LAMPS = { value: [new T.Vector3(0, -1e4, 0), new T.Vector3(0, -1e4, 0), new T.Vector3(0, -1e4, 0), new T.Vector3(0, -1e4, 0)] };
const STREET_Y = { value: 0 };
// The row's south end on Steiner (s = 60.8 m, just north of the corner apartments) and the street direction: the even
// wash fades out past it, so the apartment front is lit by its windows.
const ROW_END = { value: new T.Vector2(...streetPoint(60.8, 0)) };
const ROW_ALONG = { value: new T.Vector2(ALONG[0], ALONG[1]) };
/** Repair round: at night the corner apartments' walls take this share of the scene light (1.0 = off), so the lit
 * windows stand out of a dim wall as in the night photographs. Only the block between the row and Hayes. Round 2:
 * 0.55 to 0.75 once the lamp pool was traced (wall at night about 18 % red, sRGB, from the postcard eye). */
export const APARTMENT_NIGHT_WALL = 0.75;
/** Repair round 2: the warm glow on the apartment front was the lamp-pool term of the wash below (measured: 86 % of
 * the wall's light at night). The v1 row-curb lamp point at s 69 stands 1.4 m in front of the apartments, and the pool
 * falls off slowly (half at 9.5 m), so it lit the front up to the fifth floor. On the apartment walls the even wash is
 * off and the pool keeps this share, on the garage storey only (it fades out 3 to 9 m over the street). */
export const APARTMENT_NIGHT_POOL = 0.18;
export function setStreetLamps(points, streetY) {
  points.slice(0, 4).forEach((p, i) => LAMPS.value[i].set(p[0], p[1], p[2]));
  STREET_Y.value = streetY;
}

function addPatterns(material, key) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fcNight = fcUniforms.fcNight;
    shader.uniforms.alamoLamps = LAMPS; shader.uniforms.alamoStreetY = STREET_Y;
    shader.uniforms.alamoRowEnd = ROW_END; shader.uniforms.alamoAlong = ROW_ALONG;
    shader.vertexShader = 'attribute vec2 patUv;\nattribute float pat;\nvarying vec2 vPatUv;\nvarying float vPat;\nvarying vec3 vPatWorld;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPatUv = patUv; vPat = pat;\nvPatWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = 'uniform float fcNight;\nuniform vec3 alamoLamps[4];\nuniform float alamoStreetY;\nuniform vec2 alamoRowEnd;\nuniform vec2 alamoAlong;\n' + PATTERN_GLSL + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        int patId = int(vPat + 0.5);
        float patPix = max(length(fwidth(vPatUv)), 1e-5);
        float patNear = 1.0 - smoothstep(0.018, 0.07, patPix);
        float patMid = 1.0 - smoothstep(0.05, 0.25, patPix);
        vec2 patHS = patSurface(patId, vPatUv);
        float patH = patHS.x * patNear;
        diffuseColor.rgb *= mix(1.0, patHS.y, max(patNear, 0.55 * patMid));
        // Weathered paint: broad soft blotches and a little grime toward the ground.
        float patWeather = patNoise(mod(vPatWorld.xz, 503.0) * 0.35 + vPatWorld.y * 0.21);
        diffuseColor.rgb *= 0.95 + 0.09 * patWeather;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // At night the street lamps on Steiner's curbs and the porch lights wash the fronts that face the street and
        // the park (west) in warm sodium light: a pool round each lamp head, an even glow below the eaves.
        vec3 patFace = normalize(cross(dFdx(vPatWorld), dFdy(vPatWorld)));
        float patNight = smoothstep(0.15, 0.9, fcNight), patWest = smoothstep(0.3, 0.9, -patFace.x);
        float patPool = 0.0;
        for (int i = 0; i < 4; i++) { vec3 dl = vPatWorld - alamoLamps[i]; patPool += 1.0 / (1.0 + dot(dl, dl) / 90.0); }
        float patLow = 1.0 - smoothstep(4.0, 16.0, vPatWorld.y - alamoStreetY);
        // Postcard pass: the even glow stops above the houses' eaves (16 to 28 m over the street), so the tall corner
        // apartment house is lit by its windows, not floodlit.
        float patHigh = 1.0 - smoothstep(16.0, 28.0, vPatWorld.y - alamoStreetY);
        // Repair round: past the row's south end (the corner apartments) the even and low glow drop to a quarter.
        float patRow = 1.0 - smoothstep(0.0, 6.0, dot(vPatWorld.xz - alamoRowEnd, alamoAlong));
        float patRowK = mix(0.25, 1.0, patRow);
        // The apartment walls: past the row end (the front starts 0.4 m south of it), before Hayes, east of Steiner's
        // centre line within 28 m.
        vec2 patRel = vPatWorld.xz - alamoRowEnd;
        float patEast = -dot(patRel, vec2(-alamoAlong.y, alamoAlong.x));
        float patApt = smoothstep(0.0, 0.4, dot(patRel, alamoAlong)) * (1.0 - smoothstep(40.0, 46.0, dot(patRel, alamoAlong))) * (1.0 - smoothstep(28.0, 32.0, patEast)) * step(0.0, patEast);
        // Repair round 2: no even wash on the apartments, and only a faint lamp pool on their garage storey.
        float patAptPool = mix(1.0, ${APARTMENT_NIGHT_POOL.toFixed(2)} * (1.0 - smoothstep(3.0, 9.0, vPatWorld.y - alamoStreetY)), patApt);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.62, 0.30) * patWest * patNight * ((0.22 * patHigh + 0.18 * patLow) * patRowK * (1.0 - patApt) + 0.55 * min(patPool, 1.2) * patAptPool);
        // The apartment walls take less of the scene light at night, so the lit windows stand out of a dim wall.
        diffuseColor.rgb *= mix(1.0, ${APARTMENT_NIGHT_WALL.toFixed(2)}, patApt * patNight);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (patNear > 0.0) {
          // Limit the slope a pattern edge can give one pixel (about 30 degrees), so edges never flash.
          vec2 patD = vec2(dFdx(patH), dFdy(patH));
          float patLim = 0.6 * length(fwidth(-vViewPosition)) * 0.7071;
          patD = clamp(patD, -vec2(patLim), vec2(patLim));
          normal = patBump(-vViewPosition, normal, patD, faceDirection);
        }`);
  };
  material.customProgramCacheKey = () => 'alamo-pattern-' + key;
}

/** Shared materials: paint (walls, trim), roof, glass (with night light), metal, ground (park surfaces). */
export function createMaterials() {
  const paint = new T.MeshStandardMaterial({ name: 'alamo:paint', vertexColors: true, roughness: 0.74, metalness: 0, envMapIntensity: 0.6 });
  addPatterns(paint, 'paint');
  const roof = new T.MeshStandardMaterial({ name: 'alamo:roof', vertexColors: true, roughness: 0.92, metalness: 0, envMapIntensity: 0.35 });
  addPatterns(roof, 'roof');
  const ground = new T.MeshStandardMaterial({ name: 'alamo:ground', vertexColors: true, roughness: 0.95, metalness: 0, envMapIntensity: 0.3,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  addPatterns(ground, 'ground');
  const metal = new T.MeshStandardMaterial({ name: 'alamo:metal', vertexColors: true, roughness: 0.45, metalness: 0.55, envMapIntensity: 0.8 });
  const glass = new T.MeshStandardMaterial({ name: 'alamo:glass', vertexColors: true, roughness: 0.06, metalness: 0.15, envMapIntensity: 1.5 });
  // Lit rooms and lamps follow the game's light_* convention: emissive materials named light_room_lit (2.6 at
  // night, off by day) and light_lantern (2.4 at night, 0.3 by day), eased by the shared fcNight.
  const nightLight = (name, colour, day, night, vary = false) => {
    const m = new T.MeshStandardMaterial({ name, vertexColors: true, roughness: 0.2, metalness: 0, envMapIntensity: 0.8, emissive: new T.Color(colour), emissiveIntensity: 1 });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.fcNight = fcUniforms.fcNight;
      shader.vertexShader = 'attribute vec2 patUv;\nattribute float light;\nvarying vec2 vLitUv;\nvarying float vLitK;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLitUv = patUv;\nvLitK = light;');
      shader.fragmentShader = 'uniform float fcNight;\nvarying vec2 vLitUv;\nvarying float vLitK;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float litGlow = mix(${day.toFixed(2)}, ${night.toFixed(2)}, smoothstep(0.15, 0.9, fcNight));
        float litPane = 0.94 + 0.06 * sin(vLitUv.x * 9.0) * sin(vLitUv.y * 7.0);
        // Postcard pass: each lit room its own light (splitGlass puts a per-window value in light: 1 +- 0.45).
        // Low values: a drawn blind or a lamp at the back (dim, deep amber); high values: a bright room, a few
        // in cool white (a screen or an LED ceiling light).
        float litK = ${vary ? 'clamp(vLitK - 1.0, -0.5, 0.5)' : '0.0'};
        float litLevel = litK < -0.2 ? 0.28 + (litK + 0.5) : 0.95 + litK * 0.9;
        // Repair round 2: the cool tint is applied to the orange emissive (linear 1, 0.36, 0.076), so it has to lift
        // green and blue a lot to read as cool white (about linear 0.45, 0.49, 0.53, the same brightness as warm).
        vec3 litTint = litK < -0.2 ? vec3(1.0, 0.72, 0.45) : (litK > 0.36 ? vec3(0.45, 1.35, 7.0) : vec3(1.0));
        totalEmissiveRadiance *= litGlow * litPane * litLevel * litTint;`);
    };
    m.customProgramCacheKey = () => name + '-alamo';
    return m;
  };
  const light_room_lit = nightLight('light_room_lit', 0xffa24e, 0, 2.6, true);
  const light_lantern = nightLight('light_lantern', 0xffc77a, 0.3, 2.4);
  return { paint, roof, glass, metal, ground, light_room_lit, light_lantern };
}

/** A stable 0..1 value for a point (the first corner of a window pane). */
function windowHash(x, y, z) {
  const v = Math.sin(Math.round(x * 20) * 12.9898 + Math.round(y * 20) * 78.233 + Math.round(z * 20) * 37.719) * 43758.5453;
  return v - Math.floor(v);
}

/** The glass mesher split by its light value: unlit panes, lit rooms (1), lamps (2). A share `cool` of the lit
 * rooms gets a light value in the cool-white band (materials.js nightLight: light above 1.36). */
function splitGlass(m, cool = 0) {
  const out = { glass: new Mesher(), light_room_lit: new Mesher(), light_lantern: new Mesher() };
  const keys = ['glass', 'light_room_lit', 'light_lantern'];
  for (let i = 0; i < m.p.length / 3; i += 3) {
    const key = Math.min(2, Math.round(m.l[i])), t = out[keys[key]];
    // A lit room: one light value per window (the two triangles of a pane share their first point), 1 +- 0.45.
    let lv = key === 1 ? 1 + (windowHash(m.p[i * 3], m.p[i * 3 + 1], m.p[i * 3 + 2]) - 0.5) * 0.9 : null;
    if (lv !== null && cool > 0 && windowHash(m.p[i * 3 + 2], m.p[i * 3], m.p[i * 3 + 1]) < cool) lv = 1.37 + 0.07 * windowHash(m.p[i * 3 + 1], m.p[i * 3 + 2], m.p[i * 3]);
    for (let k = i; k < i + 3; k++) {
      t.p.push(m.p[k * 3], m.p[k * 3 + 1], m.p[k * 3 + 2]); t.c.push(m.c[k * 3], m.c[k * 3 + 1], m.c[k * 3 + 2]);
      t.q.push(m.q[k * 2], m.q[k * 2 + 1]); t.s.push(m.s[k]); t.l.push(lv ?? m.l[k]);
    }
  }
  return out;
}

/** One mesh per non-empty Mesher, named name:key (glass split into the light_* materials). */
export function* meshSteps(group, meshers, materials, name, { frame = null, shadows = true, cool = 0 } = {}) {
  let triangles = 0;
  const all = { ...meshers };
  if (all.glass) Object.assign(all, splitGlass(all.glass, cool));
  for (const [key, m] of Object.entries(all)) {
    if (!m.triangles) continue;
    const mesh = new T.Mesh(m.geometry(frame), materials[key]);
    mesh.name = name + ':' + key;
    mesh.castShadow = shadows && !/glass|light_|ground/.test(key);
    mesh.receiveShadow = true;
    triangles += m.triangles;
    group.add(mesh);
    yield;
  }
  return triangles;
}
/** buildMeshes, all its steps at once. */
export function buildMeshes(...args) { return runSteps(meshSteps(...args)); }
