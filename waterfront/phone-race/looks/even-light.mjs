// The light of the open sky by a formula. three.js reads its reflection picture three to four times in every pixel, also on
// asphalt and walls, where nothing is mirrored. That light changes so slowly with the direction that nine colors say it
// (Ramamoorthi and Hanrahan, 2001). Glass, car paint and other smooth things still read the picture for what they mirror.
//   evenLight(hdr)   once, before the first shader is built: every surface takes its sky light from the formula
//   matte(material)  no mirror image and no glint at all: plain light, for asphalt, walls, ground and leaves
import * as T from 'three';

/** Below this roughness a surface shows what stands around it, so it reads the picture. */
export const SMOOTH = .55;
/** What a rough surface throws back without coloring it (measured on three's own light at roughness .9). */
const SHEEN = .036, ROUGH = .85; // (ROUGH: roughness .92, squared)

/** Nine colors of the light that falls on a surface, over pi. pixel(i): light of pixel i; the picture is a panorama, row 0 at the top. */
export function skyTerms(width, height, pixel) {
  const sum = Array.from({ length: 9 }, () => [0, 0, 0]), side = Array.from({ length: width }, (_, x) => { const a = ((x + .5) / width - .5) * Math.PI * 2; return [Math.cos(a), Math.sin(a)]; });
  for (let y = 0; y < height; y++) {
    const up = (.5 - (y + .5) / height) * Math.PI, ny = Math.sin(up), flat = Math.cos(up), area = flat * (Math.PI / height) * (Math.PI * 2 / width);
    for (let x = 0; x < width; x++) {
      const nx = flat * side[x][0], nz = flat * side[x][1], light = pixel(y * width + x);
      const basis = [.282095, .488603 * ny, .488603 * nz, .488603 * nx, 1.092548 * nx * ny, 1.092548 * ny * nz, .315392 * (3 * nz * nz - 1), 1.092548 * nx * nz, .546274 * (nx * nx - ny * ny)];
      for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++) sum[k][c] += light[c] * basis[k] * area;
    }
  }
  const share = [1, 2 / 3, 2 / 3, 2 / 3, .25, .25, .25, .25, .25]; // (the cosine lobe over pi)
  return sum.map((it, k) => it.map((v) => v * share[k]));
}

/** The same sum in JavaScript, for tests: light over pi for a surface that looks to (x, y, z). */
export const skyLight = (terms, x, y, z) => [0, 1, 2].map((c) => [.282095, .488603 * y, .488603 * z, .488603 * x, 1.092548 * x * y, 1.092548 * y * z, .315392 * (3 * z * z - 1), 1.092548 * x * z, .546274 * (x * x - y * y)].reduce((sum, b, k) => sum + b * terms[k][c], 0));

function formula(terms) { // (sorted by x, y and z, so the chip has 9 steps of work)
  const v = (list) => `vec3( ${list.map((n) => n.toFixed(6)).join(', ')} )`, t = (k, f) => terms[k].map((n) => n * f), add = (a, b) => a.map((n, i) => n + b[i]);
  return /* glsl */ `
vec3 evenSky( vec3 n ) { // light over pi
  vec3 s = n * n;
  return max( ${v(add(t(0, .282095), t(6, -.315392)))} + n.y * ( ${v(t(1, .488603))} + n.x * ${v(t(4, 1.092548))} + n.z * ${v(t(5, 1.092548))} ) + n.z * ( ${v(t(2, .488603))} + n.x * ${v(t(7, 1.092548))} ) + n.x * ${v(t(3, .488603))}
    + s.z * ${v(t(6, .946176))} + ( s.x - s.y ) * ${v(t(8, .546274))}, vec3( 0. ) );
}`;
}

const put = (name, from, to) => { const text = T.ShaderChunk[name]; if (!text.includes(from)) throw new Error(`three.js changed its light: ${name}`); T.ShaderChunk[name] = text.replace(from, () => to); };
let done = false;

/** hdr: the panorama as HDRLoader gives it (half floats). Call once, before any shader is built. */
export function evenLight(hdr) {
  if (done) return; done = true;
  const { width, height, data } = hdr.image, of = data instanceof Uint16Array ? T.DataUtils.fromHalfFloat : (v) => v, light = [0, 0, 0];
  const terms = skyTerms(width, height, (i) => { for (let c = 0; c < 3; c++) light[c] = of(data[i * 4 + c]); return light; });
  put('envmap_physical_pars_fragment', '#ifdef USE_ENVMAP', '#ifdef USE_ENVMAP\n' + formula(terms));
  put('envmap_physical_pars_fragment', 'vec4 envMapColor = textureCubeUV( envMap, envMapRotation * worldNormal, 1.0 );', 'vec4 envMapColor = vec4( evenSky( worldNormal ), 1. );');
  put('envmap_physical_pars_fragment', 'vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );', `vec4 envMapColor = roughness > ${SMOOTH} ? vec4( evenSky( reflectVec ), 1. ) : textureCubeUV( envMap, envMapRotation * reflectVec, roughness );`);
  // The plain light of matte things.
  put('lights_fragment_begin', 'material.dfg = texture2D( dfgLUT, vec2( material.roughness, dotNVms ) ).rg;', '#ifdef MATTE\n\tmaterial.dfg = vec2( .5 );\n\t#elif defined( MIXED )\n\tmaterial.dfg = vec2( .5 );\n\tif ( ! isMatte( material ) ) material.dfg = textureLod( dfgLUT, vec2( material.roughness, dotNVms ), 0. ).rg;\n\t#else\n\tmaterial.dfg = texture2D( dfgLUT, vec2( material.roughness, dotNVms ) ).rg;\n\t#endif');
  put('lights_fragment_maps', '#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )', '#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular ) && ! defined( MATTE )');
  const same = 'const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight';
  T.ShaderChunk.lights_physical_pars_fragment += /* glsl */ `
#if defined( MATTE ) || defined( MIXED )
vec3 matteInk( const in PhysicalMaterial material ) { return material.diffuseContribution * ${(1 - SHEEN).toFixed(3)} + ${SHEEN.toFixed(3)}; }
void RE_Direct_Matte( const in IncidentLight directLight, ${same} ) {
  // plain light, and the pale glow of a rough road against the sun (three's own glint, for one roughness)
  float nl = saturate( dot( geometryNormal, directLight.direction ) ), nv = saturate( dot( geometryNormal, geometryViewDir ) ); vec3 h = normalize( directLight.direction + geometryViewDir );
  float nh = saturate( dot( geometryNormal, h ) ), f = exp2( ( - 5.55473 * dot( geometryViewDir, h ) - 6.98316 ) * dot( geometryViewDir, h ) ), d = 1. - ${(1 - ROUGH ** 2).toFixed(4)} * nh * nh;
  float glow = ( .04 + .96 * f ) * ${(ROUGH ** 2).toFixed(4)} / ( d * d ) * .5 / max( mix( 2. * nl * nv, nl + nv, ${ROUGH.toFixed(3)} ), .001 );
  reflectedLight.directDiffuse += nl * RECIPROCAL_PI * directLight.color * ( material.diffuseContribution * ( .96 - .96 * f ) + glow );
}
void RE_IndirectDiffuse_Matte( const in vec3 irradiance, ${same} ) { reflectedLight.indirectDiffuse += irradiance * RECIPROCAL_PI * material.diffuseContribution * .96; }
void RE_IndirectSpecular_Matte( const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, ${same} ) { reflectedLight.indirectDiffuse += irradiance * RECIPROCAL_PI * matteInk( material ); }
#undef RE_Direct
#undef RE_IndirectDiffuse
#undef RE_IndirectSpecular
#endif
#ifdef MIXED
bool isMatte( const in PhysicalMaterial material ) { return material.roughness > ${SMOOTH} && material.metalness < .05; }
void RE_Direct_Mixed( const in IncidentLight directLight, ${same} ) { if ( isMatte( material ) ) RE_Direct_Matte( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight ); else RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight ); }
void RE_IndirectDiffuse_Mixed( const in vec3 irradiance, ${same} ) { if ( isMatte( material ) ) RE_IndirectDiffuse_Matte( irradiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight ); else RE_IndirectDiffuse_Physical( irradiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight ); }
void RE_IndirectSpecular_Mixed( const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, ${same} ) { if ( isMatte( material ) ) RE_IndirectSpecular_Matte( radiance, irradiance, clearcoatRadiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight ); else RE_IndirectSpecular_Physical( radiance, irradiance, clearcoatRadiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight ); }
#define RE_Direct RE_Direct_Mixed
#define RE_IndirectDiffuse RE_IndirectDiffuse_Mixed
#define RE_IndirectSpecular RE_IndirectSpecular_Mixed
#elif defined( MATTE )
#define RE_Direct RE_Direct_Matte
#define RE_IndirectDiffuse RE_IndirectDiffuse_Matte
#define RE_IndirectSpecular RE_IndirectSpecular_Matte
#endif
`;
}

/** Plain light for this material: for rough things without metal. */
export function matte(material) { if (!('MATTE' in (material.defines ??= {}))) { material.defines.MATTE = ''; material.needsUpdate = true; } return material; }

/** Plain light where this material is rough and no metal, three's light on its other parts: for one material with many things. */
export function mixed(material) { if (!('MIXED' in (material.defines ??= {}))) { material.defines.MIXED = ''; material.needsUpdate = true; } return material; }

/** The materials of the race that are rough all over. (MIXED: lamp posts, signs and sidewalks in one material.) */
const MATTE = new Set(['phone-asphalt', 'phone-curb', 'phone-tracks', 'phone-fronts', 'phone-palm', 'phone-house-trim', 'phone-far', 'phone:leaf', 'phone:decal', 'phone:over', 'finish-line', 'fc:ground', 'fc:road', 'fc:road-uv']);
const MIXED = new Set(['phone:solid', 'phone:solid2']);
export function matteStreet(scene) { scene.traverse((it) => { if (it.isMesh) for (const m of [it.material].flat()) { if (MATTE.has(m.name)) matte(m); else if (MIXED.has(m.name)) mixed(m); } }); }
