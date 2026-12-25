// Soft distance levels for instanced trees. A tree stands in two levels at once near a switch distance: over the
// first half of the change the next level comes in through a fine dither pattern while the old one is still whole,
// and over the second half the old one goes. So one of the two is always whole: with their pixels shared out instead,
// the sky showed through wherever only one of them had a leaf, and the tree looked like a screen door. No blending,
// no sorting, and no per-tree state: it depends only on the distance from the eye to the trunk and on two radii.
//
// The radii also start at 0 and grow: when a model arrives after the start, it spreads outward from the eye
// over the pictures that stood there from the first frame.
import * as THREE from "three";

/** Width of the change at each radius, in metres (it ends at the radius). */
export const FADE_M = { inner: 8, outer: 18 } as const;
/** How fast a radius grows or shrinks, metres a second. */
export const FADE_SPEED = { inner: 45, outer: 110 } as const;

interface Radius { value: number }
/** The ring a level shows in: it comes in over [inner - innerWidth, inner] and leaves over [outer - outerWidth, outer]. */
export class Band {
  readonly inner: Radius; readonly outer: Radius; readonly innerWidth: number; readonly outerWidth: number;
  constructor(inner: Radius, innerWidth: number, outer: Radius, outerWidth: number) { this.inner = inner; this.innerWidth = innerWidth; this.outer = outer; this.outerWidth = outerWidth; }
  get from(): number { return this.inner.value - this.innerWidth; }
  get to(): number { return this.outer.value; }
  /** The part of a tree's pixels (as [from, to) of the dither) this level draws at a distance; the shader's sum. */
  share(distance: number): [number, number] {
    return [1 - THREE.MathUtils.smoothstep(distance, this.inner.value - this.innerWidth, this.inner.value - this.innerWidth / 2),
      1 - THREE.MathUtils.smoothstep(distance, this.outer.value - this.outerWidth / 2, this.outer.value)];
  }
}

/** The two radii of one species and the bands of its three levels: full model, near model, picture. */
export class DetailRings {
  readonly hero: Radius = { value: 0 };
  readonly near: Radius = { value: 0 };
  readonly inner = new Band({ value: -1e6 }, 1, this.hero, FADE_M.inner);
  readonly middle = new Band(this.hero, FADE_M.inner, this.near, FADE_M.outer);
  readonly outer = new Band(this.near, FADE_M.outer, { value: 1e6 }, 1);
  /** At least one picture is ready; without any, the models do not wait for a fade. */
  pictures = false;
  private eased = false;
  private aims: [number, number] = [0, 0];
  private maps: Array<THREE.Texture | undefined> | null = null;
  private copies = new Map<string, THREE.Material>();

  /** New crowns: start again from the pictures. maps: what the crowns wait for; null: these crowns are not to be shown. */
  restart(maps: Array<THREE.Texture | undefined> | null): void {
    this.maps = maps; this.copies.clear();
    this.hero.value = this.near.value = 0;
  }
  aim(hero: number, near: number): void { this.aims = [Math.max(0, hero), Math.max(0, near)]; }
  /** The crowns may show: their maps are on the way to the GPU (a map at version 0 draws no leaves at all). */
  get loaded(): boolean { return !!this.maps && this.maps.every(map => !map || map.version > 0); }
  ease(seconds: number): void {
    const show = !this.pictures || this.loaded;
    const [hero, near] = show ? this.aims : [0, 0];
    // (the change from stand-in crowns to pictures is one step: a slow one would show both)
    if (!this.pictures || !this.eased) { this.hero.value = hero; this.near.value = near; this.eased = this.pictures; return; }
    const toward = (radius: Radius, aim: number, speed: number): void => { radius.value += THREE.MathUtils.clamp(aim - radius.value, -speed * seconds, speed * seconds); };
    toward(this.near, near, FADE_SPEED.outer); toward(this.hero, hero, FADE_SPEED.inner);
    // (the outer change is wider: with the radii any closer it would start inside the inner one, and two levels would share pixels)
    this.hero.value = Math.min(this.hero.value, Math.max(0, this.near.value - (FADE_M.outer - FADE_M.inner)));
  }
  /** One copy of a material for each band that uses it. */
  shared(source: THREE.Material, band: Band, make: () => THREE.Material): THREE.Material {
    const key = `${source.uuid}:${band === this.inner ? 0 : band === this.middle ? 1 : 2}`;
    let copy = this.copies.get(key);
    if (!copy) this.copies.set(key, (copy = make()));
    return copy;
  }
}

const VERTEX = /* glsl */ `
{
  vec3 fcFoot = modelMatrix[3].xyz;
  #ifdef USE_INSTANCING
    fcFoot = ( modelMatrix * vec4( instanceMatrix[3].xyz, 1.0 ) ).xyz;
  #endif
  float fcFlat = distance( fcFoot.xz, cameraPosition.xz );
  vFcShare = 1.0 - vec2( smoothstep( fcInner - fcWidths.x, fcInner - fcWidths.x * 0.5, fcFlat ), smoothstep( fcOuter - fcWidths.y * 0.5, fcOuter, fcFlat ) );
}`;
const FRAGMENT = /* glsl */ `
{
  // (interleaved gradient noise: even at every share, and finer than leaves)
  float fcGrain = fract( 52.9829189 * fract( dot( floor( gl_FragCoord.xy ), vec2( 0.06711056, 0.00583715 ) ) ) );
  if ( fcGrain < vFcShare.x || fcGrain >= vFcShare.y ) discard;
}`;

/** Make a material draw only its band's share of each tree. Chains the material's own patches. */
export function ringsFade<M extends THREE.Material>(material: M, band: Band): M {
  if (material.userData.fcRings) return material;
  const before = material.onBeforeCompile, key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.fcInner = band.inner; shader.uniforms.fcOuter = band.outer;
    shader.uniforms.fcWidths = { value: new THREE.Vector2(band.innerWidth, band.outerWidth) };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float fcInner, fcOuter;\nuniform vec2 fcWidths;\nflat varying vec2 vFcShare;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>" + VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nflat varying vec2 vFcShare;")
      .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>" + FRAGMENT);
  };
  material.customProgramCacheKey = () => key() + "|tree-fade-v2";
  material.userData.fcRings = true;
  material.needsUpdate = true;
  return material;
}
