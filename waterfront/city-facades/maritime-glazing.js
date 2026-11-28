import { reflectedBlock } from './street-glass.js';
// Bounds of the neighboring SF survey towers in the 300 Clay street grid,
// relative to (-488, -14). A pane reflects the nearest intersected facade.
const neighbours = [
  // survey ID, left, near, right, far, roof Y, warm facade fraction
  ['201006.0000909', -91.8, 92.9, -14.5, 135.4, 182.4, .60],
  ['201006.0000158-tower', 27.3, 76.5, 75.2, 124.5, 131.0, .87],
  ['201006.0000189-tower', 133.3, 81.0, 180.1, 127.8, 131.5, .68],
  ['201006.0000633', 221.3, 55.7, 290.2, 105.6, 182.7, .46],
  ['201006.0001113', -80.9, -143.0, -55.2, -56.2, 76.0, .41],
  ['201006.0003629', 12.5, -140.7, 42.8, -110.6, 86.1, .64],
  ['201006.0003630', 66.7, -85.3, 96.7, -55.3, 86.1, .62],
  ['201006.0001825', -166.7, 60.8, -117.2, 93.4, 87.4, .48],
  ['201006.0001823', -97.4, 155.7, -55.2, 194.6, 103.6, .57],
];
const hits = neighbours.map(([, ...n]) => {
  const [l, a, r, b, roof, warmth] = n.map(v => v.toFixed(2));
  return `reflectTower(origin, ray, vec4(${l}, ${a}, ${r}, ${b}), ${roof}, ${warmth}, distance(cameraPosition, mpWorld), nearest, reflected);`;
}).join('\n');

const varying = `
varying vec3 mpWorld;
varying vec3 mpNormal;
varying vec3 mpGlass; // panel width and horizontal/vertical metres on this elevation
`;
const functions = `
vec2 streetGrid(vec2 v) {
  return vec2(dot(v, vec2(.9852,-.1717)), dot(v, vec2(.1717,.9852)));
}
${reflectedBlock}
vec3 curtainWall() {
  // 20 lights on the short elevation, 40 on the long one, 24 floors.
  vec2 panel = vec2(mpGlass.y / (mpGlass.x > 50.0 ? mpGlass.x/40.0 : mpGlass.x/20.0),
                    mpGlass.z / 4.38333);
  vec2 pixel = fwidth(panel);
  vec2 fraction = fract(panel);
  vec2 cell = floor(panel);
  float paneSeed = fract(sin(dot(cell,vec2(18.371,24.675)))*1920.13);
  vec2 warp = .0018 * sin(6.283 * fraction + paneSeed * 2.5);
  vec3 normal = normalize(mpNormal + vec3(mpNormal.z * warp.x, warp.y, -mpNormal.x * warp.x));
  vec3 ray = reflect(normalize(mpWorld-cameraPosition),normal);
  vec2 dir = streetGrid(ray.xz), pos = streetGrid(mpWorld.xz - vec2(-488.,-14.));
  vec3 origin = vec3(pos.x,mpWorld.y,pos.y);
  ray = vec3(dir.x,ray.y,dir.y);
  float nearest = 2000.0;
  vec3 reflected = mix(vec3(.049,.079,.120),vec3(.028,.052,.092),smoothstep(0.0,1.0,ray.y));
  ${hits}
  float opaque = smoothstep(.58 - pixel.y*.5, .58 + max(.001,pixel.y)*.5, fraction.y);
  vec3 glass = reflected * mix(.92,1.09,paneSeed);
  // Opaque spandrel glass still reflects the street in front of it.
  glass = mix(glass, glass*.69 + vec3(.010,.013,.016), opaque);
  float vertical = gridLine(panel.x,.016,pixel.x);
  float rail = max(gridLine(panel.y,.010,pixel.y),gridLine(panel.y-.58,.008,pixel.y));
  return mix(glass, vec3(.092,.101,.105),max(vertical,rail));
}
`;

// The same instanced draw carries the steel and the curtain. Only its four flat
// exterior panels use the window shader; the raised frame and crown keep their finish.
export function glazeMaritime(material) {
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float curtainWidth;\n'+varying)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 facadePosition = modelMatrix * instanceMatrix * vec4(position,1.0);
        mpWorld = facadePosition.xyz;
        mpNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * vec3(0.,0.,1.));
        mpGlass = vec3(curtainWidth, (position.x+.5)*curtainWidth,facadePosition.y-12.2);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n'+varying+functions)
      .replace('#include <color_fragment>', '#include <color_fragment>\nif(mpGlass.x > .0) diffuseColor.rgb = curtainWall();')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif(mpGlass.x > .0) roughnessFactor=.52;');
  };
  material.customProgramCacheKey = () => 'maritime-survey-glazing-v1';
}
