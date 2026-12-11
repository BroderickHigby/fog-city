import { crossingBlend } from './soma-streets/crossing.mjs';
import { createCabInterior } from './cab-interior.js';
import { createOccupants } from './occupants/index.js';
import { stepAirLift } from './cablecar-jump/air-lift.mjs';
import { createBoarding } from './boarding/index.js';
import { createDriverDoor } from './driver-door/index.js';
import { createTaxiLighting } from './taxi-lighting/index.js';
import { CITY_ASSET_ROOT } from './asset-root.mjs';
import { wheelSteer, wheelRollSpeed } from './tire-feedback.mjs';
import { wheelTravel } from './driving-pose.mjs';
import { finishGlass } from './cab-glass.js';
import { patchLens } from './taxi-lighting/lens.js';
import { registerSpot } from './air-perf/light-balance.js'; // (air-perf 4: a fixed count of spot lights)
import openCabUrl from './assets/cab/cab-cross-open.glb?url';
import cabUrl from './assets/cab/cab.glb?url';
import * as T from 'three';
import { createGltfLoader } from '../src/render/gltf-loader.ts';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import reflectionUrl from './assets/urban_street_01_1k.hdr?url';
import contactShadowUrl from './assets/cab/cab-contact-shadow.png?url';

// The reflection map (equirectangular HDR) behind the cab's paint, glass and chrome. To drop in a sharper
// one, change the import above, for example to './assets/venice_sunset_2k.hdr?url' (Poly Haven, CC0).
export const REFLECTION_HDR_URL = reflectionUrl;

export async function addReflection(renderer, url = REFLECTION_HDR_URL) {
  const hdr = await new HDRLoader().loadAsync(url);
  const generator = new T.PMREMGenerator(renderer),
    env = generator.fromEquirectangular(hdr);

  hdr.dispose();
  generator.dispose();
  return env;
}
function taxiSign() {
  // Taper the diffuser toward its crown while retaining the six labeled faces.
  const housing = new T.BoxGeometry(0.68, 0.16, 0.22);
  const vertices = housing.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    if (vertices.getY(i) > 0) {
      vertices.setX(i, vertices.getX(i) * 0.91);
      vertices.setZ(i, vertices.getZ(i) * 0.72);
    }
  }
  housing.computeVertexNormals();
  const sign = new T.Mesh(housing);
  const plinth = new T.Mesh(
    new T.BoxGeometry(0.63, 0.037, 0.19),
    new T.MeshStandardMaterial({ color: 0x26292b, roughness: 0.5 }),
  );
  plinth.position.y = -0.095;
  sign.add(plinth);
  return sign;
}
// Drivable sports cars (assets/cab/<id>.glb). Each follows the two-seat cab-open contract and
// carries extras.drive; these are the numbers vehicle.js otherwise holds for the taxi:
// head lamp bulb centres and beam per side, chase-camera rig and bonnet-camera eye height.
export const SPORTS_RIDES = {
  'riptide-spider': {
    name: 'Riptide Spider',
    url: new URL('./assets/cab/riptide-spider.glb', import.meta.url).href,
    bulbs: [[0.48, 0.55, -2.14], [0.63, 0.575, -2.00]], beam: [0.56, 0.56, -2.08],
    chase: { boom: 0.9, rise: 0.7, aim: 1.0 }, eye: 1.08,
  },
  'longshore-roadster': {
    name: 'Longshore GT Roadster',
    url: new URL('./assets/cab/longshore-roadster.glb', import.meta.url).href,
    bulbs: [[0.552, 0.681, -1.857], [0.674, 0.675, -1.792]], beam: [0.613, 0.678, -1.83],
    chase: { boom: 0.92, rise: 0.74, aim: 1.05 }, eye: 1.14,
  },
};
function contactShadow(anisotropy) {
  // Car-shaped soft shadow: the cab's footprint seen from above, blurred (grey = alpha, image top = front).
  // Made by assets/cab/make-contact-shadow.mjs from cab-cross-open.glb.
  const alphaMap = new T.TextureLoader().load(contactShadowUrl);
  alphaMap.anisotropy = anisotropy;
  const mesh = new T.Mesh(
    new T.PlaneGeometry(3.1, 5.9),
    new T.MeshBasicMaterial({
      color: 0x000000,
      alphaMap,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}
export async function createCab(scene, renderer, convertible = true, rideId = null) {
  const ride = SPORTS_RIDES[rideId] ?? null;
  if (ride) convertible = true;
  const chassis = new T.Group(),
    body = new T.Group();
  scene.add(chassis);
  chassis.add(body);
  const model = (await createGltfLoader(renderer).loadAsync(ride?.url ?? (convertible ? openCabUrl : cabUrl))).scene;
  body.add(model);
  const cabNode = model.getObjectByName('cab');
  const cabin = cabNode.userData.cabin;
  const interiorFrame = new T.Group();
  if (cabin.driverOffset) interiorFrame.position.fromArray(cabin.driverOffset);
  body.add(interiorFrame);
  // Gauge and meter planes come from the model when it carries cab.extras.displays (model frame).
  const interior = createCabInterior(interiorFrame, cabNode.userData.displays, interiorFrame.position);
  // The cluster and taxi meter displays sit where the taxi dashboard is.
  if (ride) interiorFrame.visible = false;
  const occupants = createOccupants({ assetRoot: CITY_ASSET_ROOT, renderer, cabin });
  let airLift = null;
  body.add(occupants.group);
  const door = model.getObjectByName(cabin.frontRight ? 'door_FR' : 'door_RR');
  // The fare getting in and out at the curb, on the occupants' own rider body (waterfront/boarding).
  const boarding = createBoarding({ occupants, door });
  // The driver getting out to walk and back in, through a hinged front door (waterfront/driver-door).
  const driverDoor = createDriverDoor({ occupants, model, cabin });
  const steeringWheel = model.getObjectByName('steering_wheel');
  const headlights = [];
  const reflections = new Map();
  let reflectionStrength = 1, targetReflectionStrength = 1;
  function setReflectionStrength(value) {
    reflectionStrength = value;
    for (const [material, intensity] of reflections) material.envMapIntensity = intensity * value;
  }
  const paints = [];
  // Lamp points come from the model when it carries them (cab.extras.lampPoints, right side, model frame).
  // The old numbers are the fallback, so a cab without them still works. A sports car brings its own.
  const lampPoints = (!ride && convertible && cabNode.userData.lampPoints) || {};
  const headBulbs = ride ? ride.bulbs.map(([x, y, z]) => [x, y, z, 0.030]) : lampPoints.headBulbs ?? (convertible
    ? [[0.557, 0.716, -2.28, 0.030], [0.653, 0.739, -2.23, 0.030]]
    : [[0.545, 0.694, -2.254, 0.030], [0.695, 0.708, -2.254, 0.030]]);
  const lampCenters = [-1, 1].flatMap(side => headBulbs.map(([x, y, z, r]) => new T.Vector4(side * x, y, z, r)));
  // Sharp textures at the grazing angles the chase camera sees the sides and deck from.
  const anisotropy = renderer?.capabilities?.getMaxAnisotropy?.() ?? 1;
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const material = o.material;
    for (const value of Object.values(material)) if (value?.isTexture) value.anisotropy = anisotropy;
    if (material.name === 'glass' || material.name === 'rear_lens_cover') o.castShadow = false;
    if (material.name === 'rear_lens_cover') material.depthWrite = false;
    if (material.name === 'light_headlight') {
      material.color.setRGB(0.46, 0.48, 0.50);
      material.metalness = 0.48;
      material.roughness = 0.16;
      headlights.push({ material, optics: patchLens(material, 'head', { bulbs: lampCenters }) });
    }
    if (material.name === 'paint') {
      paints.push(material);
      material.metalness = 0.16;
      material.roughness = 0.29;
      material.clearcoat = 0.87;
      material.clearcoatRoughness = 0.12;
    }
    if (material.name === 'glass') finishGlass(material, convertible);
  });
  const shell = model.getObjectByName('body');
  const roof = new T.Box3().setFromObject(shell).max.y;
  const sign = convertible ? null : taxiSign();
  if (sign) {
    sign.position.set(0, roof + 0.108, 0.26);
    body.add(sign);
  }
  // Tail, stop, high-mounted stop and reverse lamps, the roof light and fleet numbers.
  const lighting = createTaxiLighting({ model, body, sign, occupants });
  const wheels = ['FL', 'FR', 'RL', 'RR'].map((name) => {
    const wheel = model.getObjectByName('wheel_' + name),
      pivot = new T.Group();
    pivot.position.copy(wheel.position);
    body.add(pivot);
    pivot.add(wheel);
    wheel.position.set(0, 0, 0);
    const radius = ride ? wheel.userData.radius ?? 0.34 : 0.34;
    return { wheel, pivot, radius, rest: pivot.position.clone() };
  });
  const beams = [-1, 1].map(side => {
    // (owner, 2026-12-04: "you also should have brighter headlights". The beams reached 40 m and fell off with the
    // square of the distance: a hot patch at the bumper and nothing at 20 m. Now 90 m, wider, aimed further down
    // the road, and falling off slowly (decay 0.9), so the road is lit evenly to where the driver is looking.)
    const beam = new T.SpotLight(0xffe6c4, 0, 90, 0.42, 0.7, 0.9);
    const [x, y, z] = ride?.beam ?? lampPoints.headBeam ?? [0.628, 0.708, -2.26];
    beam.position.set(side * x, y, z);
    beam.target.position.set(side * 1.3, 0.2, -30);
    body.add(beam, beam.target);
    return registerSpot(beam);
  });
  // A sports car's dark lamps (beams, rear spill) are not among the scene's lights: showing the
  // car by day then changes no light count, so no material in the scene needs a new program.
  const rideLights = [];
  if (ride) chassis.traverse(o => { if (o.isLight) rideLights.push(o); });
  const dimLights = () => { for (const light of rideLights) light.visible = light.intensity > 0; };
  const anchor = new T.Vector3();
  const shadow = contactShadow(anisotropy);
  scene.add(shadow);
  // Warm-up of a hidden ride view (main.js calls before() and after() round the frame's draw): its
  // meshes join the draw at pin-point size, a few materials each frame, so the programs link and
  // the textures upload before the first frame the player sees the car in.
  const warmth = { groups: null, at: 0, saved: null, lit: false };
  const warm = {
    /** Every material has been in one draw. */
    get done() { return warmth.groups !== null && warmth.at >= warmth.groups.length; },
    /** The lamps are on and the scene has not yet been drawn with their two beams among its lights. */
    get lightsDue() { return !warmth.lit && rideLights.some(light => light.intensity > 0); },
    /** `lights`: this frame may also count the beams among the scene's lights (one more program set for every material in view). */
    before(count = 2, lights = false) {
      if (chassis.visible) { warmth.groups ??= []; warmth.at = warmth.groups.length; warmth.lit = true; return; }
      if (!warmth.groups) {
        const by = new Map();
        chassis.traverse(o => { if (o.isMesh) for (const material of [o.material].flat()) by.set(material, [...(by.get(material) ?? []), o]); });
        warmth.groups = [...by.values()];
      }
      dimLights();
      const batch = new Set(warmth.groups.slice(warmth.at, warmth.at + count).flat());
      warmth.at = Math.min(warmth.groups.length, warmth.at + count);
      const saved = warmth.saved = [];
      chassis.traverse(o => {
        saved.push([o, o.visible, o.frustumCulled, o.intensity]);
        if (o.isLight) { if (lights && o.visible) { o.intensity = 0; warmth.lit = true; } else o.visible = false; }
        else if (o.isMesh) { o.visible = batch.has(o); o.frustumCulled = false; }
        else o.visible = true;
      });
      chassis.scale.setScalar(1e-4);
    },
    after() {
      if (!warmth.saved) return;
      for (const [o, visible, culled, intensity] of warmth.saved) { o.visible = visible; o.frustumCulled = culled; if (o.isLight) o.intensity = intensity; }
      warmth.saved = null;
      chassis.scale.setScalar(1);
      chassis.updateMatrixWorld(true);
    },
  };
  return {
    occupants,
    warm,
    // The sprung body group and the cabin contract (waterfront/driver-takeover seats a civilian with them).
    body,
    cabin,
    ride,
    drive: model.getObjectByName('cab').userData.drive ?? null,
    setPaint(color) { for (const material of paints) material.color.set(color); },
    setVisible(visible) { chassis.visible = shadow.visible = visible; },
    vaultEntry: Boolean(cabin.frontRight),
    vaultExit: cabin.bodyStyle === 'convertible' || Boolean(cabin.frontRight),
    interior,
    boarding,
    driverDoor,
    boardPoint: door?.userData.boardPoint,
    reflectionExclusions: [chassis, shadow],
    setVisible(visible) { chassis.visible=visible; if(!visible)shadow.visible=false; },
    lighting,
    setWeather(id, weather = id, { instant = false } = {}) {
      lighting.setWeather(id);
      targetReflectionStrength = weather === 'night' ? .16 : 1;
      if (instant) setReflectionStrength(targetReflectionStrength);
      const beamIntensity = weather === 'night' ? 44 : id === 'clear' ? 0 : id === 'fog' ? 18 : 24;
      for (const beam of beams) beam.intensity = beamIntensity;
      dimLights();
      for (const { material, optics } of headlights) {
        material.emissiveIntensity = id === 'clear' ? 0 : 0.65;
        optics.uCore.value = id === 'clear' ? 0 : 1.4;
      }
    },
    setReflection(env) {
      if (!env) return;
      chassis.traverse((o) => {
        if (o.isMesh && ['paint', 'glass', 'brightwork', 'rim', 'rear_lens_cover'].includes(o.material.name)) {
          o.material.envMap = env.texture;
          const intensity = o.material.name === 'glass' ? 0.9 : o.material.name === 'paint' ? 0.81 : 0.95;
          reflections.set(o.material, intensity);
          o.material.envMapIntensity = intensity * reflectionStrength;
          o.material.needsUpdate = true;
        }
      });
    },
    update(c, susp, dt, brake, doorFraction, landingPlane) {
      if (reflectionStrength !== targetReflectionStrength) {
        const next = T.MathUtils.damp(reflectionStrength, targetReflectionStrength, 3.1, dt);
        setReflectionStrength(Math.abs(next-targetReflectionStrength) < .001 ? targetReflectionStrength : next);
      }
      const crossingDrop=.172*crossingBlend(c.x,c.z);
      chassis.position.set(c.x, c.y + 0.205 - crossingDrop, c.z);
      chassis.rotation.order = 'YXZ';
      chassis.rotation.set(c.pitch, -c.heading, -c.roll, 'YXZ');
      body.position.y = susp.offset;
      body.rotation.set(susp.pitch, 0, susp.roll);
      body.updateMatrix();
      wheels.forEach(({ wheel, pivot, radius, rest }, i) => {
        const archHeight = anchor.copy(rest).applyMatrix4(body.matrix).y;
        pivot.position.y = rest.y + wheelTravel(rest.y + susp.wheels[i], archHeight, body.matrix.elements[5]);
        const angle = wheelSteer(c.steer, i);
        pivot.rotation.y = -angle;
        wheel.rotation.x -= (wheelRollSpeed(c, i, angle) * dt) / radius;
      });
      if (door) door.rotation.y = door.userData.openAngle * doorFraction;
      driverDoor.poseDoors(door, doorFraction);
      airLift = stepAirLift(airLift, c.grounded !== false, dt); occupants.setDriverLift(airLift.y); // (the driver floats up in big air)
      if (steeringWheel) steeringWheel.rotation.z = steeringWheel.userData.radPerSteer * c.steer;
      lighting.update(c, brake, dt);
      dimLights();
      const gap = landingPlane ? Math.max(0,c.y-landingPlane.h) : 0;
      shadow.visible = c.grounded !== false || Boolean(landingPlane);
      shadow.material.opacity = 1 / (1 + .55 * gap);
      shadow.scale.setScalar(1 + Math.min(4,gap) * .09);
      shadow.position.set(c.x, (landingPlane?.h ?? c.y) + .262 - crossingDrop, c.z);
      if (landingPlane) {
        shadow.rotation.set(Math.atan(landingPlane.slopeF), -c.heading, Math.atan(landingPlane.slopeR), 'YXZ');
      } else shadow.quaternion.copy(chassis.quaternion);
      shadow.rotateX(-Math.PI / 2);
    },
  };
}
