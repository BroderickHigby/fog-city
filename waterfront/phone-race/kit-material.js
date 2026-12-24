// One material for everything along the street that is not a car, a road or a plain city building: piers, landmarks,
// curbs, lamp posts, signs and trees. The bake (scripts/assets/phone-street) puts their pictures in two picture stacks
// (512 and 256 px a layer) and says at each corner which layer it wears, how rough it is and how metallic. So the whole
// street is a few programs and a few draws, and no picture arrives later.
import * as T from 'three';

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

/** Patch one standard material. `uniforms`: { fcA, fcB, fcN } (texture stacks). */
function wear(material, uniforms) {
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
  material.customProgramCacheKey = () => 'phone-kit:1';
  return material;
}

/** { solid, over, decal, leaf, glass }: the same shader with the states each needs. */
export function createKitMaterials(uniforms) {
  const make = (options) => wear(new T.MeshStandardMaterial({ vertexColors: true, ...options }), uniforms);
  return {
    solid: make({ name: 'phone:solid' }),
    solid2: make({ name: 'phone:solid2', side: T.DoubleSide }),
    over: make({ name: 'phone:over', side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    decal: make({ name: 'phone:decal', side: T.DoubleSide, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 }),
    leaf: make({ name: 'phone:leaf', side: T.DoubleSide, alphaTest: .42 }),
    glass: make({ name: 'phone:glass', side: T.DoubleSide, transparent: true, depthWrite: false }),
  };
}

/** A stack of pictures on the GPU, filled layer by layer from strips (each strip: layers one under the other). */
export function createStack(px, layers, srgb, anisotropy) {
  const texture = new T.DataArrayTexture(null, px, px, Math.max(1, layers));
  texture.format = T.RGBAFormat; texture.type = T.UnsignedByteType; texture.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
  texture.wrapS = texture.wrapT = T.RepeatWrapping; texture.minFilter = T.LinearMipmapLinearFilter; texture.magFilter = T.LinearFilter;
  texture.anisotropy = anisotropy; texture.generateMipmaps = true;
  return texture;
}

/**
 * Put every layer of a stack on the GPU, one picture at a time, so that no more than one decoded picture is held.
 * `layers`: [[offset, length]] of WebP files inside `bytes`.
 */
export async function fillStack(renderer, texture, bytes, layers, { decode = createImageBitmap } = {}) {
  const gl = renderer.getContext(), px = texture.image.width, state = renderer.state;
  const levels = Math.floor(Math.log2(px)) + 1, handle = gl.createTexture();
  const bind = () => { state.activeTexture(gl.TEXTURE0); state.bindTexture(gl.TEXTURE_2D_ARRAY, handle); };
  bind();
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, texture.colorSpace === T.SRGBColorSpace ? gl.SRGB8_ALPHA8 : gl.RGBA8, px, px, Math.max(1, layers.length));
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(texture.anisotropy, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  for (let i = 0; i < layers.length; i++) {
    const [at, length] = layers[i];
    const bitmap = await decode(new Blob([bytes.subarray(at, at + length)], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    bind();
    state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); state.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, px, px, 1, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    bitmap.close?.();
  }
  bind();
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  state.unbindTexture();
  texture.isExternalTexture = true; texture.sourceTexture = handle; texture.version = 0;
  return px * px * 4 * 4 / 3 * layers.length;
}
