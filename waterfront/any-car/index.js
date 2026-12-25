// Getting into any vehicle, render side: the driven view of a street family car (its near
// model), the streetcar seat (nothing to draw: the streetcar draws itself), the marker over the
// door F would use, the prompt at the bottom centre, the one-time hint, the streetcar's bell and
// the driver of a taken traffic car walking off. Rules are in rules.mjs.
import * as T from 'three';
import { EV_BASES } from '../fleet-tiers.mjs';
import { refineFamily } from '../taxi-lighting/fleet.js';
import { FLEET_EMISSIVE, fleetTargets, stopTail } from '../taxi-lighting/conditions.mjs';
import { relens } from '../taxi-lighting/lens.js';
import { fleetPaint } from '../taxi-lighting/fleet-materials.js';
import { placeVehicle } from '../vehicle-ground.mjs';
import { vehicleFamilyTiers } from '../family-models.js';
import { skyShadeOn, skyShadeQuad } from '../car-finish/sky-shade.mjs';
import { onTouch, withKey } from '../key-names.mjs';
import { familyDrive, familyName } from './rules.mjs';
import { familyWheels } from './wheels.mjs';
import { createCockpit } from './cockpit.js';
import { createLean } from './handling.mjs';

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
 * The models' tailpipe is a 13 cm stub that hangs under the rear bumper on nothing (owner, 2026-12-24, from behind the
 * SUV). For the driven car it goes up against the bumper and on under the floor.
 */
export function hangTailpipe(root) {
  const mesh = root.getObjectByName('body_metal');
  if (!mesh?.isMesh) return 0;
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert().multiply(mesh.matrixWorld), back = toRoot.clone().invert();
  const from = mesh.geometry.getAttribute('position'), points = [], pipe = [];
  for (let i = 0; i < from.count; i++) {
    const v = new T.Vector3().fromBufferAttribute(from, i).applyMatrix4(toRoot);
    points.push(v);
    if (v.z > 1.88 && v.y < .39 && Math.abs(v.x + .54) < .1) pipe.push(v);
  }
  if (!pipe.length) return 0;
  const z = pipe.map((v) => v.z), middle = (Math.min(...z) + Math.max(...z)) / 2;
  for (const v of pipe) { v.y += .04; if (v.z < middle) v.z -= .6; }
  mesh.geometry = mesh.geometry.clone();
  mesh.geometry.setAttribute('position', new T.Float32BufferAttribute(points.flatMap((v) => v.applyMatrix4(back).toArray()), 3));
  return pipe.length;
}

/**
 * The driven view of a parked or traffic car of a street family: its near model and its paint. The
 * car the player drives also gets a cockpit (sit), and the player's own body is seated in it
 * (`driverSeat`); a rival's or a friend's has neither. Same calls as vehicle.js createCab uses in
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
  hangTailpipe(root);
  const paints = [], lights = [];
  const wheels = familyWheels(root, model.wheelRadiusM);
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
  // The model's own dash and wheel are one still part: the cockpit takes their place while the player is in the car.
  const stillInside = root.getObjectByName('body_interior');
  const lean = createLean(drive.lean);
  let cockpit = null, seated = false;
  const panes = [];
  root.traverse((o) => { if (o.isMesh && (o.material.name === 'fleet_glass' || /roof.equipment/.test(o.name + o.parent?.name))) panes.push(o); });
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
    /** The player gets in (true) or out. */
    sit(on) {
      seated = on;
      if (on && !cockpit) body.add((cockpit = createCockpit(model.id)).group);
      if (cockpit) cockpit.group.visible = on;
      if (stillInside) stillInside.visible = !on;
    },
    /** How far [up, ahead] of the driver's eyes the camera stands. */
    get eyeShift() { return cockpit?.fit.eye; },
    /** The frame the player's body sits in, or null. */
    get driverSeat() { return seated ? cockpit.seat : null; },
    /** Each frame of the player's drive: the wheel and the dials. `inside`: the camera is at the driver's eyes. */
    dash(c, rpm, inside) {
      if (!seated) return;
      cockpit.look(inside);
      for (const pane of panes) pane.visible = !inside; // (the cockpit has its own windshield; slivers of these, and the end of a ladder on the roof, hang in the driver's view)
      cockpit.update(c.steer, c.speed, rpm);
    },
    update(c, susp, dt = 0, braking = false) {
      if (electric) {
        const { head, tail, brake } = fleetTargets({ speed: c.speed, braking });
        for (const light of lights) {
          light.mat.emissiveIntensity = light.role === 'head' ? head * FLEET_EMISSIVE.head
            : stopTail(tail, brake, FLEET_EMISSIVE.tail, FLEET_EMISSIVE.brake);
          if (light.role === 'tail' && light.lens) light.lens.uCore.value = brake;
        }
      }
      const springs = placeVehicle(chassis, body, c, susp, vehicleSurface);
      const over = lean.step(c, dt, c.grounded === false || Boolean(susp?.tumble));
      if (!susp?.tumble) { body.rotation.z += over.roll; body.rotation.x += over.pitch; }
      body.updateMatrix();
      wheels.update(c, springs, body.matrix.elements, dt);
      if (shade) shade.visible = c.grounded !== false;
    },
    dispose() { scene.remove(chassis); cockpit?.dispose(); },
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
    /** The first time on foot. Once per browser (and once per page when storage is blocked). */
    hint() {
      if (hintShown || onTouch()) return false;
      hintShown = true;
      try { if (localStorage.getItem('fogcity.anyCarHint')) return false; localStorage.setItem('fogcity.anyCarHint', '1'); } catch { /* storage blocked */ }
      const hint = doc.createElement('div');
      hint.id = 'act-hint';
      hint.textContent = withKey('Drive any car', 'F');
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
