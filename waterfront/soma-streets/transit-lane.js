import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { roadPaintTextures, PAINT_FILM_M, BUS_LANE_M } from '../city-surfaces/road-paint.js';

// The 2025 city aerial shows the eastern through lane narrowing to a point
// south of Saint Francis Place. The three pavement legends face northbound traffic.
export function installThirdStreetPaint(materials) {
  const sheet=document.createElement('canvas');
  sheet.width=384;sheet.height=128;
  const ctx=sheet.getContext('2d');
  ctx.fillStyle='black';ctx.fillRect(0,0,384,128);
  ctx.fillStyle='white';ctx.font='bold 56px Arial';ctx.textAlign='center';ctx.textBaseline='middle';
  for(const [i,word] of ['ONLY','TAXI','BUS'].entries())ctx.fillText(word,i*128+64,64,114);
  const letters=new T.CanvasTexture(sheet);
  letters.anisotropy=roleAnisotropy('ground',4);
  // Worn red coating (city-surfaces/road-paint.js): bus-lane tile in lane metres, paint film for the legends.
  const worn=roadPaintTextures();
  for(const material of [materials.road,materials.roadUv]) {
    const compile=material.onBeforeCompile;
    const key=material.customProgramCacheKey();
    material.onBeforeCompile=function(shader,renderer) {
      compile.call(this,shader,renderer);
      shader.uniforms.somaLaneWords={value:letters};
      Object.assign(shader.uniforms,{somaLanePaint:worn.busLane,somaPaintFilm:worn.film,somaPaintOrm:worn.orm,somaPaintReady:worn.ready});
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <common>','#include <common>\nuniform sampler2D somaLaneWords, somaLanePaint, somaPaintFilm, somaPaintOrm;\nuniform float somaPaintReady;')
        .replace('#include <metalnessmap_fragment>',`
          #include <metalnessmap_fragment>
          if(vFcWorld.x>-459. && vFcWorld.x< -357. && vFcWorld.z>1301. && vFcWorld.z<1402.) {
            vec2 local=vFcWorld.xz-vec2(-460.67,1300.29);
            float u=dot(local,vec2(.699865,.714275));
            float v=dot(local,vec2(.714275,-.699865));
            float low=-.27+.0081*u;
            float width=3.37*(1.-clamp((u-95.)/42.,0.,1.));
            float edge=min(min(v-low,low+width-v),min(u-15.35,137.-u));
            float aa=max(.035,.65*fwidth(edge));
            float coverage=smoothstep(-aa,aa,edge);
            if(coverage>0.) {
              // Preserve the fitted pavement grain, road wetness and existing white markings.
              float grey=dot(diffuseColor.rgb,vec3(.21,.72,.07));
              float paint=coverage*(1.-smoothstep(.13,.25,grey));
              vec3 oxide=vec3(.085,.009,.004)+grey*vec3(1.84,.76,.68);
              // Worn coating: red where the tile keeps it, asphalt in the wheel paths, legends chipped.
              vec4 lane=texture2D(somaLanePaint,vec2((v-low)/${BUS_LANE_M.toFixed(2)},u/${BUS_LANE_M.toFixed(2)}));
              vec2 filmUv=vFcWorld.xz/${PAINT_FILM_M.toFixed(2)};
              float film=texture2D(somaPaintFilm,filmUv).a;
              oxide=mix(oxide,lane.rgb*(.62+3.4*grey),somaPaintReady);
              float red=paint*mix(1.,lane.a,somaPaintReady);
              roughnessFactor=mix(roughnessFactor,texture2D(somaPaintOrm,filmUv).g,red*somaPaintReady);
              float margin=(1.-smoothstep(.055,.055+aa,edge))*coverage;
              float centre=u<76.?70.:u<90.?83.9:94.;
              vec2 uv=vec2((v-low)/3.37,.5+(centre-u)/5.);
              float stencil=0.;
              if(all(greaterThan(uv,vec2(0.))) && all(lessThan(uv,vec2(1.)))) {
                float word=u<76.?0.:u<90.?1.:2.;
                stencil=texture2D(somaLaneWords,vec2((uv.x+word)/3.,uv.y)).r;
              }
              vec3 marking=vec3(.43,.405,.35)*(1.+grey);
              float mark=max(stencil,margin)*mix(1.,smoothstep(.16,.3,film),somaPaintReady);
              diffuseColor.rgb=mix(diffuseColor.rgb,oxide,red);
              diffuseColor.rgb=mix(diffuseColor.rgb,marking,mark*paint);
            }
          }`);
    };
    material.customProgramCacheKey=()=>key+'|third-transit-3';
  }
  return letters;
}
