const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const approach = (current, target, delta) => current + clamp(target - current, -delta, delta);

// The finger can land anywhere. Only movement from that first contact turns the
// wheel, with a few millimetres of slack before the cab responds.
export function thumbTravel(pixels, width) {
  const travel = Math.max(36, width * .38);
  return Math.sign(pixels) * clamp((Math.abs(pixels) - 3) / (travel - 3), 0, 1);
}

export function touchDrivingInput(previous, target, pedals, speed, dt) {
  const road = clamp(Math.abs(speed) / 16, 0, 1);
  const steerTarget = target * (1 - .58 * road * (1 - Math.abs(target)));
  const reversingWheel = previous.steer * steerTarget < 0 || Math.abs(steerTarget) < Math.abs(previous.steer);
  const steer = approach(previous.steer, steerTarget, (reversingWheel ? 12 : 9) * dt);
  const corner = clamp((Math.abs(steer) - .30) / .70, 0, 1);
  const cruise = 16.4 - corner * 6.8; // ordinary gas, metres per second
  const boost = pedals.has('shift') && !pedals.has('brake') && !pedals.has('s');
  let demand = 0;
  if (boost) demand = 1;
  else if (pedals.has('s')) demand = speed > .05 ? -.88 : -clamp((4.5 + speed) * .37, 0, .65);
  else if (pedals.has('w')) demand = clamp((cruise - speed) * .30, 0, .56);
  const cornerBrake = !boost && speed > 0 ? corner * clamp((speed - cruise - .5) * .065, 0, .25) : 0;
  const brake = pedals.has('brake') ? 1 : cornerBrake;
  const start = previous.throttle * demand > 0 ? previous.throttle : 0;
  const throttle = brake || !demand ? 0 : approach(start, demand, (boost ? 4 : 1.65) * dt);
  return { steer, throttle, brake, kickdown: boost };
}

export function bindTouchDriving(slider, buttons, engage) {
  const pad = slider.parentElement, held = new Map(), pedals = new Set();
  let finger = null, target = 0, input = { steer:0, throttle:0 };
  function display(value) {
    target = value;
    const percent = Math.round(value * 100);
    slider.value = String(percent);
    slider.setAttribute('aria-valuetext', percent ? Math.abs(percent) + '% ' + (percent < 0 ? 'left' : 'right') : 'Straight');
  }
  pad.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse') return;
    event.preventDefault();
    if (finger) return;
    engage();
    finger = { id:event.pointerId, x:event.clientX, width:pad.getBoundingClientRect().width };
    pad.setPointerCapture(event.pointerId);
    display(0);
  });
  pad.addEventListener('pointermove', event => {
    if (event.pointerId === finger?.id) display(thumbTravel(event.clientX - finger.x, finger.width));
  });
  function releaseSteering(event) {
    if (event.pointerId !== finger?.id) return;
    finger = null;
    display(0);
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) pad.addEventListener(type, releaseSteering);
  // Keep the native range working for mouse, keyboard and assistive technology.
  slider.addEventListener('input', () => {
    if (!finger) { engage(); display(Number(slider.value) / 100); }
  });
  slider.addEventListener('blur', () => { if (!finger) display(0); });
  for (const type of ['pointerup','pointercancel','lostpointercapture'])
    slider.addEventListener(type, event => { if (event.pointerType === 'mouse') display(0); });
  for (const button of buttons) {
    button.addEventListener('pointerdown', event => {
      event.preventDefault();
      engage();
      held.set(event.pointerId, button.dataset.key);
      pedals.add(button.dataset.key);
      button.setPointerCapture(event.pointerId);
    });
    for (const type of ['pointerup','pointercancel','lostpointercapture'])
      button.addEventListener(type, event => {
        if (!held.delete(event.pointerId)) return;
        for (const key of held.values()) if (key === button.dataset.key) return;
        pedals.delete(button.dataset.key);
      });
  }
  return {
    get active() { return finger !== null || pedals.size > 0 || target !== 0; },
    walkInput() {
      return { steer: target, throttle: Number(pedals.has('w') || pedals.has('shift')) - Number(pedals.has('s')),
        brake: Number(pedals.has('shift')), actions: 0 };
    },
    sample(speed, dt) {
      input = touchDrivingInput(input, target, pedals, speed, dt);
      return input;
    },
    clear() {
      finger = null; held.clear(); pedals.clear(); display(0);
      input = { steer:0, throttle:0 };
    },
  };
}
