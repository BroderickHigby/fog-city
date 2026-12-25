// Getting into any vehicle, render side: the driven view of a street family car (its near
// model), the streetcar seat (nothing to draw: the streetcar draws itself), the marker over the
// door F would use, the prompt at the bottom centre, the one-time hint, the streetcar's bell and
// the driver of a taken traffic car walking off. Rules are in rules.mjs.
import * as T from 'three';
import { EV_BASES } from '../fleet-tiers.mjs';
import { refineFamily } from '../taxi-lighting/fleet.js';
import { FLEET_EMISSIVE, fleetTargets, stopTail } from '../taxi-lighting/conditions.mjs';
import { relens } from '../taxi-lighting/lens.js';
import { wheelRollSpeed, wheelSteer } from '../tire-feedback.mjs';
import { fleetPaint } from '../taxi-lighting/fleet-materials.js';
import { placeVehicle } from '../vehicle-ground.mjs';
import { thrownHeight } from '../cab-shadow.mjs';
import { vehicleFamilyTiers } from '../family-models.js';
import { skyShadeOn, skyShadeQuad } from '../car-finish/sky-shade.mjs';
import { familyDrive, familyName } from './rules.mjs';

export * from './rules.mjs';

/** A door module that never plays: a street family model has no door or seat data. */
const inertDoor = Object.freeze({
  active: false, kind: null,
  plan() { return null; }, start() { return false; }, setAlpha() {}, update() {}, setReach() {},
  cancel() {}, info() { return null; }, camera() { return null; }, kick(s) { return s; },
});
const inertOccupants = Object.freeze({ ready: Promise.resolve(), info() { return { seated: false }; }, update() {} });
const coldWarm = Object.freeze({ done: true, lightsDue: false, before() {}, after() {} });

/**
 * The driven view of a parked or traffic car of a street family: its near model, its paint, no
 * cabin and no seated driver (the model has none). Same calls as vehicle.js createCab uses in
 * main.js's riding block.
 */
export async function createFamilyRideView(scene, model, vehicleSurface) {
  const { near } = await vehicleFamilyTiers(model.id);
  const electric = EV_BASES.has(model.id);
  if (electric) refineFamily(near, model, scene.environment);
  const chassis = new T.Group(), body = new T.Group();
  chassis.name = 'any-car:' + model.id;
  chassis.add(body);
  const root = near.clone(true);
  root.position.set(0, 0, 0);
  root.rotation.set(0, 0, 0);
  body.add(root);
  const paints = [], lights = [];
  const wheels = electric ? ['FL', 'FR', 'RL', 'RR'].map(k => root.getObjectByName('wheel_' + k)) : [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = !o.material.transparent;
    o.receiveShadow = true;
    const role = o.material.userData.fcRole;
    if (electric && (role === 'head' || role === 'tail')) {
      // A player's brakes must not light every parked copy of the EV.
      const mat = o.material = o.material.clone();
      lights.push({ role, mat, lens: relens(mat) });
    }
    if (o.material.name === 'paint') {
      o.material = fleetPaint(o.material);
      paints.push(o.material);
    }
  });
  const shade = skyShadeOn ? skyShadeQuad(model.bodyWidthM, model.lengthM) : null;
  if (shade) {
    shade.position.y = .015;
    chassis.add(shade);
  }
  chassis.visible = false;
  scene.add(chassis);
  const drive = familyDrive(model);
  return {
    family: true,
    ride: { name: familyName(model.id), chase: drive.chase, eye: drive.eye },
    drive,
    body,
    cabin: null,
    occupants: inertOccupants,
    driverDoor: inertDoor,
    warm: coldWarm,
    reflectionExclusions: [chassis],
    setPaint(color) { if (color) for (const m of paints) m.color.set(color); },
    setVisible(visible) { chassis.visible = visible; },
    setReflection() {},
    setWeather() {},
    update(c, susp, dt = 0, braking = false) {
      if (electric) {
        wheels.forEach((wheel, i) => {
          const steer = wheelSteer(c.steer, i);
          wheel.rotation.order = 'YXZ';
          wheel.rotation.y = -steer;
          wheel.rotation.x -= wheelRollSpeed(c, i, steer) * dt / model.wheelRadiusM;
        });
        const { head, tail, brake } = fleetTargets({ speed: c.speed, braking });
        for (const light of lights) {
          light.mat.emissiveIntensity = light.role === 'head' ? head * FLEET_EMISSIVE.head
            : stopTail(tail, brake, FLEET_EMISSIVE.tail, FLEET_EMISSIVE.brake);
          if (light.role === 'tail' && light.lens) light.lens.uCore.value = brake;
        }
      }
      placeVehicle(chassis, body, c, susp, vehicleSurface);
      if (shade) {
        const up = thrownHeight(susp);
        shade.visible = c.grounded !== false;
        shade.material.opacity = 1 / (1 + .55 * up);
        shade.material.userData.lift.value = up;
      }
    },
    dispose() { scene.remove(chassis); },
  };
}

/** The streetcar or cable car place: the car draws itself (and the player on a cable car), so this view draws nothing. */
export function createTramView(id, system = 'street') {
  const cable = system === 'cable';
  return {
    tram: true,
    ride: cable ? { name: 'cable car', chase: { boom: 2.2, rise: 1.85, aim: 2.9 }, eye: 2.1 } : { name: 'streetcar', chase: { boom: 2.35, rise: 1.75, aim: 3.1 }, eye: 2.55 },
    drive: { grip: 1, power: 0 },
    body: null, cabin: null, occupants: inertOccupants, driverDoor: inertDoor, warm: coldWarm,
    reflectionExclusions: [],
    id,
    setPaint() {}, setVisible() {}, setReflection() {}, setWeather() {}, update() {},
  };
}

/** A soft ring on the ground and a bobbing chevron over the door F would use. */
export function createTargetMarker(scene) {
  const group = new T.Group();
  group.name = 'any-car:marker';
  const color = new T.Color('#ffd479');
  const ring = new T.Mesh(new T.RingGeometry(0.34, 0.46, 40),
    new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false, side: T.DoubleSide, fog: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 3;
  const chevron = new T.Mesh(new T.ConeGeometry(0.16, 0.3, 4),
    new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, fog: false }));
  chevron.rotation.x = Math.PI;
  chevron.renderOrder = 3;
  group.add(ring, chevron);
  group.visible = false;
  scene.add(group);
  let t = 0;
  return {
    group,
    /** at: { x, y (ground), z, top (height of the chevron over the ground) } or null to hide. */
    show(at, dt = 0) {
      group.visible = Boolean(at);
      if (!at) return;
      t += dt;
      ring.position.set(at.x, at.y + 0.04, at.z);
      const s = 1 + 0.08 * Math.sin(t * 4);
      ring.scale.set(s, s, s);
      chevron.position.set(at.x, at.y + (at.top ?? 1.9) + 0.12 * Math.sin(t * 3), at.z);
      chevron.rotation.y = t * 1.5;
    },
  };
}

/** The prompt near the bottom centre and the one-time hint. */
export function createPrompt(container) {
  const doc = container.ownerDocument;
  const el = doc.createElement('div');
  el.id = 'act-prompt';
  el.setAttribute('role', 'status');
  el.hidden = true;
  container.append(el);
  let hintShown = false;
  return {
    el,
    set(label, active) {
      el.hidden = !label;
      if (el.textContent !== label) el.textContent = label;
      el.classList.toggle('idle', !active);
    },
    hide() { el.hidden = true; },
    /** Once per browser (and once per page when storage is blocked). */
    hint() {
      if (hintShown || doc.defaultView.matchMedia('(pointer: coarse)').matches) return false;
      hintShown = true;
      try { if (localStorage.getItem('fogcity.anyCarHint')) return false; localStorage.setItem('fogcity.anyCarHint', '1'); } catch { /* storage blocked */ }
      const hint = doc.createElement('div');
      hint.id = 'act-hint';
      hint.textContent = 'F gets you in and out: your own car, any parked car (the gold ring marks its door), a car stopped in traffic, a streetcar or a cable car.';
      container.append(hint);
      setTimeout(() => hint.classList.add('gone'), 9000);
      setTimeout(() => hint.remove(), 9800);
      return true;
    },
  };
}

/** The streetcar's foot gong: two struck partials. */
let bellContext = null;
export function ringBell(volume = 0.32) {
  try {
    bellContext ??= new (globalThis.AudioContext ?? globalThis.webkitAudioContext)();
    const ctx = bellContext, now = ctx.currentTime;
    if (ctx.state === 'suspended') ctx.resume();
    for (const [f, g, d] of [[1046, 1, 1.4], [2517, 0.42, 0.7], [1569, 0.3, 1]]) {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = f;
      gain.gain.setValueAtTime(volume * g, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + d);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + d + 0.05);
    }
    return true;
  } catch { return false; }
}

/**
 * Drivers of taken traffic cars: each steps out on the driver's side, turns away from the car
 * and walks off along the street, then is gone. people() is drawn with the other guests.
 */
export function createWalkOffs(groundAt) {
  const list = [];
  let next = 0;
  return {
    /** car: the taken car's state; model: its family model. */
    add(car, model) {
      const s = Math.sin(car.heading), c = Math.cos(car.heading);
      const out = (model.dimensions?.halfWidth ?? 0.9) + 0.55;
      // The driver's side is the left: (-cos, -sin) in this frame (+x east, +z south).
      const x = car.x - c * out + s * 0.4, z = car.z - s * out - c * 0.4;
      list.push({ id: 880000 + next++, x, z, y: groundAt(x, z), heading: car.heading - Math.PI / 2, v: 0, base: undefined,
        visible: true, t: 0, along: car.heading + Math.PI });
      return list[list.length - 1];
    },
    step(dt) {
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        p.t += dt;
        // First a step away from the door, then a turn and a walk back down the street.
        const heading = p.t < 1.1 ? p.heading : p.along;
        p.v = p.t < 0.35 ? 0.6 : 1.35;
        if (p.t >= 1.1) p.heading += Math.atan2(Math.sin(p.along - p.heading), Math.cos(p.along - p.heading)) * Math.min(1, dt * 5);
        p.x += Math.sin(heading) * p.v * dt;
        p.z -= Math.cos(heading) * p.v * dt;
        p.y = groundAt(p.x, p.z);
        if (p.t > 40) list.splice(i, 1);
      }
    },
    people() { return list; },
    info() { return list.map((p) => ({ id: p.id, x: +p.x.toFixed(2), z: +p.z.toFixed(2), t: +p.t.toFixed(2) })); },
  };
}
