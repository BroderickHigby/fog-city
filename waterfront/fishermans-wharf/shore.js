import * as T from 'three';

// The base terrain is a ten-metre lattice. Clip its seaward triangles to the same
// coastline as the pier decks so the old rectangular mud shelves cannot protrude.
export function trimWharfTerrain(material){
  const mask=typeof document==='undefined' ? new T.Texture() :
    new T.TextureLoader().load(new URL('./shore-mask.png',import.meta.url).href);
  mask.generateMipmaps=false;mask.minFilter=T.LinearFilter;
  const previous=material.onBeforeCompile,cache=material.customProgramCacheKey;
  material.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer);
    shader.uniforms.wharfDryMask={value:mask};
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 wharfXZ;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nwharfXZ=(modelMatrix*vec4(transformed,1.)).xz;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 wharfXZ;\nuniform sampler2D wharfDryMask;')
      .replace('#include <alphatest_fragment>',`#include <alphatest_fragment>
        // Three independent OSM masks share the texture at two pixels per metre.
        // Red holds Fisherman's Wharf; green holds Piers 1–7 and blue holds the Pier 39 shoreline.
        vec2 shorePixel;
        bool inWharf=wharfXZ.x > -2580. && wharfXZ.x < -1645. && wharfXZ.y > -1840. && wharfXZ.y < -1300.;
        bool inNorthPiers=wharfXZ.x > -352. && wharfXZ.x < 122. && wharfXZ.y > -563. && wharfXZ.y < -95.;
        bool inPier39=wharfXZ.x >= -1645. && wharfXZ.x < -1177. && wharfXZ.y > -1840. && wharfXZ.y < -1340.;
        if(inWharf || inNorthPiers || inPier39){
          shorePixel=2.*(wharfXZ-(inWharf ? vec2(-2580.,-1840.) : inPier39 ? vec2(-1645.,-1840.) : vec2(-352.,-563.)));
          vec2 uv=shorePixel/vec2(1870.,1080.);
          vec3 dry=texture2D(wharfDryMask,vec2(uv.x,1.-uv.y)).rgb;
          if((inWharf ? dry.r : inPier39 ? dry.b : dry.g)<.5)discard;
        }`);
  };
  material.customProgramCacheKey=()=>cache.call(material)+'|fishermans-wharf';
  material.addEventListener('dispose',()=>mask.dispose());
}
