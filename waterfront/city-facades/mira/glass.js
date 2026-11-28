import * as THREE from 'three';
import { reflectedBlock } from '../street-glass.js';

// Native collider bounds in the local Folsom/Spear street grid (metres).
// The Infinity podium, its tower and the neighboring blocks occlude the sky at
// different angles. A low glass storefront reflects the opposite building.
const neighbours = [
  [1.2, 25.2, 82.1, 61.8, 42.6, 0.88],
  [24.7, 27.6, 63.0, 57.6, 117.5, 0.61],
  [-1.8, 68.7, 32.8, 105.3, 132.9, 0.32],
  [-110.9, 26.3, -26.8, 124.4, 32.7, 0.69],
  [-111.5, -80.4, -27.0, -2.9, 35.9, 0.37],
  [-88.4, -60.7, -50.2, -22.5, 91.5, 0.49],
  [-1.6, -110.5, 70.9, -57.8, 76.7, 0.22],
  [110.3, 24.3, 154.2, 62.7, 35.3, 0.51],
];
const hits = neighbours
  .map((box) => {
    const [u0, v0, u1, v1, y, w] = box.map((n) => n.toFixed(2));
    return `reflectTower(origin,ray,vec4(${u0},${v0},${u1},${v1}),${y},${w},distance(cameraPosition,miraPos),nearest,reflection);`;
  })
  .join('\n');
const vary = 'varying vec3 miraPos; varying vec3 miraNormal;';
const funcs = `
vec2 folsomGrid(vec2 p){return vec2(p.y-p.x,p.x+p.y)*.70710678;}
${reflectedBlock}
vec3 glazing(out float grazing){
  vec3 normal=normalize(miraNormal),eye=normalize(miraPos-cameraPosition);
  vec3 bounce=reflect(eye,normal);
  grazing=pow(1.-abs(dot(eye,normal)),2.);
  vec2 p=folsomGrid(miraPos.xz-vec2(220.50,601.49));
  vec2 r=folsomGrid(bounce.xz);vec3 ray=vec3(r.x,bounce.y,r.y);
  vec3 origin=vec3(p.x,miraPos.y,p.y);
  vec3 reflection=mix(vec3(.35,.46,.54),vec3(.15,.27,.40),smoothstep(.0,1.0,bounce.y));
  float nearest=1800.;
  ${hits}
  if(bounce.y<0. && (3.7-origin.y)/min(-.0001,bounce.y)<nearest){
    reflection=vec3(.16,.168,.165);
  }
  return reflection;
}`;
export function miraGlass(seeThrough = false) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: !seeThrough,
    side: THREE.DoubleSide,
    roughness: 0.32,
    metalness: 0.12,
    transparent: seeThrough,
    depthWrite: !seeThrough,
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + vary)
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nmiraPos=(modelMatrix*vec4(position,1.)).xyz; miraNormal=mat3(modelMatrix)*normal;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + vary + '\n' + funcs)
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\nfloat grazing; vec3 reflected=glazing(grazing);\n' +
          (seeThrough
            ? 'diffuseColor.rgb=reflected; diffuseColor.a=.25+.33*smoothstep(6.05,7.63,miraPos.y)+grazing*.28;'
            : 'diffuseColor.rgb=mix(diffuseColor.rgb*.77,reflected,.58+.22*grazing);'),
      );
  };
  mat.customProgramCacheKey = () => (seeThrough ? 'mira-clear-window-v1' : 'mira-curtain-v1');
  return mat;
}
