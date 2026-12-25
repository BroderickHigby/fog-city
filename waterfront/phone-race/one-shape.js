// Many small parts of a car in one draw. A car of the street fleet is 23 meshes in ten finishes, most of them without a
// picture: glass, lamps, trim, seats, tires. Each mesh is a draw of its own, and five rivals at the start line were 70 of the
// frame's 235 draws. Here every corner carries its finish as numbers, so all those parts are one shape with one material.
import * as T from 'three';
import { bend } from './dents.js';

const most = (c) => Math.max(c.r, c.g, c.b), byte = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255), GLOW = 8;

/** How much a lamp shines, against its own tone. */
export const glowOf = ({ color, emissive, emissiveIntensity = 1 }) => (emissive ? most(emissive) * emissiveIntensity : 0) / Math.max(.001, most(color));
/** Lamps that shine only while the car brakes. */
const STOPS = /^light_stop/;
/** The tone of a finish. A lamp has the hue of its light. */
const toneOf = ({ color, emissive }) => (emissive && most(emissive) > 0 ? emissive.clone().multiplyScalar(most(color) / most(emissive)) : color);
/**
 * The finish of a material without a picture as bytes: { tone: [r, g, b], coat: [roughness, metal, glow, brake lamp] }.
 * light: how much light gets there.
 */
export function coatOf(material, light = 1) {
  const { name, roughness, metalness } = material, color = toneOf(material), stop = STOPS.test(name);
  return { tone: [color.r, color.g, color.b].map((v) => byte(Math.sqrt(v * light))), coat: [byte(roughness), byte(metalness), stop ? 0 : byte(glowOf(material) / GLOW), stop ? 255 : 0] };
}

/** One shape from parts: [{ geometry, material, at }], at: the matrix of its place, or nothing. A `color` of the corners says how much light gets there. */
export function oneShape(parts) {
  const count = parts.reduce((n, { geometry: g }) => n + g.attributes.position.count, 0), ids = parts.reduce((n, { geometry: g }) => n + (g.index ?? g.attributes.position).count, 0);
  const place = new Float32Array(count * 3), turn = new Int16Array(count * 4), tone = new Uint8Array(count * 4), coat = new Uint8Array(count * 4), index = count > 65535 ? new Uint32Array(ids) : new Uint16Array(ids);
  const v = new T.Vector3(), whole = new T.Matrix4(), straight = new T.Matrix3(); let base = 0, next = 0;
  for (const { geometry, material, at = whole } of parts) {
    const { position, normal, color } = geometry.attributes, own = geometry.index, flip = at.determinant() < 0, plain = coatOf(material);
    straight.getNormalMatrix(at);
    for (let i = 0; i < position.count; i++) {
      const c = base + i, look = color ? coatOf(material, color.getX(i)) : plain;
      v.fromBufferAttribute(position, i).applyMatrix4(at).toArray(place, c * 3);
      v.fromBufferAttribute(normal, i).applyMatrix3(straight).normalize(); turn.set([v.x, v.y, v.z].map((d) => Math.round(d * 32767)), c * 4);
      tone.set(look.tone, c * 4); coat.set(look.coat, c * 4);
    }
    const n = (own ?? position).count, corner = (i) => base + (own ? own.getX(i) : i);
    for (let i = 0; i < n; i += 3) { index[next++] = corner(i); index[next++] = corner(flip ? i + 2 : i + 1); index[next++] = corner(flip ? i + 1 : i + 2); } // (a mirrored part: its corners go round the other way)
    base += position.count;
  }
  return new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(place, 3)).setAttribute('normal', new T.BufferAttribute(turn, 4, true))
    .setAttribute('tone', new T.BufferAttribute(tone, 4, true)).setAttribute('coat', new T.BufferAttribute(coat, 4, true)).setIndex(new T.BufferAttribute(index, 1));
}

/**
 * A material for such shapes: three's own light, with the numbers of each corner. `braking`: how much its brake lamps shine now.
 * A hit bends them (dents.js: every shape with this material needs roomForDents).
 */
export function coatMaterial() {
  const material = new T.MeshStandardMaterial({ name: 'phone-coat', side: T.DoubleSide }), braking = material.braking = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.braking = braking;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 tone; attribute vec4 coat; uniform float braking; varying vec3 vTone; varying vec3 vCoat;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvTone = tone.rgb * tone.rgb; vCoat = vec3( coat.xy, coat.z * ${GLOW.toFixed(1)} + coat.w * braking );`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTone; varying vec3 vCoat;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vTone;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vCoat.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vCoat.y;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vTone * vCoat.z;');
  };
  material.customProgramCacheKey = () => 'phone-coat:1';
  return bend(material);
}
