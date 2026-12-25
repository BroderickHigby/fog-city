import * as T from 'three';
import { waterSlopeTexture } from './art/noise.js';
import { DEFAULT_WEATHER, PRESETS } from './art/presets.js';
import { STARLIGHT } from './art/starlight.js';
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
  side:T.BackSide,depthWrite:false,uniforms:{top:{value:new T.Color()},low:{value:new T.Color()},moonDir:wu.sunDir,moonTint:wu.sunTint,moonRadius:{value:0},stars:{value:0}},
  vertexShader:'varying vec3 dir; void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`varying vec3 dir;uniform vec3 top,low,moonDir,moonTint;uniform float moonRadius,stars;
  ${STARLIGHT}
  void main(){
    vec3 d=normalize(dir);vec3 c=mix(low,top,smoothstep(0.,.68,d.y));
    if(stars>0.){
      float angle=length(d-moonDir);
      float edge=max(fwidth(angle),.0002);
      float disc=1.-smoothstep(moonRadius-edge,moonRadius+edge,angle);
      c+=moonTint*(disc+.035*exp(-angle*24.))+fcStars(d)*stars;
    }
    gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
  }`}));
 sky.scale.setScalar(11000);sky.frustumCulled=false;sky.renderOrder=-10;scene.add(sky);
 // (the scene has its fog from here on: a shader compiled before the first weather, as the start does ahead of
 // the first picture, is one without fog otherwise, and nothing ever draws with it)
 const fog=scene.fog=new T.FogExp2(0xffffff,0);
 function setWeather(id){
  const p = PRESETS[id] ?? PRESETS[DEFAULT_WEATHER];
  const horizon = p.sky.hazeSun;
  sky.material.uniforms.low.value.set(horizon);
  sky.material.uniforms.top.value.set(p.sky.zenith);
  sky.material.uniforms.stars.value = p.sky.stars ?? 0;
  sky.material.uniforms.moonRadius.value = T.MathUtils.degToRad(p.sun.radius);
  fog.color.set(horizon); fog.density = p.fog.density;
  scene.background = new T.Color(horizon);
  const az = T.MathUtils.degToRad(p.sun.azimuth), el = T.MathUtils.degToRad(p.sun.elevation);
  sun.position.set(Math.sin(az)*Math.cos(el), Math.sin(el), -Math.cos(az)*Math.cos(el)).multiplyScalar(1000);
  sun.intensity = p.sun.intensity * .76;
  sun.color.set(p.sun.color);
  hemi.color.set(p.hemi.sky);
  hemi.groundColor.set(p.hemi.ground);
  hemi.intensity = p.hemi.intensity;
  wu.deep.value.set(p.water.deep);wu.horizon.value.set(horizon);wu.zenith.value.set(p.sky.zenith);
  wu.sunDir.value.copy(sun.position).normalize();wu.sunTint.value.set(p.sun.color);
  wu.uSunLight.value.copy(sun.color).multiplyScalar(sun.intensity);
  wu.uHemiSky.value.copy(hemi.color).multiplyScalar(hemi.intensity);
  wu.waves.value=p.water.waves;wu.fogDensity.value=p.fog.density;wu.spec.value=p.water.spec;
  renderer.toneMappingExposure = 1.04;
 }
 return {waterY:0,setWeather,update(dt,camera,seconds){sky.position.copy(camera.position);wu.time.value=Number.isFinite(seconds)?seconds:wu.time.value+dt;}};
}
