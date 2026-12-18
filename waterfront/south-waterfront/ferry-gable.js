// South end of the skylit aisle, looking back from the WETA plaza.
// The proportions, divided fanlight and raised letters follow the 2022 south view
// https://commons.wikimedia.org/wiki/File:Farmers_Market_at_the_Ferry_Building_20220528_-_2.jpg
// Dimensions are estimated. The public entrance remains under the clock.
import * as T from 'three';
import { fcUniforms } from '../../src/render/materials.ts';
import { Builder } from './models.js';
import { center, southDoor, gableHalf as half } from './ferry-hall-plan.mjs';

// The parent landmark's baked floodlights don't include the projecting gable.
// Use the same night transition as the surrounding wings, with a pair of
// upward pools on the stone and a separate warm interior behind the glass.
function facadeLight(shader) {
  shader.uniforms.fcNight = fcUniforms.fcNight;
  shader.vertexShader = 'varying vec3 facadePoint;\n' + shader.vertexShader.replace(
    '#include <begin_vertex>', '#include <begin_vertex>\nfacadePoint = position;');
  shader.fragmentShader = 'varying vec3 facadePoint; uniform float fcNight;\n' + shader.fragmentShader.replace(
    '#include <opaque_fragment>', `
      vec3 p = facadePoint;
      float edge = abs(p.x);
      bool glazing = p.z > .05 && diffuseColor.b > diffuseColor.r * 1.18;
      if (glazing) {
        float pane = floor(p.x / .99 + .5);
        float reflection = .5 + .5 * cos(pane * 1.34);
        float sky = smoothstep(.6, 14., p.y);
        vec3 day = vec3(.073,.113,.165) * (.26 + sky) * (.76 + .32 * reflection);
        float interior = (.48 + .36 * reflection) * (1. - .76 * sky);
        float glow = smoothstep(2.32,2.87,p.y) * (1. - smoothstep(2.91,3.22,p.y));
        outgoingLight += mix(day, vec3(.65,.40,.21) * (interior + glow), fcNight);
      } else {
        float d = (edge - 4.8) / (.88 + .15 * p.y);
        float pool = .71 + .79 / (1. + d*d);
        float spread = 1. - .62 * smoothstep(5.,17.,p.y);
        outgoingLight += diffuseColor.rgb * vec3(.74,.505,.30) * pool * spread * fcNight;
      }
      #include <opaque_fragment>`);
}

export function southGable() {
  const b = new Builder();
  // Local x across the facade, z into the wall. Recess glass behind the stone reveal.
  const stone = [.62,.59,.52], trim = [.53,.50,.43], reveal = [.26,.24,.21];
  const iron = [.078,.083,.08], bronze = [.28,.26,.22];
  const glass = [.058,.109,.17], spring = 10.45, r = 3.47;
  const box = (x,y,z,w,h,d,c) => b.box(x,y,z,w,h,d,0,c);
  const point = (i,radius,z) => [radius*Math.cos(i*Math.PI/32),spring+radius*Math.sin(i*Math.PI/32),z];
  const ring = (i,inner,outer,z,c) => b.quad(point(i,inner,z),point(i+1,inner,z),
    point(i+1,outer,z),point(i,outer,z),c);
  for (const s of [-1,1]) {
    box(s*(r+half)/2,0,.41,half-r,15.4,1.24,stone);
    box(s*(r+half)/2,0,-.215,half-r,.51,.085,reveal);
    box(s*(r+.085),.51,-.235,.17,spring-.51,.1,trim);
    b.beam([0,17.1,0],[s*half,15.39,0],.65,.14,trim);
  }
  b.tri([-half,15.4,-.21],[0,17.12,-.21],[half,15.4,-.21],stone);
  for(let i=0;i<32;i++){
    const a=point(i,r,-.21), d=point(i+1,r,-.21);
    b.quad(a,d,[d[0],15.4,-.21],[a[0],15.4,-.21],stone);
    b.quad(a,point(i,r,.075),point(i+1,r,.075),d,reveal);
    b.tri([0,spring,.075],point(i+1,r,.075),point(i,r,.075),glass);
    ring(i,r,r+.17,-.28,trim);
    ring(i,1.45,1.58,-.03,trim);
    ring(i,.68,.735,-.02,bronze);
    if(i && !(i%4)) b.quad(point(i-.17,1.54,-.04),point(i+.17,1.54,-.04),
      point(i+.19,r,-.04),point(i-.19,r,-.04),trim);
  }
  // Recessed glazed doors, a fluted spandrel and three rows of lights.
  for(let i=-3;i<=3;i++){
    const x=i*.99, v=(i*i+1)%5*.007;
    box(x,0,.1,.99,3.28,.09,[.034+v,.049+v,.058+v]);
    box(x,3.28,.06,.976,2.22,.16,trim);
    box(x,5.5,.1,.99,spring-5.5,.09,glass.map(a=>a+v));
    for(const y of [0,2.45,3.22,5.47,6.9,8.63,spring]) box(x,y,0,.99,.085,.12,y<3.24?iron:bronze);
    for(const s of [-1,1]) {
      box(x+s*.47,0,.005,.052,spring,.14,bronze);
      box(x+s*.43,.92,-.072,.022,.46,.065,trim);
    }
  }
  box(0,3.46,-.16,7.4,.11,.52,bronze);
  const mesh = new T.Mesh(b.geometry(),new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide}));
  mesh.material.onBeforeCompile = facadeLight;
  mesh.name='Ferry Building · south fanlight';
  mesh.position.set(southDoor,0,center);
  mesh.rotation.y=Math.PI/2;
  if(typeof document !== 'undefined') {
    const canvas=document.createElement('canvas');
    canvas.width=1024; canvas.height=128;
    const ctx=canvas.getContext('2d');
    ctx.textAlign='center';ctx.font='bold 91px sans-serif';
    ctx.fillText('M A R K E T P L A C E',512,104);
    const sign=new T.Mesh(new T.PlaneGeometry(6.5,.81),
      new T.MeshBasicMaterial({map:new T.CanvasTexture(canvas),alphaTest:.4,color:0x211e19}));
    sign.position.set(0,3.96,-.31);
    sign.rotation.y=Math.PI;
    mesh.add(sign);
  }
  return mesh;
}
