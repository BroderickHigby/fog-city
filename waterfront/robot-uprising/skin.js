// The look of the change, in the crowd's own shaders: the skin splits along panel lines, each plate lifts, glows at
// its edge and settles as metal, from the chest outward. No second model and no extra draw: the same body, the same
// clothes, so you see that person become a robot. Some plates never turn: a sleeve, half a face.
//
// What was shot off (`lost`, the bits of LOST in uprising.mjs) goes in to its joint, so the body closes over the end and shows no
// hole; the near bodies do that with their bones (crowd-robots.js). Without its chest plate the works show.
//
// `robot` runs 0 (a person) to 1. The near bodies carry it in a uniform of their own material (robotMaterial), the
// far crowd in its instance attribute (vatLook.w, robotCrowd). `position` is the body at rest in metres, y up.

import { fcUniforms } from '../../src/render/materials.ts';

const VERTEX_HEAD = /* glsl */`
varying vec3 vRobotRest;
varying float vRobot;
varying float vRobotBare;
varying float vRobotBurn;
bool robotLost(float lost, float bit) { return mod(floor(lost / bit + .01), 2.) > .5; }
float robotChest(vec3 p) { return (1. - smoothstep(.115, .13, abs(p.x))) * smoothstep(1.13, 1.15, p.y) * (1. - smoothstep(1.39, 1.41, p.y)) * step(p.z, 0.); }
float robotHash(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
const vec3 ROBOT_GRID = vec3(9., 7.5, 9.);
float robotStart(vec3 p, vec3 cell) { return clamp(length((p - vec3(0., 1.2, 0.)) * vec3(1., .75, 1.)) / 1.05, 0., 1.) * .58 + robotHash(cell) * .24; }
`;
const VERTEX_BODY = /* glsl */`
vRobotRest = position;
if (vRobot > .001) {
  vec3 robotCell = floor(position * ROBOT_GRID + 20.);
  float robotRun = clamp((vRobot - robotStart(position, robotCell)) / .18, 0., 1.);
  transformed += normalize(objectNormal) * (.026 * sin(robotRun * 3.14159) + .006 * robotRun);
  if (vRobotBare > .5) transformed -= normalize(objectNormal) * .04 * robotChest(position);
}
`;
const FRAGMENT_HEAD = /* glsl */`
varying vec3 vRobotRest;
varying float vRobot;
varying float vRobotBare;
varying float vRobotBurn;
uniform float robotTime;
float robotMetal = 0., robotRough = .4;
vec3 robotGlow = vec3(0.);
float robotHash(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
const vec3 ROBOT_GRID = vec3(9., 7.5, 9.);
float robotStart(vec3 p, vec3 cell) { return clamp(length((p - vec3(0., 1.2, 0.)) * vec3(1., .75, 1.)) / 1.05, 0., 1.) * .58 + robotHash(cell) * .24; }
`;
const FRAGMENT_COLOR = /* glsl */`
vec3 robotDx = dFdx(vRobotRest), robotDy = dFdy(vRobotRest); // (outside the branch: derivatives inside one are undefined)
if (vRobot > .001) {
  // (one that stands between him and the camera goes thin, so that it never hides the fight)
  float robotNear = smoothstep(.75, 1.5, length(vViewPosition));
  if (robotNear < 1. && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) >= robotNear) discard;
  vec3 rp = vRobotRest, rq = rp * ROBOT_GRID + 20., cell = floor(rq), f = fract(rq);
  vec3 rn = abs(normalize(cross(robotDx, robotDy) + 1e-9));
  float h = robotHash(cell + 7.3), run = (vRobot - robotStart(rp, cell)) / .18;
  float turned = smoothstep(0., .55, run);
  // the panel lines: a plane through the body draws a line only where the surface does not lie along it
  vec3 gap = min(f, 1. - f) / ROBOT_GRID + step(.72, rn) * 1.;
  float edge = min(gap.x, min(gap.y, gap.z)), px = max(length(abs(robotDx) + abs(robotDy)), 1e-4);
  float seam = (1. - smoothstep(.0028, .0028 + px, edge)) * clamp(.006 / px, 0., 1.);
  // the joints are black cable: neck, waist, elbows, knees, ankles
  float side = abs(rp.x);
  float joint = max(max(1. - smoothstep(.02, .045, abs(rp.y - 1.5)), side < .24 ? 1. - smoothstep(.022, .045, abs(rp.y - 1.03)) : 0.), max(side < .24 ? 1. - smoothstep(.03, .055, abs(rp.y - .5)) : 0., 1. - smoothstep(.055, .085, length(vec2(side - .42, rp.y - 1.13)))));
  float cable = .5 + .5 * sin(rp.y * 520.);
  float keeps = step(.87, h) * (1. - joint);
  float metal = turned * (1. - keeps * .92);
  vec3 cloth = diffuseColor.rgb, grey = vec3(dot(cloth, vec3(.3, .55, .15)));
  vec3 plate = mix(vec3(.26, .275, .29), vec3(.50, .515, .53), robotHash(cell + 2.1));
  plate = mix(plate, cloth * .8 + .08, step(.70, h) * .55); // (a painted plate, in the color of their clothes)
  float rust = smoothstep(.52, .8, (.5 + .5 * sin(rp.x * 61. + 2. * sin(rp.y * 37.)) * sin(rp.y * 53. + 2. * sin(rp.z * 41.))) * .35 + robotHash(cell + 4.) * .6);
  plate = mix(plate, vec3(.27, .13, .06), rust * .45);
  plate = mix(plate, vec3(.03) + .035 * cable, joint);
  plate *= 1. + .5 * (1. - smoothstep(.004, .010, edge)) * (1. - joint); // (a worn bright rim)
  plate *= 1. - .92 * seam;
  diffuseColor.rgb = mix(mix(cloth, mix(cloth, grey, .5) * .62, keeps * turned), plate, metal);
  robotMetal = metal * mix(.82, .1, joint) * (1. - rust * .5);
  robotRough = mix(.30, .62, max(joint, rust));
  // the front of the change burns along the plate's edge; after it the lines keep a dim pulse
  float front = clamp(1. - abs(run - .35) / .5, 0., 1.);
  float hot = 1. - smoothstep(.0, .022, edge);
  robotGlow = vec3(2.6, .75, .14) * front * (hot * hot + .03) + vec3(1.9, .12, .04) * seam * turned * (.03 + .4 * pow(.5 + .5 * sin(robotTime * 4. - rp.y * 5.), 10.)) * (1. - joint);
  // a core in the chest shows between the plates
  robotGlow += vec3(2.2, .22, .06) * turned * (1. - smoothstep(.018, .034, length(rp.xy - vec2(.0, 1.27)))) * step(rp.z, 0.);
  if (vRobotBurn > .01) {
    // (on fire: soot over the plates, and its light on them from below, never still)
    float soot = smoothstep(.75, .15, robotHash(cell + 9.) * .5 + .5 * (.5 + .5 * sin(rp.x * 23. + 3. * sin(rp.y * 17. + rp.z * 11.))) + .55 - vRobotBurn * .7);
    diffuseColor.rgb *= 1. - .82 * soot; robotRough = mix(robotRough, .85, soot * .7);
    float lick = .5 + .5 * sin(rp.y * 14. - robotTime * 13. + 3. * sin(rp.x * 19. + robotTime * 5.) + rp.z * 9.);
    robotGlow += vec3(1.5, .42, .07) * vRobotBurn * (.05 + .30 * lick * lick) * (1. - .5 * soot);
    robotGlow *= mix(1., .45, vRobotBurn * seam);
  }
  if (vRobotBare > .5) {
    float bare = (1. - smoothstep(.115, .13, side)) * smoothstep(1.13, 1.15, rp.y) * (1. - smoothstep(1.39, 1.41, rp.y)) * step(rp.z, 0.);
    float rim = bare * (1. - smoothstep(.0, .012, min(.125 - side, min(rp.y - 1.14, 1.40 - rp.y))));
    float wires = pow(.5 + .5 * sin(rp.x * 260. + 3. * sin(rp.y * 34.)), 3.);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012) + vec3(.16, .11, .07) * wires, bare);
    robotMetal = mix(robotMetal, .5, bare);
    float beat = .7 + .3 * sin(robotTime * 9.);
    robotGlow = mix(robotGlow, vec3(3.4, .75, .12) * (rim * 1.3 + beat * (1. - smoothstep(.02, .06, length(rp.xy - vec2(0., 1.27))))) + vec3(1.2, .2, .03) * wires * .18, bare);
  }
}
`;
const FRAGMENT_ROUGH = /* glsl */`
roughnessFactor = mix(roughnessFactor, robotRough, robotMetal);`;
const FRAGMENT_METAL = /* glsl */`
metalnessFactor = mix(metalnessFactor, 1., robotMetal);`;
const FRAGMENT_GLOW = /* glsl */`
totalEmissiveRadiance += robotGlow;`;
/** At night the car's headlights (vehicle.js) put ten times the light of the road on a body that stands up in them, and steel threw it all back: plates,
 *  seams and red lines burnt out to white, like plaster. So from .28 of light for each unit of its own gray on, more light makes a plate brighter only
 *  slowly (a power of .35: the shine stays). White light then shows more of the metal's own color; the light of a fire stays warm. By day nothing changes. */
const BEAM_HEAD = /* glsl */`
uniform float robotNight;
float robotInBeam(float lit, float night) { return lit > .28 ? mix(lit, .28 * pow(lit / .28, .35), smoothstep(.5, .95, night)) : lit; }
float robotPlain(float white) { return .6 * smoothstep(.2, .5, white); }
`;
/** (after all lights) `robot`: how much of it is metal, 0..1. */
const beam = (robot) => /* glsl */`
if (${robot} > .001 && robotNight > .5) {
  vec3 thrown = reflectedLight.directDiffuse + reflectedLight.directSpecular, tint = thrown / max(diffuseColor.rgb, vec3(.03));
  float own = max(.06, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b))), most = max(thrown.r, max(thrown.g, thrown.b)), much = most / own;
  float keep = mix(1., robotInBeam(much, robotNight) / max(much, 1e-4), smoothstep(0., .6, ${robot}));
  float plain = robotPlain(min(tint.r, min(tint.g, tint.b)) / max(1e-4, max(tint.r, max(tint.g, tint.b))));
  reflectedLight.directDiffuse = keep * mix(thrown, diffuseColor.rgb / own * most, plain * (1. - keep)); reflectedLight.directSpecular = vec3(0.);
}
`;
/** The same steel for what flies off a robot, and for the gun in its arm (effects.js). */
export function steelAtNight(material) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.robotNight = fcUniforms.fcNight;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + BEAM_HEAD).replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + beam('1.'));
  };
  material.customProgramCacheKey = () => 'robot-steel';
  return material;
}

/** One clock for every robot's glow. */
export const robotTime = { value: 0 };

/** On the far crowd's body: each lost limb in to its joint. (x, y, z of the joint; which of the body goes there.) */
const VERTEX_LOST = /* glsl */`
if (robotGone > .5) {
  float side = abs(position.x), right = step(0., position.x);
  if (position.y > 1.5 && side < .2) { if (robotLost(robotGone, 1.)) transformed = vec3(0., 1.5, 0.); }
  else if (side > .19 && position.y > .7) { if (robotLost(robotGone, right > .5 ? 4. : 8.)) transformed = vec3(sign(position.x) * .17, 1.4, 0.); }
  else if (position.y < .86) { if (robotLost(robotGone, right > .5 ? 16. : 32.)) transformed = vec3(sign(position.x) * .1, .88, 0.); }
}
`;

function patch(shader, start, lost, burn, limbs = '') {
  shader.uniforms.robotTime = robotTime; shader.uniforms.robotNight = fcUniforms.fcNight;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\n' + VERTEX_HEAD)
    .replace(/(#include <begin_vertex>|vec3 transformed = vatPosition;)/, `$1\nfloat robotGone = ${lost};\nvRobot = ${start};\nvRobotBare = robotLost(robotGone, 2.) ? 1. : 0.;\nvRobotBurn = ${burn};\n${VERTEX_BODY}${limbs}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\n' + FRAGMENT_HEAD + BEAM_HEAD)
    // (after every color the crowd's own shaders give: the palette, the dyes, the prints)
    .replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\n' + FRAGMENT_COLOR)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + FRAGMENT_ROUGH)
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + FRAGMENT_METAL)
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + FRAGMENT_GLOW)
    .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + beam('vRobot'));
}

/** The far crowd: its one material always knows both looks, so pulling the gun compiles nothing. */
export function robotCrowd(material) {
  const own = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => { own.call(material, shader, renderer); patch(shader, 'vatLook.w - 2. * floor(vatLook.w * .5)', 'floor(vatLook.w * .5)', '0.', VERTEX_LOST); };
  material.customProgramCacheKey = () => key + ':robot';
  return material;
}

/** A robot's own copy of a near body's material: the same pictures and clothes, and `robot` to run it. */
export function robotMaterial(from) {
  const m = from.clone(), own = from.onBeforeCompile, key = from.customProgramCacheKey(), robot = { value: 0 }, lost = { value: 0 }, burn = { value: 0 };
  m.onBeforeCompile = (shader, renderer) => {
    own.call(from, shader, renderer);
    shader.uniforms.robotTurn = robot; shader.uniforms.robotOff = lost; shader.uniforms.robotFire = burn;
    shader.vertexShader = 'uniform float robotTurn;\nuniform float robotOff;\nuniform float robotFire;\n' + shader.vertexShader;
    patch(shader, 'robotTurn', 'robotOff', 'robotFire');
  };
  m.customProgramCacheKey = () => key + ':robot';
  m.userData = { robot, lost, burn, from };
  return m;
}
