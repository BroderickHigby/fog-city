// Daylight finish of the traffic signal kit (street-furniture.ts). Render-only, WebGL path.
//
// One shader hook for every part drawn with the signal kit's atlas, so poles, mast arms, heads,
// backplates and lenses share ONE program (the lens used to be its own unlit program):
//  - lens: a lit lamp was a flat, unlit disc and a dark one 3.5 % of it, so by day neither read as
//    glass. Now the lens is smooth tinted glass over a reflector (albedo LENS.albedo of its own colour,
//    roughness LENS.roughness, a domed normal): it mirrors the sky, takes the sun and the visor's
//    shadow, and shows its colour only faintly when dark. A lit lamp adds HDR light with a brighter
//    core (LENS.gain at the centre, LENS.edge at the rim), so the film curve gives it a hot centre
//    by day; at night a dark lens no longer glows.
//  - pole foot: the lowest FOOT.height metres of a pole and a mast pole darken by up to FOOT.dark
//    (splash grime and the street's lost sky light where the post meets the pavement).
//  - thin parts: a pole or mast arm narrower than THIN_PX pixels is widened to it in the vertex stage
//    and draws with coverage (real width / drawn width) through alpha-to-coverage, on a multisampled
//    target only (Medium and High's look picture). A far mast arm is then a faint continuous line that
//    fades with distance instead of dashes that crawl. Without multisampling nothing is widened.
// Per-part numbers are uniforms of material clones (same source, same customProgramCacheKey), so all
// of them share one program. The WebGPU path (node-materials.ts) never runs onBeforeCompile: there each
// part draws its `userData.fcGpuStandIn` (the kit's own material; for a lens, the old unlit disc).

import * as THREE from "three";

/** Lens glass and lamp. Albedo and gain are linear; gain is HDR radiance before the film curve. */
export const LENS = Object.freeze({ albedo: 0.05, roughness: 0.14, gain: 2.4, edge: 0.55, rim: 0.45, dome: 0.5 });
/** Pole foot: darkening over the lowest `height` metres, strongest (`dark`) at the pavement. */
export const FOOT = Object.freeze({ height: 0.5, dark: 0.38 });
/** Thin parts are widened to this many pixels on multisampled targets. */
export const THIN_PX = 1.25;
export const SIGNAL_PROGRAM_KEY = "fc-signal-finish-1";

/** The parts that share the program: radial axes (object space) a thin part widens along, foot strength, lens. */
export const SIGNAL_PARTS = Object.freeze({
  pole: Object.freeze({ axis: [1, 0, 1] as const, foot: 1, lens: 0 }),
  arm: Object.freeze({ axis: [0, 1, 1] as const, foot: 0, lens: 0 }),
  plain: Object.freeze({ axis: [0, 0, 0] as const, foot: 0, lens: 0 }),
  lens: Object.freeze({ axis: [0, 0, 0] as const, foot: 0, lens: 1 }),
});
export type SignalPart = keyof typeof SIGNAL_PARTS;

const f = (v: number): string => v.toFixed(4);

const VERTEX_PARS = /* glsl */ `
uniform vec2 fcSignalView;
uniform vec4 fcSignalPart;
varying vec4 vFcSignal;
`;

// After begin_vertex: `transformed` is the part's own frame (poles: foot at y = 0, axis +y; arms: axis +x).
const VERTEX_MAIN = /* glsl */ `
vFcSignal = vec4( 1.0, position.y, uv );
#ifdef USE_INSTANCING
if ( fcSignalView.y > 0.0 && isPerspectiveMatrix( projectionMatrix ) ) {
	vec3 fcRadial = transformed * fcSignalPart.xyz;
	float fcR = length( fcRadial );
	if ( fcR > 1e-4 ) {
		float fcDepth = max( - ( modelViewMatrix * ( instanceMatrix * vec4( transformed, 1.0 ) ) ).z, 0.0 );
		float fcWant = fcSignalView.y * fcDepth / ( projectionMatrix[ 1 ][ 1 ] * max( fcSignalView.x, 1.0 ) );
		float fcNew = max( fcR, fcWant );
		transformed += fcRadial * ( fcNew / fcR - 1.0 );
		vFcSignal.x = fcR / fcNew;
	}
}
#endif
`;

const FRAGMENT_PARS = /* glsl */ `
uniform vec4 fcSignalPart;
uniform float fcSignalLens;
varying vec4 vFcSignal;
`;

const FRAGMENT_COLOR = /* glsl */ `
#ifdef USE_COLOR
	vec3 fcLamp = vColor.rgb;
#else
	vec3 fcLamp = vec3( 0.0 );
#endif
	float fcPeak = max( fcLamp.r, max( fcLamp.g, fcLamp.b ) );
	diffuseColor.rgb *= 1.0 - ${f(FOOT.dark)} * fcSignalPart.w * ( 1.0 - smoothstep( 0.02, ${f(FOOT.height)}, vFcSignal.y ) );
	diffuseColor.rgb = mix( diffuseColor.rgb, fcLamp / max( fcPeak, 1e-3 ) * ${f(LENS.albedo)}, fcSignalLens );
	diffuseColor.a = vFcSignal.x;
`;

const FRAGMENT_SURFACE = /* glsl */ `
	roughnessFactor = mix( roughnessFactor, ${f(LENS.roughness)}, fcSignalLens );
	metalnessFactor = mix( metalnessFactor, 0.0, fcSignalLens );
`;

const FRAGMENT_NORMAL = /* glsl */ `
	normal = normalize( mix( normal, nonPerturbedNormal, fcSignalLens ) );
`;

const FRAGMENT_EMISSIVE = /* glsl */ `
	{
		vec2 fcQ = vFcSignal.zw * 2.0 - 1.0;
		float fcR2 = min( dot( fcQ, fcQ ), 1.0 );
		float fcProfile = mix( ${f(LENS.edge)}, 1.0, 1.0 - fcR2 ) * ( 1.0 - ${f(LENS.rim)} * smoothstep( 0.78, 1.0, fcR2 ) );
		totalEmissiveRadiance += fcSignalLens * smoothstep( 0.2, 0.6, fcPeak ) * fcLamp * ( ${f(LENS.gain)} * fcProfile );
	}
`;

const AO_READ = "texture2D( aoMap, vAoMapUv ).r";

const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The light a lamp of instance colour `lamp` (linear rgb) emits at squared lens radius `r2` (0 centre, 1 rim): FRAGMENT_EMISSIVE in numbers. */
export function lensRadiance(lamp: readonly [number, number, number], r2: number): [number, number, number] {
  const peak = Math.max(...lamp), q = Math.min(Math.max(r2, 0), 1);
  const profile = (LENS.edge + (1 - LENS.edge) * (1 - q)) * (1 - LENS.rim * smooth(0.78, 1, q));
  const k = smooth(0.2, 0.6, peak) * LENS.gain * profile;
  return [lamp[0] * k, lamp[1] * k, lamp[2] * k];
}

/**
 * A thin part's widening (VERTEX_MAIN in numbers): radius `r` (m) at view depth `depth` (m), the projection's
 * [1][1] (1 / tan(fov/2)), the target's height in pixels and the wanted width in pixels (0: off).
 */
export function thinWidening(r: number, depth: number, p11: number, heightPx: number, widthPx: number): { radius: number; cover: number } {
  if (!(widthPx > 0) || !(r > 1e-4)) return { radius: r, cover: 1 };
  const want = (widthPx * Math.max(depth, 0)) / (p11 * Math.max(heightPx, 1)), radius = Math.max(r, want);
  return { radius, cover: r / radius };
}

/** Replace `anchor` once, or return null when it is missing. */
function insert(src: string, anchor: string, text: string, after = true): string | null {
  const at = src.indexOf(anchor);
  if (at < 0) return null;
  return after ? src.slice(0, at + anchor.length) + text + src.slice(at + anchor.length) : src.slice(0, at) + text + src.slice(at);
}

/** The vertex stage with the thin-part widening and the varyings; null when an anchor is missing. */
export function patchSignalVertex(src: string): string | null {
  const pars = insert(src, "#include <common>", VERTEX_PARS);
  return pars && insert(pars, "#include <begin_vertex>", VERTEX_MAIN);
}

/** The fragment stage with the lens, foot and coverage; null when an anchor is missing. `aomap`: three's aomap_fragment. */
export function patchSignalFragment(src: string, aomap: string): string | null {
  if (!aomap.includes(AO_READ)) return null;
  let out: string | null = insert(src, "#include <common>", FRAGMENT_PARS);
  out = out && insert(out, "#include <color_fragment>", FRAGMENT_COLOR);
  out = out && insert(out, "#include <metalnessmap_fragment>", FRAGMENT_SURFACE);
  out = out && insert(out, "#include <normal_fragment_maps>", FRAGMENT_NORMAL);
  out = out && insert(out, "#include <emissivemap_fragment>", FRAGMENT_EMISSIVE);
  // The lens's light is not occluded by the atlas texel under its own uv.
  if (out && !out.includes("#include <aomap_fragment>")) return null;
  return out && out.replace("#include <aomap_fragment>", aomap.replace(AO_READ, `mix( ${AO_READ}, 1.0, fcSignalLens )`));
}

/** Viewport height (px) and the thin parts' width (THIN_PX on a multisampled target, else 0); one object for all parts. */
const view = { value: new THREE.Vector2(1080, 0) };
const viewport = new THREE.Vector4();
const canvasMsaa = new WeakMap<object, boolean>();

/** Material.onBeforeRender of every signal part: the current target's height and whether it is multisampled. */
export function signalViewFor(renderer: THREE.WebGLRenderer): THREE.Vector2 {
  renderer.getCurrentViewport(viewport);
  const target = renderer.getRenderTarget();
  let msaa = canvasMsaa.get(renderer);
  if (msaa === undefined) { msaa = renderer.getContext?.()?.getContextAttributes?.()?.antialias === true; canvasMsaa.set(renderer, msaa); }
  const multisampled = target ? (target.samples ?? 0) >= 2 : msaa;
  return view.value.set(Math.max(1, viewport.w), multisampled ? THIN_PX : 0);
}

function hook(this: THREE.Material, shader: THREE.WebGLProgramParametersWithUniforms, renderer: THREE.WebGLRenderer): void {
  THREE.Material.prototype.onBeforeCompile.call(this, shader, renderer);
  const part = this.userData.fcSignalPart as { axis: readonly number[]; foot: number; lens: number };
  const vertex = patchSignalVertex(shader.vertexShader), fragment = patchSignalFragment(shader.fragmentShader, THREE.ShaderChunk.aomap_fragment);
  shader.uniforms.fcSignalView = view;
  shader.uniforms.fcSignalPart = { value: new THREE.Vector4(part.axis[0], part.axis[1], part.axis[2], part.foot) };
  shader.uniforms.fcSignalLens = { value: part.lens };
  if (!vertex || !fragment) { console.warn("signal finish: shader anchors not found; the parts keep three's shading"); return; }
  shader.vertexShader = vertex;
  shader.fragmentShader = fragment;
}
const programKey = (): string => SIGNAL_PROGRAM_KEY;
function beforeRender(renderer: THREE.WebGLRenderer): void { signalViewFor(renderer); }

/**
 * A clone of the kit's material for one part. Every clone has the same hook and program key, so all
 * parts share one program; the part's numbers live in its own uniforms. Alpha-to-coverage is on for
 * all of them (a part writes alpha 1 except a widened thin part). Instance colours are required:
 * white for the frame, the lamp colour for a lens.
 */
export function signalPartMaterial(base: THREE.MeshStandardMaterial, part: SignalPart, name = "fc:signal-" + part): THREE.MeshStandardMaterial {
  const m = base.clone();
  m.name = name;
  // (the WebGPU path draws the kit's own material instead: node-materials.ts reads fcGpuStandIn)
  m.userData = { ...base.userData, fcSignalPart: SIGNAL_PARTS[part], fcGpuStandIn: base };
  m.alphaToCoverage = true;
  m.onBeforeCompile = hook;
  m.customProgramCacheKey = programKey;
  m.onBeforeRender = beforeRender as unknown as THREE.Material["onBeforeRender"];
  return m;
}

/** Tilt a flat lens disc's rim normals outward by `tilt` (its centre stays square): a domed lens that mirrors sky above and street below. */
export function domeLensNormals(geometry: THREE.BufferGeometry, tilt = LENS.dome): THREE.BufferGeometry {
  geometry.computeBoundingSphere();
  const pos = geometry.getAttribute("position"), nor = geometry.getAttribute("normal");
  const r = geometry.boundingSphere?.radius ?? 0, n = new THREE.Vector3();
  if (!(r > 0) || !pos || !nor) return geometry;
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(nor, i);
    // the disc lies in x, y and faces +z or -z; the tilt grows from 0 at the centre to `tilt` at the rim
    const x = pos.getX(i), y = pos.getY(i), d = Math.hypot(x, y), t = Math.min(1, d / r) * tilt;
    const ux = d > 1e-9 ? x / d : 0, uy = d > 1e-9 ? y / d : 0;
    n.set(ux * Math.sin(t), uy * Math.sin(t), (n.z < 0 ? -1 : 1) * Math.cos(t));
    nor.setXYZ(i, n.x, n.y, n.z);
  }
  nor.needsUpdate = true;
  return geometry;
}
