// Close-view leaves for the Palace grove's near broadleaf and shrub crowns (drift-takes-1, trailer verdict 2, fault 1:
// "leaves near the lens show as black pieces", low camera at the lagoon kerb, f300 to f390).
//
// The near crowns are a reduced copy of the PPIE Blender mesh (SOURCES.md): about 3,500 solid leaf facets for a crown
// 8 to 13 m across, so from the kerb each facet is a dark, flat piece up to a metre long. Within `near` m of the camera
// each facet takes the street trees' leaf atlas, projected from three sides in world space (the mesh has no UVs): the
// atlas cuts it into leaf shapes and gives it the leaves' light and dark, so the sky shows between the leaves. The
// cut fades out by `far` m, where the facets are small on screen and the crown stays as it was (the long lenses,
// the air). Shadows are not changed.
import * as T from 'three';

/** Defaults: the cut from `near` to `far` m, the atlas repeat in m (`tile`), the alpha the cut keeps (`cut`). */
export const CLOSE_LEAVES = Object.freeze({ near: 22, far: 40, tile: 1.7, cut: 0.5 });

/** Give a near-crown material the close-view leaves. Chains any onBeforeCompile it has (leaf look). Returns it. */
export function closeLeaves(material, atlas, options = {}) {
  const o = { ...CLOSE_LEAVES, ...options };
  const before = material.onBeforeCompile, key0 = material.customProgramCacheKey.bind(material);
  const f = (v) => Number(v).toFixed(3);
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.fcCloseAtlas = { value: atlas };
    shader.vertexShader = 'varying vec3 vFcCloseWorld;\nvarying vec3 vFcCloseNormal;\n' + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
  {
    vec4 fcW = vec4( transformed, 1.0 );
    vec3 fcN = objectNormal;
    #ifdef USE_INSTANCING
      fcW = instanceMatrix * fcW;
      fcN = mat3( instanceMatrix ) * fcN;
    #endif
    vFcCloseWorld = ( modelMatrix * fcW ).xyz;
    vFcCloseNormal = mat3( modelMatrix ) * fcN;
  }`);
    shader.fragmentShader = 'uniform sampler2D fcCloseAtlas;\nvarying vec3 vFcCloseWorld;\nvarying vec3 vFcCloseNormal;\n' + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  {
    float fcNear = 1.0 - smoothstep( ${f(o.near)}, ${f(o.far)}, length( vViewPosition ) );
    if ( fcNear > 0.001 ) {
      vec3 fcB = pow( abs( normalize( vFcCloseNormal ) ), vec3( 4.0 ) );
      fcB /= fcB.x + fcB.y + fcB.z;
      vec3 fcP = vFcCloseWorld / ${f(o.tile)};
      vec4 fcA = texture2D( fcCloseAtlas, fcP.zy ) * fcB.x + texture2D( fcCloseAtlas, fcP.xz + 0.37 ) * fcB.y + texture2D( fcCloseAtlas, fcP.xy + 0.61 ) * fcB.z;
      // the leaves' own light and dark, about the atlas's mean (a leaf's green luminance is about 0.08 in linear light)
      float fcL = clamp( dot( fcA.rgb, vec3( 0.3, 0.6, 0.1 ) ) / 0.075, 0.45, 1.8 );
      diffuseColor.rgb *= mix( 1.0, fcL, fcNear );
      if ( fcA.a < ${f(o.cut)} * fcNear ) discard;
    }
  }`);
  };
  material.customProgramCacheKey = () => key0() + `|close-leaves:${f(o.near)},${f(o.far)},${f(o.tile)},${f(o.cut)}`;
  material.needsUpdate = true;
  return material;
}

/** The atlas the close leaves use: the street trees' broadleaf atlas (public/textures/vegetation/). */
export function loadCloseAtlas(root) {
  const atlas = new T.TextureLoader().load(root + 'textures/vegetation/leaf-atlas-broadleaf.webp');
  atlas.colorSpace = T.SRGBColorSpace;
  atlas.wrapS = atlas.wrapT = T.RepeatWrapping;
  atlas.anisotropy = 4;
  return atlas;
}
