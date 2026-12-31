// Where the gun points: the mouse (held by the page while a gun is out), the right stick, or neither: a driver with
// both hands on the keys gets the nearest robot in front. Also the trigger. DOM events only, no three.js.
import { createRightStick } from '../right-stick.mjs';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const LOW = -.75, HIGH = .8;

/** armed: a gun is up. ready: one can be raised, and a click (not a drag, which turns the camera) does it. now: robots are after him and the gun hangs in his hand (he
 * did not put it away), so the press itself raises it, and it fires for as long as it is held (issue 469). stick: right-stick.mjs. */
export function createAim(canvas, { armed, ready = () => false, now = () => false, wheel = () => {}, playing, stick = createRightStick({ doc: null }) }) {
  const aim = { yaw: 0, pitch: 0, idle: 9, pad: false, button: false };
  let press = null, clicked = false, last = null; // (last: where the robot it goes along with was a tick ago)
  const doc = canvas.ownerDocument;
  const locked = () => doc.pointerLockElement === canvas;
  let wanted = false; // (the browser gives the mouse a moment after it was asked: whoever opened the map or the menu in that moment had no mouse there)
  function hold() {
    wanted = true;
    if (locked() || !canvas.requestPointerLock) return;
    try { canvas.requestPointerLock()?.catch?.(() => {}); } catch { /* the pointer then stays free: moving it still aims */ }
  }
  const free = () => { wanted = false; if (locked()) doc.exitPointerLock?.(); };
  const given = () => { if (!wanted && locked()) doc.exitPointerLock?.(); };
  doc.addEventListener('pointerlockchange', given);
  // (each frame: with the map or the menu up, the mouse is let go again while the page still holds it. A browser can
  // miss the one request at the moment the map opens, and the player then can't click anything on the map)
  const settle = () => { if (!playing()) free(); };
  function move(e) {
    if (!armed() || !playing()) return;
    const k = .0024;
    if (!e.movementX && !e.movementY) return;
    aim.yaw = wrap(aim.yaw + clamp(e.movementX, -120, 120) * k); aim.pitch = clamp(aim.pitch - clamp(e.movementY, -120, 120) * k, LOW, HIGH);
    aim.idle = 0; aim.pad = false;
  }
  function down(e) {
    press = e.button === 0 && e.target === canvas && ready() && playing() ? { x: e.clientX, y: e.clientY, at: e.timeStamp, now: now() } : null;
    if (e.button !== 0 || !armed() || !playing() || (!locked() && e.target !== canvas)) return;
    aim.button = true; hold();
  }
  const up = (e) => {
    if (e.button !== 0) return;
    aim.button = false;
    if (press && e.timeStamp - press.at < 400 && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 8) clicked = true;
    press = null;
  };
  // (the wheel turns to the next kind of shot, one step a notch)
  let turned = -999;
  function roll(e) { if (!armed() || !playing() || (!locked() && e.target !== canvas) || Math.abs(e.deltaY) < 4 || e.timeStamp - turned < 180) return; turned = e.timeStamp; wheel(e.deltaY > 0 ? 1 : -1); }
  doc.addEventListener('wheel', roll, { passive: true }); doc.addEventListener('pointermove', move); doc.addEventListener('pointerdown', down); doc.addEventListener('pointerup', up);
  const blur = () => { aim.button = false; press = null; };
  globalThis.addEventListener?.('blur', blur);
  return {
    aim, hold, free, locked, settle,
    /** True once after a click that raises the gun, and from the press on when robots were about. */
    click() { const was = clicked || Boolean(press?.now); clicked = false; return was; },
    /** The gun is up: the button that raised it among robots, and is still down, is its trigger from here on. */
    raised() { aim.button = Boolean(press?.now); press = null; },
    /** One tick: the right stick turns the view (eased, faster at its edge). `slow`: a robot is under the sight. `held`: 0..1, how far the gun is
     * raised to aim: the stick turns less. `to`: {yaw, pitch}, how far off the nearest robot's chest is, or null: a held aim goes there. */
    step(dt, pad, slow = false, held = 0, to = null, fresh = false) {
      aim.idle += dt;
      const push = stick.read(pad, .14), ease = (v) => Math.sign(v) * Math.abs(v) ** 1.6, x = ease(push.x), y = ease(push.y), k = (slow ? .55 : 1) * (1 - .45 * held);
      if (x || y) { aim.yaw = wrap(aim.yaw + x * dt * 3.1 * k); aim.pitch = clamp(aim.pitch - y * dt * 1.9 * k, LOW, HIGH); aim.idle = 0; aim.pad = true; }
      // (quickly as the gun comes up; then it goes along with a robot that runs across, and draws a little nearer. A stick
      // pushed hard the other way has its will)
      if (held > 0 && to) {
        const near = Math.hypot(to.yaw, to.pitch), away = x * to.yaw < 0 && Math.abs(x) > .3 && near > .05;
        const bearing = wrap(aim.yaw + to.yaw), ran = last && last.id === to.id ? wrap(bearing - last.bearing) : 0;
        const rate = fresh ? 14 : away ? 0 : near < .16 ? 2.6 : 0, go = -Math.expm1(-rate * dt), along = away || near > .2 ? 0 : clamp(ran, -.04, .04) * .4;
        aim.yaw = wrap(aim.yaw + along + (to.yaw - along) * go); aim.pitch = clamp(aim.pitch + to.pitch * go, LOW, HIGH); if (go || along) aim.idle = 0;
        last = { id: to.id, bearing };
      } else last = null;
    },
    set(yaw, pitch = 0) { aim.yaw = wrap(yaw); aim.pitch = pitch; aim.button = false; },
    dispose() { globalThis.removeEventListener?.('blur', blur); doc.removeEventListener('wheel', roll); doc.removeEventListener('pointermove', move); doc.removeEventListener('pointerdown', down); doc.removeEventListener('pointerup', up); free(); doc.removeEventListener('pointerlockchange', given); },
  };
}
