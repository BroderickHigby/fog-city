import { fitPlate } from './car-finish/california-plate.js';
import { PIPES } from './car-finish/exhaust-fire.js';
import { placeVehicle } from './vehicle-ground.mjs';
import { crossingBlend } from './soma-streets/crossing.mjs';
import { createCabInterior } from './cab-interior.js';
import { createOccupants } from './occupants/index.js';
import { stepAirLift } from './cablecar-jump/air-lift.mjs';
import { createBoarding, readDoorMove } from './boarding/index.js';
import { createDriverDoor } from './driver-door/index.js';
import { floorMats } from './car-finish/floor-mats.js';
import { createTaxiLighting } from './taxi-lighting/index.js';
import { CITY_ASSET_ROOT } from './asset-root.mjs';
import { wheelSteer, wheelRollSpeed } from './tire-feedback.mjs';
import { placeCabShadow, thrownHeight, SHADOW_WIDTH, SHADOW_LENGTH } from './cab-shadow.mjs';
import { wheelTravel } from './driving-pose.mjs';
import { finishGlass } from './cab-glass.js';
import { SCUFFS, scuffUniforms, streetShine } from './car-finish/street-shine.js';
import { liveryPaint, setLivery } from './car-finish/livery.js';
import { createScuffs } from './car-finish/scuffs.mjs';
import { createDents } from './wrecks/dents.mjs';
import { dentPaint, dentUniforms, setDents } from './wrecks/dent-shader.js';
import { fitHeadlight } from './taxi-lighting/lens.js';
import { setShadeWeather, skyShadeOn, skyShadeQuad } from './car-finish/sky-shade.mjs';
import { headPools, setOwnPool, setPoolWeather } from './night-lights/head-pools.mjs';
import { registerSpot } from './air-perf/light-balance.js'; // (air-perf 4: a fixed count of spot lights)
import { loadCabModel, upgradeCabMaps } from './load-time/cab-detail.js';
import openCabUrl from './assets/cab/cab-cross-open-web.glb?url';
import cabUrl from './assets/cab/cab.glb?url';
import * as T from 'three';
import { createGltfLoader } from '../src/render/gltf-loader.ts';
import { streetReflection } from './load-time/street-mirror.mjs';
import reflectionUrl from './phone-race/looks/reflection.webp?url';
import contactShadowUrl from './assets/cab/cab-contact-shadow.png?url';

// Poly Haven (CC0) street lighting for the cab's paint, glass and chrome: assets/urban_street_01_512.hdr in a third of its
// size (load-time/street-mirror.mjs).
// Average in linear HDR before PMREM filtering. Rebuild in assets/ with ImageMagick HDRI, then run
// scripts/assets/phone-reflection.py: magick urban_street_01_1k.hdr -scale 512x256 -strip urban_street_01_512.hdr
export const REFLECTION_URL = reflectionUrl;
export const addReflection = (renderer) => streetReflection(renderer, REFLECTION_URL);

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
  // The player's own two-seater (player-car.mjs; built by assets/cab/foschia/).
  'foschia-spider': {
    name: 'Foschia Spider',
    url: new URL('./assets/cab/foschia-spider.glb', import.meta.url).href,
    // Its driver as a still figure (assets/cab/foschia/phone-driver.mjs), a tenth of the bytes: at the wheel until the one who moves is in.
    stillDriver: new URL('./assets/cab/foschia-driver.glb', import.meta.url).href,
    bulbs: [[0.48, 0.55, -2.14], [0.63, 0.575, -2.00]], beam: [0.56, 0.56, -2.08],
    chase: { boom: 0.9, rise: 0.7, aim: 1.0 }, eye: 1.08,
    shade: { width: 1.92, length: 4.5, ahead: .21 }, headTop: 1.45,
    // The road's light on the parts near it, which the scene's lights do not carry: without it the tail under the bumper is one black mass.
    lift: { carbon: 5, tyre: 6, underbody: 2, rim: 2.4 }, // (rim: gunmetal spokes as in the target picture, not a black disc in shade)
    floor: true, // (carpet and mats: car-finish/floor-mats.js)
    dayTail: 1.5, // (the light bar across the back is lit by day too)
    dayHead: { shine: 2.2, core: 1.4 }, // (and the light strips at the front, as in the target picture)
    // Only the clear coat mirrors the sky, and the high sky weakly: with the paint under it as a second mirror, a
    // milky white lay over the whole car and the deep orange looked pink. `street`: see car-finish/street-shine.js.
    paint: { finish: { specularIntensity: 0, metalness: .3, clearcoat: 1, clearcoatRoughness: .04 }, street: [4.6, .35, 1.7, .95] },
  },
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
/** How much of the taxi's own sky picture its paint shows. That picture is as bright as by day, so in a low sun the
 *  side in the shade looked lit by a flat lamp while the cars around it were dark. */
export const SKY_LEVEL = Object.freeze({ night: .16, 'blue-hour': .3, dusk: .28, golden: .6, morning: .8 });
/** `size`: a sports car's own { width, length, ahead } (m; ahead: how far its middle is in front of the axles' middle). */
function contactShadow(anisotropy, size = null) {
  if (skyShadeOn) {
    // (with the taxi's length the shade of the shorter sports car stood out behind it as a black strip)
    const quad = skyShadeQuad(size?.width ?? 1.94, size?.length ?? 4.84), group = new T.Group();
    quad.rotation.x = 0;
    quad.position.y = size?.ahead ?? 0; // (placeCabShadow lays the group flat: its +y is ahead)
    group.add(quad);
    group.material = quad.material;
    return group;
  }
  // Car-shaped soft shadow: the cab's footprint seen from above, blurred (grey = alpha, image top = front).
  // Made by assets/cab/make-contact-shadow.mjs from cab-cross-open.glb.
  const alphaMap = new T.TextureLoader().load(contactShadowUrl);
  alphaMap.anisotropy = anisotropy;
  const mesh = new T.Mesh(
    new T.PlaneGeometry(SHADOW_WIDTH, SHADOW_LENGTH),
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
export async function createCab(scene, renderer, convertible = true, rideId = null, vehicleSurface = null, openingPack = null) {
  const ride = SPORTS_RIDES[rideId] ?? null;
  if (ride) convertible = true;
  const chassis = new T.Group(),
    body = new T.Group();
  scene.add(chassis);
  chassis.add(body);
  const url = ride?.url ?? (convertible ? openCabUrl : cabUrl);
  const still = ride?.stillDriver ? createGltfLoader(renderer).loadAsync(ride.stillDriver).then((g) => g.scene, () => null) : null;
  const { scene: model, maps } = await loadCabModel(createGltfLoader(renderer), url, openingPack);
  body.add(model);
  if (ride?.floor) body.add(floorMats());
  const cabNode = model.getObjectByName('cab');
  const cabin = cabNode.userData.cabin;
  const interiorFrame = new T.Group();
  if (cabin.driverOffset) interiorFrame.position.fromArray(cabin.driverOffset);
  body.add(interiorFrame);
  // Gauge and meter planes come from the model when it carries cab.extras.displays (model frame).
  const interior = createCabInterior(interiorFrame, cabNode.userData.displays, interiorFrame.position);
  // The cluster and taxi meter displays sit where the taxi dashboard is.
  if (ride) interiorFrame.visible = false;
  const occupants = createOccupants({ assetRoot: CITY_ASSET_ROOT, renderer, cabin, headTop: ride?.headTop, still: await still });
  let airLift = null;
  body.add(occupants.group);
  const door = model.getObjectByName(cabin.frontRight ? 'door_FR' : 'door_RR');
  // The fare getting in and out at the curb, on the occupants' own rider body (waterfront/boarding).
  const doorMove = readDoorMove(model, cabin);
  const boarding = createBoarding({ occupants, door, move: doorMove });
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
  let livery = null, rival = false;
  // Marks a hit leaves in the paint (car-finish/scuffs.mjs; race/index.js adds them), read by the paint's shader.
  body.userData.paintColor = () => paints[0]?.color ?? null; // (the flakes a hit knocks off: car-finish/bits-view.js)
  body.userData.pipes = PIPES[rideId] ?? null; // (where the boost's fire comes out: car-finish/exhaust-fire.js)
  const scuffs = body.userData.scuffs = createScuffs(SCUFFS), scuffed = scuffUniforms();
  // Bent metal from a big crash (wrecks/ adds it).
  const dents = body.userData.dents = createDents(), dented = dentUniforms();
  // Lamp points come from the model when it carries them (cab.extras.lampPoints, right side, model frame).
  // The old numbers are the fallback, so a cab without them still works. A sports car brings its own.
  const lampPoints = (!ride && convertible && cabNode.userData.lampPoints) || {};
  const headBulbs = ride ? ride.bulbs.map(([x, y, z]) => [x, y, z, 0.030]) : lampPoints.headBulbs ?? (convertible
    ? [[0.557, 0.716, -2.28, 0.030], [0.653, 0.739, -2.23, 0.030]]
    : [[0.545, 0.694, -2.254, 0.030], [0.695, 0.708, -2.254, 0.030]]);
  const led = Boolean(lampPoints.headBulbs);
  // Sharp textures at the grazing angles the chase camera sees the sides and deck from.
  const anisotropy = renderer?.capabilities?.getMaxAnisotropy?.() ?? 1;
  const lifted = new Set();
  let plate = null; // (the sports cars' plate is a mesh of its own: car-finish/california-plate.js)
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const material = o.material;
    for (const value of Object.values(material)) if (value?.isTexture) value.anisotropy = anisotropy;
    if (material.name === 'glass' || material.name === 'rear_lens_cover') o.castShadow = false;
    if (material.name === 'rear_lens_cover') material.depthWrite = false;
    if (material.name === 'light_headlight') {
      headlights.push({ material, optics: fitHeadlight(material, headBulbs, led) });
    }
    if (material.name === 'paint') {
      paints.push(material);
      material.metalness = 0.16;
      material.roughness = 0.29;
      material.clearcoat = 0.87;
      material.clearcoatRoughness = 0.12;
      if (ride?.paint) Object.assign(material, ride.paint.finish);
      body.userData.paintColor = () => (material.map ? (ride ? '#d9531c' : '#eceae4') : '#' + material.color.getHexString()); // (for the parts that fly off)
      dentPaint(material, dented);
      streetShine(material, scuffed, ride?.paint?.street);
    }
    if (material.name === 'glass') finishGlass(material, convertible);
    if (material.name === 'plate') plate = fitPlate(o, 'FOG CITY', anisotropy);
    // (the lower bumper and the floor were so black that the tires beside them did not show)
    // (only the taxi draws this trim from a picture on a white base: the supercar's black is the color itself)
    if (material.name === 'trim_black') material.color.multiplyScalar(material.map ? 2.4 : 1.4);
    if (material.name === 'underbody') material.color.multiplyScalar(1.6);
    if (ride?.lift?.[material.name] && !lifted.has(material)) { lifted.add(material); material.color.multiplyScalar(ride.lift[material.name]); }
  });
  const shell = model.getObjectByName('body');
  const roof = new T.Box3().setFromObject(shell).max.y;
  const sign = convertible ? null : taxiSign();
  if (sign) {
    sign.position.set(0, roof + 0.108, 0.26);
    body.add(sign);
  }
  // Tail, stop, high-mounted stop and reverse lamps, the roof light and fleet numbers.
  const lighting = createTaxiLighting({ model, body, sign, occupants, dayTail: ride?.dayTail });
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
  // What bends in a crash and what a wreck can lose (wrecks/index.js).
  body.userData.wreckage = { model, wheels: wheels.map((w) => w.pivot), doors: ['door_FL', 'door_FR', 'door_RL', 'door_RR'].map((name) => model.getObjectByName(name)).filter(Boolean) };
  const beams = [-1, 1].map(side => {
    // (owner, 2026-12-04: "you also should have brighter headlights". The beams reached 40 m and fell off with the
    // square of the distance: a hot patch at the bumper and nothing at 20 m. Now 90 m, wider, aimed further down
    // the road, and falling off slowly (decay 0.9), so the road is lit evenly to where the driver is looking.)
    const beam = new T.SpotLight(led ? 0xf0f6ff : 0xffe6c4, 0, 90, 0.42, 0.7, 0.9);
    const [x, y, z] = ride?.beam ?? lampPoints.headBeam ?? [0.628, 0.708, -2.26];
    beam.position.set(side * x, y, z);
    beam.target.position.set(side * 1.3, 0.2, -30);
    body.add(beam, beam.target);
    return registerSpot(beam);
  });
  const lampAt = new T.Vector3(), lampWay = new T.Vector3();
  // A sports car's dark lamps (beams, rear spill) are not among the scene's lights: showing the
  // car by day then changes no light count, so no material in the scene needs a new program.
  const rideLights = [];
  if (ride) chassis.traverse(o => { if (o.isLight) rideLights.push(o); });
  const dimLights = () => { for (const light of rideLights) light.visible = light.intensity > 0; };
  const anchor = new T.Vector3();
  const shadow = contactShadow(anisotropy, ride?.shade);
  scene.add(shadow);
  // Warm-up of a hidden ride view (main.js calls before() and after() round the frame's draw): its
  // meshes join the draw at pin-point size, a few materials each frame, so the programs link and
  // the textures upload before the first frame the player sees the car in.
  const warmth = { groups: null, at: 0, saved: null, lit: false };
  const warm = {
    /** The car is shown but stands out of the camera's view (the start menu): it is warmed up as a hidden one is. */
    outOfView: false,
    /** Every material has been in one draw. */
    get done() { return warmth.groups !== null && warmth.at >= warmth.groups.length; },
    /** The lamps are on and the scene has not yet been drawn with their two beams among its lights. */
    get lightsDue() { return !warmth.lit && rideLights.some(light => light.intensity > 0); },
    /** `lights`: this frame may also count the beams among the scene's lights (one more program set for every material in view). */
    before(count = 2, lights = false) {
      if (chassis.visible && !warm.outOfView) { warmth.groups ??= []; warmth.at = warmth.groups.length; warmth.lit = true; return; }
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
  if (maps) upgradeCabMaps(body, maps).catch(error => console.warn('Cab detail unavailable', error));
  return {
    occupants,
    warm,
    // The sprung body group and the cabin contract (waterfront/driver-takeover seats a civilian with them).
    body,
    cabin,
    ride,
    /** No roof: a driver in a hurry goes over the side (waterfront/bail). */
    open: convertible,
    drive: model.getObjectByName('cab').userData.drive ?? null,
    setPaint(color) { for (const material of paints) material.color.set(color); },
    /** The number and stripes of a race driver ('race:dax'), or null for plain paint (car-finish/livery.js). */
    setLivery(key) {
      livery = key;
      for (const material of paints) setLivery(key ? liveryPaint(material, { model: rideId ?? 'taxi-sedan', toCar: scuffed.fcToCar.value, world: true }) : material, key);
    },
    /** The next update() is of a rival's car: its headlamps leave the place of the player's own on the road alone (race/race-lamps.js lights them). */
    setRival() { rival = true; },
    setVisible(visible) { chassis.visible = shadow.visible = visible; },
    /** How the fare gets in and out of this car (boarding/door-move.mjs); null for the roofed sedan. */
    doorMove,
    interior,
    boarding,
    driverDoor,
    boardPoint: door?.userData.boardPoint,
    reflectionExclusions: [chassis, shadow],
    setVisible(visible) { chassis.visible=visible; if(!visible)shadow.visible=false; },
    lighting,
    setWeather(id, weather = id, { instant = false } = {}) {
      lighting.setWeather(weather === 'night' ? 'night' : id);
      setPoolWeather(weather);
      plate?.setWeather(weather);
      setShadeWeather(weather);
      targetReflectionStrength = SKY_LEVEL[weather] ?? 1;
      if (instant) setReflectionStrength(targetReflectionStrength);
      const beamIntensity = weather === 'night' ? 44 : id === 'clear' ? 0 : id === 'fog' ? 18 : 24;
      for (const beam of beams) beam.intensity = beamIntensity;
      dimLights();
      for (const { material, optics } of headlights) {
        material.emissiveIntensity = id === 'clear' ? ride?.dayHead?.shine ?? 0 : 0.65;
        optics.uCore.value = id === 'clear' ? ride?.dayHead?.core ?? 0 : 1.4;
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
      const pose = placeVehicle(chassis, body, c, susp, landingPlane ? null : vehicleSurface, .205 - crossingDrop);
      body.updateMatrix();
      wheels.forEach(({ wheel, pivot, radius, rest }, i) => {
        const archHeight = anchor.copy(rest).applyMatrix4(body.matrix).y;
        pivot.position.y = rest.y + wheelTravel(rest.y + pose.wheels[i], archHeight, body.matrix.elements[5]);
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
      if (headPools.level && chassis.visible && !rival) {
        body.updateWorldMatrix(true, false);
        setOwnPool(lampAt.set(0, beams[0].position.y, beams[0].position.z).applyMatrix4(body.matrixWorld), lampWay.set(0, 0, -1).transformDirection(body.matrixWorld));
      }
      if (scuffs.list.length || livery) {
        body.updateWorldMatrix(true, false);
        scuffed.fcToCar.value.copy(body.matrixWorld).invert();
      }
      rival = false;
      scuffed.fcScuff.value.forEach((v, i) => { const k = scuffs.list[i]; if (k) v.set(k.x, k.y, k.z, k.w); else v.w = 0; });
      setDents(dented, dents, body);
      placeCabShadow(shadow, chassis, c, crossingDrop, landingPlane, vehicleSurface?.deckAt, vehicleSurface?.drawLift, thrownHeight(susp));
    },
  };
}
