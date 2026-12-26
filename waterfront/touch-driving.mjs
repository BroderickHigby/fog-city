const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const approach = (current, target, delta) => current + clamp(target - current, -delta, delta);

// The finger can land anywhere. Only movement from that first contact turns the
// stick, with a small amount of slack before the cab responds.
export function thumbTravel(pixels, width) {
  const travel = Math.max(24, width * .34);
  return Math.sign(pixels) * clamp((Math.abs(pixels) - 3) / (travel - 3), 0, 1);
}

// The left pad of somebody on foot: up walks, down steps back, sideways turns, as the left stick of a controller does.
// `across` and `up` are -1 to 1. No thumb goes straight up, so a lean of up to a fifth of the way up is no turn, and a
// small one turns slowly: a full one is half a turn a second (src/sim/foot.ts turnRate).
export function thumbWalk(across, up) {
  const lean = Math.abs(up) * .2, turn = Math.max(0, Math.abs(across) - lean) / (1 - lean);
  return { steer: Math.sign(across) * turn * (.35 + .65 * turn), throttle: up };
}

// `race` (Race Dax, waterfront/race): the gas is automatic, full throttle unless a brake, R or
// Drift is held, Boost is full throttle with no kickdown, and the corner auto-brake is off.
// The Drift button is the hand brake (what Space does on a keyboard): `handbrake` is true
// while it is held, and it brakes like Space (brake 1, no gas).
// `drift` (M3, while the race tune drives): Drift is the drift button instead (`drift` true while it
// is held; no brake, the gas stays on) and Boost presses the boost meter (`boost` true while held).
// Outside a race Boost presses that car's own meter (race/street-nos.mjs): full gas while a burst runs (`firing`), and
// with an empty meter it does nothing.
export function touchDrivingInput(previous, target, pedals, speed, dt, race = false, drift = false, pedal = 0, firing = false) {
  const road = clamp(Math.abs(speed) / 16, 0, 1);
  const steerTarget = target * (1 - .58 * road * (1 - Math.abs(target)));
  const reversingWheel = previous.steer * steerTarget < 0 || Math.abs(steerTarget) < Math.abs(previous.steer);
  const steer = approach(previous.steer, steerTarget, (reversingWheel ? 12 : 9) * dt);
  const corner = clamp((Math.abs(steer) - .30) / .70, 0, 1);
  const handbrake = pedals.has('drift') && !drift;
  const gas = Math.max(pedal, Number(pedals.has('w')));
  // Ordinary gas, m/s: a light push of the stick holds 18 mph, a full one 70 mph (Boost goes on from there), and a
  // turned wheel holds 31 mph at full lock, so the quick car (race/tune.mjs QUICK_ROAD) does not outrun a thumb.
  const cruise = 8 + 23.3 * gas - corner * Math.max(0, 23.3 * gas - 6);
  const pull = Math.max(-pedal, Number(pedals.has('s')));
  const brakingToReverse = pull > 0 && speed > .05;
  const free = !pedals.has('brake') && !pull && !handbrake, boost = pedals.has('shift') && free, burst = free && (race ? boost : firing);
  let demand = 0;
  if (burst) demand = 1;
  else if (pull) demand = brakingToReverse ? 0 : -pull * clamp((4.5 + speed) * .37, 0, .65);
  else if (race && !pedals.has('brake') && !handbrake) demand = 1;
  else if (gas) demand = gas * clamp((cruise - speed) * .30, 0, 1);
  const cornerBrake = !burst && !race && speed > 0 ? corner * clamp((speed - cruise - .5) * .08, 0, .45) : 0;
  const brake = pedals.has('brake') || handbrake ? 1 : Math.max(cornerBrake, brakingToReverse ? pull : 0);
  const start = previous.throttle * demand > 0 ? previous.throttle : 0;
  const throttle = brake || !demand ? 0 : approach(start, demand, (burst || race ? 5.5 : 4.5) * dt);
  if (drift) return { steer, throttle, brake, kickdown: false, handbrake: false, drift: pedals.has('drift'), boost };
  return { steer, throttle, brake, kickdown: false, handbrake, boost };
}

// Some browsers deliver a MouseEvent for a tap. Remember its pointer source, but
// never arm the throttle on pointerdown, a keyboard click or a scripted .click().
export function bindRaceClick(button, click) {
  let finger = false;
  button.addEventListener('pointerdown', event => { finger = event.pointerType === 'touch'; });
  button.addEventListener('pointercancel', () => { finger = false; });
  button.addEventListener('click', event => {
    const tapped = event.pointerType === 'touch' || (finger && event.detail > 0);
    finger = false;
    click(tapped);
  });
}

export function bindRaceStart(button, start, launch, touchScreen) {
  bindRaceClick(button, tapped => {
    // Placing the cab on the grid resets input, so engage only after a successful start.
    // A touchscreen laptop can accept a tap while the fine-pointer layout hides both sticks.
    if (start() && tapped && touchScreen.matches) launch();
  });
}

// Each stick captures its own finger. A second contact never steals an axis. `value` is the stick's own way (the wheel,
// the gas). `up` is how far that finger went up (+) or down (-) as well: only the left stick of somebody on foot asks for it.
function bindStick(slider, vertical, engage) {
  const pad = slider.parentElement;
  let finger = null, value = 0, up = 0;
  function display(next, rise = 0) {
    value = next;
    up = rise;
    const percent = Math.round(next * 100);
    slider.value = String(percent);
    const direction = vertical ? (percent < 0 ? 'brake or reverse' : 'gas') : (percent < 0 ? 'left' : 'right');
    slider.setAttribute('aria-valuetext', percent ? Math.abs(percent) + '% ' + direction : vertical ? 'Coast' : 'Straight');
    pad.style.setProperty('--stick-offset', (vertical ? -next : next) * 74 + '%');
    pad.style.setProperty('--stick-rise', -rise * 74 + '%');
  }
  pad.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' || finger) return;
    event.preventDefault();
    engage();
    const rect = pad.getBoundingClientRect();
    finger = { id:event.pointerId, x:event.clientX, y:event.clientY, width:rect.width, height:rect.height };
    pad.setPointerCapture(event.pointerId);
    display(0);
  });
  pad.addEventListener('pointermove', event => {
    if (event.pointerId !== finger?.id) return;
    const rise = thumbTravel(finger.y - event.clientY, finger.height);
    display(vertical ? rise : thumbTravel(event.clientX - finger.x, finger.width), rise);
  });
  function clear() { finger = null; display(0); }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) {
    pad.addEventListener(type, event => { if (event.pointerId === finger?.id) clear(); });
    slider.addEventListener(type, event => { if (event.pointerType === 'mouse') clear(); });
  }
  // The native range also accepts keyboard and assistive technology input.
  slider.addEventListener('input', () => {
    if (!finger) { engage(); display(Number(slider.value) / 100); }
  });
  slider.addEventListener('blur', () => { if (!finger) clear(); });
  return { get value() { return value; }, get up() { return up; }, get active() { return finger !== null || value !== 0; }, clear };
}

export function bindTouchDriving(steering, drive, buttons, engage) {
  const horizontal = bindStick(steering, false, engage);
  const vertical = bindStick(drive, true, engage);
  const held = new Map(), pedals = new Set();
  let input = { steer:0, throttle:0 };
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
    get active() { return horizontal.active || vertical.active || pedals.size > 0; },
    /** On foot: the left stick walks and turns (thumbWalk). Run held runs, forward also with no thumb on the stick. */
    walkInput() {
      const { steer, throttle } = thumbWalk(horizontal.value, horizontal.up), run = pedals.has('shift');
      return { steer, throttle: run && throttle >= 0 ? 1 : throttle, brake: Number(run), actions: 0 };
    },
    sample(speed, dt, race = false, drift = false, firing = false) {
      input = touchDrivingInput(input, horizontal.value, pedals, speed, dt, race, drift, vertical.value, firing);
      return input;
    },
    /** True while a touch button with this data-key is held (the Horn and Drift buttons). */
    has: (key) => pedals.has(key),
    clear() {
      horizontal.clear(); vertical.clear(); held.clear(); pedals.clear();
      input = { steer:0, throttle:0 };
    },
  };
}
