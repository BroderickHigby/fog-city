// One material for everything along the street that is not a car, a road or a plain city building: piers, landmarks,
// curbs, lamp posts, signs and trees. The bake (scripts/assets/phone-street) puts their pictures in two picture stacks
// (512 and 256 px a layer) and says at each corner which layer it wears, how rough it is and how metallic. So the whole
// street is a few programs and a few draws, and no picture arrives later.
import * as T from 'three';
import { leafLook } from '../../src/render/leaf-look.ts';

const PARS_VERTEX = `
attribute vec4 fcMat; attribute vec2 fcUv; varying vec4 vFcMat; varying vec2 vFcUv;`;
const PARS_FRAGMENT = `
varying vec4 vFcMat; varying vec2 vFcUv;
uniform highp sampler2DArray fcA, fcB, fcN;
vec4 fcLayer(float id) {
  vec2 dx = dFdx(vFcUv), dy = dFdy(vFcUv);
  if (id < .5) return vec4(1.);
  return id < 128.5 ? textureGrad(fcA, vec3(vFcUv, id - 1.), dx, dy) : textureGrad(fcB, vec3(vFcUv, id - 129.), dx, dy);
}`;

/** The kit's shader text for leaves. */
export function leafReads(text) {
  const layer = text.indexOf('vec2 dx = dFdx(vFcUv), dy = dFdy(vFcUv);\n  if (id < .5)'), end = text.indexOf('\n}', layer), bumps = text.indexOf('float id = floor(vFcMat.y');
  if (layer < 0 || end < 0 || bumps < 0) throw new Error('the kit shader has changed: leaves');
  const open = text.lastIndexOf('{', bumps);
  let deep = 0, close = open;
  for (; close < text.length; close++) { if (text[close] === '{') deep++; else if (text[close] === '}' && --deep === 0) break; }
  const body = `vec2 dx = dFdx(vFcUv), dy = dFdy(vFcUv); float level = .25 * log2(max(dot(dx, dx) * dot(dy, dy), 1e-16)); // (between the long and the short side of a pixel)
  if (id < .5) return vec4(1.);
  return id < 128.5 ? textureLod(fcA, vec3(vFcUv, id - 1.), level + 8.5) : textureLod(fcB, vec3(vFcUv, id - 129.), level + 7.5);`;
  return text.slice(0, layer) + body + text.slice(end, open) + text.slice(close + 1);
}

/** Patch one standard material. `uniforms`: { fcA, fcB, fcN } (texture stacks). */
function wear(material, uniforms, leaves = false) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>' + PARS_VERTEX)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFcMat = fcMat; vFcUv = fcUv;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>' + PARS_FRAGMENT)
      // (corner colours are stored as they look, 8 bits a channel: back to light here)
      .replace('#include <color_fragment>', `
        vec4 fcTint = vColor; fcTint.rgb *= fcTint.rgb * (fcTint.rgb * .305306011 + .682171111) + .012522878;
        diffuseColor *= fcTint * fcLayer(floor(vFcMat.x * 255. + .5));`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFcMat.z;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFcMat.w;')
      .replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        {
          float id = floor(vFcMat.y * 255. + .5);
          vec2 dx = dFdx(vFcUv), dy = dFdy(vFcUv);
          if (id > .5) {
            vec3 q0 = dFdx(- vViewPosition), q1 = dFdy(- vViewPosition), a = cross(q1, normal), b = cross(normal, q0);
            vec3 t = a * dx.x + b * dy.x, u = a * dx.y + b * dy.y;
            float d = max(dot(t, t), dot(u, u)), s = d == 0. ? 0. : inversesqrt(d);
            vec3 m = textureGrad(fcN, vec3(vFcUv, id - 1.), dx, dy).xyz * 2. - 1.;
            normal = normalize(t * (m.x * s) + u * (m.y * s) + normal * max(m.z, .2));
          }
        }`);
  };
  // (leaves: one read of a picture instead of up to nine, and no bumps: a leaf is a few pixels)
  if (leaves) { const kit = material.onBeforeCompile; material.onBeforeCompile = (shader) => { kit(shader); shader.fragmentShader = leafReads(shader.fragmentShader); }; }
  material.customProgramCacheKey = () => 'phone-kit:2' + (leaves ? ':leaves' : '');
  return material;
}

/** The leaf look adds its light to three's full light with its glint; a matte leaf (looks/even-light.mjs) needs the plain one. */
function plainLeaves(material) {
  const before = material.onBeforeCompile, name = material.customProgramCacheKey.bind(material), full = 'RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    if (!shader.fragmentShader.includes(full)) throw new Error('the leaf look has changed: its light');
    if ('MATTE' in (material.defines ?? {})) shader.fragmentShader = shader.fragmentShader.replace(full, 'reflectedLight.directDiffuse += .95 * saturate( dot( geometryNormal, directLight.direction ) ) * RECIPROCAL_PI * directLight.color * material.diffuseContribution;');
  };
  material.customProgramCacheKey = () => name() + '|plain';
  return material;
}

/** { solid, over, decal, leaf, glass }: the same shader with the states each needs. */
export function createKitMaterials(uniforms) {
  const make = (options, leaves) => wear(new T.MeshStandardMaterial({ vertexColors: true, ...options }), uniforms, leaves);
  return {
    solid: make({ name: 'phone:solid' }),
    solid2: make({ name: 'phone:solid2', side: T.DoubleSide }),
    over: make({ name: 'phone:over', side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    decal: make({ name: 'phone:decal', side: T.DoubleSide, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 }),
    // (light through the leaves, and one normal for both faces: a crown is one volume, as in the full game)
    // The packed leaf pictures are a fresh green; the street's planes and palms in photos are a darker olive.
    leaf: plainLeaves(leafLook(make({ name: 'phone:leaf', color: '#dccbae', side: T.DoubleSide, alphaTest: .42 }, true), { vary: 0, through: .8 })),
    glass: make({ name: 'phone:glass', side: T.DoubleSide, transparent: true, depthWrite: false }),
  };
}

// The city far from the race: plain blocks. Rows of windows are drawn over their walls, like the full game's far city
// (src/render/far-layer.ts); the small picture has mipmaps, so distant floors melt into one tone.
const FAR_WINDOWS = `
  vec3 fcSide = normalize(cross(dFdx(vFcWorld), dFdy(vFcWorld)));
  float fcWall = 1. - smoothstep(.12, .38, abs(fcSide.y));
  float fcPane = mix(texture2D(fcFloors, vFcWorld.xy / vec2(19.6, 29.2)).r, texture2D(fcFloors, vFcWorld.zy / vec2(19.6, 29.2)).r, smoothstep(.34, .82, abs(fcSide.x)));
  float fcGlass = fcWall * smoothstep(.012, .09, diffuseColor.b - diffuseColor.r) * smoothstep(24., 105., vFcWorld.y) * fcPane;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.26, .34, .40), fcGlass * .34) * (1. - .42 * fcWall * fcPane);`;

/** The far city's material: colors at the corners, flat faces, windows from a 64 px picture. */
export function createFarMaterial() {
  const px = 64, data = new Uint8Array(px * px * 4);
  for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) { const u = x % 8, v = y % 8, pane = v > 2 && v < 7 && u > 0 && u < 7; data.set([pane ? 215 : v === 0 ? 135 : 20, 0, 0, 255], 4 * (y * px + x)); }
  const floors = new T.DataTexture(data, px, px);
  Object.assign(floors, { name: 'phone-far-floors', wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, magFilter: T.LinearFilter, minFilter: T.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 4, needsUpdate: true });
  const material = new T.MeshStandardMaterial({ name: 'phone-far', vertexColors: true, flatShading: true, roughness: .92 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fcFloors = { value: floors };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFcWorld;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFcWorld = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFcWorld; uniform sampler2D fcFloors;').replace('#include <color_fragment>', '#include <color_fragment>' + FAR_WINDOWS);
  };
  material.customProgramCacheKey = () => 'phone-far:1';
  return material;
}

/** A stack of pictures on the GPU, filled layer by layer from strips (each strip: layers one under the other). */
export function createStack(px, layers, srgb, anisotropy) {
  const texture = new T.DataArrayTexture(null, px, px, Math.max(1, layers));
  texture.format = T.RGBAFormat; texture.type = T.UnsignedByteType; texture.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
  texture.wrapS = texture.wrapT = T.RepeatWrapping; texture.minFilter = T.LinearMipmapLinearFilter; texture.magFilter = T.LinearFilter;
  texture.anisotropy = anisotropy; texture.generateMipmaps = true;
  return texture;
}

/** The empty layers of a stack on the GPU, and how they are read. */
function storage(gl, texture, bind, px, depth) {
  bind();
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.floor(Math.log2(px)) + 1, texture.colorSpace === T.SRGBColorSpace ? gl.SRGB8_ALPHA8 : gl.RGBA8, px, px, depth);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(texture.anisotropy, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
}

/**
 * Put every layer of a stack on the GPU, `most` pictures at a time, so that no more decoded pictures than that are held.
 * `layers`: [[offset, length]] of WebP files inside `bytes`; [offset, length, px] is a small picture that is drawn as large
 * as the layer. A stack can be filled in two steps: the second one gives `from`, the number of its first layer (the stack was
 * made for all of them: createStack), and may give a small picture's layer again, whole.
 */
export async function fillStack(renderer, texture, bytes, layers, { decode = createImageBitmap, from = 0, most = 1 } = {}) {
  const gl = renderer.getContext(), { width: px, depth } = texture.image, state = renderer.state;
  const handle = texture.sourceTexture ?? gl.createTexture();
  const bind = () => { state.activeTexture(gl.TEXTURE0); state.bindTexture(gl.TEXTURE_2D_ARRAY, handle); };
  if (!texture.sourceTexture) storage(gl, texture, bind, px, depth);
  const opened = [], open = ([at, length, small]) => decode(new Blob([bytes.subarray(at, at + length)], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...(small ? { resizeWidth: px, resizeHeight: px, resizeQuality: 'medium' } : {}) });
  for (let i = 0; i < layers.length; i++) {
    while (opened.length < most && i + opened.length < layers.length) opened.push(open(layers[i + opened.length]));
    const bitmap = await opened.shift();
    bind();
    state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); state.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, from + i, px, px, 1, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    bitmap.close?.();
  }
  bind();
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  state.unbindTexture();
  texture.isExternalTexture = true; texture.sourceTexture = handle; texture.version = 0;
  return px * px * 4 * 4 / 3 * layers.length;
}
