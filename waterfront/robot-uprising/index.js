// Guns and robots (owner, 2026-12-24): press 1, 2 or 3 (right on a controller's cross) to pull a gun; everyone near you turns into a robot
// and comes for you; put the gun away, or be beaten, and they turn back. main.js calls: key, padButtons, tick (each
// fixed step), footInput, look (the driving camera), camera (on foot), frame (after the bodies are posed). README.md.
import { Quaternion, Vector3 } from 'three';
import { GUNS, ammoLine, createCell, createDrumWatch, firstHit, pickBearing, pickTarget, shotOf, spreadShot } from './guns.mjs';
import { createPacks, stepPacks } from './packs.mjs';
import { createPacksView } from './packs-view.js';
import { createWaves, stepWaves } from './waves.mjs';
import { begin as beginNight, createNightfall, finish as finishNight, isNight, keep as keepNight, left as nightLeft, stepNightfall } from './nightfall.mjs';
import { ROBOT_CENTS, beat, beginPay, createPay, record as payRecord, settled } from './pay.mjs';
import { createNightLayer } from './map-layer.js';
import { beginCalls, createCalls, endCalls, stepCalls } from './calls.mjs';
import { createCallVoice } from './call-voice.js';
import { DEFEAT, beginDefeat, createDefeat, paceOf, placesBeside, stepDefeat } from './defeat.mjs';
import { TUNE, calm, canShow, comeBack, createUprising, hit, lower, rise, show, step, taken, targets } from './uprising.mjs';
import { createAim } from './aim.js';
import { createEffects } from './effects.js';
import { createPlayerFall } from './fall.js';
import { createGuns } from './gun-models.js';
import { createGunHud } from './hud.js';
import { bonesOf, createPoser, gunPose, holdLong, lowHand } from './pose.js';
import { createUprisingSound } from './sound.mjs';
import { edgeOf, panOf, turnTo } from './from-side.mjs';
import { PAD, footTrigger, padUp } from '../pad-buttons.mjs';
import { holding } from '../key-names.mjs'; // (what the player used last: every other line on the screen goes by it)
export { createCrowdRobots } from './crowd-robots.js';

const BEST = 'fogcity-robots-best', PULLED = 'fogcity-gun-pulled', RAISED = 'fogcity-gun-raised', AWAY = 'fogcity-gun-away', RELOADED = 'fogcity-gun-reloaded', NIGHTS = 'fogcity-robot-night', HELP = 'fogcity-aim-help', PAID = 'fogcity-robot-pay', CALLED = 'fogcity-robots-called', UP = new Vector3(0, 1, 0);
const POINT_BLANK = 2.7; // m
/** The right trigger (LB in the car): from `aims` on the gun comes up and the picture draws in, from `fires` on it shoots. `fresh`: s in which the sight goes to a robot near it. */
const HOLD = Object.freeze({ aims: .06, fires: .55, fresh: .24, reach: .34, far: 70 });
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * o: { scene, camera, renderer, canvas, hud, crowd (createCrowdRobots), allowed() -> bool, playing() -> bool (no menu),
 *   walker() -> foot state or null, carry() -> bool (on foot with nothing else in hand), car() -> car state, carHalf {hl, hw}, people() -> list, ground(x, z, y) near the height y (without y: where the crowd's own drawing puts a walker), solid(x, z, y),
 *   things(point), sees(a, b) -> bool, wallAt(x, y, z) -> bool, carAim() (the driver's gun is by bearing) ,
 *   waits() -> bool (a mission, a rider in the car: Robot night does not begin now), mission() -> bool (it stops for this too), nightSky(on), wallet {adjust(id, cents)}, map() -> the city map or null,
 *   onAir(on) (a call is being said: the music steps back),
 *   spot(player, random) -> a free place on a street near them or null, footRoot(), driverRoot(), eyeLevel(), sound(), storage, rayGun() -> the ray gun's glTF, warmGroups(), seed }
 */
export function createGunplay(o) {
  const { scene, camera, renderer, canvas, crowd } = o;
  const state = createUprising(o.seed ?? 7), effects = createEffects(scene, undefined, { ground: o.ground }), guns = createGuns({ load: o.rayGun }), cells = new Map(GUNS.map((g) => [g.id, createCell(g)])), poser = createPoser(), hud = createGunHud(o.hud);
  const seed = o.seed ?? 1 + Math.floor(Math.random() * 1e9), waves = createWaves(seed), packs = createPacks(seed), packView = createPacksView(effects), battery = cells.get(GUNS.find((g) => g.cell).id);
  let time = 0, dry = 0, modelIn = false, asked = false, slow = 0, slowAt = -9; // slow: s (of the clock on the wall) that time still runs slower, right after an explosion
  scene.add(guns.group); crowd.attach(state, effects);
  let gun = null, last = GUNS[0], wait = 0, kick = 0, punch = 0, hurt = 0, hurtFrom = null /* the edge of the screen that the last hit came from */, onFoot = false, wasPlaying = true, pad = null, padHeld = {}, target = null;
  const seenShots = [], inFlight = []; let placed = null, kind = 0, charge = 0; // kind: which of its shots the ray gun fires; charge: how far a heavy one has gathered, 0..1
  let shots = 0, hits = 0, drawn = 0, trigger = false, sinceShot = 9, warmed = 0, warmDone = false, sound = null, noise = Math.random;
  let best = 0; try { best = Number(o.storage?.getItem(BEST)) || 0; } catch { /* no storage: the best of this visit */ }
  // On foot the last gun hangs in the hand (owner, 2026-12-24: "when you get out of the car, maybe you get a gun"): nobody
  // minds it until it is raised. rest: s before a click can raise it again. Each hint goes once it has been done; how to pull a gun stays on foot, and leaves the road's few words alone.
  // (away: he put it away or was beaten: nothing in his hands until he takes a gun again, or gets out of the car the next time. hid: he put it away himself, in this fight)
  let low = false, away = false, hid = false, shown = null, rest = 0, heldBefore = false;
  const footPull = footTrigger(HOLD.aims);
  const defeat = createDefeat(); let zoom = 0, heldFor = 0;
  const did = (k) => { try { return Boolean(o.storage?.getItem(k)); } catch { return false; } }, learned = { [PULLED]: did(PULLED), [RAISED]: did(RAISED), [AWAY]: did(AWAY), [RELOADED]: did(RELOADED), [CALLED]: did(CALLED) };
  const learn = (k) => { if (learned[k]) return; learned[k] = true; try { o.storage?.setItem(k, '1'); } catch { /* known for this visit */ } };
  const carries = () => !gun && Boolean(o.walker()) && o.carry() && o.allowed() && !o.busy();
  const pointer = createAim(canvas, { ready: () => low, now: () => state.on && !state.beaten && !hid && waves.phase !== 'rest', wheel: (by) => turnKind(by), armed: () => Boolean(gun), playing: () => o.playing(), stick: o.stick }), { aim } = pointer;
  // The camera's own move from where it was to the shoulder and back again.
  const blend = { t: 1, of: .3, at: new Vector3(), q: new Quaternion() };
  const dir = new Vector3(), eye = new Vector3(), muzzle = new Vector3(), end = new Vector3(), v = new Vector3(), hand = new Vector3(), aimAt = new Vector3(), side = new Vector3();
  const voice = () => { if (!sound) { const s = o.sound?.(); if (s) sound = createUprisingSound(s); } return sound; };
  const far = (x, z) => Math.hypot(x - camera.position.x, z - camera.position.z);
  const offered = () => !gun && o.allowed();
  /** X pulls a gun now: Robot night or robots out, no gun in hand, and guns allowed here. */
  const nightX = () => !gun && !state.beaten && (isNight(night) || state.on) && o.allowed();
  // alarm: {t, of} s of the warning before an attack
  let alarm = null; const drumOf = createDrumWatch();
  const strides = new Map();
  // Robot night (nightfall.mjs) comes by itself, and the money for each robot beaten (pay.mjs). Both are kept from visit to visit.
  const kept = (k) => { try { return JSON.parse(o.storage?.getItem(k) ?? 'null'); } catch { return null; } }, save = (k, x) => { try { o.storage?.setItem(k, JSON.stringify(x)); } catch { /* for this visit */ } };
  const night = createNightfall(Math.random, kept(NIGHTS)), pay = createPay(Math.random, kept(PAID)), booking = new Set();
  // The aim help of a controller (a raised gun finds the nearest robot) can be switched off in the menu.
  let helps = kept(HELP) !== false;
  const helpButton = o.settings && Object.assign(document.createElement('button'), { id: 'aim-help', type: 'button' });
  const sayHelp = () => { helpButton.textContent = helps ? 'Aim help on' : 'Aim help off'; helpButton.setAttribute('aria-pressed', String(helps)); };
  if (helpButton) { sayHelp(); helpButton.onclick = () => { helps = !helps; save(HELP, helps); sayHelp(); }; o.settings.append(helpButton); }
  let nightKept = 0, mapAt = 0, onMap = false, onNight = null;
  const nightWaits = () => !o.allowed() || o.busy() || Boolean(o.waits?.());
  /** Everything owed goes to the wallet. It takes an id once, so asking twice pays once. */
  function book() {
    for (const { id, cents } of [...pay.owed]) {
      if (booking.has(id)) continue;
      booking.add(id);
      Promise.resolve().then(() => o.wallet.adjust(id, cents)).then(() => { settled(pay, id); save(PAID, payRecord(pay)); }, () => {}).finally(() => booking.delete(id));
    }
  }
  // The calls: at the first attack ever all that he still has to do; after that only that they come, and only by night.
  const calls = createCalls(); let speaker = null, shotsAt = 0;
  const callVoice = () => { if (!speaker) { const s = o.sound?.(); if (s) speaker = createCallVoice(s); } return speaker; };
  function call(after = 0) { if (calls.on) return; shotsAt = shots; callVoice()?.fetch(); beginCalls(calls, learned[CALLED], after); }
  function callTick(dt, w) {
    if (!calls.on) return;
    if (!state.on && !isNight(night)) { endCalls(calls); learn(CALLED); }
    stepCalls(calls, dt, { onFoot: Boolean(w), gun: Boolean(gun), shot: shots > shotsAt, robots: waves.phase === 'fight' }, Math.random, (id, k) => speaker?.seconds(id, k) ?? null);
    for (const e of calls.events) {
      if (e.type === 'say') { hud.call(e.text, e.key); o.onAir?.(true); callVoice()?.say(e.id, e.k, !w); }
      else { hud.call(null); o.onAir?.(false); if (!calls.on) speaker?.hush(); }
    }
    calls.events.length = 0;
  }
  /** They come: by a gun that was raised, or by night. */
  function attack() { if (!state.on) { hid = false; beginPay(pay); if (!learned[CALLED]) call(.5); } rise(state); hud.clearOver(); }
  function nightTick(dt, playing) {
    if (state.beaten) return;
    stepNightfall(night, dt, { playing, blocked: isNight(night) ? !o.allowed(true) || Boolean(o.mission?.()) : nightWaits() });
    for (const e of night.events) {
      if (e.type === 'dusk') { o.nightSky?.(true); voice()?.omen(); hud.say('Robot night'); call(1.8); }
      else if (e.type === 'rise') { hid = false; attack(); } // (a new fight, also when robots of the day are still there)
      else if (e.type === 'dawn') { o.nightSky?.(false); if (e.how === 'time') { hud.done(pay.beaten, pay.cents); voice()?.held(); } if (e.how !== 'over') stow(true); onNight?.(e.how); }
    }
    if (night.events.length || (nightKept += dt) > 15) { nightKept = 0; save(NIGHTS, keepNight(night)); }
    night.events.length = 0;
    if (!onMap && (mapAt -= dt) <= 0) { mapAt = 2; const map = o.map?.(); if (map?.addMapLayer) { onMap = true; map.addMapLayer(createNightLayer({ ready: () => !isNight(night) && night.phase === 'day' && !nightWaits(), begin: () => !nightWaits() && beginNight(night, 'map'), close: () => map.closeMap() })); } }
  }
  const falling = createPlayerFall({ height: (x, z) => { const y = o.walker()?.y ?? 0, g = o.ground(x, z, y); return Number.isFinite(g) ? g : y; }, wall: (x, z) => o.solid(x, z, o.walker()?.y ?? 0) });
  function startBlend() { blend.t = 0; blend.at.copy(camera.position); blend.q.copy(camera.quaternion); }

  function pull(next = last) {
    if (!o.allowed() || state.beaten || (rest > 1.2 && !gun)) return false;
    if (!gun) {
      const w = o.walker(); onFoot = Boolean(w);
      pointer.set(w ? w.heading : 0, 0); aim.idle = w ? 0 : 9;
      if (w) startBlend();
      attack(); drawn++;
    }
    gun = last = next; away = hid = false; wait = Math.max(wait, .22); target = null;
    guns.show(gun.id); if (gun.ray) voice()?.ray.charge(); else { sound?.ray.stopCharge(); voice()?.draw(); } pointer.hold(); charge = 0;
    return true;
  }
  /** The next kind of shot of the gun in hand (by -1: the one before). */
  function turnKind(by = 1) {
    if (!gun?.shots) return false;
    kind = (kind + by + gun.shots.length) % gun.shots.length; charge = 0; wait = Math.max(wait, .15); voice()?.kind(kind); return true;
  }
  /** The gun goes down. The robots that are there stay robots until they are beaten or left behind (by night more still come); `over`: it all ends. */
  function stow(over = false) {
    if (over) calm(state); else if (night.phase !== 'night') lower(state);
    if (!gun) return;
    if (o.walker()) startBlend();
    inFlight.length = seenShots.length = 0;
    rest = 1.2; shown = null; gun = null; away = Boolean(o.walker()); hid = away && !over; target = null; trigger = false; aim.button = false; guns.show(null); pointer.free(); sound?.ray.stopCharge(); voice()?.draw();
  }
  /** The ray gun's model comes when a gun is first in hand, or once the drive runs quietly: never with the first load. */
  function fetchGun() { asked = true; if (!learned[CALLED]) callVoice()?.fetch(); guns.fetch().then((there) => { modelIn = there; }); }
  const toggle = (g) => { if (gun && gun === g) { learn(AWAY); stow(); } else { learn(low ? RAISED : PULLED); pull(g); } };
  /** The key for a new drum is shown once, from when it is needed until the first new drum is in: his press, or the empty gun that changes it by itself (issue 554). */
  const wantsReload = () => { const c = cells.get(gun.id); return Boolean(gun.cell) && !learned[RELOADED] && !c.dry && (c.at !== null || c.share < .3); };
  const nightNow = () => (isNight(night) || state.on) && !state.beaten;
  /** The line beside his guns that names a key (hud.js, TIPS), or null. */
  function tipNow() {
    if (low) return learned[RAISED] ? null : 'raise';
    if (gun) return wantsReload() ? 'reload' : learned[AWAY] || waves.phase === 'fight' ? null : 'away';
    // (Robot night, or robots out, and no gun: the large line says how to pull one, however often he did; issue 712)
    return !offered() ? null : nightNow() ? 'night' : o.walker() || !learned[PULLED] ? 'pull' : null;
  }
  /** 1 to 4, and z for the kind of shot: true when the key is ours. */
  function key(k) {
    if (k === 'z') return turnKind();
    const g = GUNS.find((x) => String(x.key) === k);
    if (!g || (!gun && !o.allowed())) return false;
    toggle(g); return true;
  }

  /** R, or X on a controller: a new drum. True when the press is ours: also with a full drum, or one that is on its way. */
  function reload() {
    if (!gun?.cell) return false;
    const cell = cells.get(gun.id); cell.change(); if (cell.at !== null) learn(RELOADED);
    return true;
  }
  // ---- the shot
  /** Everybody on the street in a shot's range, as something a shot can meet: whoever it does meet turns out to be a robot. */
  // (a walker of the crowd has no height of their own: the ground says it)
  function walkers(from, range) {
    const out = [];
    for (const q of o.strollers(from, range)) { const p = state.robots.get(q.id) ?? q; if (Math.abs(p.x - from.x) < range && Math.abs(p.z - from.z) < range && canShow(state, p)) out.push({ id: p.id, person: q, x: p.x, y: Number.isFinite(p.y) ? p.y : o.ground(p.x, p.z), z: p.z, drop: 0 }); }
    return out;
  }
  /** The robot under the sight: from the shoulder's eye (on foot) or by bearing (from the car). */
  function sightOn() {
    if (o.walker()) shoulder(); else { camera.getWorldDirection(dir); eye.copy(camera.position); }
    const list = targets(state), w = o.walker(), me = w ?? o.car();
    const seen = (r) => o.sees({ x: me.x, y: me.y + 1.3, z: me.z }, { x: r.x, y: r.y + 1, z: r.z });
    if (w) {
      const behind = Math.hypot(eye.x - w.x, eye.z - w.z);
      return pickTarget(list.filter((r) => (r.x - w.x) * dir.x + (r.z - w.z) * dir.z > -.2), eye, dir, { range: shotOf(gun, kind).range + behind, cone: aim.pad ? .075 : .03, clear: seen })
        // (one that has its hands on him stands beside the line of the sight, over the shoulder: the gun finds it)
        ?? pickBearing(list, w, aim.yaw, { range: POINT_BLANK, cone: .95, clear: seen })
        // (nobody but robots draws the sight; somebody it stands right on is hit all the same)
        ?? pickTarget(walkers(w, shotOf(gun, kind).range), eye, dir, { range: shotOf(gun, kind).range + behind, cone: aim.pad ? .04 : .012, clear: seen });
    }
    // (both hands on the keys: whoever is nearest in front; with a mouse or stick: what it points at)
    const free = aim.idle > 1.6, yaw = free ? me.heading : Math.atan2(dir.x, -dir.z);
    return pickBearing(list, me, yaw, { range: shotOf(gun, kind).range * .8, cone: free ? 1.15 : aim.pad ? (helps && pad?.buttons[4]?.pressed ? .42 : .2) : .11, clear: seen })
      ?? (free ? null : pickBearing(walkers(me, shotOf(gun, kind).range * .8), me, yaw, { range: shotOf(gun, kind).range * .8, cone: .05, clear: seen }));
  }
  /** How far the sight is off the robot nearest to it, in turn and height, for a gun that is raised to aim; null: none is near it. */
  function nearSight() {
    shoulder(); const w = o.walker(); let best = null, least = HOLD.reach;
    for (const r of targets(state)) {
      const dx = r.x - eye.x, dy = r.y + 1.2 - r.drop - eye.y, dz = r.z - eye.z, flat = Math.hypot(dx, dz); if (flat > HOLD.far || (dx * dir.x + dz * dir.z) < .5) continue;
      const yaw = wrap(Math.atan2(dx, -dz) - aim.yaw), pitch = Math.atan2(dy, flat) - aim.pitch, off = Math.hypot(yaw, pitch) + flat * .0015;
      if (off < least && o.sees({ x: w.x, y: w.y + 1.3, z: w.z }, { x: r.x, y: r.y + 1, z: r.z })) { least = off; best = { id: r.id, yaw, pitch }; }
    }
    return best;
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
  /** `at`: where the shot meets the robot (none: its chest). */
  function wound(r, damage, d, push, at = null, shot = gun) {
    if (r.person) { const now = state.robots.get(r.id); if (!now || canShow(state, now)) { if (show(state, r.person, { x: d.x * push, z: d.z * push }, (x, z, y) => o.ground(x, z, y))) { hits++; hud.hit(); } return; } if (now.phase === 'down' || now.shown) return; r = now; }
    hits++; hud.hit();
    const lit = r.fire > 0, up = at ? at.y - r.y : 1.15 + (noise() - .5) * .5, broke = hit(state, r, damage, { x: d.x * push, z: d.z * push }, at, shot?.burn ?? 0);
    if (shot?.look) effects.land(r.x - d.x * .16, r.y + up, r.z - d.z * .16, r.y, d); else effects.spark(r.x - d.x * .2, r.y + up, r.z - d.z * .2, broke ? 6 : 12, { speed: 4, up: 2, floor: r.y, dir: { x: -d.x * 2, y: 1, z: -d.z * 2 } });
    voice()?.clank(far(r.x, r.z), pan(r), !broke && !lit && r.fire > 0);
  }
  /** The compass way the picture looks, and how far he would turn from it to see what is so far off (from-side.mjs). */
  const lookWay = () => { const e = camera.matrixWorld.elements; return Math.atan2(-e[8], e[10]); }, turned = (dx, dz) => turnTo(dx, dz, lookWay());
  /** How far to the side something is heard. */
  const pan = (r) => panOf(turned(r.x - camera.position.x, r.z - camera.position.z));
  /** The point of a robot that the sight is on: its height, and as far to the side as its body goes. */
  function onBody({ robot: r, at, along }, out) {
    const x = eye.x + dir.x * along - r.x, z = eye.z + dir.z * along - r.z, l = Math.hypot(x, z), k = l > .24 ? .24 / l : 1;
    return out.set(r.x + x * k, Math.min(r.y + 1.6 - r.drop, Math.max(r.y + .3, at)), r.z + z * k);
  }
  function fire() {
    const cell = cells.get(gun.id), shot = shotOf(gun, kind);
    charge = 0;
    if (!cell.ready()) { if (cell.at === null && dry <= 0) { dry = .5; voice()?.dry(); } return; }
    cell.spend(shot.uses);
    wait = shot.every; kick = 1; punch = Math.max(punch, shot.kick * .7); sinceShot = 0; shots++;
    if (shot.climb && o.walker()) { aim.pitch = Math.min(.8, aim.pitch + shot.climb); aim.yaw += (noise() - .5) * shot.climb * 1.2; }
    if (gun !== placed) { const m = o.walker() ?? o.car(); muzzle.set(m.x, m.y + 1.4, m.z); } else { guns.group.updateWorldMatrix(true, true); guns.muzzle(gun.id, muzzle); }
    target = sightOn();
    // (what the sight is on: that arm, that leg; from the car, which has no such sight, the chest)
    if (target) { const r = target.robot; if (target.at === undefined) aimAt.set(r.x, r.y + 1.2 - r.drop, r.z); else onBody(target, aimAt); }
    else if (o.walker()) { const e = reach(eye, dir, shot.range); aimAt.copy(eye).addScaledVector(dir, Math.max(4, e.l)); }
    else { const yaw = aim.idle > 1.6 ? o.car().heading : Math.atan2(dir.x, -dir.z); aimAt.set(muzzle.x + Math.sin(yaw) * 30, muzzle.y - .6, muzzle.z - Math.cos(yaw) * 30); }
    const line = v.copy(aimAt).sub(muzzle).normalize().clone();
    voice()?.fire(gun.id, shot.kind);
    const drawn_ = { gun: shot, line, ends: [] }; seenShots.push(drawn_); // (drawn in frame, from where the hand is then)
    const list = targets(state).concat(walkers(muzzle, shot.range));
    for (let i = 0; i < shot.pellets; i++) {
      const d = spreadShot(line, shot.spread, noise() * Math.PI * 2, noise()), e = reach(muzzle, d, shot.range), met = firstHit(list, muzzle, d, e.l);
      const l = met ? met.along : e.l;
      end.set(muzzle.x + d.x * l, muzzle.y + d.y * l, muzzle.z + d.z * l);
      drawn_.ends.push(end.clone());
      // (a round of light takes its time to get there: it hits when it is seen to)
      if (shot.look) { if (met || e.solid) inFlight.push({ in: shot.look.flight, shot, d, robot: met?.robot ?? null, x: met ? end.x - met.robot.x : end.x, y: met ? end.y - met.robot.y : end.y, z: met ? end.z - met.robot.z : end.z }); }
      else if (met) wound(met.robot, shot.damage, d, shot.push / Math.sqrt(shot.pellets), end);
      else if (e.solid) effects.spark(end.x, end.y, end.z, 3, { speed: 2, up: 1.5, life: .25, floor: end.y - 1, tint: [2, 1.6, 1.1] });
    }
  }

  /** The rounds of light that are on their way: each hits the robot it was shot at, that one alone, if it is still there. */
  function land(dt) {
    let n = 0;
    for (const f of inFlight) {
      if ((f.in -= dt) > 0) { inFlight[n++] = f; continue; }
      const r = f.robot, { shot } = f;
      if (!r) { effects.land(f.x, f.y, f.z, f.y - .1, f.d, false); continue; }
      if ((!r.person && state.robots.get(r.id) !== r) || r.phase === 'down' || r.phase === 'back' || r.phase === 'home') continue;
      wound(r, shot.damage, f.d, shot.push / Math.sqrt(shot.pellets), { x: r.x + f.x, y: r.y + f.y, z: r.z + f.z }, shot);
    }
    inFlight.length = n;
  }

  /** Three seconds after the robots won: on his feet beside his car, whole, every gun charged, and nobody after him. */
  function back(place = true) {
    falling.stop(); stow(true); comeBack(state); finishNight(night, Math.random, 'over');
    waves.n = 0; waves.phase = 'off'; state.events.length = waves.events.length = 0; if (calls.on) { endCalls(calls); hud.call(null); o.onAir?.(false); speaker?.hush(); }
    for (const c of cells.values()) c.fill();
    if (place && o.walker()) o.comeBack?.(placesBeside(o.car(), o.carHalf));
    rest = DEFEAT.calm; zoom = heldFor = hurt = punch = 0; blend.t = 1; canvas.style.filter = ''; hud.back();
  }

  function events() {
    for (const e of state.events) {
      const r = e.robot;
      if (e.type === 'broke' && e.how === 'calm') { effects.broke(r, 0, 0, true); voice()?.crash(far(r.x, r.z), pan(r)); }
      else if (e.type === 'broke') { const m = far(r.x, r.z), cents = beat(pay, r.id, waves.n), boom = effects.broke(r, e.vx, e.vz, false, (o.things?.(r) ?? []).concat([...state.robots.values()].filter((x) => x !== r && x.phase !== 'down').map((x) => ({ x: x.x, z: x.z, r: .35, high: 1.75 }))));
        voice()?.boom(m, pan(r), boom?.size ?? 1); if (m < (boom?.huge ? 45 : 18) && time - slowAt > 1.6) { slow = boom?.huge ? .2 : .11; slowAt = time; } if (m < 25) voice()?.crash(m, pan(r)); punch = Math.min(6.5, Math.max(punch, e.how === 'car' ? 2.4 : 0, (5 - m / 11) * (boom?.size ?? 1))); if (m < 8 || e.how === 'car') o.rumble?.();
        if (cents) { save(PAID, payRecord(pay)); if (o.wallet) book(); hud.paid(cents); } }
      else if (e.type === 'part') { effects.tear(r, e.part, e.vx, e.vz); const m = far(r.x, r.z); voice()?.part(m, pan(r)); punch = Math.max(punch, .9 - m / 20); }
      else if (e.type === 'mend') effects.gather(r, e.seconds);
      else if (e.type === 'aim') voice()?.charge(far(r.x, r.z), TUNE.aim, pan(r));
      else if (e.type === 'shoot') voice()?.zap(far(e.x, e.z), pan(r));
      else if (e.type === 'burned') { const a = turned(-e.vx, -e.vz); hurtFrom = edgeOf(a); hurt = Math.max(hurt, .75); punch = Math.max(punch, .8); effects.spark(e.x, e.y, e.z, 14, { speed: 4, up: 3, tint: [5, .9, .2], life: .45, floor: e.y - 1.2 }); voice()?.struck(panOf(a)); o.rumble?.(); }
      else if (e.type === 'fizzle') effects.spark(e.x, e.y, e.z, 7, { speed: 3, up: 2, tint: [5, .9, .2], life: .35, floor: e.y - .8 });
      else if (e.type === 'gather') { effects.gather(r, e.seconds); voice()?.change(far(r.x, r.z), undefined, pan(r)); }
      else if (e.type === 'scrap') effects.scrap(r);
      else if (e.type === 'swept') effects.sweep(r);
      else if (e.type === 'whole') effects.whole(r);
      else if (e.type === 'turn' && !r.shown) voice()?.change(far(r.x, r.z), TUNE.turn, pan(r));
      else if (e.type === 'jerk') { effects.jerk(r); const m = far(r.x, r.z); punch = Math.max(punch, .7 - m / 25); }
      else if (e.type === 'warn') { alarm = { t: 0, of: e.seconds }; hud.alarm(e.seconds); voice()?.warn(e.seconds); }
      else if (e.type === 'attack') { alarm = null; punch = Math.max(punch, 1.6); voice()?.attack(); o.rumble?.(); }
      else if (e.type === 'struck') { const a = turned(-e.x, -e.z); hurtFrom = edgeOf(a); hurt = 1; punch = 1; voice()?.struck(panOf(a)); o.rumble?.(); }
      else if (e.type === 'beaten') {
        best = Math.max(best, e.broken); try { o.storage?.setItem(BEST, String(best)); } catch { /* kept for this visit */ }
        const w = o.walker(); if (w) falling.start(e.x, e.z, w.heading);
        hurt = 1; punch = 2.2; charge = 0; inFlight.length = 0; beginDefeat(defeat); hud.beaten(DEFEAT.word); canvas.style.transition = 'filter .5s'; canvas.style.filter = 'grayscale(1) contrast(1.05) brightness(.88)';
        voice()?.fall(); voice()?.over(); o.rumble?.();
      }
    }
    state.events.length = 0;
    for (const e of waves.events) { if (e.type === 'wave') { hud.wave(e.n); voice()?.wave(); } else voice()?.held(); }
    waves.events.length = 0;
  }

  /** The controller's cross: its sides pull the gun and change it, down puts it away, up changes the kind of shot. (Y is the car's door: pad-buttons.mjs.) X changes the drum;
   *  by Robot night, or with robots out, X with no gun out pulls one (owner, 2026-12-28: "press X to pull out a gun and left bumper to shoot"). */
  function padButtons(p, menu) {
    pad = p; const b = (i) => Boolean(p?.buttons[i]?.pressed), pressed = (i) => { const now = b(i), edge = now && !padHeld[i]; padHeld[i] = now; return edge && !menu; };
    const left = pressed(14), right = pressed(15), up = pressed(12), down = pressed(13), x = pressed(2);
    if (state.beaten) return;
    if (gun && down) toggle(gun);
    else if (!gun && !rest && (left || right) && o.allowed()) return toggle(last);
    else if (!gun && !rest && x && nightX()) return toggle(last);
    if (up && gun?.shots && padUp({ kinds: true, asked: o.resetAsked?.() }) === 'shot') turnKind();
    if (gun?.cell && !menu && x) reload();
    if (gun && (left || right)) pull(GUNS[(GUNS.indexOf(gun) + (right ? 1 : GUNS.length - 1)) % GUNS.length]);
  }

  /** One fixed step. `held`: the fire key. */
  function tick(dt, { held = false } = {}) {
    const playing = o.playing(), w = o.walker();
    nightTick(dt, playing);
    if ((gun || state.on) && !state.beaten && !o.allowed(true)) stow(true);
    if (stepDefeat(defeat, dt)) back(); else if (defeat.t > DEFEAT.dark) hud.dark();
    if (gun && Boolean(w) !== onFoot) { onFoot = Boolean(w); pointer.set(w ? w.heading : 0, 0); if (w) startBlend(); else aim.idle = 9; }
    for (const c of cells.values()) c.step(dt);
    const drum = drumOf(gun, gun && cells.get(gun.id)); if (drum === 'starts') { charge = 0; voice()?.reload(gun.reload); } else if (drum === 'done') learn(RELOADED);
    wait = Math.max(0, wait - dt); sinceShot += dt; rest = Math.max(0, rest - dt);
    low = carries(); if (!o.walker()) away = hid = false; if ((low || gun) && !asked) fetchGun();
    const pulled = footPull(pad?.buttons[PAD.rt]?.value ?? 0, Boolean(w)), press = held || pulled > .35, clicked = pointer.click() && !state.beaten;
    if (low && playing && !rest && (clicked || (press && !heldBefore))) { learn(RAISED); trigger = true; if (pull(last)) pointer.raised(); } // (this press raises it, the next one shoots; among robots a button that is held goes on to shoot)
    heldBefore = press;
    if (gun) {
      const p = playing && !state.beaten ? pad?.buttons : null, squeeze = w ? (p ? pulled : 0) : Number(Boolean(p?.[PAD.lb]?.pressed)), fired = trigger, holds = squeeze > HOLD.aims;
      heldFor = holds ? heldFor + dt : 0; zoom += ((w && holds ? 1 : 0) - zoom) * -Math.expm1(-(holds ? 11 : 8) * dt);
      pointer.step(dt, playing ? pad : null, helps && Boolean(target?.robot.phase), holds && w ? 1 : 0, helps && holds && w ? nearSight() : null, heldFor <= HOLD.fresh);
      trigger = playing && !o.busy() && !state.beaten && (held || aim.button || squeeze > HOLD.fires);
      if (gun.ray && fired && !trigger && playing && sinceShot < .3) voice()?.ray.charge(); // (it takes a breath after a burst)
      const needs = shotOf(gun, kind).charge;
      if (needs) { if (trigger && wait <= 0 && cells.get(gun.id).ready()) { if (!charge) voice()?.gather(needs); charge = Math.min(1, charge + dt / needs); } else charge = Math.max(0, charge - dt * 4); }
      if (trigger && wait <= 0 && (!needs || charge >= 1 || !cells.get(gun.id).ready())) fire();
    }
    if (inFlight.length) land(dt);
    time += dt; dry = Math.max(0, dry - dt);
    const c = o.car(), me = w ?? c, fight = state.on;
    if (fight || state.robots.size || waves.n) { // (waves.n: a gun put away between two waves still takes the count back to none)
      const ctx = { player: me, car: w ? null : { x: c.x, z: c.z, heading: c.heading, speed: c.speed, ...o.carHalf }, people: o.people, view: lookWay(), ground: o.ground, solid: o.solid, sees: o.sees, things: o.things };
      // (those in the parks stand in a group that leaves them out for as long; others are new records each tick: the way home goes to where they are now)
      let homeward = null;
      for (const r of state.robots.values()) { if (r.src.member) r.src.member.replaced = true; if (r.phase === 'home' && !r.raid) (homeward ??= new Map()).set(r.id, r); }
      if (homeward) for (const p of o.strollers(me, TUNE.forget)) { const r = homeward.get(p.id); if (r) r.src = p; }
      const members = [...state.robots.values()].filter((r) => r.src.member);
      stepWaves(waves, state, dt, ctx); step(state, dt, ctx);
      for (const r of members) if (!state.robots.has(r.id)) r.src.member.replaced = false;
      events();
    } else alarm = null;
    callTick(dt, w);
    falling.step(dt); if (alarm) alarm.t = Math.min(alarm.of, alarm.t + dt); state.stare = alarm ? alarm.t / alarm.of : 0;
    if (fight || packs.list.length) {
      stepPacks(packs, dt, { player: me, car: w ? null : { x: c.x, z: c.z, heading: c.heading, ...o.carHalf }, fight: state.on, empty: cells.get((gun ?? last).id).charge < .2, spot: (random) => o.spot(me, random) });
      for (const e of packs.events) { for (const c of cells.values()) c.fill(); voice()?.pack(); hud.filled(); effects.spark(e.pack.x, e.pack.y + 1, e.pack.z, 18, { speed: 3, up: 4, tint: [.4, 2.4, 3.6], life: .5, floor: e.pack.y }); }
      packs.events.length = 0;
    }
  }

  /** The walker's controls with a gun out: forward is where the camera looks. `keys`: {x, y} -1..1; run. */
  function footInput(keys, run) {
    const w = o.walker(), stickX = pad?.axes[0] ?? 0, stickY = pad?.axes[1] ?? 0, stick = Math.hypot(stickX, stickY) > .16;
    const x = keys.x || (stick ? stickX : 0), y = keys.y || (stick ? -stickY : 0), size = Math.min(1, Math.hypot(x, y));
    let want = aim.yaw, throttle = 0;
    if (state.beaten) return { input: { steer: 0, throttle: 0, brake: 0, actions: 0 } };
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
    const cp = Math.cos(aim.pitch), down = falling.far, first = o.eyeLevel() && !down, fx = Math.sin(aim.yaw), fz = -Math.cos(aim.yaw);
    dir.set(fx * cp, Math.sin(aim.pitch), fz * cp); side.set(-fz, 0, fx);
    eye.set(w.x, w.y + (first ? 1.66 : 1.58), w.z);
    // (he is on the ground: it draws back, so that all of him is seen)
    const middle = down ? falling.middle : null; if (middle) { eye.x += (middle[0] - w.x) * down; eye.z += (middle[2] - w.z) * down; dir.y -= .32 * down; dir.normalize(); }
    if (!first) {
      const wide = Math.max(0, 1.2 - camera.aspect) * 1.4, back = (gun?.ray ? 1.22 : 2.35) * (1 - .2 * zoom) + wide + 2.2 * down, out = gun?.ray ? .7 : .52;
      let r = 0; // (out from the head along the boom until a wall)
      for (let i = 1; i <= 8; i++) { const k = i / 8; v.copy(eye).addScaledVector(side, out * k).addScaledVector(dir, -back * k); if (o.wallAt(v.x, v.y, v.z)) break; r = k; }
      eye.addScaledVector(side, out * r).addScaledVector(dir, -back * r);
      eye.y = Math.max(eye.y, o.ground(eye.x, eye.z, w.y) + .3);
    }
  }
  /** First person: where the gun's grip is, low at the right of the picture (hand). */
  function inView(kicked) {
    side.set(-dir.z, 0, dir.x).normalize();
    hand.copy(camera.position).addScaledVector(dir, (gun.ray ? .42 : .52) - kicked * .06).addScaledVector(side, gun.ray ? .19 : .2).addScaledVector(UP, gun.ray ? -.18 : -.21);
  }
  /** On foot with a gun: the camera over the right shoulder. False when it is not ours. */
  function view(dt) {
    const w = o.walker();
    if (!gun || !w || o.busy()) return false;
    shoulder();
    camera.position.copy(eye); camera.up.copy(UP); camera.lookAt(v.copy(eye).add(dir));
    const fov = (gun.ray && !o.eyeLevel() ? 50 + 12 * falling.far : 62) * (1 - .26 * zoom);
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

  /** The feet of the nearest that run: each a step of its own, a metal one. */
  function footsteps(dt) {
    if (!state.robots.size) { if (strides.size) strides.clear(); return; }
    let heard = 0;
    for (const r of state.robots.values()) {
      if (r.phase !== 'hunt' || r.v < 2.5) continue;
      const m = far(r.x, r.z); if (m > 32) continue;
      const was = strides.get(r.id) ?? r.id * .37 % 1, now = was + dt * r.v / (r.v > 6 ? 1.7 : 1.1); strides.set(r.id, now % 1);
      if (now >= 1 && heard++ < 3) voice()?.step(m, pan(r));
    }
  }
  /** After every body has its pose for this frame. */
  function frame(dt) {
    kick = gun?.ray ? kick * Math.exp(-dt * 18) : Math.max(0, kick - dt * 9); punch *= Math.exp(-dt * 9); hurt = Math.max(0, hurt - dt * 2.2);
    const playing = o.playing(), w = o.walker();
    if (!playing && wasPlaying) pointer.free();
    wasPlaying = playing;
    let x = 0, y = 0;
    const hang = low && !away && !gun && !o.busy() && !o.eyeLevel() ? last.id : null;
    if (!gun && shown !== hang) { shown = hang; guns.show(hang); }
    if (gun) shown = gun.id;
    if (hang) {
      const root = o.footRoot(), across = last.long, cell = cells.get(last.id);
      if (across) guns.frame(cell.at, cell.at === null ? cell.share : 1, 0);
      // (a long gun goes in both hands, across the chest)
      const bone = root && (across ? holdLong(poser, root, guns, last.id, { carry: { heading: w?.heading ?? 0 }, aim: aimAt, reload: cell.at }) : lowHand(poser, root, aimAt));
      guns.group.visible = Boolean(bone);
      if (bone && !across) {
        side.set(Math.sin(w?.heading ?? 0), 0, -Math.cos(w?.heading ?? 0));
        hand.setFromMatrixPosition(bone.matrixWorld).addScaledVector(aimAt, .085);
        aimAt.addScaledVector(side, .35).normalize();
        guns.group.position.copy(hand); guns.group.up.copy(side); guns.group.lookAt(v.copy(hand).sub(aimAt));
      }
    }
    if (state.bolts.length) effects.bolts(state.bolts, 0);
    if (gun) {
      target = state.beaten ? null : sightOn();
      const me = w ?? o.car(), root = o.busy() ? null : w ? (o.eyeLevel() && !gun.ray ? null : o.footRoot()) : o.driverRoot();
      // The arm: along the sight, or at the robot it holds.
      const yaw = target ? Math.atan2(target.robot.x - me.x, -(target.robot.z - me.z)) : !w && aim.idle > 1.6 ? me.heading : Math.atan2(dir.x, -dir.z);
      const up = w && !target ? dir.y : target ? Math.max(-.6, Math.min(.5, (target.robot.y + 1.15 - me.y - (w ? 1.35 : 1.2)) / Math.max(1, target.along))) : 0;
      aimAt.set(Math.sin(yaw), up, -Math.cos(yaw)).normalize();
      const cell = cells.get(gun.id), shot = shotOf(gun, kind), long = Boolean(root && gun.long && w), off = Math.abs(wrap(yaw - me.heading));
      guns.eyes(Boolean(w) && o.eyeLevel());
      guns.frame(cell.at, cell.share, Math.max(kick, charge * 1.6));
      let bone = null;
      const lying = Boolean(root && w && falling.pose(root));
      if (lying) {
        // (it lies on the street beside him, away from the body)
        bone = lowHand(poser, root, aimAt, 0); const middle = falling.middle;
        if (bone && middle) { v.setFromMatrixPosition(bone.matrixWorld); aimAt.set(v.x - middle[0], 0, v.z - middle[2]).normalize(); side.set(-aimAt.z, 0, aimAt.x); aimAt.addScaledVector(side, 1.1).normalize(); }
      }
      else if (root) {
        // (away from the body's front by more than a shoulder can turn: the gun is held low until the body has turned)
        const weight = w ? Math.max(0, Math.min(1, (2.5 - off) / .6)) : 1;
        bone = long ? holdLong(poser, root, guns, gun.id, { aim: aimAt, kick: kick * shot.kick * 2, weight, reload: cell.at, left: off < 2 }) : gunPose(poser, root, aimAt, kick * gun.kick, Boolean(w) && gun.id !== 'pistol' || (w && off < 1.2), weight);
      }
      if (long && bone && !lying) {
        // (first person: his own arms and hands hold it. All of him is moved so that the gun lies low at the right of the picture; his head, which the eye is in, is not drawn)
        if (o.eyeLevel()) { inView(kick * gun.kick); v.copy(hand).sub(guns.group.position); poser.remove(bonesOf(root).head); root.position.add(v); root.updateMatrixWorld(true); guns.group.position.copy(hand); }
      }
      else if (bone) { hand.setFromMatrixPosition(bone.matrixWorld).addScaledVector(aimAt, .085); hand.y += .015; }
      else if (w) { inView(kick * gun.kick); aimAt.copy(dir); }
      else { const c = o.car(), fx = Math.sin(c.heading), fz = -Math.cos(c.heading); hand.set(c.x + fx * .3 + fz * .75, c.y + 1.35, c.z + fz * .3 - fx * .75).addScaledVector(aimAt, .4); }
      if (!long || !bone || lying) { guns.group.position.copy(hand); v.copy(aimAt); v.y += kick * gun.kick * .22; guns.group.up.copy(UP); guns.group.lookAt(v.multiplyScalar(-1).add(hand)); }
      guns.group.visible = !o.busy(); placed = gun;
      if (seenShots.length || charge) { guns.group.updateWorldMatrix(true, true); guns.muzzle(gun.id, muzzle); }
      if (charge) effects.gathering(muzzle, aimAt, shot.look, charge);
      for (const s of seenShots) {
        if (!s.gun.look) effects.flash(muzzle, s.line, .7 + s.gun.kick * .8);
        for (const to of s.ends) effects.shot(muzzle, to, { look: s.gun.look, floor: me.y, wide: s.gun.pellets > 1 ? .007 : .013 });
      }
      seenShots.length = 0;
      if (target && (!w || aim.pad)) { const r = target.robot; v.set(r.x, r.y + 1.2, r.z).project(camera); if (v.z < 1) { x = v.x * canvas.clientWidth / 2; y = -v.y * canvas.clientHeight / 2; } }
    }
    for (const r of state.robots.values()) if (r.fire > .02 && r.phase !== 'down') effects.burn(r, dt, far(r.x, r.z));
    footsteps(dt);
    packView.frame(packs.list, time);
    effects.frame(dt, camera.position);
    hud.frame(dt, { night: nightNow(), tip: tipNow(), gun: gun?.id ?? null, kind: gun?.shots ? kind : null, sight: !o.busy() && playing && !state.beaten, pad: Boolean(pad) && holding() === 'pad', health: state.health / TUNE.health, broken: state.broken, wave: waves.n, fight: state.on, charge: gun?.cell || low ? cells.get((gun ?? last).id).charge : null, ammo: gun ? ammoLine(gun, cells.get(gun.id)) : null, target, hurt, hurtFrom, x, y });
    warm();
  }
  /** Every program this will need, made ready while nothing happens: one a frame, from a second after the drive begins. */
  function warm() {
    if (warmDone || !o.allowed() || ++warmed < 60 || warmed % 6) return;
    const compile = (objects) => renderer.compile({ traverse(f) { objects.forEach(f); }, traverseVisible() {} }, camera, scene);
    if (warmed === 60) { if (o.wallet && pay.owed.length) book(); effects.fetch(renderer); voice(); if (!asked) fetchGun(); const all = []; for (const g of [effects.group, guns.group]) g.traverse((x) => { if (x.material) all.push(x); }); compile(all); return; }
    if (modelIn) { modelIn = false; const all = []; guns.group.traverse((x) => { if (x.isMesh) all.push(x); }); compile(all); return; }
    // (bodies go on loading: once a round finds nothing, look again now and then)
    if (!crowd.warm(o.warmGroups(), compile)) warmed = -600;
  }
  return {
    key, reload, padButtons, tick, footInput, look, view, afterView, frame, pull, stow,
    /** Before any body is posed this frame. */
    begin() { poser.begin(); falling.begin(); },
    /** The player is on the ground: no key moves him until he stands. */
    get down() { return Boolean(state.beaten); },
    /** The city map takes the player somewhere else: he stands there at once, whole, and not beside the old place. */
    letGo() { if (state.beaten) { defeat.t = null; back(false); } },
    /** The gun in hand has more than one kind of shot. */
    get kinds() { return Boolean(gun?.shots); },
    /** The radio says what the robots do (calls.mjs): the music and the engine step back. */
    get calling() { return Boolean(calls.now); },
    get armed() { return Boolean(gun); },
    /** The gun in hand takes R / X to reload (the controls row names Reload only then: control-hints/bar.mjs). */
    get reloads() { return Boolean(gun?.cell); },
    /** The controller's X is the gun's now (it pulls one by night): main.js then calls no rider with it. */
    get wantsX() { return Boolean(gun) || nightX(); },
    /** How fast time runs for `real` s of the wall's clock: slower for a moment as a robot blows up near him. */
    pace(real) { if (state.beaten) return paceOf(defeat); if (slow <= 0) return 1; slow -= real; return .28; },
    /** First person: his body is drawn too, because his arms hold this gun. */
    get arms() { return Boolean(gun?.ray && gun.long); },
    /** A gun hangs in the player's hand. */
    get low() { return low; },
    get active() { return Boolean(gun) || state.robots.size > 0; },
    get gun() { return gun; },
    /** Robot night: it gets dark or the robots are out. */
    get night() { return isNight(night); },
    /** Robot night now, asked for by the story: true when it gets dark. */
    beginNight: () => !state.beaten && !nightWaits() && beginNight(night, 'story'),
    /** fn(how) at the end of each one: 'time' (the player lasted), 'over' (the robots won) or 'blocked'. */
    onNight(fn) { onNight = fn; },
    taken: (id) => taken(state, id),
    /** The robots a car should stop for. */
    walkers: () => { const out = []; for (const r of state.robots.values()) if (r.phase !== 'down') out.push(r.body); return out; },
    test: { fire() { if (gun) { wait = 0; fire(); } }, aim: (yaw, pitch) => { aim.yaw = yaw; aim.pitch = pitch; aim.idle = 0; }, hurt(n) { state.health -= n; }, state,
      /** Robot night now, or `s` seconds of play before it comes by itself. */
      night(s = null) { if (s === null) return !nightWaits() && beginNight(night, 'map'); night.played = night.due - s; return true; },
      /** Everybody on the street whom a shot can meet now. */
      people() { const at = o.walker() ?? o.car(); return walkers(at, TUNE.reach).map(({ id, x, y, z }) => ({ id, x, y, z, feet: Math.hypot(x - at.x, z - at.z) * 3.281 })).sort((a, b) => a.feet - b.feet); },
      /** The sight on a point, from where the eye is over his shoulder. */
      lookAt(x, y, z) { for (let i = 0; i < 4; i++) { shoulder(); aim.yaw = Math.atan2(x - eye.x, -(z - eye.z)); aim.pitch = Math.atan2(y - eye.y, Math.hypot(x - eye.x, z - eye.z)); aim.idle = 0; } },
      /** One robot put at a place, whole again. */
      move(id, x, z) { const r = state.robots.get(id); if (r) { r.x = x; r.z = z; r.vx = r.vz = 0; r.probe = 0; if (r.phase !== 'down') { r.phase = 'hunt'; r.t = 0; } } },
      /** A hit on one part of one robot, from in front of it. */
      part(id, part) {
        const r = state.robots.get(id), side = part.endsWith('R') ? 1 : -1, right = part.startsWith('arm') ? .24 * side : part.startsWith('leg') ? .1 * side : 0, up = part === 'head' ? 1.6 : part.startsWith('leg') ? .5 : 1.25;
        if (r) wound(r, TUNE.tear, { x: -Math.sin(r.heading), y: 0, z: Math.cos(r.heading) }, 1, { x: r.x + Math.cos(r.heading) * right, y: r.y + up - r.drop, z: r.z + Math.sin(r.heading) * right });
      } },
    info: () => ({ held: Boolean(shown), zoom, tip: tipNow(), call: calls.now && { id: calls.now.id, text: calls.now.text }, voice: speaker?.info() ?? null, night: { phase: night.phase, t: night.t, left: nightLeft(night), next: night.due - night.played, nights: night.nights }, pay: { beaten: pay.beaten, cents: pay.cents, owed: pay.owed.length, each: ROBOT_CENTS }, gun: gun?.id ?? null, kind: gun ? shotOf(gun, kind).kind ?? null : null, gathering: charge, inFlight: inFlight.length, offered: offered(), low, on: state.on, robots: state.robots.size, shows: state.shows, phases: [...state.robots.values()].reduce((n, r) => { n[r.phase] = (n[r.phase] ?? 0) + 1; return n; }, {}), broken: state.broken, wave: waves.n, phase: waves.phase, packs: packs.list.map((k) => ({ x: k.x, y: k.y, z: k.z })), charge: battery.charge, health: Math.round(state.health), stare: state.stare ?? 0, beaten: state.beaten?.t ?? null, rest: +rest.toFixed(2), best, shots, hits, drawn, bolts: state.bolts.length, cell: gun ? cells.get(gun.id).share : null, ammo: gun ? { left: Math.floor(cells.get(gun.id).left), spare: cells.get(gun.id).spare, line: ammoLine(gun, cells.get(gun.id)) } : null, reload: gun ? cells.get(gun.id).at : null, target: target?.robot.id ?? null, aim: { ...aim }, effects: effects.info() }),
    dispose() { helpButton?.remove(); if (isNight(night)) o.nightSky?.(false); save(NIGHTS, keepNight(night)); stow(); pointer.dispose(); hud.dispose(); effects.dispose(); sound?.ray.dispose(); speaker?.dispose(); guns.dispose(); crowd.dispose(); poser.begin(); },
  };
}
