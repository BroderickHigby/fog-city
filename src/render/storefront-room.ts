// A small box behind each pane, intersected in shop space. Even when the wall
// behind it is solid, the window shows a back wall, side returns and a display
// near the glass. All three layers share one atlas and one street-cell draw.
import type * as THREE from "three";
import { injectUniforms } from "./materials.ts";

// Name boards (storefront-lettering.ts) share this program: a material whose emissive colour is
// not black is a board. Its map is the plain paint, and that colour is the shop's sign lamp, which
// lights the paint from dusk on (light letters and light-box faces most). No uniform or program is added.
const boardFragment = /* glsl */ `
    #include <map_fragment>
    float boardLamp = smoothstep(.3, 1., fcNight);
    float paintLight = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
    totalEmissiveRadiance = diffuseColor.rgb * emissive * boardLamp * (.3 + .7 * paintLight);
`;

const roomFragment = /* glsl */ `
  float pane = 0.;
  if (emissive.r + emissive.g + emissive.b > 0.) {
  ${boardFragment}
  } else {
  vec2 address = vMapUv * vec2(3., 12.);
  vec2 tile = floor(address);
  vec2 uvRoom = fract(address);
  vec2 style = vec2(tile.x, mod(tile.y, 2.));
  vec4 frame = shopLayer(style, uvRoom);
  pane = 1.0 - frame.a;
  diffuseColor.rgb *= frame.rgb * frame.a;

  // Measure travel to the first side wall, floor, ceiling or rear wall.
  vec2 ray = -vShopEye.xy / max(vShopEye.z, 0.01) / vec2(4.08, 3.16);
  vec2 travel = abs(step(vec2(0.), ray) - uvRoom) / max(abs(ray), vec2(.00001));
  float depth = min(3.6, min(travel.x, travel.y));
  vec2 hit = uvRoom + ray * depth;
  vec2 wall = hit;
  float shade = 1.;
  if (depth < 3.6) {
    wall.x = mix(depth/3.6, 1.-depth/3.6, step(.5,hit.x));
    shade = .57;
  }
  // Dining rooms face a counter. The side returns are timber wainscoting.
  bool dining = tile.y == 8. || tile.y == 9.;
  vec2 rear = dining ? vec2(tile.x, 3.) : vec2(tile.x, 2.);
  vec3 room = shopLayer(rear, wall).rgb * shade;
  if (depth < 3.6 && dining) {
    float trim = smoothstep(.45,.46,hit.y);
    room = mix(vec3(.08,.044,.026), vec3(.24,.18,.132),trim) * (1.-.12*depth);
  }
  if (travel.y < min(3.6, travel.x)) {
    // A concrete floor, and warm recessed lights in the plaster ceiling.
    vec2 slab = abs(fract(vec2(hit.x * 4., depth)) - .5);
    float joint = smoothstep(.475,.5,max(slab.x,slab.y));
    float lamp = 1.-smoothstep(.03,.08,length(slab));
    room = hit.y > .5 ? vec3(.17,.13,.10) + lamp * vec3(2.,1.55,.95) : vec3(.23,.17,.12) * (1.-.32*joint);
    room *= 1.-.20*depth;
  }
  vec4 display = shopLayer(tile, uvRoom + ray * .57);
  room = mix(room, display.rgb, display.a * smoothstep(.53,.57,depth));
  // Daylight on the glass falls off at dusk, while interior lights stay on.
  float fresnel = pow(1.-clamp(normalize(vShopEye).z,0.,1.), 4.);
  float sky = smoothstep(-.25,.28,-normalize(vShopEye).y);
  vec3 reflected = vec3(.06,.09,.125) * (.18 + sky + fresnel) * (1.-fcNight);
  totalEmissiveRadiance += pane * (reflected + room * (1.-.85*fresnel) * mix(.35,.63,fcNight));
  }
`;

export function patchStorefront(shader: THREE.WebGLProgramParametersWithUniforms): void {
  injectUniforms(shader);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vShopEye;")
    .replace("#include <project_vertex>", `#include <project_vertex>
      vec3 upShop = normalize(mat3(modelViewMatrix)[1]);
      vec3 faceShop = normalize(normalMatrix * normal);
      vShopEye = -mvPosition.xyz * mat3(cross(upShop, faceShop), upShop, faceShop);`);
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>
      varying vec3 vShopEye;
      uniform float fcNight;`)
    .replace("#include <map_pars_fragment>", `#include <map_pars_fragment>
      vec4 shopLayer(vec2 tile, vec2 st) {
        return texture2D(map,(tile + clamp(st,.009,.991))/vec2(3.,12.));
      }`)
    .replace("#include <map_fragment>", roomFragment)
    .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, .18, pane);`);
}
