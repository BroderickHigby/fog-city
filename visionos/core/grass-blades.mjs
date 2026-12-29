// The game's grass blades near the cab (waterfront/landscape/blades.js) as the app draws them.
//
// The game draws each tuft its blade field keeps as one instance of a six-blade clump, and its vertex
// shader bends, sizes and fades every blade each frame: the cab's distance and the tuft's rank fade it
// (`alive`), blades lie down under the cab's body (`under`), widen with the camera's distance to stay
// about a pixel wide, lean out and sway in two travelling waves of wind; its fragment shader colours
// each blade from the photographed ground under the tuft (TURF_COLOR's turfColor), darker at the root
// and lighter at a tip that varies blade by blade. RealityKit has no vertex shaders: the app makes the
// same blades on the CPU each time the game's field makes its list again (the cab a metre on), and
// colours them from a picture of the game's colours by leaf, blade and height up the blade. These are
// those sums in JavaScript (for the scene's export, the preview and the reference the app is held to),
// line for line the game's GLSL (visionos/tests/drift-guard.spec-node.mjs holds blades.js and
// coastal-shader.mjs to them). The kit's GrassBlades.swift makes the same.
//
// Left out, as the app has them: the wind's sway runs at the clock's 0 (the blades stand as one frame of
// the game's wind, still), and each blade is drawn on the side the eye sees it from.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const fract = (v) => v - Math.floor(v);
const mix = (a, b, t) => a + (b - a) * t;

/** The luminance weights the game's colour sums use. */
export const LUMA = Object.freeze([0.2126, 0.7152, 0.0722]);

/**
 * coastal-shader.mjs TURF_COLOR turfColor(photo, luma): the turf's live colour from the photograph's
 * (linear; since Dec 2026 more of the photograph and a darker leaf: keep list, issue 529, "not olive").
 */
export function turfColor(photo, luma) {
  const dry = smoothstep(-0.09, 0.055, photo[0] - photo[1]);
  const leaf = [mix(0.32, 0.42, dry), mix(0.94, 0.83, dry), mix(0.21, 0.185, dry)];
  const m = Math.min(luma, 0.26);
  return [0, 1, 2].map((k) => mix(leaf[k] * m, photo[k], 0.34));
}

/**
 * blades.js FRAGMENT_COLOR's leafColor of a coastal tuft (`park` 0: its `park ? lawnOlive(...) :
 * turfColor(...)`; the park lawns' blades, park-blades.js, are not on the drive): its colour from
 * its photographed ground colour (tuftC, linear).
 */
export function leafColour(c) {
  return turfColor(c, c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2]);
}

/**
 * blades.js FRAGMENT_COLOR: a blade's colour (linear) `t` up it (vGrassT) with its variation (vGrassVar),
 * from its tuft's leaf colour and the surface's wetness.
 */
export function bladeColour(leaf, t, variation, wet = 0) {
  const root = [leaf[0] * 0.72, leaf[1] * 0.79, leaf[2] * 0.71];
  const tipTint = [mix(1.08, 1.62, variation), mix(1.28, 1.44, variation), mix(0.98, 0.88, variation)];
  const s = smoothstep(0, 0.85, t), shade = (0.86 + 0.28 * variation) * (1 - 0.14 * wet);
  return [0, 1, 2].map((k) => mix(root[k], leaf[k] * tipTint[k], s) * shade);
}

/** blades.js VERTEX_BEGIN's vGrassVar: a blade's variation from its tuft's rank and its own yaw in the clump. */
export const bladeVariation = (rank, bladeYaw) => fract(rank * 37 + bladeYaw * 0.61);

/**
 * The game's tuft (blades.js tuftGeometry, as the scene records it: position, blade, lean, index) as the
 * clump's six blades: each blade's corners (their position attribute), its blade attribute
 * [ox, oz, yaw, h] and lean, and its triangles as corner numbers within the blade.
 */
export function clumpBlades(geometry) {
  const blades = [], count = geometry.position.length / 3;
  let start = 0;
  for (let v = 1; v <= count; v++) {
    const same = v < count && [0, 1, 2, 3].every((k) => geometry.blade[v * 4 + k] === geometry.blade[start * 4 + k]);
    if (same) continue;
    const corners = [];
    for (let c = start; c < v; c++) corners.push([geometry.position[c * 3], geometry.position[c * 3 + 1], geometry.position[c * 3 + 2]]);
    blades.push({ first: start, corners, blade: geometry.blade.slice(start * 4, start * 4 + 4), lean: geometry.lean[start] });
    start = v;
  }
  const triangles = blades.map(() => []);
  for (let i = 0; i < geometry.index.length; i += 3) {
    const tri = geometry.index.slice(i, i + 3), b = blades.findIndex((x) => tri[0] >= x.first && tri[0] < x.first + x.corners.length);
    if (tri.some((v) => v < blades[b].first || v >= blades[b].first + blades[b].corners.length)) throw new Error('a tuft triangle spans two blades');
    triangles[b].push(...tri.map((v) => v - blades[b].first));
  }
  blades.forEach((x, k) => { x.triangles = triangles[k]; });
  return blades;
}

/**
 * One kept tuft's blades as the game's vertex shader places them: for each blade its corners in the world
 * (`positions`, x y z a corner), its normal (the shader's objectNormal, one a blade), each corner's t up
 * the blade, and whether the eye sees the blade's front (its triangles as the game winds them) or its back.
 *
 *   tuft    the field's instance (TUFT_STRIDE floats: tuftA x y z yaw, tuftB height width rank lean, tuftC)
 *   focus   the cab { x, z, heading } and the clock `seconds` (grassFocus)
 *   eye     the camera's place [x, y, z] (cameraPosition)
 *   keep    the field's settings [near, power, radius] (grassKeep)
 */
export function tuftBlades(tuft, blades, { focus, seconds = 0, eye, keep }) {
  const root = [tuft[0], tuft[1], tuft[2]], yaw = tuft[3], tuftB = [tuft[4], tuft[5], tuft[6], tuft[7]];
  const dCar = Math.hypot(root[0] - focus.x, root[2] - focus.z, Math.max(0, eye[1] - root[1] - 3));
  const keepNow = Math.min(2, 1.25 * Math.pow(keep[0] / Math.max(dCar, 0.01), keep[1]));
  const alive = (1 - smoothstep(keepNow * 0.8, keepNow, tuftB[2])) * (1 - smoothstep(keep[2] * 0.82, keep[2], dCar));
  const rel = [root[0] - focus.x, root[2] - focus.z];
  const ahead = [Math.sin(focus.heading), -Math.cos(focus.heading)], across = [-ahead[1], ahead[0]];
  const under = (1 - smoothstep(2.1, 2.6, Math.abs(rel[0] * ahead[0] + rel[1] * ahead[1]))) * (1 - smoothstep(0.8, 1.1, Math.abs(rel[0] * across[0] + rel[1] * across[1])));
  const dCam = Math.hypot(eye[0] - root[0], eye[1] - root[1], eye[2] - root[2]);
  const spread = clamp(0.85 + tuftB[0] * 2.2, 0.9, 1.5) * Math.min(1, alive * 3);
  const ct = Math.cos(yaw), st = Math.sin(yaw);
  const wave0 = root[0] * 0.23 + root[2] * 0.09 - seconds * 1.7, wave1 = root[0] * 0.06 + root[2] * 0.31 - seconds * 2.9;
  return blades.map((b) => {
    const [bx, bz, byaw, bh] = b.blade;
    const grassYaw = yaw + byaw, cy = Math.cos(grassYaw), sy = Math.sin(grassYaw);
    const nl = Math.hypot(Math.sin(grassYaw), 1.7, Math.cos(grassYaw));
    const normal = [Math.sin(grassYaw) / nl, 1.7 / nl, Math.cos(grassYaw) / nl];
    const bladeH = tuftB[0] * bh * alive * (1 - 0.75 * under);
    const bladeW = tuftB[1] * Math.max(0.55, dCam / 9) * (bladeH < 0.002 ? 0 : 1);
    const lean = b.lean * (0.6 + tuftB[0] * 2) + tuftB[3] * 0.5 + under * 1.4;
    const wave = Math.sin(wave0) * 0.6 + Math.sin(wave1 + byaw) * 0.4;
    const offset = [(ct * bx + st * bz) * spread, (-st * bx + ct * bz) * spread];
    const positions = [], ts = [];
    for (const [px, t] of b.corners) {
      const local = [px * bladeW, t * bladeH, lean * t * t * bladeH];
      local[1] *= 1 / Math.sqrt(1 + lean * lean * t * t);
      const sway = 0.35 + 0.65 * wave, sx = 0.93 * sway * t * t * bladeH * 0.32, sz = 0.36 * sway * t * t * bladeH * 0.32;
      positions.push(root[0] + offset[0] + cy * local[0] + sy * local[2] + sx, root[1] + local[1], root[2] + offset[1] - sy * local[0] + cy * local[2] + sz);
      ts.push(t);
    }
    // (the blade's front, as its triangles wind, faces its lean: +z of the blade's own frame)
    const front = (eye[0] - root[0] - offset[0]) * sy + (eye[2] - root[2] - offset[1]) * cy >= 0;
    return { positions, normal, t: ts, front, variation: bladeVariation(tuftB[2], byaw), height: bladeH };
  });
}
