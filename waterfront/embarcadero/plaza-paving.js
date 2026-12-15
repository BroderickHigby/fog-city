import {DataTexture,RGBAFormat,UnsignedByteType,LinearFilter,LinearMipmapLinearFilter} from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import {plazaAreas,plazaBounds,ribbon,redCurbs} from './terminal-plaza.mjs';

// One mask for the whole registered plaza. Fill scanline spans once. Channels encode
// coverage, vegetation and finish. No orthophoto pixels or baked lighting are shipped.
const colours={aggregate:[255,0,0],wharf:[255,0,63],concrete:[255,0,104],landing:[255,0,129],
  turf:[255,255,0],planting:[255,130,0],};
export function plazaTexture(){
  const sw=768,sh=896,width=2*sw,height=2*sh,[x0,z0,x1,z1]=plazaBounds;
  const pixels=new Uint32Array(width*height);
  for(const area of plazaAreas){
    const points=area.ring.map(([x,z])=>[(x-x0)*width/(x1-x0),(z-z0)*height/(z1-z0)]);
    const zs=points.map(p=>p[1]),lo=Math.max(0,Math.ceil(Math.min(...zs)-.5)),hi=Math.min(height,Math.ceil(Math.max(...zs)-.5));
    const [r,g,b]=colours[area.kind],packed=(255<<24)|(b<<16)|(g<<8)|r;
    for(let j=lo;j<hi;j++){
      const z=j+.5,xs=[];
      for(let i=0,k=points.length-1;i<points.length;k=i++){
        const a=points[i],c=points[k];
        if((a[1]>z)!==(c[1]>z))xs.push(a[0]+(z-a[1])*(c[0]-a[0])/(c[1]-a[1]));
      }
      xs.sort((a,b)=>a-b);
      for(let i=0;i+1<xs.length;i+=2){
        const left=Math.max(0,Math.ceil(xs[i]-.5)),right=Math.min(width,Math.ceil(xs[i+1]-.5));
        if(right>left)pixels.fill(packed,j*width+left,j*width+right);
      }
    }
  }
  // Resolve four coverage samples per texel. Thin diagonal beds retain a smooth edge.
  const resolved=new Uint8Array(sw*sh*4),samples=new Uint8Array(pixels.buffer);
  for(let y=0;y<sh;y++)for(let x=0;x<sw;x++){
    const out=(y*sw+x)*4,at=(2*y*width+2*x)*4,below=at+4*width;
    for(let c=0;c<3;c++)resolved[out+c]=(samples[at+c]+samples[at+4+c]+samples[below+c]+samples[below+4+c]+2)>>2;
    resolved[out+3]=255;
  }
  const texture=new DataTexture(resolved,sw,sh,RGBAFormat,UnsignedByteType);
  texture.name='Pier 27 surveyed plaza finishes';texture.magFilter=LinearFilter;
  texture.generateMipmaps=true;texture.minFilter=LinearMipmapLinearFilter;texture.anisotropy=roleAnisotropy('ground',4);
  texture.needsUpdate=true;return texture;
}
const [x0,z0,x1,z1]=plazaBounds;
const within=`fcP.x>${x0}. && fcP.x<${x1}. && fcP.y>${z0}. && fcP.y<${z1}.`;
const glslPoint=point=>'vec2('+point.map(n=>n.toFixed(3)).join(',')+')';
function distanceLine(name,line) {
  // The traces are monotone in z. Select the appropriate station and project onto
  // the infinite segment. Smooth filter width is computed in metres at the fragment.
  const branches=line.slice(1).map((end,i)=>{
    const start=line[i],dx=end[0]-start[0],dz=end[1]-start[1];
    const normal=[dz/Math.hypot(dx,dz),-dx/Math.hypot(dx,dz)];
    return `if(p.y<${end[1].toFixed(3)})return abs(dot(p-${glslPoint(start)},${glslPoint(normal)}));`;
  });
  return `float ${name}(vec2 p){if(p.y<${line[0][1].toFixed(3)})return 999.;${branches.join('')}return 999.;}`;
}
const markings=[distanceLine('terminalRibbon',ribbon),...redCurbs.map((line,i)=>distanceLine('terminalRed'+i,line))].join('\n');
const fragment=/* glsl */`
if (${within}) {
  vec2 plazaUv=(fcP-vec2(${x0}.,${z0}.))/vec2(${x1-x0}.,${z1-z0}.);
  vec3 cover=texture2D(pier27Finishes,plazaUv).rgb;
  if(cover.r>.001){
    float finish=cover.b/max(cover.r,.001),vegetation=cover.g/max(cover.r,.001);
    // Sidewalk pours run parallel to the street. The landing and quay slabs turn
    // to follow the terminal frontage. Filter the joints before they go subpixel.
    vec2 origin=fcP-vec2(-661.8,-900.9);
    vec2 tangent=normalize(finish<.485?vec2(.605,.796):vec2(-.11,1.));
    vec2 local=vec2(dot(origin,tangent),dot(origin,vec2(-tangent.y,tangent.x)));
    float wharf=smoothstep(.19,.24,finish)*(1.-smoothstep(.30,.37,finish));
    vec2 spacing=mix(vec2(2.9,2.2),vec2(4.3,3.3),wharf);
    vec2 cells=local/spacing;
    vec2 pix=max(fwidth(local),vec2(.0005));
    vec2 edge=abs(fract(cells+.5)-.5)*spacing;
    vec2 seam=min(clamp((.008+.5*pix-edge)/pix,0.,1.),.016/pix);
    float joint=max(seam.x,seam.y);
    float pour=fcRand(floor(cells))-.5;
    float mottling=fcN(origin*.23)-.5, stain=fcN(origin*.88)-.5;
    float fine=0., pebbles=0.;
    if(fcPixelM<.023) fine=(fcN(origin*89.)-.5)*(1.-smoothstep(.004,.023,fcPixelM));
    if(fcPixelM<.080) pebbles=(fcN(origin*23.)-.5)*(1.-smoothstep(.018,.080,fcPixelM));
    vec3 finishColour=mix(vec3(.275,.216,.166),vec3(.279,.267,.239),smoothstep(.10,.25,finish));
    finishColour=mix(finishColour, vec3(.326,.310,.274),smoothstep(.35,.50,finish));

    float marking=terminalRibbon(fcP),red=min(terminalRed0(fcP),terminalRed1(fcP));
    float footprint=clamp(fcPixelM*.48,.01,.8);
    float white=1.-smoothstep(.76-footprint,.76+footprint,marking);
    float glass=(1.-smoothstep(.10-footprint,.10+footprint,marking))*min(1.,.20/footprint);
    float hazard=(1.-smoothstep(.19-footprint,.19+footprint,red))*min(1.,.38/footprint);
    finishColour=mix(finishColour,vec3(.632,.612,.505),white);
    finishColour=mix(finishColour,vec3(.162,.177,.156),glass);
    finishColour=mix(finishColour,vec3(.393,.126,.079),hazard);
    float tint=1.+.085*pour+.16*mottling+.13*stain+.16*pebbles+.17*fine;
    #ifdef FC_HAS_SURFACE_SCAN
    if(fcPixelM<.07 && vegetation<.96){
      // Fold UVs within one measured joint-free part of the existing CC0 scan.
      // The larger poured slabs keep their own joints and real aggregate grain.
      vec2 folded=1.-abs(fract(local/vec2(1.05,.46))*2.-1.);
      vec3 aggregate=texture2D(fcSurfaceAlbedo,vec2(.184,.520)+folded*vec2(.293,.128)).rgb;
      float grain=dot(aggregate/fcSurfaceMean,vec3(.21,.72,.07))-1.;
      tint*=1.+.70*clamp(grain,-.65,.70)*(1.-smoothstep(.02,.07,fcPixelM));
    }
    #endif
    vec3 paved=finishColour*tint*(1.-.40*joint);
    float growth=fcN(origin*.089)*.45+fcN(origin*.32)*.35+fcN(origin*.78)*.20;
    float wear=smoothstep(.48,.82,growth);
    vec3 grass=mix(vec3(.056,.148,.033),vec3(.135,.184,.056),wear);
    grass*=.99+.1*mottling+.1*stain+.32*pebbles+.21*fine;
    vec3 planted=mix(vec3(.104,.099,.052),vec3(.169,.183,.069),growth*1.4)*(.95+.42*pebbles+.45*fine);
    vec3 colour=mix(paved,planted,smoothstep(.01,.47,vegetation));
    colour=mix(colour,grass,smoothstep(.53,.99,vegetation));
    diffuseColor.rgb=mix(diffuseColor.rgb,colour,cover.r);
    float relief=(pebbles*.0018+fine*.0007-joint*.003)*(1.-smoothstep(.1,.4,fcPixelM));
    normal=mix(normal,fcReliefNormal(-vViewPosition,nonPerturbedNormal,relief),cover.r);
    roughnessFactor=mix(roughnessFactor,mix(.91+.038*stain,.99,vegetation),cover.r);
    metalnessFactor*=1.-cover.r;
  }
}
`;
export function installPlazaPaving(material){
  const previous=material.onBeforeCompile,key=material.customProgramCacheKey;
  let texture;
  material.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer);
    texture??=plazaTexture();shader.uniforms.pier27Finishes={value:texture};
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform sampler2D pier27Finishes;\n'+markings)
      .replace('#include <emissivemap_fragment>',fragment+'\n#include <emissivemap_fragment>');
  };
  material.customProgramCacheKey=()=>key.call(material)+'|pier27-survey-paving';
  material.addEventListener('dispose',()=>texture?.dispose());
}
