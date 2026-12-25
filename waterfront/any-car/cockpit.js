// The inside of a car taken from the street, seen from the driver's seat: dashboard, dials that
// work, a steering wheel that turns, windshield pillars, doors, roof lining, mirror and seats.
// One set of parts, fitted to each family (cockpit-fit.mjs). Everything but the wheel and the
// dials is one mesh with its colors on the vertices, so it costs one draw and no pictures.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createCabInterior } from '../cab-interior.js';
import { STEERING_WHEEL } from '../occupants/seat-pose.mjs';
import { cockpitFit } from './cockpit-fit.mjs';

const TONE = { dash: '#3a3b3c', face: '#2d2e30', trim: '#8a6a4c', lining: '#c4c0b6', door: '#4a4845', seat: '#5b5650', dark: '#1a1b1d', metal: '#a4a7a9', glow: '#1d3a48', map: '#5d8294', way: '#b58cff', mirror: '#8fa3b0' };
const lerp = (a, b, t) => a + (b - a) * t;

/** Give every vertex the tone, darker toward the floor (little light gets down there). */
function toned(geometry, tone, floor) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  const at = g.getAttribute('position'), colors = new Float32Array(at.count * 3), color = new T.Color(tone);
  for (let i = 0; i < at.count; i++) {
    const light = T.MathUtils.clamp((at.getY(i) - floor + .75) / .75, .3, 1);
    colors.set([color.r * light, color.g * light, color.b * light], i * 3);
  }
  g.setAttribute('color', new T.BufferAttribute(colors, 3));
  return g;
}
/** A soft-edged bar from a to b, `wide` across x and `deep` across the other way. */
function bar(a, b, wide, deep) {
  const from = new T.Vector3(...a), to = new T.Vector3(...b), along = to.clone().sub(from);
  const g = new RoundedBoxGeometry(wide, along.length(), deep, 2, Math.min(wide, deep) * .35);
  const up = along.clone().normalize(), across = Math.abs(up.x) > .9 ? 2 : 0; // (a bar across the car is `wide` along z)
  const side = new T.Vector3().setComponent(across, 1).addScaledVector(up, -up.getComponent(across)).normalize();
  g.applyMatrix4(new T.Matrix4().makeBasis(side, up, new T.Vector3().crossVectors(side, up)));
  g.translate(...from.add(to).multiplyScalar(.5).toArray());
  return g;
}
function box(x, y, z, w, h, d, tilt = 0, radius = .02) {
  const g = new RoundedBoxGeometry(w, h, d, 3, Math.min(radius, w * .45, h * .45, d * .45));
  if (tilt) g.rotateX(tilt);
  g.translate(x, y, z);
  return g;
}
/**
 * A profile of [z, y] points drawn across the car from -half to half. `bow` moves the middle
 * ahead (m), the way a windshield's lower edge does. The face looks to the left of the way the
 * points run, seen from the car's right side.
 */
function sweep(profile, half, bow = 0, steps = 10) {
  const position = [];
  const point = (i, s) => {
    const x = lerp(-half, half, s / steps), k = x / half;
    return [x, profile[i][1], profile[i][0] - bow * (1 - k * k)];
  };
  for (let i = 0; i < profile.length - 1; i++) for (let s = 0; s < steps; s++) {
    const a = point(i, s), b = point(i, s + 1), c = point(i + 1, s), d = point(i + 1, s + 1);
    position.push(...a, ...c, ...b, ...b, ...c, ...d);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.computeVertexNormals();
  return g;
}

function shell(fit) {
  const [[baseZ, baseY], [topZ, topY]] = fit.glass, [belt, over] = fit.half;
  const { roof, rear } = fit, [px, py, pz] = STEERING_WHEEL.pivot;
  const wy = py + fit.seat[0], wz = pz + fit.seat[1], floor = wy - .72, seatZ = wz + .6;
  const parts = [], add = (g, tone) => parts.push(toned(g, tone, fit.belt));
  // The dashboard: a soft top from the windshield to the driver, a strip of trim, the knee panel.
  const lip = wz - .12, top = Math.min(baseY - .005, wy + .035);
  add(sweep([[baseZ - .03, baseY - .02], [lerp(baseZ, lip, .5), Math.max(top, baseY - .015)], [lip - .05, top], [lip, top - .02], [lip + .012, top - .05]], belt - .02, .06), TONE.dash);
  add(sweep([[lip + .012, top - .05], [lip + .002, top - .115]], belt - .02, .06), TONE.trim);
  add(sweep([[lip + .002, top - .115], [lip - .03, top - .13], [lip - .02, top - .26], [lip - .12, top - .34], [lip - .16, floor]], belt - .02, .06), TONE.face);
  // The hood over the dials, the vents and the screen in the middle.
  add(box(px, wy + .083, wz - .135, .41, .02, .12, .12, .01), TONE.dash);
  for (const side of [-1, 1]) add(box(px + side * .195, wy + .005, wz - .11, .022, .15, .12, .1, .01), TONE.dash);
  add(box(.08, top + .035, lip - .06, .27, .155, .02, -.14, .008), TONE.dark);
  add(box(.08, top + .036, lip - .049, .25, .135, .006, -.14, .003), TONE.glow);
  // (a small street map on it: three streets and the way ahead)
  for (const [x, y, w, h, tone] of [[.02, 0, .012, .13, TONE.map], [.08, .025, .24, .01, TONE.map], [.08, -.035, .24, .01, TONE.map], [.12, 0, .014, .13, TONE.way]]) {
    add(box(x, top + .036 + y, lip - .0445 + y * .14, w, h, .002, -.14, .0005), tone);
  }
  for (const x of [-.64, .3, .6]) add(box(x * belt / .8, top - .083, lip - .035, .13, .042, .05, 0, .008), TONE.dark);
  // The column, the console with its lever, and the floor.
  add(bar([px, wy - .03, wz - .02], [px, wy - .14, wz - .22], .075, .07), TONE.dark);
  add(box(0, floor + .2, wz + .22, .2, .3, .95, 0, .04), TONE.face);
  add(bar([0, floor + .33, wz + .02], [0, floor + .45, wz - .01], .028, .028), TONE.metal);
  add(box(0, floor + .47, wz - .015, .05, .06, .055, 0, .02), TONE.dark);
  add(sweep([[baseZ, floor], [rear, floor]], belt - .02, 0, 1), TONE.dark);
  for (const side of [-1, 1]) {
    // A door: its sill, the panel under it, the arm rest, the pull and a speaker's place.
    const x = side * (belt - .025);
    add(bar([x, fit.belt - .015, baseZ + .08], [x, fit.belt - .015, rear], .07, .05), TONE.dash);
    add(box(x + side * .008, (fit.belt + floor) / 2 - .03, (baseZ + rear) / 2, .035, fit.belt - floor, rear - baseZ, 0, .012), TONE.door);
    add(box(x - side * .045, fit.belt - .22, wz + .42, .09, .055, .62, 0, .025), TONE.dash);
    add(box(x - side * .022, fit.belt - .1, wz + .16, .02, .028, .13, 0, .009), TONE.metal);
    // The windshield's pillar, the roof's edge over the doors, and the post behind the driver.
    const low = [side * (belt - .015), baseY - .02, baseZ + .1], high = [side * (over - .005), topY - .01, topZ];
    add(bar(low, high, .05, .045), TONE.lining);
    add(bar(high, [side * over, roof - .02, topZ + .14], .062, .05), TONE.lining);
    add(bar([side * over, roof - .02, topZ + .1], [side * over, roof - .02, rear - .1], .06, .05), TONE.lining);
    const post = Math.min(seatZ + .12, rear - .03);
    add(bar([side * (belt - .015), fit.belt - .02, post], [side * over, roof - .02, post + .03], .05, .09), TONE.lining);
    add(bar([side * (belt - .015), fit.belt - .02, rear], [side * over, roof - .02, rear - .12], .06, .1), TONE.lining);
    // Sun visor and seat (cushion, back, head rest).
    add(box(side * over * .5, topY + .014, topZ + .12, over * .72, .014, .15, -.05, .007), TONE.lining);
    const sx = side * Math.abs(px);
    add(box(sx, floor + .3, seatZ - .2, .5, .16, .52, .1, .06), TONE.seat);
    add(box(sx, wy - .04, seatZ + .1, .48, .66, .13, .16, .055), TONE.seat);
    add(box(sx, wy + .33, seatZ + .17, .25, .16, .09, .16, .04), TONE.seat);
  }
  // The edge over the windshield, the lining, the mirror, and what is behind the seats.
  add(bar([-over, topY - .005, topZ + .01], [over, topY - .005, topZ + .01], .05, .05), TONE.lining);
  add(sweep([[rear, roof - .01], [topZ + .12, roof - .005], [topZ, topY]], over + .02, 0, 6), TONE.lining);
  add(bar([0, topY - .01, topZ - .02], [0, topY - .06, topZ - .03], .02, .02), TONE.dark);
  add(box(0, topY - .085, topZ - .02, .25, .068, .025, .1, .012), TONE.dark);
  add(box(0, topY - .085, topZ - .006, .232, .052, .004, .1, .002), TONE.mirror);
  if (rear - seatZ > .55) {
    add(box(0, floor + .3, rear - .3, belt * 1.7, .16, .5, .08, .06), TONE.seat);
    add(box(0, wy - .06, rear - .06, belt * 1.7, .6, .13, .2, .055), TONE.seat);
  }
  add(box(0, (fit.belt + floor) / 2, rear + .03, belt * 1.94, fit.belt - floor, .03, 0, .01), TONE.door);
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return merged;
}
/** The steering wheel round its own middle, its axis along +z: what the driver's hands hold. */
function steeringWheel() {
  const { rimRadius: r, rimTube: tube } = STEERING_WHEEL, parts = [], add = (g, tone) => parts.push(toned(g, tone, -9));
  add(new T.TorusGeometry(r, tube, 10, 44), TONE.dark);
  add(box(0, 0, -.022, .13, .1, .045, 0, .02), TONE.face);
  for (const [x, y] of [[-1, .05], [1, .05], [0, -1]]) add(bar([x * .05, y * .04, -.018], [x * (r - .004), y * (r - .004), 0], x ? .012 : .034, x ? .03 : .012), TONE.metal);
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return merged;
}
/** The windshield itself: a dark band along its top and two faint streaks of light, nothing in the way of the road. */
function windshield(fit) {
  const [[baseZ, baseY], [topZ, topY]] = fit.glass, [belt, over] = fit.half;
  const position = [], color = [], put = (u, v, rgb, a) => {
    const half = lerp(belt, over, v), x = lerp(-half, half, u);
    position.push(x, lerp(baseY, topY, v), lerp(baseZ, topZ, v) + .02 - .05 * (1 - (2 * u - 1) ** 2));
    color.push(...rgb, a);
  };
  const quad = (a, b, c, d) => { for (const p of [a, b, c, b, d, c]) put(...p); };
  const band = [.03, .07, .1], streak = [.85, .93, 1];
  for (let i = 0; i < 8; i++) quad([i / 8, .82, band, 0], [(i + 1) / 8, .82, band, 0], [i / 8, 1, band, .62], [(i + 1) / 8, 1, band, .62]);
  for (const [u, w, a] of [[.6, .05, .07], [.69, .02, .05]]) {
    quad([u, .06, streak, 0], [u + w, .06, streak, 0], [u + .12, .9, streak, a], [u + w + .12, .9, streak, a]);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(color, 4));
  return g;
}

const windshieldMesh = (fit) => {
  const mesh = new T.Mesh(windshield(fit), new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, fog: false }));
  mesh.renderOrder = 4;
  return mesh;
};

/**
 * The view from the seat of an open sports car. Its windshield is so low that the thick top of the
 * frame lies across the driver's eyes. While someone looks from the seat, that frame (everything in
 * front of the driver over `view.cut`) is left out and a slim, taller one stands in its place.
 * model: the car's drawn parts, in the frame `body`. view: { glass, half, cut }.
 */
export function createOpenView(body, model, view) {
  const group = new T.Group(), parts = [];
  group.name = 'cockpit:open';
  for (const side of [-1, 1]) {
    parts.push(bar([side * view.half[0], view.glass[0][1] - .03, view.glass[0][0] + .03], [side * view.half[1], view.glass[1][1], view.glass[1][0]], .034, .034));
  }
  parts.push(bar([-view.half[1], view.glass[1][1], view.glass[1][0]], [view.half[1], view.glass[1][1], view.glass[1][0]], .04, .04));
  const frame = mergeGeometries(parts.map((g) => toned(g, TONE.dark, 0)));
  group.add(new T.Mesh(frame, new T.MeshStandardMaterial({ vertexColors: true, roughness: .5, envMapIntensity: 1.2 })), windshieldMesh(view));
  group.visible = false;
  body.add(group);
  let cuts = null;
  /** Each mesh with a part of the frame: its own list of triangles, and the one without the frame. */
  function findCuts() {
    const found = [], into = new T.Matrix4(), v = new T.Vector3();
    body.updateWorldMatrix(true, true);
    const inverse = body.matrixWorld.clone().invert();
    model.traverse((o) => {
      if (!o.isMesh || !o.geometry.index || /upholstery|screen|gauge/.test(o.material.name) || /^(door|wheel|steering)_/.test(o.parent?.name ?? '')) return;
      into.multiplyMatrices(inverse, o.matrixWorld);
      const all = o.geometry.index, at = o.geometry.getAttribute('position'), kept = [];
      const framed = (i) => {
        v.fromBufferAttribute(at, i).applyMatrix4(into);
        return v.y > view.cut && v.z > -.9 && v.z < .15 && Math.abs(v.x) < .8;
      };
      for (let i = 0; i < all.count; i += 3) {
        const a = all.getX(i), b = all.getX(i + 1), c = all.getX(i + 2);
        if (!(framed(a) || framed(b) || framed(c))) kept.push(a, b, c);
      }
      if (kept.length < all.count) found.push({ geometry: o.geometry, all, seat: new T.BufferAttribute(new all.array.constructor(kept), 1) });
    });
    return found;
  }
  return {
    show(on) {
      if (group.visible === on) return;
      group.visible = on;
      if (on) cuts ??= findCuts();
      for (const cut of cuts ?? []) cut.geometry.setIndex(on ? cut.seat : cut.all);
    },
  };
}

/**
 * The cockpit of `family`: { group (add it to the car's sprung body), seat (the frame the driver's
 * body goes in), update(steer, speed, rpm), look(on): someone looks from the seat, dispose() }.
 */
export function createCockpit(family) {
  const fit = cockpitFit(family), group = new T.Group(), seat = new T.Group();
  group.name = 'cockpit:' + family;
  seat.position.set(0, ...fit.seat);
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: .78, metalness: 0, side: T.DoubleSide, envMapIntensity: 1.6 });
  const inside = new T.Mesh(shell(fit), material);
  const wheel = new T.Mesh(steeringWheel(), material);
  wheel.position.fromArray(STEERING_WHEEL.pivot);
  wheel.rotation.x = STEERING_WHEEL.restTiltX;
  const glass = windshieldMesh(fit);
  glass.visible = false;
  seat.add(wheel);
  const dials = createCabInterior(seat, { meter: false, cluster: { position: [-.37, 1.004, -.6], size: [.35, .111], rotation: [-.16, 0, 0] } });
  group.add(inside, glass, seat);
  return {
    group, seat, fit,
    update(steer, speed, rpm) {
      wheel.rotation.z = STEERING_WHEEL.radPerSteer * steer;
      dials.update(speed, undefined, rpm);
    },
    look(on) {
      glass.visible = on;
      if (on) dials.watched();
    },
    dispose() {
      group.removeFromParent();
      group.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) { o.geometry.dispose(); o.material.map?.dispose(); o.material.dispose(); } });
    },
  };
}
