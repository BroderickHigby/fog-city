// The waterfront cab's lamps and taxi details, on the existing cab.glb geometry.
//
//   import { createTaxiLighting } from './taxi-lighting/index.js';
//   const lighting = createTaxiLighting({ model, body, sign, occupants });  // once, in createCab
//   lighting.setWeather(id);                 // in cab.setWeather
//   lighting.update(c, brake, dt);           // each frame, in cab.update
//
// It changes no vertex and no node transform of the cab. See README.md and API.md.
import * as T from 'three';
import { patchLens, lensBulbs } from './lens.js';
import { registerSpot } from '../air-perf/light-balance.js'; // (air-perf 4: a fixed count of spot lights)
import { createGlow, GLOW_COLORS } from './glow.js';
import { styleRoofSign, addFleetNumbers } from './sign.js';
import { CAB_EMISSIVE, cabTargets, filament, lampWeather, setLampWeather, stopTail } from './conditions.mjs';

export { setLampWeather, lampWeather } from './conditions.mjs';

const LENS_COLOUR = {
  // daytime lens: deep ruby over a reflector, glossy
  light_taillight: { color: [0.26, 0.006, 0.004], roughness: 0.12, metalness: 0.08 },
  light_stop_cells: { color: [0.23, 0.007, 0.012], roughness: 0.23, metalness: 0.14 },
  light_stop_centre: { color: [0.19, 0.004, 0.008], roughness: 0.18, metalness: 0.08 },
  light_reverse: { color: [0.7, 0.72, 0.72], roughness: 0.07, metalness: 0.32 },
  lamp_red_dark: { color: [0.16, 0.005, 0.004], roughness: 0.16, metalness: 0.05 },
};

function toModelOf(mesh, model) {
  return new T.Matrix4().copy(model.matrixWorld).invert().multiply(mesh.matrixWorld);
}

// Split an indexed geometry in two by triangle. Both halves share the vertex attributes (no
// vertex is copied or moved); each gets its own index.
export function splitTriangles(geometry, pick) {
  const index = geometry.index;
  const keep = [],
    moved = [];
  for (let t = 0; t < index.count; t += 3) {
    const tri = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    (pick(tri) ? moved : keep).push(...tri);
  }
  if (!moved.length || !keep.length) return null;
  const part = (list) => {
    const g = new T.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) g.setAttribute(name, attribute);
    g.setIndex(new T.BufferAttribute(new (index.array.constructor)(list), 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  };
  return [part(keep), part(moved)];
}

/**
 * @param {{model: T.Object3D, body: T.Object3D, sign?: T.Mesh, occupants?: {info(): any}}} parts
 *   model: the loaded cab.glb scene; body: the sprung group it sits in; sign: vehicle.js's roof
 *   sign; occupants: optional, read every 0.25 s so the roof light goes out while a fare rides.
 */
export function createTaxiLighting({ model, body, sign, occupants, dayTail = 0 }) {
  const crossover = model.getObjectByName('cab')?.userData?.cabin?.seatCount === 4;
  model.updateMatrixWorld(true);
  const lens = { tail: null, chmsl: null, reverse: null, reflector: null };
  const glows = [];
  const bulbVectors = (bulbs) => bulbs.map((b) => new T.Vector4(b.centre.x, b.centre.y, b.centre.z, b.half * 1.15));
  const meshes = [];
  model.traverse((o) => {
    if (o.isMesh && !Array.isArray(o.material) && o.material.name in LENS_COLOUR) meshes.push(o);
  });
  const led = {};
  const hasLedBanks = meshes.some(mesh => mesh.material.name === 'light_stop_cells');
  const ledRoles = {light_taillight:'guide', light_stop_cells:'stop', light_stop_centre:'centre'};
  for (const mesh of meshes) {
    const name = mesh.material.name,
      toModel = toModelOf(mesh, model),
      spec = LENS_COLOUR[name];
    const material = mesh.material.clone();
    material.color.setRGB(...spec.color);
    material.roughness = spec.roughness;
    material.metalness = spec.metalness;
    if (hasLedBanks && ledRoles[name]) {
      const role = ledRoles[name];
      patchLens(material, role === 'guide' ? 'guide' : 'stop', {toModel});
      mesh.material = material;
      led[role] = material;
      // The two banks are independently aimed around the rear quarters. Give each
      // bank one small halo in the optical face, independent of its number of cells.
      if (role === 'centre') {
        mesh.geometry.computeBoundingBox();
        const centre = mesh.geometry.boundingBox.getCenter(new T.Vector3()).applyMatrix4(toModel);
        glows.push({lamp:role, bulb:{centre, normal:new T.Vector3(0,0,1)}, size:.10});
        continue;
      }
      for (const side of [-1, 1]) {
        const sections = lensBulbs(mesh.geometry, toModel, (a,b,c) => !side || side * (a.x+b.x+c.x) > 0)
          .filter(b => b.normal.z > .3);
        const centre = new T.Vector3(), normal = new T.Vector3();
        let area = 0;
        for (const b of sections) {
          centre.addScaledVector(b.centre,b.area);
          normal.addScaledVector(b.normal,b.area);
          area += b.area;
        }
        if (area) glows.push({lamp:role,bulb:{centre:centre.divideScalar(area),normal:normal.normalize()},
          size:role === 'guide' ? .15 : .22});
      }
    } else if (name === 'light_taillight') {
      // The high-mounted stop lamp shares this lens in cab.glb. It sits on the parcel shelf,
      // well forward of the rear face. Give it its own mesh and material (the same name, so
      // the wet-pavement mirror still keeps it) so it lights only on braking.
      const geometry = mesh.geometry,
        p = geometry.attributes.position,
        v = new T.Vector3();
      let rear = -Infinity;
      for (let i = 0; i < p.count; i++) rear = Math.max(rear, v.fromBufferAttribute(p, i).applyMatrix4(toModel).z);
      const forward = (i) => v.fromBufferAttribute(p, i).applyMatrix4(toModel).z < rear - 0.4;
      const split = splitTriangles(geometry, (tri) => tri.every(forward));
      const lamps = lensBulbs(split?.[0] ?? geometry, toModel);
      lens.tail = { material, uniforms: patchLens(material, 'tail', { toModel, bulbs: bulbVectors(lamps) }) };
      for (const b of lamps) glows.push({ lamp: 'tail', bulb: b, size: b.normal.z > 0.7 ? 0.36 : 0.22 });
      if (split) {
        const chmsl = material.clone(),
          bulbs = lensBulbs(split[1], toModel);
        lens.chmsl = { material: chmsl, uniforms: patchLens(chmsl, 'tail', { toModel, bulbs: bulbVectors(bulbs) }) };
        // one flare for the whole high-mounted lamp
        const area = bulbs.reduce((sum, b) => sum + b.area, 0);
        const centre = new T.Vector3(),
          normal = new T.Vector3();
        for (const b of bulbs) {
          centre.addScaledVector(b.centre, b.area / area);
          // its rear-facing lens only: the box's front and top faces would cancel the facing
          if (b.normal.z > 0.3) normal.addScaledVector(b.normal, b.area);
        }
        if (normal.lengthSq() < 1e-9) normal.set(0, 0, 1);
        if (bulbs.length) glows.push({ lamp: 'chmsl', bulb: { centre, normal: normal.normalize() }, size: 0.3 });
        mesh.geometry = split[0];
        mesh.material = material;
        const stop = new T.Mesh(split[1], chmsl);
        stop.name = 'chmsl';
        stop.position.copy(mesh.position);
        stop.quaternion.copy(mesh.quaternion);
        stop.scale.copy(mesh.scale);
        stop.receiveShadow = true;
        mesh.parent.add(stop);
      } else mesh.material = material;
    } else if (name === 'light_reverse') {
      const bulbs = lensBulbs(mesh.geometry, toModel);
      lens.reverse = { material, uniforms: patchLens(material, 'reverse', { toModel, bulbs: bulbVectors(bulbs) }) };
      for (const b of bulbs) glows.push({ lamp: 'reverse', bulb: b, size: 0.34 });
      mesh.material = material;
    } else {
      lens.reflector = { material, uniforms: patchLens(material, 'reflector', { toModel }) };
      mesh.material = material;
    }
  }
  // The two banks share one short, unshadowed spill light. Its beam points out
  // under the rear bumper and falls off on the actual street or a nearby wall.
  let rearSpill;
  if (hasLedBanks) {
    rearSpill = new T.SpotLight(0xff1422, 0, 3.4, 1.06, .93, 2);
    // The spill sits on the tail face: read it from the model (cab.extras.lampPoints), old point as fallback.
    const spill = model.getObjectByName('cab')?.userData?.lampPoints?.rearSpill ?? [0, .70, 2.38];
    rearSpill.position.fromArray(spill);
    rearSpill.target.position.set(spill[0], spill[1] - 1, spill[2] + 1.2);
    model.add(registerSpot(rearSpill), rearSpill.target);
  }
  // Share the existing lamp draw. Point each projector out of the nose so
  // the effect vanishes in the chase camera and cannot glow through the cab.
  const projectors = model.getObjectByName('cab')?.userData?.lampPoints?.headBulbs ?? [];
  for (const [x, y, z] of projectors) for (const side of [-1, 1]) {
    const bulb = { centre: new T.Vector3(side * x, y, z), normal: new T.Vector3(0, 0, -1) };
    glows.push({ lamp: 'head', bulb, size: .32, color: [.70, .87, 1] });
  }
  // Glow anchors sit 2 cm out from each lens section, in the body group's frame.
  const glow = createGlow(Math.max(1, glows.length));
  const modelToBody = new T.Matrix4().copy(body.matrixWorld).invert().multiply(model.matrixWorld);
  const normalToBody = new T.Matrix3().getNormalMatrix(modelToBody);
  glow.clear();
  for (const g of glows) {
    const at = g.bulb.centre.clone().addScaledVector(g.bulb.normal, 0.02).applyMatrix4(modelToBody);
    const n = g.bulb.normal.clone().applyMatrix3(normalToBody).normalize();
    g.slot = glow.push(at, n, g.color ?? (g.lamp === 'reverse' ? GLOW_COLORS.white : GLOW_COLORS.red), g.size, 0);
  }
  glow.commit();
  body.add(glow.points);

  const setSign = sign ? styleRoofSign(sign) : () => {};
  // The fleet number 417 belongs to the taxi only. A sports car model carries cab.extras.drive.
  const decals = model.getObjectByName('cab')?.userData?.drive ? [] : addFleetNumbers(model);
  const level = { tail: lampWeather.tail, brake: 0, reverse: 0, sign: lampWeather.sign };
  let hired = 'auto',
    seated = false,
    poll = 0;

  function readSeated(dt) {
    if (hired !== 'auto' || !occupants?.info) return hired === true;
    poll -= dt;
    if (poll <= 0) {
      poll = 0.25;
      try {
        seated = !!occupants.info()?.rider?.seated;
      } catch {
        seated = false;
      }
    }
    return seated;
  }

  function apply() {
    if (rearSpill) rearSpill.intensity = level.tail * (.12 + 1.32 * level.brake);
    if (led.guide) led.guide.emissiveIntensity = stopTail(Math.max(crossover ? .27 : 0, dayTail, level.tail), level.brake, 1.02, 1.84);
    if (led.stop) led.stop.emissiveIntensity = 2.85 * level.brake;
    if (led.centre) led.centre.emissiveIntensity = 2.65 * level.brake;
    if (lens.tail) {
      lens.tail.material.emissiveIntensity = stopTail(level.tail, level.brake, CAB_EMISSIVE.tail, CAB_EMISSIVE.brake);
      lens.tail.uniforms.uCore.value = level.brake;
    }
    if (lens.chmsl) {
      lens.chmsl.material.emissiveIntensity = CAB_EMISSIVE.chmsl * level.brake;
      lens.chmsl.uniforms.uCore.value = level.brake;
    }
    if (lens.reverse) {
      lens.reverse.material.emissiveIntensity = CAB_EMISSIVE.reverse * level.reverse;
      lens.reverse.uniforms.uCore.value = level.reverse;
    }
    for (const g of glows) {
      let strength = level.brake;
      if (g.lamp === 'head') strength = lampWeather.head * .53;
      if (g.lamp === 'reverse') strength = level.reverse;
      if (g.lamp === 'tail') strength = stopTail(level.tail, level.brake, .2, 1);
      if (g.lamp === 'guide') strength = stopTail(level.tail, level.brake, .10, .19);
      if (g.lamp === 'stop' || g.lamp === 'centre') strength *= .65;
      glow.setLevel(g.slot, strength);
    }
    glow.commit({ moved: false });
    setSign(level.sign);
  }

  function setWeather(id) {
    const w = setLampWeather(id);
    glow.setWeather(w);
  }
  setWeather(lampWeather.id);
  apply();

  return {
    glow: glow.points,
    decals,
    setWeather,
    /** Force the roof light state: true = hired (dark), false = for hire (lit), 'auto' = follow the seated rider. */
    setHired(value) {
      hired = value === 'auto' ? 'auto' : !!value;
    },
    /** c: the rendered car state; brake: vehicle.js's brake flag; dt: frame seconds. */
    update(c, brake, dt) {
      const target = cabTargets({ speed: c.speed, brake, weather: lampWeather, hired: readSeated(dt) });
      for (const k of ['tail', 'brake', 'reverse', 'sign']) {
        // The LED stop banks respond on the first rendered frame of pedal travel.
        level[k] = hasLedBanks && k === 'brake' && dt > 0 ? target[k] : filament(level[k], target[k], dt);
      }
      apply();
    },
    info() {
      return {
        weather: lampWeather.id,
        levels: { ...level },
        hired: hired === 'auto' ? seated : hired,
        tailIntensity: led.guide?.emissiveIntensity ?? lens.tail?.material.emissiveIntensity ?? null,
        rearSpill: rearSpill?.intensity ?? 0,
        stopBankIntensity: led.stop?.emissiveIntensity ?? null,
        chmslIntensity: led.centre?.emissiveIntensity ?? lens.chmsl?.material.emissiveIntensity ?? null,
        reverseIntensity: lens.reverse?.material.emissiveIntensity ?? null,
        glows: glows.map((g) => g.lamp),
        decals: decals.length,
      };
    },
  };
}
