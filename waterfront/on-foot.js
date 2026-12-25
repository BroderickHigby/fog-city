import { Vector3 } from 'three';
import { ContactShadows } from '../src/render/contact-shadows.ts';
import { PlayerBodies } from '../src/render/player-body.ts';
import { CAR, carBox } from '../src/sim/car.ts';
import { DT } from '../src/sim/contract.ts';
import { FOOT, canEnterCar, exitSpot, makeFoot, stepFoot } from '../src/sim/foot.ts';
import { HOLD, JUMP, TUMBLE, blockingBoxes, carry, climbTarget, findGrip, holdBreaks, holdPlace, idleMove, landing, losesFooting,
  movePrompt, poseFor, startJump, takeoffSpeed, toLocal, toWorld, topHeightAt, vehicleMotion, vehicleTop,
  profileAt, vaultAt, vaultTarget, vaultTime } from './foot-moves/moves.mjs';
import { resolveCircleAll } from '../src/sim/collide.ts';
import { segmentCrossesWall } from '../src/sim/boundary.ts';
import { ROOF_STEP_M, circleBlockedBand, segmentBlocked, surfaceHeight } from '../src/sim/world.ts';
import { createPassengerHandoff } from './boarding/handoff.mjs';
import { DRIVER_ID } from './driver-door/script.mjs';
import { CITY_ASSET_ROOT } from './asset-root.mjs';
import { DRIVER_FILE } from './occupants/index.js';

// `vehiclesAt(point)` (optional): every vehicle body near a plan point whatever its height, so a
// walker standing on a roof or jumping over one still meets it (waterfront/foot-moves).
export function createOnFoot(scene, world, shadows, obstaclesAt, pavement, supportHeight, vehiclesAt = null, boardingPose = car => car) {
  let walker = null;
  // Beyond walking: the move (jump phases, a hold, a climb, a tumble), the vehicle stood on, the
  // vehicles near the walker this tick, and their previous poses and motions (for riding).
  let move = idleMove(), mount = null, hold = null, wantJump = false, wantGrab = false, near = [], drawnY = null, lastVault = null;
  // On the skateboard (waterfront/skateboard): it moves the walker and poses the body until the walk ends.
  let board = null;
  function offBoard() { const was = board; board = null; was?.off(); }
  const lastPose = new Map(), lastMotion = new Map(), tops = new Map();
  const contact = new ContactShadows(3);
  // One broad body shadow plus a tight, fading contact beneath each loaded
  // shoe. Read the final skeleton after the vehicle-to-walker pose handoff.
  const ankle = new Vector3(), toe = new Vector3();
  let shoes;
  function shoeShadows(root, floor) {
    if (!root) return;
    shoes ??= ['L','R'].map(side => ({
      foot: root.getObjectByName('Bip01_' + side + '_Foot'),
      tip: root.getObjectByName('Bip01_' + side + '_Toe0'),
    }));
    for (const {foot, tip} of shoes) {
      if (!foot || !tip) continue;
      ankle.setFromMatrixPosition(foot.matrixWorld);
      toe.setFromMatrixPosition(tip.matrixWorld);
      const x = (ankle.x + toe.x) / 2, z = (ankle.z + toe.z) / 2;
      const y = support(x, z, floor) ?? floor;
      const gap = Math.min(toe.y - .03, ankle.y - .075) - y;
      if (gap < -.08 || gap >= .13) continue;
      const weight = 1 - Math.max(0, gap) / .13;
      const heading = Math.atan2(toe.x - ankle.x, ankle.z - toe.z);
      contact.add(x, y, z, heading, .24 * weight, .43 * weight);
    }
  }
  scene.add(contact.mesh);
  let bodies = null;
  let loading = false;
  // The walking body starts in the pose the driver left the car in, and the driver getting in
  // starts from the walking body's last drawn pose (waterfront/driver-door).
  const handoff = createPassengerHandoff();
  const bytes = async path => {
    const response = await fetch(CITY_ASSET_ROOT + path);
    if (!response.ok) throw Error('Unable to load ' + path);
    return new Uint8Array(await response.arrayBuffer());
  };
  function loadBody() {
    if (bodies || loading) return;
    loading = true;
    // Only one local hero. Keep the original face and fabric normal maps and
    // the matte cutout hair material separate at close camera distances.
    PlayerBodies.load(bytes, shadows, DRIVER_FILE, { driverGait: true }).then(result => {
      bodies = result;
      // Preserve an airborne stride or fall. On a planted stance query the same floor
      // as the simulation at each shoe instead of assuming the body root is a flat plane.
      bodies.setSupportHeight((x,y,z)=>!board && walker?.grounded && move.phase !== 'hold' && move.phase !== 'climb' ? support(x,z,y) : undefined);
      scene.add(bodies.group);
    }).catch(error => console.warn('Walking avatar unavailable', error)).finally(() => { loading = false; });
  }
  function obstacles(point, car) {
    const circles = [];
    const boxes = new Map();
    for (const circle of obstaclesAt(point)) {
      const body = circle.body;
      if (body?.box) boxes.set(body.key, { x: body.x, z: body.z, ...body.box });
      else circles.push(circle);
    }
    return { boxes: [carBox(car), ...boxes.values()], circles };
  }
  /** The vehicles near (x, z) with their tops: the taxi (`car`) and every vehicle body around. */
  function vehiclesNear(x, z, car) {
    const seen = new Map();
    const add = body => {
      if (!body?.box || seen.has(body.key)) return;
      const kind = body.kind ?? 'sedan', height = body.height ?? 1.5;
      const id = kind + ':' + body.box.hl.toFixed(2) + ':' + height.toFixed(2);
      let top = tops.get(id);
      if (!top) tops.set(id, top = vehicleTop(kind, body.box.hl, body.box.hw, height));
      seen.set(body.key, { key: body.key, top, pose: { x: body.x, y: body.y ?? 0, z: body.z, heading: body.box.heading } });
    };
    if (car) add({ key: 'taxi', kind: 'taxi', height: CAR.bodyHeight, x: car.x, y: car.y, z: car.z, box: { heading: car.heading, hl: CAR.halfLength, hw: CAR.halfWidth } });
    for (const c of obstaclesAt({ x, z, y: walker?.y })) add(c.body);
    for (const c of vehiclesAt?.({ x, z }) ?? []) add(c.body);
    const out = [...seen.values()];
    for (const v of out) {
      v.motion = vehicleMotion(lastPose.get(v.key), v.pose, DT, lastMotion.get(v.key));
      v.speed = v.motion.speed;
    }
    return out;
  }
  function remember(vehicles) {
    for (const v of vehicles) { lastPose.set(v.key, v.pose); lastMotion.set(v.key, v.motion); }
    if (lastPose.size > 64) for (const k of lastPose.keys()) if (!vehicles.some(v => v.key === k)) { lastPose.delete(k); lastMotion.delete(k); }
  }
  /** What a walker stands on at (x, z): the ground or a deck (main.js's support), or a vehicle top in step reach. */
  function support(x, z, feetY) {
    const base = supportHeight?.(x, z, feetY);
    let best = base ?? null;
    for (const v of near) {
      const h = topHeightAt(v.top, v.pose, x, z);
      if (h !== null && h <= feetY + ROOF_STEP_M && (best === null || h > best)) best = h;
    }
    return best;
  }
  function groundAt(x, z, y) {
    pavement.prepare(x, z);
    const terrain = surfaceHeight(world, x, z, y), deck = support(x, z, y);
    return deck != null && deck <= y + ROOF_STEP_M ? Math.max(terrain, deck) : terrain;
  }
  /** The walker's obstacles for a step: vehicles cut down to the parts above its reach. */
  function stepObstacles() {
    const circles = [], boxes = [];
    for (const circle of obstaclesAt(walker)) if (!circle.body?.box) circles.push(circle);
    const allowance = walker.grounded ? ROOF_STEP_M : JUMP.tuck;
    for (const v of near) {
      // Never a wall for its own rider: what is under the walker is under its feet.
      if (v.key === mount && walker.grounded) { boxes.push(...blockingBoxes(v.top, v.pose, walker.y, ROOF_STEP_M)); continue; }
      boxes.push(...blockingBoxes(v.top, v.pose, walker.y, allowance));
    }
    return { boxes, circles };
  }
  /** The vehicle top the walker's feet are on, or null. */
  function standingOn() {
    if (!walker?.grounded) return null;
    for (const v of near) {
      const h = topHeightAt(v.top, v.pose, walker.x, walker.z);
      if (h !== null && Math.abs(h - walker.y) < 0.06 && h - v.pose.y > 0.3) return v.key;
    }
    return null;
  }
  /** Leave a vehicle moving at its speed: thrown (a tumble on landing) when it is fast. */
  function thrown(v, up) {
    const m = v?.motion ?? { vx: 0, vz: 0, speed: 0 };
    const speed = Math.hypot(m.vx, m.vz);
    const heading = speed > 0.5 ? Math.atan2(m.vx, -m.vz) : walker.heading;
    walker = { ...walker, heading: speed > 0.5 ? heading : walker.heading, speed: speed > 0.5 ? speed : walker.speed * 0.5, vy: up, grounded: false, dodge: null };
    move = speed > 2.5 ? { phase: 'tumble', stage: 'fly', t: 0 } : { phase: 'air', t: 0, air: 0.6 };
    hold = null; mount = null;
  }
  function takeHold(grip) {
    hold = grip;
    mount = null;
    // The body moves from where it was to the hanging place over the first moment (no pop).
    move = { phase: 'hold', t: 0, feet: grip.feet !== null, gripWorld: null, from: { x: walker.x, y: walker.y, z: walker.z } };
  }
  function stepHold(vehicles) {
    const v = vehicles.find(c => c.key === hold.key);
    if (!v) { hold = null; move = { phase: 'air', t: 0, air: 0.5 }; walker = { ...walker, grounded: false, vy: 0, speed: 0 }; return; }
    // (Space: climb up where it can, else let go; G still lets go, though no prompt names it)
    const letGo = wantGrab || (wantJump && !hold.climb);
    if (letGo) { wantGrab = wantJump = false; const p = holdPlace(hold, v.pose); walker = { ...walker, x: p.x, z: p.z }; thrown(v, 0.3); return; }
    if (wantJump && hold.climb) {
      wantJump = false;
      const to = climbTarget(v.top, hold.along, hold.across, hold.side, hold.h);
      if (to) { move = { phase: 'climb', t: 0, dur: HOLD.climb, key: v.key, from: toLocal(v.pose, walker.x, walker.z), fromY: walker.y - v.pose.y, to, gripWorld: move.gripWorld }; return; }
    }
    wantJump = false;
    const broke = holdBreaks(v.motion, hold.feet !== null);
    const p = holdPlace(hold, v.pose, groundAt(walker.x, walker.z, walker.y));
    const u = move.from ? Math.min(1, (move.t + DT) / HOLD.settle) : 1, e = u * u * (3 - 2 * u);
    const at = move.from && u < 1 ? { x: move.from.x + (p.x - move.from.x) * e, y: move.from.y + (p.y - move.from.y) * e, z: move.from.z + (p.z - move.from.z) * e } : p;
    walker = { ...walker, x: at.x, y: at.y, z: at.z, heading: p.heading, speed: 0, vy: 0, grounded: hold.feet !== null, dodge: null };
    move = { ...move, t: move.t + DT, gripWorld: p.grip, breaks: broke };
    if (broke) { thrown(v, 0.8); move.breaks = broke; }
  }
  function stepClimb(vehicles) {
    const v = vehicles.find(c => c.key === move.key);
    if (!v) { move = idleMove(); hold = null; return; }
    const t = move.t + DT, u = Math.min(1, t / move.dur);
    // Up first (hands on the edge), then over it onto the top.
    const rise = Math.min(1, u / 0.6), over = Math.max(0, (u - 0.45) / 0.55);
    const along = move.from.along + (move.to.along - move.from.along) * over * over * (3 - 2 * over);
    const across = move.from.across + (move.to.across - move.from.across) * over * over * (3 - 2 * over);
    const p = toWorld(v.pose, along, across);
    const y = v.pose.y + move.fromY + (move.to.h - move.fromY) * Math.sin(rise * Math.PI / 2);
    const g = toWorld(v.pose, hold.along, hold.across);
    walker = { ...walker, x: p.x, y, z: p.z, speed: 0, vy: 0, grounded: false, dodge: null };
    move = { ...move, t, gripWorld: { x: g.x, y: v.pose.y + hold.h, z: g.z } };
    if (u >= 1) {
      walker = { ...walker, y: v.pose.y + move.to.h, grounded: true };
      move = { phase: 'land', t: 0, ...landing(-1.2) };
      hold = null;
      mount = v.key;
    }
  }
  /** Jump on (item 9): from beside a vehicle onto the nearest flat part of its top, riding its frame. */
  function startVault(v, to) {
    const from = { ...toLocal(v.pose, walker.x, walker.z), y: walker.y - v.pose.y };
    // (the hands go to the top's edge between the walker and the landing)
    const ea = Math.max(-v.top.hl, Math.min(v.top.hl, from.along)), ec = Math.max(-v.top.hw, Math.min(v.top.hw, from.across));
    const edgeH = profileAt(v.top, v.top.hl - Math.max(-v.top.hl + .05, Math.min(v.top.hl - .05, ea)));
    const target = toWorld(v.pose, to.along, to.across);
    const heading = Math.hypot(target.x - walker.x, target.z - walker.z) > .2 ? Math.atan2(target.x - walker.x, -(target.z - walker.z)) : walker.heading;
    move = { phase: 'vault', t: 0, dur: vaultTime(to.h - from.y), key: v.key, from, to, edge: { along: ea, across: ec, h: edgeH }, heading, part: to.part, gripWorld: null };
    mount = null;
    walker = { ...walker, heading, speed: 0, dodge: null };
  }
  function jumpDown(v) {
    const { along, across } = toLocal(v.pose, walker.x, walker.z), t = v.top;
    const sides = [[t.hl - along, 1, 0], [t.hl + along, -1, 0], [t.hw - across, 0, 1], [t.hw + across, 0, -1]].sort((a, b) => a[0] - b[0]);
    const [dist, na, nc] = sides[0];
    const o = toWorld({ x: 0, z: 0, heading: v.pose.heading }, na, nc);
    const m = v.motion ?? { vx: 0, vz: 0 };
    // (out at a pace that clears the edge in the hop, plus the vehicle's own motion)
    const out = Math.min(3.8, Math.max(1.6, (dist + 0.75) / 0.55)), vx = o.x * out + m.vx, vz = o.z * out + m.vz;
    walker = { ...walker, heading: Math.atan2(vx, -vz), speed: Math.hypot(vx, vz), vy: 2.4, grounded: false, dodge: null };
    move = { phase: 'air', t: 0, air: 1, from: walker.y, down: true };
    mount = null;
  }
  function stepVault(vehicles) {
    const v = vehicles.find(c => c.key === move.key);
    if (!v) { move = { phase: 'air', t: 0, air: 0.5 }; walker = { ...walker, grounded: false, vy: 0, speed: 0 }; return; }
    const t = move.t + DT, u = Math.min(1, t / move.dur);
    const p = vaultAt(move.from, move.to, u), w = toWorld(v.pose, p.along, p.across), e = toWorld(v.pose, move.edge.along, move.edge.across);
    walker = { ...walker, x: w.x, y: v.pose.y + p.y, z: w.z, heading: move.heading + (v.pose.heading - (move.vehicleHeading ?? v.pose.heading)), speed: 0, vy: 0, grounded: false, dodge: null };
    move = { ...move, t, vehicleHeading: move.vehicleHeading ?? v.pose.heading, gripWorld: { x: e.x, y: v.pose.y + move.edge.h, z: e.z } };
    if (u >= 1) {
      walker = { ...walker, y: v.pose.y + move.to.h, grounded: true };
      lastVault = { key: v.key, part: move.part };
      move = { phase: 'land', t: 0, ...landing(-1.6), from: 'vault', part: move.part };
      mount = v.key;
    }
  }
  // The test src/sim/foot.ts exitSpot() runs for each of its four spots, for one circle of
  // radius r at a world point beside `car`: the ground there is at the car's level, no building
  // or wall is in the way from the car to it, and no vehicle, prop or person overlaps it.
  // `ownCar`: the car's own body counts too. Returns the ground's height, or null when blocked.
  function freeAt(vehicle, x, z, r, ownCar) {
    const car = boardingPose(vehicle);
    pavement.prepare(car.x, car.z);
    const terrain = surfaceHeight(world, x, z, car.y), deck = supportHeight?.(x, z, car.y);
    const height = deck != null && deck <= car.y + ROOF_STEP_M ? Math.max(terrain, deck) : terrain;
    const raised = car.y !== vehicle.y;
    if (Math.abs(car.y - height) > (raised ? ROOF_STEP_M : FOOT.height * .65)) return null;
    const band = { bottom: height + ROOF_STEP_M, top: height + FOOT.height };
    if (circleBlockedBand(world, x, z, r, band.bottom, band.top)) return null;
    if (segmentBlocked(world, car.x, car.z, x, z, band)) return null;
    if (segmentCrossesWall(world.walls, car.x, car.z, x, z)) return null;
    // Limit the door sweep to the boarding level on a pier, clear of traffic below.
    const { boxes, circles } = obstacles(raised ? { x, y: height, z } : { x, z }, car);
    if (resolveCircleAll(world, x, z, r, ownCar ? boxes : boxes.slice(1), circles, x, z, band).hit) return null;
    return height;
  }
  function stepMove(input, car, pace) {
    if (move.phase === 'hold') { stepHold(near); return; }
    if (move.phase === 'climb') { wantJump = wantGrab = false; stepClimb(near); return; }
    if (move.phase === 'vault') { wantJump = wantGrab = false; stepVault(near); return; }
    // Riding: the vehicle under the feet carries the walker, or throws it off.
    if (mount && walker.grounded) {
      const v = near.find(c => c.key === mount), prev = lastPose.get(mount);
      if (v && prev) {
        const c = carry(prev, v.pose, walker.x, walker.z, walker.heading);
        walker = { ...walker, x: c.x, z: c.z, heading: c.heading, y: walker.y + c.dy };
        if (losesFooting(v.motion)) { thrown(v, 0.6); move.reason = 'slid'; }
      }
    }
    if (wantGrab) {
      wantGrab = false;
      const grip = move.phase !== 'tumble' ? findGrip(near, walker.x, walker.z, walker.y, FOOT.radius) : null;
      if (grip) { takeHold(grip); stepHold(near); return; }
    }
    if (wantJump) {
      wantJump = false;
      // Beside a vehicle (and not on it), Space jumps on; a moving one is taken by its nearest edge.
      const ready = walker.grounded && move.phase !== 'tumble' && move.phase !== 'crouch' && !(move.phase === 'land' && move.t < move.dur * .6);
      const to = ready && !mount ? vaultTarget(near, walker.x, walker.z, walker.y, FOOT.radius) : null;
      const grip = to?.moving ? findGrip(near, walker.x, walker.z, walker.y, FOOT.radius) : null;
      if (grip) { takeHold(grip); stepHold(near); return; }
      if (to) { startVault(near.find(c => c.key === to.key), to); stepVault(near); return; }
      // On a vehicle's top, Space jumps down: a hop off its nearest side, out and clear of it.
      const under = ready && mount ? near.find(c => c.key === mount) : null;
      if (under) { jumpDown(under); return; }
      if (walker.grounded && move.phase !== 'tumble') move = startJump(move, walker.speed);
    }
    const tumbling = move.phase === 'tumble';
    // The shared pedestrian simulation defaults to a jog. Use a strolling pace to explore the street.
    // (`pace`: the walk to the driver's door sets its own share of the jog.)
    const cadence = pace ?? (input.brake > .5 ? .78 : .52);
    let throttle = input.throttle * cadence, steer = input.steer, brake = input.brake;
    if (move.phase === 'land') throttle *= JUMP.landControl + (1 - JUMP.landControl) * Math.min(1, move.t / move.dur);
    if (tumbling) {
      // A slide to a stop, then getting up: no control.
      const slide = move.stage === 'roll' ? Math.max(0, walker.speed - TUMBLE.friction * DT) : 0;
      throttle = slide / FOOT.walk; steer = 0; brake = 0;
    }
    const before = walker;
    const { boxes, circles } = stepObstacles();
    walker = stepFoot(world, walker, { ...input, steer, brake, throttle }, boxes, circles, support);
    // The phases of a move.
    if (move.phase === 'crouch') {
      move = { ...move, t: move.t + DT };
      if (move.t >= move.dur && walker.grounded) {
        walker = { ...walker, grounded: false, vy: takeoffSpeed(walker.speed), dodge: null };
        move = { phase: 'air', t: 0, air: 1, from: walker.y };
        mount = null;
      }
    } else if (move.phase === 'air' || (tumbling && move.stage === 'fly')) {
      move = { ...move, t: move.t + DT };
      if (walker.grounded) {
        if (tumbling) move = { phase: 'tumble', stage: 'roll', t: 0 };
        else move = { phase: 'land', t: 0, ...landing(before.vy - FOOT.gravity * DT) };
      } else if (!tumbling && Math.abs(before.speed) > 0.8 && Math.hypot(walker.x - before.x, walker.z - before.z) < Math.abs(before.speed) * DT * 0.5) {
        // A jump stopped by a vehicle's side: the hands take its edge when one is in reach.
        const grip = findGrip(near, walker.x, walker.z, walker.y, FOOT.radius);
        if (grip) { takeHold(grip); stepHold(near); return; }
      }
    } else if (move.phase === 'land' || (tumbling && move.stage !== 'fly')) {
      move = { ...move, t: move.t + DT };
      if (tumbling && move.stage === 'roll' && move.t >= TUMBLE.roll) move = { phase: 'tumble', stage: 'getup', t: 0 };
      else if (tumbling && move.stage === 'getup' && move.t >= TUMBLE.getUp) move = idleMove();
      else if (!tumbling && move.t >= move.dur) move = idleMove();
      if (!walker.grounded && !tumbling) move = { phase: 'air', t: 0, air: 0.5 };
    } else if (!walker.grounded) {
      // Walked off a drop (a kerb, a bonnet's edge): the fall lands like a jump.
      move = { phase: 'air', t: 0, air: 0.4 };
    } else if (Math.abs(before.speed) > 4.5 && Math.abs(input.throttle) > 0.5) {
      // Sprinting into the side or the back of a vehicle: the hands take an edge in reach.
      const blocked = Math.hypot(walker.x - before.x, walker.z - before.z) < Math.abs(before.speed) * DT * 0.3;
      if (blocked) {
        const grip = findGrip(near, walker.x, walker.z, walker.y, FOOT.radius);
        if (grip && grip.d < 0.25) { takeHold(grip); stepHold(near); return; }
      }
    }
    if (walker.grounded) mount = standingOn();
  }
  return {
    get player() { return walker; },
    /** The walking body has loaded (it loads on the first exit). */
    get ready() { return Boolean(bodies); },
    handoff,
    preload: loadBody,
    /** waterfront/driver-door: is a circle at a world point beside the parked `car` free of buildings, vehicles and people? */
    clearAt(car, x, z, r) { return freeAt(car, x, z, r, false) !== null; },
    /** A walker's state at a world point beside `car`, or null when it cannot stand there. */
    standAt(car, x, z, heading) {
      const y = freeAt(car, x, z, FOOT.radius, true);
      return y === null ? null : makeFoot(x, y, z, heading);
    },
    /** Walking begins at `foot` (a walker's state): the end of the driver's door sequence. */
    begin(foot) { offBoard(); walker = { ...foot }; move = idleMove(); mount = null; hold = null; drawnY = null; loadBody(); },
    get visible() { return Boolean(walker && bodies); },
    /** Step onto `rider` (waterfront/skateboard/index.js): { step(jump, car), walker(), draw(root, dt, alpha), before(), eye(), off() }. */
    mount(rider) { offBoard(); if (!walker) return false; board = rider; move = idleMove(); mount = null; hold = null; wantJump = wantGrab = false; walker = board.walker(walker); return true; },
    dismount() { if (!board) return; offBoard(); drawnY = null; },
    get riding() { return Boolean(board); },
    /** What the walker rides can be left with F (the skateboard; not a tumble). */
    get canLeave() { return Boolean(board?.leave); },
    leaveMount() { return Boolean(board?.leave?.()); },
    /** Where the camera looks at the rider, between two steps. */
    get eye() { return board?.eye() ?? walker; },
    /** The world as a walker meets it: the ground, the walls and what stands around (for the skateboard). */
    space: { height: groundAt, wall: (x, z, y) => circleBlockedBand(world, x, z, 0.25, y + 0.6, y + 1.6), circles: obstaclesAt },
    canEnter(car) {
      if (board || !walker || hold || move.phase === 'climb' || move.phase === 'vault' || move.phase === 'tumble') return false;
      const pose = boardingPose(car);
      if (pose.y !== car.y && walker.y < pose.y - ROOF_STEP_M) return false;
      return canEnterCar(world, pose, walker.x, walker.z, walker.y);
    },
    /** The walker stands on a vehicle or holds on to one (traffic leaves it out of its pedestrians). */
    /** In the air, holding on, climbing or tumbling: F (get in, take, board) waits until the walker stands. */
    get busy() { return Boolean(walker) && (Boolean(board) || ['crouch', 'air', 'hold', 'climb', 'vault', 'tumble'].includes(move.phase)); },
    get aboard() { return Boolean(walker && (mount || hold || move.phase === 'climb' || move.phase === 'vault')); },
    /** What the walker's body is doing beyond walking (for scripted checks and the prompt). */
    get move() { return { phase: move.phase, stage: move.stage ?? null, mount, hold: hold && { key: hold.key, label: hold.label, side: hold.side, feet: hold.feet, climb: hold.climb }, breaks: move.breaks ?? null,
      vault: move.phase === 'vault' ? { key: move.key, part: move.part, t: move.t, dur: move.dur } : null, part: move.part ?? (mount && lastVault?.key === mount ? lastVault.part : null) }; },
    /** What Space does right now: { jump, grab } labels (no grab key is prompted: item 9). */
    prompt() {
      if (!walker || board) return { jump: '', grab: '' };
      const vault = !hold && !mount && walker.grounded && !['climb', 'vault', 'tumble'].includes(move.phase) ? vaultTarget(near, walker.x, walker.z, walker.y, FOOT.radius) : null;
      return movePrompt({ phase: move.phase, onTop: Boolean(mount), canClimb: Boolean(hold?.climb), vault });
    },
    leave(car) {
      if (!car.grounded || Math.hypot(car.speed, car.lateral) > 0.4) return false;
      const pose = boardingPose(car);
      const { boxes, circles } = obstacles(pose, pose);
      pavement.prepare(car.x,car.z);
      // A door beside a drop must not put the player on the street under the pier.
      const avoid = pose.y === car.y ? null : (x, z) => groundAt(x, z, pose.y) < pose.y - ROOF_STEP_M;
      walker = exitSpot(world, pose, boxes, circles, avoid, supportHeight);
      if (walker) loadBody();
      return Boolean(walker);
    },
    enter() { offBoard(); walker = null; move = idleMove(); mount = null; hold = null; near = []; drawnY = null; },
    /** Space / Y: jump (a crouch, then the take-off), or climb up from a hold. */
    jump() { if (walker) wantJump = true; },
    /** G / LB: take hold of the nearest edge in reach, or let go. */
    grab() { if (walker) wantGrab = true; },
    step(input, car, pace) {
      if (board) { near = []; const jump = wantJump; wantJump = wantGrab = false; board.step(input, jump, car); if (board) walker = board.walker(walker); return; }
      pavement.prepare(walker.x,walker.z);
      near = vehiclesNear(walker.x, walker.z, car && boardingPose(car));
      try { stepMove(input, car, pace); } finally { remember(near); }
    },
    /** `alpha`: how far this frame is between the last two steps (only the skateboard needs it). */
    draw(dt, hideBody = false, alpha = 1) {
      if (board) {
        // (the ride goes on and the camera with it while the body still loads)
        const { x, y, z, heading } = board.eye();
        board.before();
        contact.begin();
        bodies?.begin();
        bodies?.add('taxi-driver', x, y, z, heading, 0, dt, undefined, null, null, poseFor(idleMove(), walker));
        board.draw(bodies?.rootOf?.('taxi-driver') ?? null, dt, alpha, contact);
        bodies?.end();
        contact.end();
        drawnY = null;
        return;
      }
      if (!bodies) return;
      bodies.begin();
      contact.begin();
      if (hideBody) drawnY = null; // Returning to chase must start at the current floor.
      else if (walker) {
        const { x, z, heading, speed } = walker;
        // A step up onto a bumper or a curb is drawn over a moment (the knee lifts), never a pop.
        const y = drawnY === null || walker.y < drawnY || move.phase !== 'ground' ? walker.y : drawnY + (walker.y - drawnY) * (1 - Math.exp(-dt / 0.06));
        drawnY = y;
        const pose = poseFor(move, walker);
        bodies.add('taxi-driver', x, y, z, heading, speed, dt, undefined, null, null, pose);
        // Optional: a body set without rootOf (a test stub) skips the pose handoff.
        const root = bodies.rootOf?.('taxi-driver');
        handoff.walker(DRIVER_ID, root, dt);
        if (walker.grounded) {
          contact.add(x,y,z,heading,.65,.47);
          shoeShadows(root, walker.y);
        }
        else if(move.phase==='air'||move.phase==='tumble'){const g=groundAt(x,z,walker.y);if(walker.y-g<2.5)contact.add(x,g,z,heading,.65*(1-(walker.y-g)/3),.47*(1-(walker.y-g)/3));}
      }
      bodies.end();
      contact.end();
    },
  };
}
