// Local metre coordinates keep the hammered finish attached to the sculpture. The tail
// additionally carries a continuous coordinate from waist to flukes and around its girth.
const metalFunctions = `
float artHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031,0.1030,0.0973));
  q += dot(q,q.yzx + 33.33);
  return fract((q.x+q.y)*q.z);
}
float artNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.0-2.0*f);
  return mix(mix(artHash(i),artHash(i+vec2(1,0)),f.x),
             mix(artHash(i+vec2(0,1)),artHash(i+1.0),f.x),f.y);
}
float artLine(float distanceToLine,float halfWidth) {
  float aa = clamp(fwidth(distanceToLine),0.003,0.12);
  return 1.0-smoothstep(halfWidth-aa,halfWidth+aa,distanceToLine);
}
`;

const hammered = `
vec2 patinaUV = vec2(vSculpture.x+0.61*vSculpture.z,vSculpture.y+0.39*vSculpture.z);
float tarnish = artNoise(patinaUV*9.0) * 0.7 + artNoise(patinaUV*41.0)*0.3;
diffuseColor.rgb *= mix(0.68,1.22,tarnish);
float seam = artLine(abs(fract(patinaUV.y*7.5+1.4*patinaUV.x+0.42*artNoise(patinaUV*4.0))-0.5),0.021);
float relief = (tarnish-0.5)*0.0035;
`;
const bronze = `
// The dark plate under the figure stays fairly plain. Broad panels are hammered copper.
float panels = smoothstep(0.08,0.25,vSculpture.y)*(1.0-smoothstep(1.74,1.95,vSculpture.y));
vec2 plateUV = vec2(patinaUV.x*13.0, patinaUV.y*14.0);
plateUV.x+=0.38*sin(patinaUV.y*23.0)+0.48*mod(floor(plateUV.y),2.0);
vec2 local=fract(plateUV)-0.5;
float disk=length(local*vec2(1.0,1.2));
float decorative=artLine(abs(disk-.36),.025);
float petals=artLine(abs(disk-(.21+.045*cos(5.0*atan(local.y,local.x)))),.025);
float rivet=1.0-smoothstep(.035,.12,disk);
float aged=artNoise(patinaUV*19.0+vec2(4.6,2.0));
float decoration=clamp(.7*decorative+.9*petals+.8*rivet,0.0,1.0)*panels*smoothstep(.28,.70,aged);
vec3 mottled=mix(vec3(.26,.20,.16),vec3(1.2,.99,.82),smoothstep(.18,.62,aged));
diffuseColor.rgb*=mix(vec3(1.0),mottled,panels*.53);
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.38,.216,.084),decoration*.84+seam*panels*.13);
relief+=(decoration*.0028+seam*panels*.001);
`;
const enamel = `
float enamelFace=0.0;
if(vArtUV.x>=0.0) {
  float u=vArtUV.x, v=vArtUV.y;
  // Two diagonal families of brass came make lozenges. The slight distortion and
  // differently tinted inserts break the symmetry of an industrial checkerboard.
  float winding=0.88*sin(u*8.2)+0.35*sin(u*20.0);
  vec2 mosaic=vec2(23.0*u+8.0*v+winding,23.0*u-8.0*v-winding);
  float facets=artNoise(vec2(u*94.0,sin(v*6.283185)*13.0));
  float foil=artNoise(patinaUV*55.0);
  mosaic+=vec2(0.23*sin(v*25.1327+u*18.0),0.22*cos(v*25.1327-u*12.0));
  vec2 edge=min(fract(mosaic),1.0-fract(mosaic));
  float border=artLine(min(edge.x,edge.y),0.058);
  vec2 cell=floor(mosaic);
  // Opposite sides of the wrap differ by (8,-8).
  float choice=artHash(vec2(cell.x+cell.y,mod(cell.y,8.0)));
  vec3 glass=choice<0.21 ? vec3(0.014,0.120,0.112) :
             choice<0.32 ? vec3(0.034,0.14,0.18) :
             choice<0.59 ? vec3(0.265,0.145,0.061) :
             choice<0.83 ? vec3(0.138,0.155,0.103) : vec3(0.118,0.058,0.028);
  float scroll=3.0*v+2.8*u+0.32*sin(u*16.0);
  float filament=artLine(abs(fract(scroll)-0.5),0.030);
  float paired=artLine(abs(fract(scroll+0.078+0.018*sin(29.0*u))-0.5),0.012);
  filament=max(filament,paired);
  glass*=mix(.60,1.55,facets);
  glass=mix(glass,vec3(.69,.46,.24),.55*smoothstep(.62,.88,foil)*smoothstep(.50,.90,choice));
  enamelFace=(1.0-border)*(1.0-filament);
  vec3 came=mix(vec3(0.28,0.13,0.038),vec3(0.72,0.41,0.13),tarnish);
  diffuseColor.rgb=mix(came,glass*(0.73+0.75*tarnish),enamelFace);
  relief+=enamelFace*(0.002+facets*.004)+filament*0.008;
} else {
  // The flukes are latticed metal, with fretting inside the pierced lobes.
  vec2 etch=patinaUV*vec2(14.0,16.0);
  float lattice=artLine(min(abs(fract(etch.x+etch.y)-0.5),abs(fract(etch.x-etch.y)-0.5)),0.07);
  diffuseColor.rgb*=mix(0.65,1.23,lattice);
  relief+=lattice*0.0015;
}
`;

// Convert the tiny relief heights to a screen-space gradient before lighting.
// fwidth softens the wire edges as they recede through the drive camera.
const normalRelief = `
vec3 artDx=dFdx(vViewPosition), artDy=dFdy(vViewPosition);
vec3 artA=cross(artDy,normal), artB=cross(normal,artDx);
float artDet=dot(artDx,artA);
if(abs(artDet)>0.0000000001) {
  normal=normalize(normal+sign(artDet)*(dFdx(relief)*artA+dFdy(relief)*artB)/abs(artDet));
}
`;

export function applyCoraleeFinish(material, isGlass) {
  material.customProgramCacheKey = () => isGlass ? 'coralee-inlay-v1' : 'coralee-metal-v1';
  material.onBeforeCompile = (shader) => {
    const coordinates = 'varying vec3 vSculpture;\n' + (isGlass ? 'varying vec2 vArtUV;\n' : '');
    shader.vertexShader = coordinates + (isGlass ? 'attribute vec2 artUV;\n' : '') + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvSculpture=position;\n' + (isGlass ? 'vArtUV=artUV;\n' : ''));
    shader.fragmentShader = coordinates + metalFunctions + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\n' + hammered + (isGlass ? enamel : bronze));
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>',
      '#include <roughnessmap_fragment>\n' + (isGlass ? 'roughnessFactor=mix(0.43,0.17,enamelFace)+0.09*tarnish;' : 'roughnessFactor=0.33+0.27*tarnish;'));
    if (isGlass) shader.fragmentShader = shader.fragmentShader.replace('#include <metalnessmap_fragment>',
      '#include <metalnessmap_fragment>\nmetalnessFactor=mix(0.65,0.06,enamelFace);');
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n'+normalRelief);
  };
}
