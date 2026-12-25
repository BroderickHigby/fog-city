// Red brick walls of the lot kit: courses, joints and burnt bricks drawn from the place in the world, no picture.
// The lines fade out where a course gets thinner than about two pixels, so far walls stay quiet.
import * as T from 'three';

export function brickMaterial() {
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, envMapIntensity: 0.35 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying vec3 brickPoint;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nbrickPoint=(modelMatrix*vec4(transformed,1.)).xyz;');
    shader.fragmentShader = `varying vec3 brickPoint;
      float brickHash(vec2 p){ p=mod(p,vec2(289.)); return fract(sin(dot(p,vec2(12.9898,78.233)))*4375.5453); }
      float brickNoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(brickHash(i),brickHash(i+vec2(1.,0.)),f.x),mix(brickHash(i+vec2(0.,1.)),brickHash(i+1.),f.x),f.y); }
      ` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        vec3 brickFace=normalize(cross(dFdx(brickPoint),dFdy(brickPoint)));
        vec2 brickAlong=normalize(vec2(-brickFace.z,brickFace.x)+vec2(1e-5,0.));
        vec2 brickAt=vec2(dot(brickPoint.xz,brickAlong),brickPoint.y)/vec2(.215,.075);
        vec2 brickWide=max(fwidth(brickAt),vec2(1e-4));
        float brickRow=floor(brickAt.y); brickAt.x+=mod(brickRow,2.)*.5;
        vec2 brickCell=vec2(floor(brickAt.x),brickRow), brickIn=fract(brickAt);
        float brickNear=1.-smoothstep(.14,.34,max(brickWide.x,brickWide.y));
        vec2 brickEdge=min(brickIn,1.-brickIn);
        float brickJoint=1.-min(smoothstep(.02,.05+brickWide.x,brickEdge.x),smoothstep(.05,.12+brickWide.y,brickEdge.y));
        float brickTone=.80+.40*brickHash(brickCell);
        vec2 brickBroad=vec2(dot(brickPoint.xz,brickAlong),brickPoint.y);
        float brickAge=.84+.20*brickNoise(brickBroad*.35)+.12*brickNoise(brickBroad*vec2(1.7,.22)+31.);
        diffuseColor.rgb*=brickAge*mix(.985,brickTone,brickNear);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.40,.36,.31)*brickAge,brickJoint*brickNear*.55);`);
  };
  material.customProgramCacheKey = () => 'lot-brick';
  return material;
}
