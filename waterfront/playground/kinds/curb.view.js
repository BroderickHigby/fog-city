// Curb your wheels, during a run: the box painted on the road, the curb along it painted green (short-term
// parking), and Officer Bollard, the parking-enforcement robot: it waits on the sidewalk ahead of the box,
// rolls up beside the front wheel when the wheels are set, scans them, then raises a green paddle or prints
// a ticket. It only draws what curb.mjs decided (the run's state): the rules stay there.
// Frame rules (README.md): unlit materials, everything made here once and shared, nothing made in update.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { curb } from './curb.mjs';

const RISE = 0.16;       // m: the sidewalk over the road (curbs.mjs CURB_HEIGHT)
const LIFT = 0.04;       // m: paint over the road, clear of its triangles
const LINE = 0.13;       // m: the box's painted line
const HOME_AHEAD = 4.2;  // m past the front of the box: where the robot waits ...
const HOME_OUT = -1.1;   // ... this far onto the sidewalk (negative: past the kerb line)
const BESIDE_OUT = -0.55; // m: beside the wheel, on the sidewalk, during the check
const SPEED = 5;         // m/s the robot rolls at
const TURN = 7;          // rad/s it turns at
const SIZE = 1.2;        // the robot is built 1 m tall and drawn 1.2 m (a chase camera 9 m back still sees it)

export function createCurbView({ challenge: ch, scene, ground, get }) {
  const R = curb.rules, colour = new T.Color(curb.colour);
  const u = ch.along, n = ch.toCurb, K = ch.kerb, side = ch.sign;
  // a point of the box's frame: `a` m along the traffic's way from the box's middle, `o` m out from the
  // kerb line into the road (negative: onto the sidewalk)
  const px = (a, o) => K.x + u.x * a - n.x * o, pz = (a, o) => K.z + u.z * a - n.z * o;
  const roadY = (a) => ground(px(a, 0.25), pz(a, 0.25));
  const geoms = [], mats = [];
  const mat = (o) => { const m = new T.MeshBasicMaterial({ toneMapped: false, ...o }); mats.push(m); return m; };
  const keep = (g) => { geoms.push(g); return g; };
  const root = new T.Group();
  root.name = 'curb-run';

  // ---------------------------------------------------------------- the box and the green curb (laid once)
  const paint = [];
  function strip(a0, o0, a1, o1, w, y = (a, o) => ground(px(a, o), pz(a, o)) + LIFT) {
    const len = Math.hypot(a1 - a0, o1 - o0), da = (a1 - a0) / len, dO = (o1 - o0) / len, pa = -dO * w / 2, po = da * w / 2;
    const k = Math.max(1, Math.ceil(len / 0.8));
    let prev = null;
    for (let i = 0; i <= k; i++) {
      const a = a0 + da * len * i / k, o = o0 + dO * len * i / k;
      const l = [px(a + pa, o + po), y(a + pa, o + po), pz(a + pa, o + po)], r = [px(a - pa, o - po), y(a - pa, o - po), pz(a - pa, o - po)];
      if (prev) paint.push(...prev[0], ...prev[1], ...r, ...prev[0], ...r, ...l);
      prev = [l, r];
    }
  }
  const L2 = R.boxLength / 2, D = R.boxDepth, h = LINE / 2;
  strip(-L2, 0.06 + h, L2, 0.06 + h, LINE);   // along the curb
  strip(-L2, D - h, L2, D - h, LINE);          // the lane side
  strip(-L2 + h, 0.06, -L2 + h, D, LINE);      // the two ends
  strip(L2 - h, 0.06, L2 - h, D, LINE);
  const lines = keep(new T.BufferGeometry());
  lines.setAttribute('position', new T.Float32BufferAttribute(paint, 3));
  const lineMat = mat({ color: colour, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); // (both sides: a left curb mirrors the winding)
  root.add(new T.Mesh(lines, lineMat));
  // a faint fill inside the lines
  paint.length = 0;
  for (let o0 = 0.06 + LINE; o0 < D - LINE - 0.01; o0 += 0.75) {
    const o1 = Math.min(o0 + 0.75, D - LINE), oc = (o0 + o1) / 2;
    strip(-L2 + LINE, oc, L2 - LINE, oc, o1 - o0, (a, o) => ground(px(a, o), pz(a, o)) + LIFT - 0.008);
  }
  const fill = keep(new T.BufferGeometry());
  fill.setAttribute('position', new T.Float32BufferAttribute(paint, 3));
  root.add(new T.Mesh(fill, mat({ color: colour, side: T.DoubleSide, transparent: true, opacity: 0.16, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })));
  // the curb's face and top along the box, green
  paint.length = 0;
  for (let i = 0; i < 8; i++) {
    const a0 = -L2 + R.boxLength * i / 8, a1 = -L2 + R.boxLength * (i + 1) / 8, y0 = roadY(a0), y1 = roadY(a1);
    const f0 = [px(a0, 0.012), y0, pz(a0, 0.012)], f1 = [px(a1, 0.012), y1, pz(a1, 0.012)];
    const t0 = [px(a0, 0.012), y0 + RISE + 0.012, pz(a0, 0.012)], t1 = [px(a1, 0.012), y1 + RISE + 0.012, pz(a1, 0.012)];
    const b0 = [px(a0, -0.2), y0 + RISE + 0.012, pz(a0, -0.2)], b1 = [px(a1, -0.2), y1 + RISE + 0.012, pz(a1, -0.2)];
    paint.push(...f0, ...f1, ...t1, ...f0, ...t1, ...t0, ...t0, ...t1, ...b1, ...t0, ...b1, ...b0);
  }
  const kerbGeo = keep(new T.BufferGeometry());
  kerbGeo.setAttribute('position', new T.Float32BufferAttribute(paint, 3));
  root.add(new T.Mesh(kerbGeo, mat({ color: 0x2f9e4c, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })));

  // ---------------------------------------------------------------- Officer Bollard (faces -z, 1 m tall)
  const bot = new T.Group();
  const piece = (g, x, y, z) => g.translate(x, y, z);
  const white = keep(mergeGeometries([
    piece(new T.CylinderGeometry(0.19, 0.21, 0.6, 20), 0, 0.42, 0),                                // the body
    piece(new T.SphereGeometry(0.19, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.83, 0),         // the cap
  ]));
  const dark = keep(mergeGeometries([
    piece(new T.CylinderGeometry(0.25, 0.27, 0.12, 20), 0, 0.06, 0),                               // the base (its wheels inside)
    piece(new T.CylinderGeometry(0.196, 0.196, 0.11, 20), 0, 0.775, 0),                            // the visor band
    piece(new T.BoxGeometry(0.17, 0.03, 0.05), 0, 0.46, -0.19),                                    // the ticket slot
    piece(new T.CylinderGeometry(0.008, 0.008, 0.42, 6), 0.1, 1.08, 0.08),                         // the antenna
  ]));
  const green = keep(mergeGeometries([
    piece(new T.CylinderGeometry(0.203, 0.203, 0.07, 20), 0, 0.6, 0),                              // the band
    piece(new T.PlaneGeometry(0.13, 0.085), 0.165, 1.24, 0.08),                                    // the pennant
  ]));
  const darkMat = mat({ color: 0x1d262c }), greenMat = mat({ color: colour, side: T.DoubleSide });
  bot.add(new T.Mesh(white, mat({ color: 0xeef1f2 })), new T.Mesh(dark, darkMat), new T.Mesh(green, greenMat));
  const eyeGeo = keep(new T.PlaneGeometry(0.15, 0.034));
  const eye = new T.Mesh(eyeGeo, mat({ color: 0x8ff6ff, side: T.DoubleSide }));
  eye.position.set(0, 0.78, -0.199);
  const beaconGeo = keep(new T.CylinderGeometry(0.045, 0.05, 0.07, 12));
  const beaconMat = mat({ color: 0xffb02e });
  const beacon = new T.Mesh(beaconGeo, beaconMat);
  beacon.position.y = 1.04; // (on top of the cap)
  // the ticket: a strip that grows down out of the slot, edge on to the car so the street sees its face
  const ticketGeo = keep(new T.PlaneGeometry(0.16, 0.36).rotateY(Math.PI / 2).translate(0, -0.18, -0.08));
  const ticket = new T.Mesh(ticketGeo, mat({ color: 0xfff8e6, side: T.DoubleSide }));
  ticket.position.set(0, 0.45, -0.2);
  ticket.scale.y = 0.01; ticket.visible = false;
  // the paddle: a green disc with a white tick on a stick, raised out of the cap
  const paddle = new T.Group();
  const discGeo = keep(new T.CircleGeometry(0.14, 24)), stickGeo = keep(new T.CylinderGeometry(0.012, 0.012, 0.36, 6).translate(0, -0.18, 0));
  const tickGeo = keep(mergeGeometries([
    new T.PlaneGeometry(0.035, 0.09).rotateZ(0.7).translate(-0.045, -0.01, 0.002),
    new T.PlaneGeometry(0.035, 0.17).rotateZ(-0.62).translate(0.03, 0.02, 0.002),
  ]));
  const whiteMat = mat({ color: 0xffffff, side: T.DoubleSide });
  paddle.add(new T.Mesh(discGeo, mat({ color: colour, side: T.DoubleSide })), new T.Mesh(tickGeo, whiteMat), new T.Mesh(stickGeo, darkMat));
  paddle.position.set(0, 0.75, 0);
  paddle.rotation.y = -side * Math.PI / 2; // (its face toward the street behind the car, where the camera is)
  paddle.visible = false;
  // the scan: a pale cone from the eye down to the wheel
  const beamGeo = keep(new T.ConeGeometry(0.22, 1, 18, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.5));
  const beam = new T.Mesh(beamGeo, mat({ color: colour, transparent: true, opacity: 0.5, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide }));
  const beamPivot = new T.Group();
  beamPivot.position.set(0, 0.78, -0.2);
  beamPivot.rotation.x = -0.85; // (down to the wheel's hub, across the curb)
  beamPivot.add(beam);
  beam.visible = false;
  bot.add(eye, beacon, ticket, paddle, beamPivot);
  bot.scale.setScalar(SIZE);
  root.add(bot);
  scene.add(root);

  // where it waits, facing the box
  const home = { x: px(L2 + HOME_AHEAD, HOME_OUT), z: pz(L2 + HOME_AHEAD, HOME_OUT) };
  const facing = (vx, vz) => Math.atan2(vx, -vz);
  let x = home.x, z = home.z, heading = facing(-u.x, -u.z), clock = 0;
  bot.position.set(x, ground(x, z) + RISE, z);
  bot.rotation.y = -heading;

  return {
    update(st, dt) {
      clock += dt;
      const phase = st?.phase ?? 'approach', t = phase === 'inspect' ? st.inspectT : 0, result = phase === 'inspect' ? st.result : null;
      // the target: home, or beside the car's curb-side front wheel during the check
      let tx = home.x, tz = home.z;
      const car = get()?.car;
      if (phase === 'inspect' && car) {
        const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
        const wx = car.x + fx * R.axle - fz * side * R.track, wz = car.z + fz * R.axle + fx * side * R.track; // (the car's right: (-fz, fx))
        const a = (wx - K.x) * u.x + (wz - K.z) * u.z;
        tx = px(a, BESIDE_OUT); tz = pz(a, BESIDE_OUT);
      }
      const dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz), step = Math.min(d, SPEED * dt);
      let want = heading;
      if (d > 0.05) { x += dx / d * step; z += dz / d * step; want = facing(dx, dz); }
      else if (phase === 'inspect') want = facing(-n.x, -n.z); // face the wheel, across the curb
      else want = facing(-u.x, -u.z) + 0.3 * Math.sin(clock * 0.9); // waiting: looks up and down the street
      const turn = Math.atan2(Math.sin(want - heading), Math.cos(want - heading));
      heading += Math.sign(turn) * Math.min(Math.abs(turn), TURN * dt);
      bot.position.set(x, ground(x, z) + RISE, z);
      bot.rotation.y = -heading;
      // the check: scan (the beam, a blinking beacon), then the verdict
      const arrived = phase === 'inspect' && d < 0.3, verdict = arrived && t > 2.15;
      beam.visible = arrived && !verdict && t > 0.9;
      eye.scale.y = beam.visible ? 1.6 : (clock % 3.2 < 0.12 ? 0.15 : 1);
      if (verdict && result) beaconMat.color.setHex(result.ticket ? 0xff4b3e : 0x5cff7a);
      else beaconMat.color.setHex(arrived && Math.floor(clock * 6) % 2 ? 0xffe08a : 0xffb02e);
      ticket.visible = Boolean(verdict && result?.ticket);
      if (ticket.visible) ticket.scale.y = Math.min(1, Math.max(0.01, (t - 2.15) / 0.45));
      paddle.visible = Boolean(verdict && result && !result.ticket);
      if (paddle.visible) paddle.position.y = 0.75 + 0.42 * Math.min(1, (t - 2.15) / 0.3);
    },
    dispose() {
      scene.remove(root);
      for (const g of geoms) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
