import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {toLocal} from '../../src/geo/project.ts';
const coverUrl = new URL('./fort-point-cover.webp', import.meta.url).href;

export function installFortPointCover(material) {
  const sw=toLocal(37.804,-122.481), ne=toLocal(37.813,-122.467);
  const extent=new T.Vector4(sw.x,sw.z,ne.x-sw.x,ne.z-sw.z);
  const texture=typeof document !== 'undefined' ? new T.TextureLoader().load(coverUrl) : new T.Texture();
  texture.colorSpace=T.SRGBColorSpace;
  texture.anisotropy=roleAnisotropy('ground',4);
  const previous=material.onBeforeCompile, key=material.customProgramCacheKey;
  material.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer);
    shader.uniforms.fcFortCover={value:texture};
    shader.uniforms.fcFortExtent={value:extent};
    shader.fragmentShader='uniform sampler2D fcFortCover; uniform vec4 fcFortExtent;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      vec2 fortUv=(fcP-fcFortExtent.xy)/fcFortExtent.zw;
      if(all(greaterThan(fortUv,vec2(0.0))) && all(lessThan(fortUv,vec2(1.0)))){
        vec4 cover=texture2D(fcFortCover,fortUv);
        float border=min(min(fortUv.x,1.-fortUv.x),min(fortUv.y,1.-fortUv.y));
        float influence=cover.a*smoothstep(0.,.025,border);
        diffuseColor.rgb=mix(diffuseColor.rgb, cover.rgb*.85+vec3(.009,.009,.006),influence*.9);
      }
      #include <emissivemap_fragment>`);
  };
  material.customProgramCacheKey=()=>key.call(material)+'|fort-point-naip-1';
}
