import * as T from 'three';
import { waterSlopeTexture } from './art/noise.js';
import { DEFAULT_WEATHER, PRESETS } from './art/presets.js';
import { STARLIGHT } from './art/starlight.js';
// Clouds and a sun for the light sky, worked out in the shader: no picture, so no memory on a phone. Four octaves of
// value noise on a flat sheet, and two more a little toward the sun to tell the bright side of a cloud from its shade.
const LOW_CLOUDS=/* glsl */`
  uniform vec3 cloudLit,cloudShade;uniform float cover,cloudHold,halo,sunDisc,time;
  float lcHash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
  float lcNoise(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*(3.-2.*f);
    return mix(mix(lcHash(i),lcHash(i+vec2(1.,0.)),f.x),mix(lcHash(i+vec2(0.,1.)),lcHash(i+vec2(1.,1.)),f.x),f.y);}
  const mat2 LC=mat2(1.62,1.22,-1.22,1.62);
  float lcWide(vec2 p){return lcNoise(p)*.56+lcNoise(LC*p+7.3)*.28;}
  vec3 lowClouds(vec3 c,vec3 d,vec3 sun,vec3 tint){
    float mu=max(dot(d,sun),0.);
    float glow=halo*(.30*pow(mu,9.)+.55*pow(mu,110.));
    vec3 bright=mix(tint,vec3(1.),.45);
    c=mix(c,max(c,bright),min(glow,1.));
    c=mix(c,vec3(1.,.98,.94),sunDisc*(.55*pow(mu,2200.)+.45*smoothstep(.99976,.99994,mu)));
    if(cloudHold<=0.||d.y<=.015)return c;
    vec2 p=d.xz/(d.y+.11)*1.25+time*vec2(.0035,.0008);
    float wide=lcWide(p);
    vec2 q=LC*(LC*p+7.3)+3.1;
    float n=wide+lcNoise(q)*.14+lcNoise(LC*q+1.7)*.07;
    float thick=smoothstep(.73-cover*.6,.91-cover*.6,n);
    if(thick<=0.)return c;
    float side=wide-lcWide(p+normalize(sun.xz+1e-4)*.22);
    vec3 cloud=mix(cloudLit,cloudShade,clamp(thick*.42-side*2.6,0.,1.));
    cloud=mix(cloud,max(cloud,tint),(1.-thick)*halo*pow(mu,6.));
    return mix(c,cloud,thick*cloudHold*smoothstep(.015,.13,d.y));
  }
`;
// Reduced-detail weather for integrated GPUs. The same world, curb and car
// physics run on both presets.
export function createLowSky(scene,renderer){
 const hemi=new T.HemisphereLight(0xe4efff,0x565b67,1.7),sun=new T.DirectionalLight(0xffce9e,2);
 sun.position.set(-900,420,-460);scene.add(hemi,sun);
 // The fog is in the scene from the start, as in the full atmosphere; setWeather gives its color and density.
 // The start's own compile (air-perf/start-queue.js) runs before the first setWeather: without a fog it made
 // 213 programs that no picture draws, and the first picture then waited for 121 of them once more, with fog.
 scene.fog = new T.FogExp2(0x808890, .0002);
 const wu={deep:{value:new T.Color()},horizon:{value:new T.Color()},zenith:{value:new T.Color()},sunDir:{value:new T.Vector3()},sunTint:{value:new T.Color()},
   time:{value:0},waves:{value:1},fogDensity:{value:0},slope:{value:waterSlopeTexture(2)},spec:{value:0}};
 // Share the full atmosphere's water inputs with local pools. Keep sunTint
 // unscaled for the sea and sky, which apply their own highlight strengths.
 Object.assign(wu,{tWater:wu.slope,uSunDir:wu.sunDir,uSunLight:{value:new T.Color()},uHemiSky:{value:new T.Color()}});
 const sea=new T.Mesh(new T.PlaneGeometry(24000,24000),new T.ShaderMaterial({
   name:'fc:water', // (drawn after the land that covers it: air-perf/uniform-thrift.js)
   uniforms:wu, polygonOffset:true,polygonOffsetFactor:0,polygonOffsetUnits:4,
   vertexShader:`varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
   fragmentShader:`varying vec3 w;uniform vec3 deep,horizon,zenith,sunDir,sunTint;uniform float time,waves,fogDensity,spec;uniform sampler2D slope;
    void main(){
      vec3 view=normalize(cameraPosition-w);
      vec2 p=w.xz;
      vec2 a=texture2D(slope,p/42.+vec2(.014,.008)*time).rg-.5;
      vec2 b=texture2D(slope,mat2(.8,-.6,.6,.8)*p/9.+vec2(-.025,.013)*time).ba-.5;
      float dist=length(cameraPosition-w);
      vec3 n=normalize(vec3((a.x+b.x*.55)*waves*.24,1.,(a.y+b.y*.55)*waves*.24));
      vec3 refl=reflect(-view,n);float fresnel=.025+.975*pow(1.-max(dot(n,view),0.),5.);
      vec3 color=mix(deep*(1.12+.16*a.x),mix(horizon,zenith,smoothstep(0.,.7,abs(refl.y))),fresnel);
      color+=sunTint*spec*pow(max(dot(n,normalize(view+sunDir)),0.),230.)*.7;
      color=mix(color,horizon,1.-exp(-fogDensity*fogDensity*dist*dist));
      gl_FragColor=vec4(color,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
 }));
 sea.name='low-sky-water';
 sea.rotation.x=-Math.PI/2;scene.add(sea);
 const sky=new T.Mesh(new T.SphereGeometry(1,24,12),new T.ShaderMaterial({
  side:T.BackSide,depthWrite:false,uniforms:{top:{value:new T.Color()},low:{value:new T.Color()},lowSun:{value:new T.Color()},moonDir:wu.sunDir,moonTint:wu.sunTint,moonRadius:{value:0},stars:{value:0},
   cloudLit:{value:new T.Color()},cloudShade:{value:new T.Color()},cover:{value:0},cloudHold:{value:0},halo:{value:0},sunDisc:{value:0},time:wu.time},
  vertexShader:'varying vec3 dir; void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`varying vec3 dir;uniform vec3 top,low,lowSun,moonDir,moonTint;uniform float moonRadius,stars;
  ${STARLIGHT}
  ${LOW_CLOUDS}
  void main(){
    vec3 d=normalize(dir);
    float sunward=.5+.5*dot(normalize(d.xz+1e-5),normalize(moonDir.xz+1e-5));   // warm toward the sun, cool behind you
    vec3 c=mix(mix(low,lowSun,sunward*sunward),top,smoothstep(0.,.68,d.y));
    if(stars>0.){
      float angle=length(d-moonDir);
      float edge=max(fwidth(angle),.0002);
      float disc=1.-smoothstep(moonRadius-edge,moonRadius+edge,angle);
      c+=moonTint*(disc+.035*exp(-angle*24.))+fcStars(d)*stars;
    }
    c=lowClouds(c,d,moonDir,moonTint);
    gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
  }`}));
 sky.scale.setScalar(11000);sky.frustumCulled=false;sky.renderOrder=-10;scene.add(sky);
 function setWeather(id){
  const p = PRESETS[id] ?? PRESETS[DEFAULT_WEATHER];
  // One color for the far air and the sea. The sky itself goes from the cool haze to the warm one; in thick fog it is all one.
  const warm = new T.Color(p.sky.hazeSun), horizon = new T.Color(p.sky.haze).lerp(warm, .45), thick = p.fog.density > .002;
  sky.material.uniforms.low.value.set(thick ? horizon : p.sky.haze);
  sky.material.uniforms.lowSun.value.copy(thick ? horizon : warm);
  sky.material.uniforms.top.value.set(p.sky.zenith);
  sky.material.uniforms.stars.value = p.sky.stars ?? 0;
  sky.material.uniforms.moonRadius.value = T.MathUtils.degToRad(p.sun.radius);
  const su = sky.material.uniforms, cloud = p.clouds.low;
  su.cloudLit.value.set(cloud.lit);su.cloudShade.value.set(cloud.shade);su.cover.value = cloud.cover;
  su.cloudHold.value = (p.clouds.strip ?? 1) * cloud.opacity;
  su.halo.value = p.sky.glow.mid;su.sunDisc.value = p.sky.stars || !(p.sun.disc > 5) ? 0 : 1;
  scene.fog = new T.FogExp2(horizon.getHex(), p.fog.density);
  scene.background = horizon.clone();
  const az = T.MathUtils.degToRad(p.sun.azimuth), el = T.MathUtils.degToRad(p.sun.elevation);
  sun.position.set(Math.sin(az)*Math.cos(el), Math.sin(el), -Math.cos(az)*Math.cos(el)).multiplyScalar(1000);
  sun.intensity = p.sun.intensity * .76;
  sun.color.set(p.sun.color);
  hemi.color.set(p.hemi.sky);
  hemi.groundColor.set(p.hemi.ground);
  hemi.intensity = p.hemi.intensity;
  wu.deep.value.set(p.water.deep);wu.horizon.value.copy(horizon);wu.zenith.value.set(p.sky.zenith);
  wu.sunDir.value.copy(sun.position).normalize();wu.sunTint.value.set(p.sun.color);
  wu.uSunLight.value.copy(sun.color).multiplyScalar(sun.intensity);
  wu.uHemiSky.value.copy(hemi.color).multiplyScalar(hemi.intensity);
  wu.waves.value=p.water.waves;wu.fogDensity.value=p.fog.density;wu.spec.value=p.water.spec;
  renderer.toneMappingExposure = 1.04;
 }
 return {waterY:0,setWeather,update(dt,camera,seconds){sky.position.copy(camera.position);wu.time.value=Number.isFinite(seconds)?seconds:wu.time.value+dt;}};
}
