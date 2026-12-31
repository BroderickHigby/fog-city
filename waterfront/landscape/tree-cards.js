// Far trees from pictures of the near ones ("impostors"). A tree that is a few hundred pixels high or less
// is one upright quad that turns to the eye. It shows the full near model (every leaf card, limb and trunk),
// photographed once on the GPU from eight sides when the model has loaded: a color picture and a picture of
// the surface directions, so the sun, the sky, the fog and the leaf look light it as they light the model.
// It replaces plain green lobes of 100 to 300 triangles, and it downloads nothing.
//
// Seen from high above, an upright quad looks thin: usesCard() says when the eye is low enough.
// The pictures hold square roots of linear values times coverage, so their small copies stay correct.
import * as T from 'three';
import { leafLook } from '../../src/render/leaf-look.ts';
import { FAR_FADE_DISCARD, FOLIAGE_CARD_FAR_FADE_M } from '../../src/render/foliage.ts';

export const VIEWS = 8;
/** The steepest view down on a tree that a card can stand for (vertical over horizontal distance). */
const STEEP = 0.62;
export const usesCard = (eyeY, treeY, height, flat) => eyeY - (treeY + height * 0.5) < STEEP * flat;

const BAKE_VERTEX = /* glsl */ `
attribute vec3 tint;
varying vec3 vTint, vN, vP;
varying vec2 vMap;
void main() {
  vTint = tint; vMap = uv; vP = position;
  vN = normalize( normal );
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;
const BAKE_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform vec3 base, toEye;
uniform vec4 grade;
uniform float cut, normals, mottled;
varying vec3 vTint, vN, vP;
varying vec2 vMap;
float tcH( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float tcN( vec3 p ) { vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3. - 2. * f );
  return mix( mix( mix( tcH( i ), tcH( i + vec3( 1, 0, 0 ) ), f.x ), mix( tcH( i + vec3( 0, 1, 0 ) ), tcH( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( tcH( i + vec3( 0, 0, 1 ) ), tcH( i + vec3( 1, 0, 1 ) ), f.x ), mix( tcH( i + vec3( 0, 1, 1 ) ), tcH( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }
void main() {
  vec4 c = texture2D( map, vMap );
  if ( c.a < cut ) discard;
  c.rgb = max( mix( vec3( dot( c.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) ), c.rgb, grade.x ), 0.0 ) * grade.yzw * base * vTint;
  vec3 n = normalize( vN );
  if ( mottled > 0.5 ) {
    // A crown core without a leaf picture: painted sprays, and an outline that breaks up into leaves.
    vec3 q = vP + 40.0;
    vec3 spray = q * vec3( 3.0, 6.0, 3.0 ) + 2.0 * tcN( q * 1.7 );
    c.rgb *= 0.42 + 1.05 * smoothstep( 0.3, 0.72, 0.62 * tcN( spray ) + 0.38 * tcN( spray * 2.4 ) );
    if ( abs( dot( n, toEye ) ) < 0.62 * tcN( q * 2.6 ) + 0.16 * tcN( q * 6.0 ) ) discard;
  }
  gl_FragColor = normals > 0.5 ? vec4( n * 0.5 + 0.5, 1.0 ) : vec4( sqrt( clamp( c.rgb, 0.0, 1.0 ) ), 1.0 );
}`;

let white = null;
const whitePixel = () => { if (!white) { white = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true; } return white; };
// version: the texture gate (air-perf/texture-gate.js) holds a leaf picture at version 0 while it is decoded, and three
// then draws an empty texture: a card taken at that moment has bare branches for good.
const loaded = (t) => !t || (t.version > 0 && !!(t.isDataTexture || t.image?.complete || (t.image && !('complete' in t.image) && (t.image.width || t.image.data))));

/** The box of a tree's parts: half width round the trunk line, foot and top. */
function boxOf(parts) {
  let half = 0, low = Infinity, high = -Infinity;
  for (const { geometry } of parts) {
    const p = geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) { half = Math.max(half, Math.hypot(p.getX(i), p.getZ(i))); low = Math.min(low, p.getY(i)); high = Math.max(high, p.getY(i)); }
  }
  return { half: half * 1.02, low, high: high + (high - low) * 0.01 };
}

/** Its material: one program for every tree. `parts` of a material with its picture, or nothing. */
const bakeMaterial = (material = null, { shade = 1, mottled = false, grade = [1, 1, 1, 1] } = {}) => Object.assign(new T.ShaderMaterial({ vertexShader: BAKE_VERTEX, fragmentShader: BAKE_FRAGMENT, side: T.DoubleSide, uniforms: {
  map: { value: material?.map ?? whitePixel() }, base: { value: (material?.color.clone() ?? new T.Color()).multiplyScalar(shade) }, cut: { value: material?.alphaTest || 0 }, normals: { value: 0 }, grade: { value: new T.Vector4(...grade) }, mottled: { value: mottled ? 1 : 0 }, toEye: { value: new T.Vector3() },
} }), { forceSinglePass: true });
let kept = null; // (one of them stays: a program goes with the last material that wears it, and was made again for each tree)
/**
 * The program that takes the pictures is asked for now, without a wait. Asked for by the first tree, it stood behind all the
 * others of a start, and the page stood still until those were linked (a first visit on a Mac: 1.5 s, and 10 s in slow motion).
 */
export function warmTreePictures(renderer) {
  if (kept) return;
  const scene = new T.Scene(), before = renderer.getRenderTarget(), target = new T.WebGLRenderTarget(4, 4, { colorSpace: T.NoColorSpace, stencilBuffer: false });
  // (with the same numbers as a tree's own shapes: three makes another program for a shape without normals)
  const shape = new T.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['tint', 3]]) shape.setAttribute(name, new T.Float32BufferAttribute(new Float32Array(3 * size), size));
  const mesh = new T.Mesh(shape, kept = bakeMaterial());
  mesh.frustumCulled = false; scene.add(mesh);
  renderer.setRenderTarget(target); renderer.compile(scene, new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)); renderer.setRenderTarget(before);
  target.dispose();
}

function photograph(renderer, card, size) {
  const { parts, box } = card, scene = new T.Scene(), made = [];
  for (const { geometry, material, mottled, shade = 1, grade = material.userData?.fcLeafGrade ?? [1, 1, 1, 1] } of parts) {
    const g = new T.BufferGeometry(), count = geometry.getAttribute('position').count;
    for (const k of ['position', 'normal']) g.setAttribute(k, geometry.getAttribute(k));
    g.setAttribute('uv', geometry.getAttribute('uv') ?? new T.BufferAttribute(new Float32Array(count * 2), 2));
    g.setAttribute('tint', material.vertexColors && geometry.getAttribute('color') ? geometry.getAttribute('color') : new T.BufferAttribute(new Float32Array(count * 3).fill(1), 3));
    if (geometry.index) g.setIndex(geometry.index);
    const m = bakeMaterial(material, { shade, mottled, grade });
    const mesh = new T.Mesh(g, m); mesh.frustumCulled = false; scene.add(mesh); made.push(mesh);
  }
  const target = (px) => {
    const t = new T.WebGLRenderTarget(px * VIEWS, px, { generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, colorSpace: T.NoColorSpace, stencilBuffer: false });
    t.texture.anisotropy = 1; t.scissorTest = false;
    return t;
  };
  const h = box.high - box.low, far = box.half * 4 + 1, camera = new T.OrthographicCamera(-box.half, box.half, h / 2, -h / 2, 0, far * 2);
  const before = { target: renderer.getRenderTarget(), side: renderer.getActiveCubeFace?.() ?? 0, clear: renderer.getClearColor(new T.Color()), alpha: renderer.getClearAlpha(), auto: renderer.autoClear, shadow: renderer.shadowMap.autoUpdate };
  renderer.shadowMap.autoUpdate = false; renderer.autoClear = false;
  const shoot = (px, normals) => {
    const t = target(px);
    renderer.setRenderTarget(t); renderer.setClearColor(0x000000, 0); renderer.clear();
    for (const m of made) m.material.uniforms.normals.value = normals;
    // The small copies of the picture are made after every render: only the last one needs them.
    t.texture.generateMipmaps = false;
    for (let k = 0; k < VIEWS; k++) {
      const a = (k / VIEWS) * Math.PI * 2, x = Math.sin(a), z = Math.cos(a), y = (box.low + box.high) / 2;
      camera.position.set(x * far, y, z * far); camera.lookAt(0, y, 0); camera.updateMatrixWorld();
      for (const m of made) m.material.uniforms.toEye.value.set(x, 0, z);
      t.viewport.set(k * px, 0, px, px); renderer.setRenderTarget(t);
      if (k === VIEWS - 1) t.texture.generateMipmaps = true;
      renderer.render(scene, camera);
    }
    return t;
  };
  try { card.color = shoot(size, 0); card.normal = shoot(size / 2, 1); } finally {
    renderer.shadowMap.autoUpdate = before.shadow; renderer.autoClear = before.auto;
    renderer.setClearColor(before.clear, before.alpha); renderer.setRenderTarget(before.target, before.side);
    kept ??= made.shift()?.material;
    for (const m of made) m.material.dispose();
  }
}

const VERTEX_PARS = /* glsl */ `
uniform vec3 tcBox;
varying vec2 vTcAt;
varying float vTcView;
varying vec4 vTcTurn;
varying float vFcFar;
`;
// The include stays: the leaf look adds its own lines after it.
// The quad turns round the trunk toward the eye; which pictures it shows follows from the tree's own heading.
const VERTEX_BEGIN = /* glsl */ `#include <begin_vertex>
mat4 tcWorld = modelMatrix;
#ifdef USE_INSTANCING
  tcWorld = modelMatrix * instanceMatrix;
#endif
vec3 tcX = normalize( tcWorld[0].xyz ), tcZ = normalize( tcWorld[2].xyz );
vec3 tcEye = cameraPosition - tcWorld[3].xyz;
vFcFar = 1.0 - smoothstep( ${FOLIAGE_CARD_FAR_FADE_M[0].toFixed(1)}, ${FOLIAGE_CARD_FAR_FADE_M[1].toFixed(1)}, length( tcEye.xz ) );
float tcAngle = atan( dot( tcEye, tcX ), dot( tcEye, tcZ ) );
transformed = vec3( cos( tcAngle ) * position.x * tcBox.x, mix( tcBox.y, tcBox.z, position.y ), - sin( tcAngle ) * position.x * tcBox.x );
vTcAt = vec2( position.x * 0.5 + 0.5, position.y );
vTcView = tcAngle / 6.2831853 * ${VIEWS}.0;
vTcTurn = vec4( tcX.xz, tcZ.xz );
`;
// The tree's own crown casts a shadow too, and the flat card stands in the middle of it: without this no sun would
// reach the card. It looks up the shadow as if it stood that far nearer the sun, so buildings and other trees still count.
const VERTEX_SHADOW = /* glsl */ `#include <shadowmap_vertex>
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
    vDirectionalShadowCoord[ i ].z -= 2.0 * tcBox.x * length( tcWorld[0].xyz ) * length( vec3( directionalShadowMatrix[ i ][0].z, directionalShadowMatrix[ i ][1].z, directionalShadowMatrix[ i ][2].z ) );
  }
  #pragma unroll_loop_end
#endif
`;
const FRAGMENT_PARS = /* glsl */ `
uniform sampler2D tcColor, tcNormal;
varying vec2 vTcAt;
varying float vTcView;
varying vec4 vTcTurn;
varying float vFcFar;
vec2 tcCell( float view ) { return vec2( ( mod( view, ${VIEWS}.0 ) + clamp( vTcAt.x, 0.004, 0.996 ) ) / ${VIEWS}.0, vTcAt.y ); }
`;
// Two pictures blend only near the middle between them, so a crown is seldom doubled.
const FRAGMENT_MAP = /* glsl */ `
${FAR_FADE_DISCARD}
float tcFirst = floor( vTcView ), tcMix = smoothstep( 0.32, 0.68, vTcView - tcFirst );
vec2 tcA = tcCell( tcFirst ), tcB = tcCell( tcFirst + 1.0 );
vec2 tcDx = dFdx( vTcAt ) * vec2( ${(1 / VIEWS).toFixed(4)}, 1.0 ), tcDy = dFdy( vTcAt ) * vec2( ${(1 / VIEWS).toFixed(4)}, 1.0 );
vec4 tcC = mix( textureGrad( tcColor, tcA, tcDx, tcDy ), textureGrad( tcColor, tcB, tcDx, tcDy ), tcMix );
vec3 tcRoot = tcC.rgb / max( tcC.a, 0.004 );
diffuseColor.rgb *= tcRoot * tcRoot;
// The small copies average the gaps in: raise the coverage with distance so a far crown stays full.
vec2 tcPx = vec2( textureSize( tcColor, 0 ) );
float tcLod = max( 0.0, log2( max( length( tcDx * tcPx ), length( tcDy * tcPx ) ) ) );
diffuseColor.a *= clamp( tcC.a * ( 1.0 + 0.12 * tcLod ), 0.0, 1.0 );
`;
const FRAGMENT_NORMAL = /* glsl */ `#include <normal_fragment_maps>
{
  vec4 tcN = mix( textureGrad( tcNormal, tcA, tcDx, tcDy ), textureGrad( tcNormal, tcB, tcDx, tcDy ), tcMix );
  vec3 n = tcN.rgb / max( tcN.a, 0.004 ) * 2.0 - 1.0;
  vec3 world = vec3( vTcTurn.x * n.x + vTcTurn.z * n.z, n.y, vTcTurn.y * n.x + vTcTurn.w * n.z );
  normal = normalize( mat3( viewMatrix ) * world );
}`;

/** The upright quad and its material for a tree with this box: { half, low, high }. The two pictures come later, in uniforms. */
function makeCard(box, { name = 'tree', look = {}, tone = 0.86 } = {}) {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setAttribute('normal', new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const middle = (box.low + box.high) / 2;
  geometry.boundingSphere = new T.Sphere(new T.Vector3(0, middle, 0), Math.hypot(box.half, box.high - middle));
  geometry.boundingBox = new T.Box3(new T.Vector3(-box.half, box.low, -box.half), new T.Vector3(box.half, box.high, box.half));
  const uniforms = { tcColor: { value: null }, tcNormal: { value: null }, tcBox: { value: new T.Vector3(box.half, box.low, box.high) } };
  const material = new T.MeshStandardMaterial({ name: 'tree-card:' + name, color: new T.Color().setScalar(tone), roughness: 0.95, metalness: 0, alphaTest: 0.4, side: T.DoubleSide });
  material.forceSinglePass = true;
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>' + VERTEX_PARS).replace('#include <begin_vertex>', VERTEX_BEGIN).replace('#include <shadowmap_vertex>', VERTEX_SHADOW);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>' + FRAGMENT_PARS).replace('#include <map_fragment>', FRAGMENT_MAP).replace('#include <normal_fragment_maps>', FRAGMENT_NORMAL);
  };
  material.customProgramCacheKey = () => 'tree-card-v3';
  leafLook(material, { vary: 0.8, through: 0.7, wrap: 0.4, ...look, volume: false });
  return { geometry, material, uniforms };
}

/**
 * A card whose pictures are files (made before by photographTree): it can stand from the first frame, before its model
 * has loaded. color and normal are textures; ready() is true once both are decoded.
 */
export function treeCardFromFiles(box, color, normal, options = {}) {
  const { geometry, material, uniforms } = makeCard(box, options);
  for (const t of [color, normal]) { t.colorSpace = T.NoColorSpace; t.flipY = true; t.anisotropy = 1; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; }
  uniforms.tcColor.value = color; uniforms.tcNormal.value = normal;
  return { geometry, material, box, ready: () => loaded(color) && loaded(normal), dispose() { color.dispose(); normal.dispose(); geometry.dispose(); material.dispose(); } };
}

/** Take a tree's pictures now: { box, color, normal } (render targets). For the script that writes the files. */
export function photographTree(renderer, parts, size) {
  const card = { parts, box: boxOf(parts), color: null, normal: null };
  photograph(renderer, card, size);
  return card;
}

/**
 * parts: [{ geometry, material, mottled, shade, grade (as leafLook's) }] of one near tree, foot at the origin, y up. shade (0 to 1) darkens
 * wood that stands under its own crown: a card gets no shadow from itself, and tone does the same for the leaves. Returns the card:
 * { geometry, material } for an InstancedMesh that takes the near model's own instance matrices (turned round y
 * only), and ready(), true once its pictures are taken. look: leafLook options of the crown.
 */
export function createTreeCard(parts, options = {}) {
  const { name = 'tree', size = 256 } = options, box = boxOf(parts), { geometry, material, uniforms } = makeCard(box, options);
  const card = { parts, box, geometry, material, color: null, normal: null };
  let failed = false;
  queue.push({
    waits: () => !parts.every((p) => loaded(p.material.map)),
    run(renderer) {
      try { photograph(renderer, card, size); uniforms.tcColor.value = card.color.texture; uniforms.tcNormal.value = card.normal.texture; }
      catch (error) { failed = true; console.warn('[tree cards]', name, error); }
      card.parts = null; parts = null;
    },
  });
  return {
    geometry, material, box,
    ready: () => !!card.normal && !failed,
    dispose() { card.color?.dispose(); card.normal?.dispose(); geometry.dispose(); material.dispose(); },
  };
}

const queue = [], owners = new Set();
/**
 * A mesh to add to the scene once per tree owner: it draws nothing, and it takes the waiting pictures,
 * one tree in a frame, while the owner is in view range. The queue is shared: every owner hears of each picture.
 */
export function treeCardCamera(onTaken = () => {}) {
  const probe = new T.Mesh(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(new Float32Array(9), 3)), new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  probe.name = 'Tree card camera'; probe.frustumCulled = false;
  owners.add(onTaken);
  let busy = false;
  probe.onBeforeRender = (renderer) => {
    if (busy || !queue.length) return;
    const at = queue.findIndex((job) => !job.waits());
    if (at < 0) return;
    busy = true;
    try { queue.splice(at, 1)[0].run(renderer); } finally { busy = false; }
    for (const taken of owners) taken();
  };
  return probe;
}
