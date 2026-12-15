// The Ferry Building's stone: one calibrated Colusa sandstone, coursed ashlar and a sun-aware tower fill.
// ferry-arrival.js applies it to the landmark's own glTF materials (preview twin and full model).
//
// The building is one stone, but its glTF parts were textured from different sources: the street wings'
// photographic ashlar (south_market_gray_ashlar, colusa-stone) is a warm buff, the long walls and tower
// use a neutral grey tile, the portico a brighter neutral grey, and the two photographic tower panels
// (clock surround, arcade band) were shot in shade, so they sit in the sunlit tower as dark grey-blue
// rectangles. Three edits, in the materials the model already has:
//   1. One stone. Each part's albedo is calibrated to the buff of the wings' photographic ashlar (linear
//      chroma 1.076 : 0.998 : 0.794) at a luminance that keeps the authored order (dressed limestone a
//      little lighter than ashlar, the tower a little darker), and the two shade photographs are exposed
//      up to the tower's own stone.
//   2. Coursed ashlar. The running-bond textures repeat every 4 x 8 blocks with almost no tone between
//      blocks (sd 6/255), so at play distance a wall reads as one flat grey. Each block and course gets its
//      own tone (a few per cent, a slight warm/cool cast), aligned to the texture's joints, eased to the
//      plain tone within a pixel of a joint and faded out where a course is under two pixels (no shimmer).
//   3. The tower in sun and shade. The tower's daylight fill (2026-12-12: a shaded tower should not go dark)
//      lifted every face up to the same floor, so at 15:00 the north-west face, lit at a grazing angle, read
//      as bright as the sunlit front and the tower lost its depth. The fill stands for light returned by the
//      sunlit city that a shaded face looks at, so it now goes only to faces turned away from the sun: the
//      west front in the morning keeps its full fill, a face the sun grazes keeps its own shade.
//
// Cost: no new textures, draws or programs. Every hooked material shares one shader source under one cache
// key (per-part numbers are uniforms), and the parameter sets it meets already compiled for the tower's
// daylight hook: map + normal map + tangents (full model), map only (preview), map double-sided (panels).
// The wings' photographic ashlar has vertex colours and an ORM map (another program), so it is left as
// authored: it is the reference the rest is calibrated to.

/** Linear-light chroma of the wings' photographic ashlar (colusa-stone, mean over the texture / luminance). */
export const STONE_CHROMA = Object.freeze([1.076, 0.998, 0.794]);

const LUMA = [0.2126, 0.7152, 0.0722];
const luma = (c) => c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];

// Each texture's linear mean (measured from the full model's images), the luminance it should have, its
// block grid (columns and rows per UV unit; columns 0 = irregular blocks, courses only), the tone spread of a
// course and of a block, and whether the tower's fill applies.
const PART_SOURCE = {
  // Long walls, parapets and the rear: ferry-sandstone, 4 x 8 running bond, 5.2 m per UV unit.
  sandstone: { mean: [0.4028, 0.4028, 0.3822], lum: 0.40, grid: [4, 8], course: 0.035, block: 0.06 },
  // Belt courses, cornices and surrounds on the same texture at 8.7 m per unit: long stones, quieter.
  sandstone_trim: { mean: [0.4028, 0.4028, 0.3822], lum: 0.40, grid: [4, 8], course: 0.02, block: 0.04 },
  tower_sandstone: { mean: [0.3286, 0.2969, 0.2470], lum: 0.32, grid: [4, 8], course: 0.035, block: 0.06, fill: 1 },
  tower_sandstone_trim: { mean: [0.3286, 0.2969, 0.2470], lum: 0.32, grid: [4, 8], course: 0.02, block: 0.04, fill: 1 },
  // The west portico: coursed ashlar of irregular lengths (8 courses per unit), dressed limestone, plinth.
  west_portico_ashlar: { mean: [0.5038, 0.5038, 0.5038], lum: 0.44, grid: [0, 8], course: 0.04, block: 0 },
  west_portico_dressed_limestone: { mean: [0.5389, 0.5389, 0.5389], lum: 0.46, grid: [0, 0], course: 0, block: 0 },
  west_portico_splash_course: { mean: [0.3388, 0.3388, 0.3388], lum: 0.32, grid: [0, 8], course: 0.03, block: 0 },
  west_portico_sheltered_stone: { mean: [0.0602, 0.0602, 0.0600], lum: 0.0602, grid: [0, 0], course: 0, block: 0 },
  // Photographs of the west face in shade: their stone (sampled away from the clock and windows) is exposed up
  // to the tower stone's albedo.
  'clock-surround': { mean: [0.1430, 0.1420, 0.1500], lum: 0.32, grid: [0, 0], course: 0, block: 0, fill: 1, photo: true },
  'tower-arcade-band': { mean: [0.1330, 0.1310, 0.1390], lum: 0.32, grid: [0, 0], course: 0, block: 0, fill: 1, photo: true },
};

/**
 * Per material name: `cal` [luminance gain, share of the way to the stone's chroma], `grid` [columns, rows,
 * course spread, block spread] and `fill` (1: the tower's daylight fill). The grey textures move all the way
 * to the stone's chroma; the photographs keep a little of their own colour (a warm-brown shadow in them would
 * otherwise go gold).
 */
export const FERRY_STONE = Object.freeze(Object.fromEntries(Object.entries(PART_SOURCE).map(([name, p]) => {
  const cal = Object.freeze([Math.round((p.lum / luma(p.mean)) * 1e4) / 1e4, p.photo ? 0.9 : 1]);
  return [name, Object.freeze({ cal, grid: Object.freeze([p.grid[0], p.grid[1], p.course, p.block]), fill: p.fill ?? 0 })];
})));

/** The highest albedo a calibrated texel may reach (bright photo highlights stop at white plaster). */
export const STONE_MAX_ALBEDO = 0.85;

/** The calibration applied to one linear colour (the shader's, in JavaScript). */
export function calibrate(name, rgb) {
  const [gain, toChroma] = FERRY_STONE[name].cal, l = luma(rgb);
  return rgb.map((c, i) => Math.min(STONE_MAX_ALBEDO, (c + (l * STONE_CHROMA[i] - c) * toChroma) * gain));
}

/** The calibrated albedo of a part (its texture mean, calibrated), for tests and tools. */
export function stoneAlbedo(name) {
  const mean = PART_SOURCE[name]?.mean;
  return mean ? calibrate(name, mean) : null;
}

export const FERRY_STONE_KEY = 'ferry-stone-v1';

// A float hash of a small integer cell (Dave Hoskins' hash without sine: stable in float32 for |p| < 1e4).
const HASH_GLSL = `
float fcStoneHash( vec2 p ) {
	vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
	p3 += dot( p3, p3.yzx + 33.33 );
	return fract( ( p3.x + p3.y ) * p3.z );
}`;

/** The same hash in JavaScript (float64: the same pattern, not bit-identical). */
export function stoneHash(x, y) {
  const fract = (v) => v - Math.floor(v);
  let a = fract(x * 0.1031), b = fract(y * 0.1031), c = fract(x * 0.1031);
  const d = a * b + b * c + c * a + 33.33 * (a + b + c);
  // dot(p3, p3.yzx + 33.33) with p3 = (a, b, c)
  a += d; b += d; c += d;
  return fract((a + b) * c);
}

// After <color_fragment>: tone each block and course of the texture, then calibrate. `fcStoneGrid` is
// (columns, rows, course spread, block spread) per UV unit; odd courses are offset half a block (running bond).
const ALBEDO_GLSL = `
#ifdef USE_MAP
	{
		vec2 fcCell = vMapUv * fcStoneGrid.xy;
		float fcRow = floor( fcCell.y );
		float fcShift = 0.5 * mod( fcRow, 2.0 );
		float fcCol = floor( fcCell.x + fcShift );
		vec2 fcIn = fract( vec2( fcCell.x + fcShift, fcCell.y ) );
		vec2 fcPx = max( fwidth( fcCell ), vec2( 1e-4 ) );
		vec2 fcJoint = min( fcIn, 1.0 - fcIn ) / fcPx;
		float fcEdge = smoothstep( 0.0, 1.0, fcStoneGrid.x > 0.0 ? min( fcJoint.x, fcJoint.y ) : fcJoint.y );
		float fcSize = 1.0 - smoothstep( 0.3, 0.6, fcPx.y );
		float fcCourse = fcStoneHash( vec2( fcRow, 41.0 ) ) * 2.0 - 1.0;
		float fcBlock = fcStoneHash( vec2( fcCol, fcRow ) ) * 2.0 - 1.0;
		float fcCast = fcStoneHash( vec2( fcCol + 0.5, fcRow + 73.0 ) ) * 2.0 - 1.0;
		float fcAmount = fcEdge * fcSize;
		float fcTone = 1.0 + fcAmount * ( fcStoneGrid.z * fcCourse + fcStoneGrid.w * fcBlock );
		float fcWarm = fcAmount * 0.5 * fcStoneGrid.w * fcCast;
		diffuseColor.rgb *= fcTone * vec3( 1.0 + fcWarm, 1.0, 1.0 - fcWarm );
	}
#endif
	diffuseColor.rgb = min( mix( diffuseColor.rgb, dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) * FC_STONE_CHROMA, fcStoneCal.y ) * fcStoneCal.x, vec3( ${STONE_MAX_ALBEDO.toFixed(2)} ) );`;

// After <lights_fragment_end>: the tower's daylight fill (vertical faces, by day), now only on faces turned
// away from the sun (`fcAway`: 1 when the face's compass direction is more than ~120 degrees from the
// sun's, 0 from ~75 degrees toward it). `fcStoneFill` is 0 for every part but the tower.
const FILL_GLSL = `
	{
		vec3 fcUp = viewMatrix[ 1 ].xyz;
		float fcVertical = 1.0 - smoothstep( 0.25, 0.85, abs( dot( nonPerturbedNormal, fcUp ) ) );
		float fcAway = 1.0;
#if NUM_DIR_LIGHTS > 0
		vec3 fcFlatN = nonPerturbedNormal - fcUp * dot( nonPerturbedNormal, fcUp );
		vec3 fcFlatL = directionalLights[ 0 ].direction - fcUp * dot( directionalLights[ 0 ].direction, fcUp );
		float fcFacing = dot( fcFlatN, fcFlatL ) * inversesqrt( max( dot( fcFlatN, fcFlatN ) * dot( fcFlatL, fcFlatL ), 1e-6 ) );
		fcAway = 1.0 - smoothstep( -0.5, 0.25, fcFacing );
#endif
		// Keep the authored contrast in direct sun and under the cornices.
		vec3 fcBounce = max( vec3( 0.0 ), diffuseColor.rgb * vec3( 0.38, 0.44, 0.54 ) - 0.8 * reflectedLight.directDiffuse );
		reflectedLight.indirectDiffuse += fcBounce * fcVertical * fcAway * fcStoneFill * ( 1.0 - smoothstep( 0.08, 0.60, fcNight ) );
	}`;

/** The shader edit (one source for every part; numbers come in as uniforms). */
export function patchStoneShader(shader) {
  const fragment = shader.fragmentShader;
  if (!fragment.includes('#include <color_fragment>') || !fragment.includes('#include <lights_fragment_end>')) return false;
  shader.fragmentShader = 'uniform float fcNight;\nuniform vec2 fcStoneCal;\nuniform vec4 fcStoneGrid;\nuniform float fcStoneFill;\n'
    + `#define FC_STONE_CHROMA vec3( ${STONE_CHROMA.map((c) => c.toFixed(3)).join(', ')} )\n` + HASH_GLSL + '\n' + fragment
      .replace('#include <color_fragment>', '#include <color_fragment>' + ALBEDO_GLSL)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>' + FILL_GLSL);
  return true;
}

/**
 * Give the Ferry Building model's stone its calibrated look. Each matching mesh gets its own clone of the
 * shared glTF material (the registry's other instances are untouched). `night` is the shared fcNight uniform.
 * Returns the number of meshes changed.
 */
export function ferryStone(model, night) {
  let changed = 0;
  model.traverse((mesh) => {
    const source = mesh.material;
    const part = source && !Array.isArray(source) ? FERRY_STONE[source.name] : null;
    if (!part) return;
    const material = source.clone();
    material.onBeforeCompile = function (shader, renderer) {
      source.onBeforeCompile.call(this, shader, renderer);
      shader.uniforms.fcNight = night;
      shader.uniforms.fcStoneCal = { value: [...part.cal] };
      shader.uniforms.fcStoneGrid = { value: [...part.grid] };
      shader.uniforms.fcStoneFill = { value: part.fill };
      patchStoneShader(shader);
    };
    material.customProgramCacheKey = () => FERRY_STONE_KEY;
    mesh.material = material;
    changed++;
  });
  return changed;
}

/**
 * The per-pixel tone of the block and course at texture coordinate (u, v) for `name`, at full size (a course
 * of many pixels, away from the joints): [r, g, b] multipliers before the calibration. For tests and tools.
 */
export function stoneTone(name, u, v) {
  const [cols, rows, course, block] = FERRY_STONE[name].grid;
  const row = Math.floor(v * rows), shift = 0.5 * (((row % 2) + 2) % 2);
  const col = Math.floor(u * cols + shift);
  const t = 1 + course * (stoneHash(row, 41) * 2 - 1) + block * (stoneHash(col, row) * 2 - 1);
  const warm = 0.5 * block * (stoneHash(col + 0.5, row + 73) * 2 - 1);
  return [t * (1 + warm), t, t * (1 - warm)];
}

/** The share of the tower's fill a vertical face gets, from the cosine between its and the sun's compass directions. */
export function towerFillShare(facing) {
  const t = Math.min(1, Math.max(0, (facing + 0.5) / 0.75));
  return 1 - t * t * (3 - 2 * t);
}
