// Everything the race can show is drawn once behind the loading picture: its shader, its shape and its pictures are then
// on the graphics chip. Before, an iPad stopped for three quarters of a second when the first race came to a new kind of wall.
// The first start after an install takes the longest: the chip's own programs are made then, and every later start finds them.
import { BackSide, DoubleSide, MeshDepthMaterial } from 'three';

/** The shadow shader of a solid thing. It needs no picture and always culls the same side, whatever it draws. */
function solidShadow(side) {
  const material = new MeshDepthMaterial({ side });
  for (const [key, value] of [['side', side], ['map', null], ['alphaMap', null]]) Object.defineProperty(material, key, { get: () => value, set() {} });
  return material;
}

const shadows = new Map();
/**
 * Give everything solid its own shadow shader. three has one for all of them, which takes the picture of the mesh it
 * draws: so with other things in view it needs new shaders, in the middle of a race. One for each side and for each kind of
 * mesh (one car or many in a draw, a shape with normals or without): a material that is drawn with both kinds in turn gets
 * the program of the one before it or a new one, as the order comes. The parked sedan's was new 13 seconds after Go.
 */
export function steadyShadows(scene) {
  scene.traverse((it) => {
    if (!it.isMesh || !it.castShadow || it.customDepthMaterial || it.material.alphaTest > 0 || it.material.alphaToCoverage) return;
    const side = it.material.side === DoubleSide ? DoubleSide : BackSide, key = [side, Boolean(it.isInstancedMesh), Boolean(it.geometry.attributes.normal)].join();
    if (!shadows.has(key)) shadows.set(key, solidShadow(side));
    it.customDepthMaterial = shadows.get(key);
  });
}

/**
 * Glass and paint with two sides in one draw. three would draw them twice, back and front, and set up the program again
 * each time: at 60 pictures a second that was a millisecond of every one.
 */
export function onePass(scene) { scene.traverse((it) => { for (const material of [it.material].flat()) if (material) material.forceSinglePass = true; }); }

/** One frame with one mesh of every kind (the same material and the same corners, one car or many in one draw), wherever it stands. Changes nothing else. `only`: a Set of the meshes to draw. */
export function drawEveryKind(renderer, scene, camera, only = null) {
  const seen = new Map(), before = [];
  scene.traverse((it) => {
    before.push([it, it.visible, it.frustumCulled, it.count]);
    it.visible = true;
    if (!it.isMesh) return;
    if (only && !only.has(it)) { it.visible = false; return; }
    const kinds = seen.get(it.material) ?? new Map(), corners = it.geometry.attributes.position, had = kinds.get(corners) ?? 0, kind = (it.castShadow ? 2 : 1) << (it.isInstancedMesh ? 2 : 0);
    it.visible = !(had & kind);
    kinds.set(corners, had | kind); seen.set(it.material, kinds);
    it.frustumCulled = false;
    if (it.isInstancedMesh) it.count = Math.max(1, it.count);
  });
  renderer.render(scene, camera);
  for (const [it, visible, culled, count] of before) { it.visible = visible; it.frustumCulled = culled; if (it.isInstancedMesh) it.count = count; }
}

/** The materials of the picture that draw with the same programs, together: [[mesh, ...]]. A shape that only throws a shadow has none. */
function byProgram(renderer, meshes) {
  const groups = new Map();
  for (const it of meshes) {
    const key = [...(renderer.properties.get(it.material).programs?.keys() ?? [])].join() + (it.material.visible ? '' : 'shade');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(it);
  }
  return [...groups.values()];
}

const rest = (ms) => new Promise((done) => setTimeout(done, ms));
/**
 * Make everything ready, in steps, so that the loading bar moves on: first all programs at once, so that the browser may work
 * on several of them, then a small picture for each. moved(0 to 1) hears how far it is.
 * Gives { made, drawn }: the milliseconds of both halves, and { slow }: the programs that took longest to draw with, [name, ms].
 */
export async function warmUp({ renderer, scene, camera, moved = () => {} }) {
  const gl = renderer.getContext(), pixel = new Uint8Array(4), meshes = [], began = performance.now(), slow = [];
  scene.traverse((it) => { if ((it.isMesh || it.isPoints || it.isLine) && it.material) meshes.push(it); });
  const drawn = meshes.filter((it) => it.material.visible), only = { traverse: (tell) => drawn.forEach(tell), traverseVisible() {} };
  const programs = new Set([...renderer.compile(only, camera, scene)].flatMap((material) => [...renderer.properties.get(material).programs.values()])), all = programs.size;
  while (programs.size) {
    for (const it of programs) if (it.isReady()) programs.delete(it);
    moved((1 - programs.size / all) / 2);
    if (programs.size) await rest(20);
  }
  const made = performance.now(), groups = byProgram(renderer, meshes);
  let shown = made;
  for (const [i, group] of groups.entries()) {
    const from = performance.now();
    drawEveryKind(renderer, scene, camera, new Set(group));
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // (waits until it is really drawn)
    const now = performance.now(); slow.push([group[0].material.name || group[0].material.type, Math.round(now - from)]);
    if (now - shown > 60) { moved((1 + (i + 1) / groups.length) / 2); await rest(0); shown = performance.now(); }
  }
  moved(1);
  return { made: Math.round(made - began), drawn: Math.round(performance.now() - made), slow: slow.sort((a, b) => b[1] - a[1]).slice(0, 16) };
}

/** For a test: every program is a new one for this device, as after an install. `mark`: a number that no test had before. */
export function newPrograms(mark, page = globalThis) {
  const { prototype } = page.WebGL2RenderingContext, { shaderSource } = prototype;
  prototype.shaderSource = function (shader, text) {
    const pixel = this.getShaderParameter(shader, this.SHADER_TYPE) === this.FRAGMENT_SHADER;
    return shaderSource.call(this, shader, text.replace(/void main\(\s*(void)?\s*\)\s*\{/, (head) => `${head} ${pixel ? `if ( gl_FragCoord.x < -${mark}.5 ) discard;` : `if ( gl_VertexID < -${mark} ) { gl_Position = vec4( 0. ); return; }`}`));
  };
}
