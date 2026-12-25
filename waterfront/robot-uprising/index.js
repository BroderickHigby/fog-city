// Guns and robots (owner, 2026-12-24): press 1 (Y on a controller) to pull a gun; everyone near you turns into a robot
// and comes for you; put the gun away, or be overrun, and they turn back. main.js calls: key, padButtons, tick (each
// fixed step), footInput, look (the driving camera), camera (on foot), frame (after the bodies are posed). README.md.
import { Quaternion, Vector3 } from 'three';
import { GUNS, firstHit, pickBearing, pickTarget, spreadShot } from './guns.mjs';
import { TUNE, calm, createUprising, hit, rise, step, taken, targets } from './uprising.mjs';
import { createAim } from './aim.js';
import { createEffects } from './effects.js';
import { createGuns } from './gun-models.js';
import { createGunHud } from './hud.js';
import { createPoser, gunPose, lowHand, braceRay } from './pose.js';
import { BORE } from './ray-model.js';
import { createUprisingSound } from './sound.mjs';
export { createCrowdRobots } from './crowd-robots.js';

const BEST = 'fogcity-robots-best', RAISED = 'fogcity-gun-raised', AWAY = 'fogcity-gun-away', UP = new Vector3(0, 1, 0);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * o: { scene, camera, renderer, canvas, hud, crowd (createCrowdRobots), allowed() -> bool, playing() -> bool (no menu),
 *   walker() -> foot state or null, carry() -> bool (on foot with nothing else in hand), car() -> car state, carHalf {hl, hw}, people() -> list, ground(x, z, y), solid(x, z, y),
 *   things(point), sees(a, b) -> bool, wallAt(x, y, z) -> bool, carAim() (the driver's gun is by bearing) ,
 *   footRoot(), driverRoot(), eyeLevel(), sound(), storage, warmGroups(), seed }
 */
export function createGunplay(o) {
  const { scene, camera, renderer, canvas, crowd } = o;
  const state = createUprising(o.seed ?? 7), effects = createEffects(scene), guns = createGuns(), poser = createPoser(), hud = createGunHud(o.hud);
  scene.add(guns.group); crowd.attach(state, effects);
  let gun = null, last = GUNS[0], wait = 0, kick = 0, punch = 0, hurt = 0, onFoot = false, wasPlaying = true, pad = null, padHeld = {}, target = null, padSeen = false, hadPad = false;
  const seenShots = [], inFlight = []; let placed = null, burst = null;
  let shots = 0, hits = 0, drawn = 0, trigger = false, sinceShot = 9, warmed = 0, warmDone = false, sound = null, noise = Math.random;
  let best = 0; try { best = Number(o.storage?.getItem(BEST)) || 0; } catch { /* no storage: the best of this visit */ }
  // On foot the last gun hangs in the hand (owner, 2026-12-24: "when you get out of the car, maybe you get a gun"): nobody
  // minds it until it is raised. rest: s before a click can raise it again. The two hints go once each has been done.
  let low = false, shown = null, rest = 0, heldBefore = false;
  const did = (k) => { try { return Boolean(o.storage?.getItem(k)); } catch { return false; } }, learned = { [RAISED]: did(RAISED), [AWAY]: did(AWAY) };
  const learn = (k) => { if (learned[k]) return; learned[k] = true; try { o.storage?.setItem(k, '1'); } catch { /* known for this visit */ } };
  const carries = () => !gun && Boolean(o.walker()) && o.carry() && o.allowed() && !o.busy();
  const pointer = createAim(canvas, { ready: () => low, armed: () => Boolean(gun), playing: () => o.playing(), stick: o.stick }), { aim } = pointer;
  // The camera's own move from where it was to the shoulder and back again.
  const blend = { t: 1, of: .3, at: new Vector3(), q: new Quaternion() };
  const dir = new Vector3(), eye = new Vector3(), muzzle = new Vector3(), end = new Vector3(), v = new Vector3(), hand = new Vector3(), aimAt = new Vector3(), side = new Vector3();
  const voice = () => { if (!sound) { const s = o.sound?.(); if (s) sound = createUprisingSound(s); } return sound; };
  const far = (x, z) => Math.hypot(x - camera.position.x, z - camera.position.z);
  const offered = () => !gun && o.allowed();
  function startBlend() { blend.t = 0; blend.at.copy(camera.position); blend.q.copy(camera.quaternion); }

  function pull(next = last) {
    if (!o.allowed()) return false;
    if (!gun) {
      const w = o.walker(); onFoot = Boolean(w);
      pointer.set(w ? w.heading : 0, 0); aim.idle = w ? 0 : 9;
      if (w) startBlend();
      rise(state); hud.clearOver(); drawn++;
    }
    burst = null; gun = last = next; wait = Math.max(wait, .22); target = null;
    guns.show(gun.id); if (gun.id === 'arc') voice()?.ray.charge(); else { sound?.ray.stopCharge(); voice()?.draw(); } pointer.hold();
    return true;
  }
  function stow() {
    if (!gun) return;
    if (o.walker()) startBlend();
    inFlight.length = seenShots.length = 0; sound?.ray.stopCharge();
    rest = 1.2; burst = null; shown = null; gun = null; target = null; trigger = false; aim.button = false; guns.show(null); pointer.free(); calm(state); voice()?.draw();
  }
  const toggle = (g) => { if (gun && gun === g) { learn(AWAY); stow(); } else { if (low) learn(RAISED); pull(g); } };
  /** 1, 2, 3: true when the key is ours. */
  function key(k) {
    const g = GUNS.find((x) => String(x.key) === k);
    if (!g || (!gun && !o.allowed())) return false;
    padSeen = false; toggle(g); return true;
  }

  // ---- the shot
  /** The robot under the sight: from the shoulder's eye (on foot) or by bearing (from the car). */
  function sightOn() {
    if (o.walker()) shoulder(); else { camera.getWorldDirection(dir); eye.copy(camera.position); }
    const available = targets(state), w = o.walker(), me = w ?? o.car();
    // A held burst keeps its first target even if another robot runs through
    // the reticle. Release or turn the sight to deliberately engage a new one.
    const list = burst ? available.filter(r => r === burst.robot) : available;
    const seen = (r) => o.sees({ x: me.x, y: me.y + 1.3, z: me.z }, { x: r.x, y: r.y + 1, z: r.z });
    if (w) {
      const behind = Math.hypot(eye.x - w.x, eye.z - w.z);
      return pickTarget(list.filter((r) => (r.x - w.x) * dir.x + (r.z - w.z) * dir.z > -.2), eye, dir, { range: gun.range + behind, cone: burst ? .105 : aim.pad ? .075 : .03, clear: seen });
    }
    // (both hands on the keys: whoever is nearest in front; with a mouse or stick: what it points at)
    const free = aim.idle > 1.6, yaw = free ? me.heading : Math.atan2(dir.x, -dir.z);
    return pickBearing(list, me, yaw, { range: gun.range * .8, cone: free ? 1.15 : aim.pad ? .2 : .11, clear: seen });
  }
  /** Where a shot along d (unit) from a ends when it meets no robot: a wall, the ground, or its range. */
  function reach(a, d, range) {
    let far_ = range;
    if (d.y < -.01) far_ = Math.min(far_, Math.max(.5, (a.y - o.ground(a.x + d.x * 8, a.z + d.z * 8, a.y)) / -d.y));
    const clear = (l) => o.sees(a, { x: a.x + d.x * l, y: a.y + d.y * l, z: a.z + d.z * l });
    if (clear(far_)) return { l: far_, solid: d.y < -.01 && far_ < range };
    let lo = 0, hi = far_;
    for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; if (clear(m)) lo = m; else hi = m; }
    return { l: lo, solid: true };
  }
  function wound(r, damage, d, push) {
    hits++; hud.hit();
    const broke = hit(state, r, damage, { x: d.x * push, z: d.z * push });
    effects.spark(r.x - d.x * .2, r.y + 1.15 + (noise() - .5) * .5, r.z - d.z * .2, broke ? 6 : 12, { speed: 4, up: 2, floor: r.y, dir: { x: -d.x * 2, y: 1, z: -d.z * 2 } });
    voice()?.clank(far(r.x, r.z));
  }
  function pan(r) {
    return Math.max(-.8, Math.min(.8, v.set(r.x,r.y+1.2,r.z).project(camera).x));
  }

  // Resolve a tracer only against the body it intersected at launch. A changed
  // sight, a robot walking behind it or a car breaking it cannot redirect the hit.
  function land(round) {
    const {robot:r, line, end:at, solid, gun:weapon} = round;
    if (!r) {
      if (solid) effects.spark(at.x, at.y, at.z, 5, {speed:2, life:.21, floor:at.y-1});
      return;
    }
    if (state.robots.get(r.id) !== r || !targets(state).includes(r)) return;
    hits++; hud.hit();
    const broke = hit(state, r, weapon.damage, { x: line.x * weapon.push, z: line.z * weapon.push }, 'ray');
    const ignite = !broke && effects.ray.impact(r, r.hp <= TUNE.hp * .67);
    effects.spark(r.x-line.x*.16, r.y+1.23, r.z-line.z*.16, 24,
      { speed:5.5, up:2.1, floor:r.y, life:.36, dir:{x:-line.x*2,y:1,z:-line.z*2} });
    voice()?.ray.impact(far(r.x,r.z),pan(r),ignite);
    if (broke && gun === weapon) {
      wait = Math.max(wait, .42);
      if (burst?.robot === r) {
        burst.spent = true;
        if (trigger) voice()?.ray.charge();
      }
    }
  }
  function discharge() {
    wait = gun.every; kick = 1; punch = Math.max(punch, gun.kick * .5); sinceShot = 0; shots++;
    voice()?.fire(gun.id);
  }
  function fire() {
    if (burst?.spent) return;
    if (gun !== placed) { const m = o.walker() ?? o.car(); muzzle.set(m.x, m.y + 1.4, m.z); } else { guns.group.updateWorldMatrix(true, true); guns.muzzle(gun.id, muzzle); }
    target = sightOn();
    if (burst && !target) return;
    if (target && gun.flight) { const r = target.robot; aimAt.set(r.x,r.y+1.23,r.z); }
    else if (target) { const r = target.robot; aimAt.set(r.x, r.y + Math.min(1.45, Math.max(.7, target.at ?? 1.2 + r.y) - (target.at === undefined ? 0 : r.y)), r.z); }
    else if (o.walker()) { const e = reach(eye, dir, gun.range); aimAt.copy(eye).addScaledVector(dir, Math.max(4, e.l)); }
    else { const yaw = aim.idle > 1.6 ? o.car().heading : Math.atan2(dir.x, -dir.z); aimAt.set(muzzle.x + Math.sin(yaw) * 30, muzzle.y - .6, muzzle.z - Math.cos(yaw) * 30); }
    const line = v.copy(aimAt).sub(muzzle).normalize().clone();
    if (gun.flight) {
      const e = reach(muzzle, line, gun.range);
      const met = firstHit(targets(state), muzzle, line, e.l);
      // The sight can see past something that blocks the muzzle. Do not
      // shoot through that obstacle or switch to the intervening robot.
      if (burst && met?.robot !== burst.robot) return;
      if (met && !burst) burst = {robot:met.robot, yaw:aim.yaw, pitch:aim.pitch, spent:false};
      discharge();
      const stop = muzzle.clone().addScaledVector(line, met?.along ?? e.l);
      inFlight.push({robot:met?.robot, line, end:stop, solid:e.solid, gun, left:gun.flight});
      const floor = (o.walker() ?? o.car()).y;
      effects.ray.tracer(muzzle, stop, gun.flight, floor);
      return;
    }
    discharge();
    const drawn_ = { gun, line, ends: [] }; seenShots.push(drawn_);
    const list = targets(state);
    for (let i = 0; i < gun.pellets; i++) {
      const d = spreadShot(line, gun.spread, noise() * Math.PI * 2, noise()), e = reach(muzzle, d, gun.range), met = firstHit(list, muzzle, d, e.l);
      const l = met ? met.along : e.l;
      end.set(muzzle.x + d.x * l, muzzle.y + d.y * l, muzzle.z + d.z * l);
      drawn_.ends.push(end.clone());
      if (met) wound(met.robot, gun.damage, d, gun.push / Math.sqrt(gun.pellets));
      else if (e.solid) effects.spark(end.x, end.y, end.z, 3, { speed: 2, up: 1.5, life: .25, floor: end.y - 1, tint: [2, 1.6, 1.1] });
    }
  }

  function events() {
    for (const e of state.events) {
      const r = e.robot;
      if (e.type === 'broke') {
        const blast = e.how === 'ray', distance = far(r.x, r.z);
        effects.broke(r, e.vx, e.vz, blast);
        if (blast) {
          voice()?.ray.explosion(distance, pan(r));
          punch = Math.max(punch, 1.85 / (1 + distance * .085));
        } else {
          voice()?.crash(distance);
          if (e.how === 'car') punch = Math.max(punch, .5);
        }
      }
      else if (e.type === 'gather') { effects.gather(r, e.seconds); voice()?.change(far(r.x, r.z)); }
      else if (e.type === 'whole') effects.whole(r);
      else if (e.type === 'turn') voice()?.change(far(r.x, r.z));
      else if (e.type === 'struck') { hurt = 1; punch = 1; voice()?.struck(); o.rumble?.(); }
      else if (e.type === 'overrun') {
        best = Math.max(best, e.broken); try { o.storage?.setItem(BEST, String(best)); } catch { /* kept for this visit */ }
        hud.over(e.broken, best); voice()?.over(); stow();
      }
    }
    state.events.length = 0;
  }

  /** The controller: the D-pad's sides pull the gun and change it, down puts it away (Y is the car door: pad-buttons.mjs). */
  function padButtons(p, menu) {
    pad = p; const b = (i) => Boolean(p?.buttons[i]?.pressed), pressed = (i) => { const now = b(i), edge = now && !padHeld[i]; padHeld[i] = now; return edge && !menu; };
    const away = pressed(13), left = pressed(14), right = pressed(15);
    // (a controller that is connected counts from the start; a key of ours gives the words back to the keyboard until it is used)
    if (!p) padSeen = false; else if (!hadPad || p.buttons.some((x) => x.pressed) || Math.abs(p.axes[0]) > .3) padSeen = true;
    hadPad = Boolean(p);
    if (gun && away) toggle(gun);
    else if (left || right) { if (gun) pull(GUNS[(GUNS.indexOf(gun) + (right ? 1 : GUNS.length - 1)) % GUNS.length]); else if (o.allowed()) toggle(last); }
  }

  /** One fixed step. `held`: the fire key. */
  function tick(dt, { held = false } = {}) {
    const playing = o.playing(), w = o.walker();
    if (gun && !o.allowed(true)) stow();
    if (gun && Boolean(w) !== onFoot) { onFoot = Boolean(w); pointer.set(w ? w.heading : 0, 0); if (w) startBlend(); else aim.idle = 9; }
    wait = Math.max(0, wait - dt); sinceShot += dt; rest = Math.max(0, rest - dt);
    low = carries();
    const press = held || (pad?.buttons[7]?.value ?? 0) > .35, clicked = pointer.click();
    if (low && playing && !rest && (clicked || (press && !heldBefore))) { learn(RAISED); trigger = true; pull(last); } // (this press raises it, the next one shoots)
    heldBefore = press;
    for (let i = inFlight.length-1; i >= 0; i--) {
      const round = inFlight[i];
      if ((round.left -= dt) <= 1e-7) { inFlight.splice(i,1); land(round); }
    }
    if (gun) {
      pointer.step(dt, playing ? pad : null, Boolean(target));
      const p = pad?.buttons;
      const wasFiring = trigger;
      trigger = playing && !o.busy() && (held || aim.button || Boolean(w ? (p?.[7]?.value ?? 0) > .35 : p?.[4]?.pressed));
      if (gun.flight && wasFiring && !trigger && playing && !burst?.spent && sinceShot < .3) voice()?.ray.charge();
      if (burst && (!trigger || Math.hypot(wrap(aim.yaw-burst.yaw), aim.pitch-burst.pitch) > .15)) burst = null;
      if (trigger && wait <= 1e-7) fire();
    }
    if (state.on || state.robots.size) {
      const c = o.car(), me = w ?? c;
      step(state, dt, { player: me, car: w ? null : { x: c.x, z: c.z, heading: c.heading, speed: c.speed, ...o.carHalf }, people: o.people, ground: o.ground, solid: o.solid, things: o.things });
      events();
    }
  }

  /** The walker's controls with a gun out: forward is where the camera looks. `keys`: {x, y} -1..1; run. */
  function footInput(keys, run) {
    const w = o.walker(), stickX = pad?.axes[0] ?? 0, stickY = pad?.axes[1] ?? 0, stick = Math.hypot(stickX, stickY) > .16;
    const x = keys.x || (stick ? stickX : 0), y = keys.y || (stick ? -stickY : 0), size = Math.min(1, Math.hypot(x, y));
    let want = aim.yaw, throttle = 0;
    if (size > .1) {
      const a = Math.atan2(x, y), back = sinceShot < .6 && Math.abs(a) > 1.9;
      want = aim.yaw + (back ? wrap(a + Math.PI) : a); throttle = back ? -1 : size;
    }
    const turn = wrap(want - w.heading);
    return { input: { steer: Math.max(-3.4, Math.min(3.4, turn * 4.5)), throttle, brake: Number(run && throttle > 0), actions: 0 } };
  }
  /** What the driving cameras take in place of a drag: the mouse and the stick aim while a gun is out. */
  function look() {
    if (!gun || o.walker()) return null;
    if (aim.idle > 1.6) { aim.yaw *= .94; aim.pitch *= .94; }
    return { yaw: aim.yaw, pitch: Math.max(-.15, Math.min(.68, -aim.pitch)), userLooking: Math.abs(aim.yaw) > .02 || aim.idle < 1.6 };
  }
  /** The eye over the right shoulder and where it looks (eye, dir): in front of any wall behind the player. */
  function shoulder() {
    const w = o.shown?.() ?? o.walker(); // (as drawn: between two ticks)
    const cp = Math.cos(aim.pitch), first = o.eyeLevel(), fx = Math.sin(aim.yaw), fz = -Math.cos(aim.yaw);
    dir.set(fx * cp, Math.sin(aim.pitch), fz * cp); side.set(-fz, 0, fx);
    eye.set(w.x, w.y + (first ? 1.66 : 1.58), w.z);
    if (!first) {
      const wide = Math.max(0, 1.2 - camera.aspect) * 1.4, back = (gun?.flight ? 1.52 : 2.35) + wide;
      let r = 0; // (out from the head along the boom until a wall)
      for (let i = 1; i <= 8; i++) { const k = i / 8; v.copy(eye).addScaledVector(side, (gun?.flight ? .79 : .52) * k).addScaledVector(dir, -back * k); if (o.wallAt(v.x, v.y, v.z)) break; r = k; }
      eye.addScaledVector(side, (gun?.flight ? .79 : .52) * r).addScaledVector(dir, -back * r);
      eye.y = Math.max(eye.y, o.ground(eye.x, eye.z, w.y) + .3);
    }
  }
  /** On foot with a gun: the camera over the right shoulder. False when it is not ours. */
  function view(dt) {
    const w = o.walker();
    if (!gun || !w || o.busy()) return false;
    shoulder();
    camera.position.copy(eye); camera.up.copy(UP); camera.lookAt(v.copy(eye).add(dir));
    const fov = gun.flight && !o.eyeLevel() ? 54 : 62;
    if (Math.abs(camera.fov - fov) > .05) { camera.fov = fov; camera.updateProjectionMatrix(); }
    return true;
  }
  /** After the camera has its place: the blend to and from the shoulder, and a shot's or a blow's jolt. */
  function afterView(dt) {
    if (blend.t < 1) {
      blend.t = Math.min(1, blend.t + dt / blend.of); const k = blend.t * blend.t * (3 - 2 * blend.t);
      camera.position.lerpVectors(blend.at, camera.position, k); v.set(0, 0, 0); camera.quaternion.slerpQuaternions(blend.q, camera.quaternion.clone(), k);
    }
    if (punch > .01) { camera.rotateX(punch * .012); camera.rotateZ(Math.sin(punch * 31) * punch * .012); }
  }

  /** After every body has its pose for this frame. */
  function frame(dt) {
    kick = gun?.flight ? kick * Math.exp(-dt * 18) : Math.max(0, kick - dt * 9); punch *= Math.exp(-dt * 9); hurt = Math.max(0, hurt - dt * 2.2);
    const playing = o.playing(), w = o.walker();
    if (!playing && wasPlaying) pointer.free();
    wasPlaying = playing;
    let x = 0, y = 0;
    const hang = low && !gun && !o.busy() && !o.eyeLevel() ? last.id : null;
    if (!gun && shown !== hang) { shown = hang; guns.show(hang); }
    if (gun) shown = gun.id;
    if (hang) {
      const root = o.footRoot(), bone = root && lowHand(poser, root, aimAt);
      guns.group.visible = Boolean(bone);
      if (bone) {
        side.set(Math.sin(w?.heading ?? 0), 0, -Math.cos(w?.heading ?? 0));
        hand.setFromMatrixPosition(bone.matrixWorld).addScaledVector(aimAt, .085);
        aimAt.addScaledVector(side, .35).normalize();
        guns.group.position.copy(hand); guns.group.up.copy(side); guns.group.lookAt(v.copy(hand).sub(aimAt));
      }
    }
    if (gun) {
      target = sightOn();
      if (gun.flight) guns.charge(.24 + .53 * Math.min(1, sinceShot * 1.5) + kick);
      const me = w ?? o.car(), root = o.busy() ? null : w ? (o.eyeLevel() ? null : o.footRoot()) : o.driverRoot();
      // The arm: along the sight, or at the robot it holds.
      const yaw = target ? Math.atan2(target.robot.x - me.x, -(target.robot.z - me.z)) : !w && aim.idle > 1.6 ? me.heading : Math.atan2(dir.x, -dir.z);
      const up = w && !target ? dir.y : target ? Math.max(-.6, Math.min(.5, (target.robot.y + 1.15 - me.y - (w ? 1.35 : 1.2)) / Math.max(1, target.along))) : 0;
      aimAt.set(Math.sin(yaw), up, -Math.cos(yaw)).normalize();
      let bone = null;
      if (root) {
        // (away from the body's front by more than a shoulder can turn: the gun is held low until the body has turned)
        const off = Math.abs(wrap(yaw - me.heading)), weight = w ? Math.max(0, Math.min(1, (2.5 - off) / .6)) : 1;
        bone = gun.flight && w ? braceRay(poser, root, aimAt, kick, weight) : gunPose(poser, root, aimAt, kick * gun.kick, Boolean(w) && gun.id !== 'pistol' || (w && off < 1.2), weight);
      }
      if (bone) { hand.setFromMatrixPosition(bone.matrixWorld).addScaledVector(aimAt, .085); hand.y += .015; }
      else if (w) { side.set(-dir.z, 0, dir.x).normalize(); hand.copy(camera.position).addScaledVector(dir, (gun.flight ? .355 : .52) - kick * gun.kick * .06).addScaledVector(side, gun.flight ? .235 : .2).addScaledVector(UP, gun.flight ? -.246 : -.21); aimAt.copy(dir); }
      else { const c = o.car(), fx = Math.sin(c.heading), fz = -Math.cos(c.heading); hand.set(c.x + fx * .3 + fz * .75, c.y + 1.35, c.z + fz * .3 - fx * .75).addScaledVector(aimAt, .4); }
      guns.group.position.copy(hand);
      if (gun.flight && target) {
        const r = target.robot;
        aimAt.set(r.x, r.y+1.23-BORE, r.z).sub(hand).normalize();
      }
      v.copy(aimAt); v.y += kick * gun.kick * (gun.flight ? .1 : .22); guns.group.up.copy(UP); guns.group.lookAt(v.multiplyScalar(-1).add(hand));
      guns.group.visible = !o.busy(); placed = gun;
      if (seenShots.length) { guns.group.updateWorldMatrix(true, true); guns.muzzle(gun.id, muzzle); }
      for (const s of seenShots) {
        effects.flash(muzzle, s.line, .7 + s.gun.kick * .8);
        for (const to of s.ends) effects.shot(muzzle, to, { wide: s.gun.pellets > 1 ? .007 : .013 });
      }
      seenShots.length = 0;
      if (target && (!w || aim.pad || gun.flight)) { const r = target.robot; v.set(r.x, r.y + 1.2, r.z).project(camera); if (v.z < 1) { x = v.x * canvas.clientWidth / 2; y = -v.y * canvas.clientHeight / 2; } }
    }
    effects.frame(dt);
    hud.frame(dt, { tip: low ? (learned[RAISED] ? null : 'raise') : gun ? (learned[AWAY] ? null : 'away') : offered() ? 'pull' : null, gun: gun?.id ?? null, sight: !o.busy() && playing, pad: Boolean(pad && padSeen), health: state.health / TUNE.health, broken: state.broken, target, hurt, x, y });
    warm();
  }
  /** Every program this will need, made ready while nothing happens: one a frame, from a second after the drive begins. */
  function warm() {
    if (warmDone || !o.allowed() || ++warmed < 60 || warmed % 6) return;
    const compile = (objects) => renderer.compile({ traverse(f) { objects.forEach(f); }, traverseVisible() {} }, camera, scene);
    if (warmed === 60) { voice(); const all = []; for (const g of [effects.group, guns.group]) g.traverse((x) => { if (x.material) all.push(x); }); compile(all); return; }
    // (bodies go on loading: once a round finds nothing, look again now and then)
    if (!crowd.warm(o.warmGroups(), compile)) warmed = -600;
  }
  return {
    key, padButtons, tick, footInput, look, view, afterView, frame, pull, stow,
    /** Before any body is posed this frame. */
    begin() { poser.begin(); },
    get armed() { return Boolean(gun); },
    /** A gun hangs in the player's hand. */
    get low() { return low; },
    get active() { return Boolean(gun) || state.robots.size > 0; },
    get gun() { return gun; },
    taken: (id) => taken(state, id),
    /** The robots a car should stop for. */
    walkers: () => { const out = []; for (const r of state.robots.values()) if (r.phase !== 'down') out.push(r.body); return out; },
    test: { fire() { if (gun) { wait = 0; fire(); } }, aim: (yaw, pitch) => { aim.yaw = yaw; aim.pitch = pitch; aim.idle = 0; }, hurt(n) { state.health -= n; }, state },
    info: () => ({ gun: gun?.id ?? null, offered: offered(), low, on: state.on, robots: state.robots.size, phases: [...state.robots.values()].reduce((n, r) => { n[r.phase] = (n[r.phase] ?? 0) + 1; return n; }, {}), broken: state.broken, health: Math.round(state.health), best, shots, hits, drawn, target: target?.robot.id ?? null, aim: { ...aim }, effects: effects.info() }),
    dispose() { stow(); sound?.ray.dispose(); pointer.dispose(); hud.dispose(); effects.dispose(); guns.dispose(); crowd.dispose(); poser.begin(); },
  };
}
