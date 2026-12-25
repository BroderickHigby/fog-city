// The keyboard player (page side). A scenario that plays by keys loads this file (scenario.page). It sets
// pt.inputHook: on every poll of the pad the driver's input ({ throttle, brake, steer, boost, drift, reverse })
// becomes keys held down and let go, as real KeyboardEvents on the element that has the focus (where a
// browser sends them), and the bot's pad stays at rest. The game steers by key as a player does: a held key
// turns the wheel progressively and a let-go key brings it back (waterfront/keyboard-steering.mjs). This
// file keeps a copy of that model, so for each poll it can pick the key (left, right or none) that brings
// the wheel nearest to the angle the driver wants: short taps for a small angle, as a player does.
// Also: pt.keys.press(key) (a short press), pt.keys.down(key) / up(key) (a key held by the scenario).
/* global pt */
{
  const DT = 1 / 60;
  const TODAY = { wind: 6.3, windDrop: 1.45, unwind: 8.0 };
  const RACE = { wind: 10.5, windDrop: .5, unwind: 16 }; // waterfront/race/tune.mjs RACE_KEYS
  // (a copy of waterfront/keyboard-steering.mjs: the spec keyboard.spec-node.mjs checks that the two agree)
  const steerModel = (previous, direction, speed, dt, rates) => {
    const sign = Math.sign(direction);
    const speedRatio = Math.min(1, Math.abs(speed) / 25);
    const windRate = rates.wind - speedRatio * rates.windDrop;
    let travelTime = dt, value = previous;
    if (value !== 0 && Math.sign(value) !== sign) {
      const unwind = Math.min(Math.abs(value), travelTime * rates.unwind);
      travelTime = Math.max(0, travelTime - unwind / rates.unwind);
      value = Math.sign(value) * (Math.abs(value) - unwind);
    }
    if (sign && rates === TODAY && Math.abs(speed) > 14 && travelTime > 0) {
      const k = .36 * Math.min(1, (Math.abs(speed) - 14) / 14);
      const a = 1 - k, lock = Math.abs(value);
      const u = 2 * lock / (a + Math.sqrt(a * a + 4 * k * lock));
      const next = Math.min(1, u + travelTime * windRate);
      return sign * next * (a + k * next);
    }
    return value + sign * Math.min(Math.abs(sign - value), travelTime * windRate);
  };
  // The game eases the key wheel: steer = k (0.62 + 0.38 |k|). The key wheel for a wanted steer:
  const unease = (s) => { const a = Math.min(1, Math.abs(s)); return Math.sign(s) * (-.62 + Math.sqrt(.62 * .62 + 4 * .38 * a)) / (2 * .38); };

  const NAMES = { w: 'w', a: 'a', s: 's', d: 'd', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', shift: 'Shift', space: ' ', x: 'x' };
  const CODES = { w: 'KeyW', a: 'KeyA', s: 'KeyS', d: 'KeyD', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', Shift: 'ShiftLeft', ' ': 'Space', Escape: 'Escape', Enter: 'Enter' };
  const held = new Set(); // (keys held now, as KeyboardEvent.key)
  const target = () => { const a = document.activeElement; return a && a !== document.documentElement ? a : document.body; };
  const send = (type, key, repeat = false) => {
    const code = CODES[key] ?? (key.length === 1 ? 'Key' + key.toUpperCase() : key);
    const shift = held.has('Shift');
    const k = key.length === 1 && shift && key !== ' ' ? key.toUpperCase() : key;
    const event = new KeyboardEvent(type, { key: k, code, bubbles: true, cancelable: true, composed: true, repeat, shiftKey: shift || key === 'Shift' });
    target().dispatchEvent(event);
    return event;
  };
  // A keyboard sends the key that went down last again and again, about thirty times a second from half a second on. The game
  // takes a repeated W as a W that is down, so a player who holds the gas while a race starts or a reset forgets the keys drives
  // on: without the repeats the bot would report a lost key that no player loses. (Shift does not repeat on a Mac.)
  const again = { key: null, at: 0 };
  const down = (key) => {
    if (held.has(key)) return null;
    const e = send('keydown', key);
    held.add(key);
    if (key !== 'Shift') { again.key = key; again.at = performance.now() + 500; }
    return e;
  };
  const up = (key) => { if (!held.has(key)) return null; held.delete(key); if (again.key === key) again.key = null; return send('keyup', key); };
  const repeat = () => { const t = performance.now(); if (again.key && t >= again.at) { again.at = t + 33; send('keydown', again.key, true); } };
  const set = (key, on) => (on ? down(key) : up(key));

  const keys = (pt.keys = {
    on: false, style: 'wasd', steer: 0, presses: {}, boostAt: -1e9, last: null, gasAt: 0, lost: 0, lostTick: -1, lostFound: -1e9, lastOther: null,
    /** Play by keys: `style` 'wasd' (W A S D) or 'arrows'. The game sees no pad then, so its hints name the keys. */
    start(style = 'wasd') { keys.on = true; keys.style = style; keys.steer = 0; pt.padHidden = true; return true; },
    /** Stop playing by keys: every held key goes up, and the pad is back. */
    stop() { keys.on = false; for (const k of [...held]) up(k); keys.steer = 0; pt.padHidden = false; return true; },
    down, up, held: () => [...held],
    /** One short press, as a player taps a key (the keyup comes `ms` later, real time). */
    press(key, ms = 80) {
      keys.lastOther = key;
      const e = send('keydown', key);
      keys.presses[key] = (keys.presses[key] ?? 0) + 1;
      setTimeout(() => send('keyup', key), ms);
      return { defaultPrevented: e.defaultPrevented, target: e.target?.id || e.target?.tagName || null };
    },
  });

  // (the bot's own one-press keys, R above all: the last key a player pressed other than the driving keys)
  const coreKey = pt.key;
  pt.key = (key, ms) => { keys.lastOther = key; return coreKey(key, ms); };

  pt.inputHook = (input, info, polls) => {
    repeat();
    if (!keys.on) return input;
    const k = keys.style === 'arrows' ? { gas: NAMES.up, brake: NAMES.down, left: NAMES.left, right: NAMES.right } : { gas: NAMES.w, brake: NAMES.s, left: NAMES.a, right: NAMES.d };
    if (!input || input.pad !== undefined || input.foot) {
      for (const key of [k.gas, k.brake, k.left, k.right, NAMES.shift, NAMES.space, NAMES.x]) up(key);
      keys.steer = steerModel(keys.steer, 0, info?.car?.speed ?? 0, DT, TODAY);
      return input?.pad !== undefined ? input : { pad: null };
    }
    const race = Boolean(info?.race?.raceTune), rates = race ? RACE : TODAY, speed = info?.car?.speed ?? 0;
    // The wheel: of left, none and right, the key that brings the key wheel nearest to the one wanted.
    const want = unease(Math.max(-1, Math.min(1, input.steer ?? 0)));
    let best = 0, bestNext = steerModel(keys.steer, 0, speed, DT, rates);
    for (const dir of [-1, 1]) {
      const next = steerModel(keys.steer, dir, speed, DT, rates);
      if (Math.abs(next - want) < Math.abs(bestNext - want) - 1e-4) { best = dir; bestNext = next; }
    }
    keys.steer = bestNext;
    set(k.left, best < 0);
    set(k.right, best > 0);
    // The pedals: gas held for a throttle of a quarter or more (the game ramps the key pedal itself);
    // brake and reverse on S (or the down arrow); in a race a fresh Shift fires a boost, Space drifts, X fires a rocket.
    // (S held at a standstill reverses, and a short tap of S there gets out of the taxi: a player lets go of
    // the brake once the car stands, and holds S at a standstill only to back up. A car that rolls backwards
    // stops with the gas.)
    const stop = !input.reverse && (input.brake ?? 0) > .15;
    const brake = (input.reverse ?? 0) > 0 || (stop && speed > .4);
    const gas = !brake && ((input.throttle ?? 0) >= .25 || (stop && speed < -.6));
    set(k.brake, brake);
    // A held key that the game has let go of (its key set cleared: the throttle it reads is 0 with the gas
    // key down for half a second of game time; polls go on while the runner holds the game for a picture): a
    // `key-lost` finding, and the player lets go of the key and presses it again.
    // (Not while the game holds the cab on purpose: a pickup's hold, a race's brakes, a rider getting out
    // at the drop-off before the fare is paid.)
    if (gas && held.has(k.gas) && info && info.simTick - keys.gasAt > 30 && info.simTick !== keys.lostTick && (info.controls?.throttle ?? 1) <= 0 && !info.onFoot
      && !info.hold && !(info.phase === 'complete' && !info.lastReceipt) && !info.race?.brakesHeld && !['grid', 'countdown'].includes(info.race?.phase)) {
      keys.lostTick = info.simTick;
      keys.lost++;
      if (info.simTick - keys.lostFound > 600) { keys.lostFound = info.simTick; pt.finding('key-lost', { key: k.gas, lastKey: keys.lastOther, lost: keys.lost }); }
      up(k.gas);
    } else if (gas && !held.has(k.gas)) { set(k.gas, true); keys.gasAt = info?.simTick ?? 0; }
    else if (!gas) set(k.gas, false);
    if (race) {
      const fire = Boolean(input.boost) && polls - keys.boostAt > 30;
      if (fire) keys.boostAt = polls;
      set(NAMES.shift, fire || (held.has('Shift') && polls - keys.boostAt < 6));
      set(NAMES.space, Boolean(input.drift));
      set(NAMES.x, Boolean(input.rocket));
    } else { up(NAMES.shift); up(NAMES.space); up(NAMES.x); }
    keys.last = { gas, brake, steer: best, want: +want.toFixed(2), model: +keys.steer.toFixed(2) };
    return { pad: null, arrived: input.arrived };
  };

  pt.views.keys = () => ({ on: keys.on, held: [...held], last: keys.last, presses: keys.presses, lost: keys.lost, focus: document.activeElement?.id || document.activeElement?.tagName || null });
}
