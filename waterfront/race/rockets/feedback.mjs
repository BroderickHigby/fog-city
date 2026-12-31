// What the player is told about the rockets (issues 712 and 713; owner, 2026-12-28: "there's a gun on the top of my car, how do I
// shoot people?", "it should definitely show like what the deal is when you shoot someone", "it should be very clear how to avoid
// missiles coming at you", "it'll just show how many missiles you have", "I should have a health meter"). Pure: no DOM, no clock.
// hud.js draws it; index.js feeds it the arsenal's events and blasts.

export const FEEDBACK = Object.freeze({
  /** s a hit or miss line stays at the top. */
  line: 2.6,
  /** The how-to-fire callout: s it stays after Go, and the rockets the player must have fired in all before it stops coming. */
  tip: Object.freeze({ s: 7, until: 3 }),
  /** A rival's rocket coming at the player is a warning while it is closer than `s` seconds of flight or `m` metres. */
  incoming: Object.freeze({ s: 2.4, m: 70 }),
  /** The car's health: what a blast takes (a direct hit, a flip, a shove), s after the last hit before it mends, mends a second. */
  health: Object.freeze({ explode: 40, flip: 26, shove: 9, wait: 3, mend: 8 }),
  /** At zero health: s the car limps (at most `limp` m/s, 45 mph) before it is whole again. */
  wrecked: Object.freeze({ s: 3.5, limp: 20 }),
});

/**
 * The line for one of the player's rockets: { text, kind: 'out' | 'hit' | 'miss' | 'pop' }. outcome: what the struck car took
 * ('explode' with the car out, 'flip', 'shove'), or null for a burst that met no car; name: the struck car's driver.
 */
export function hitLine({ outcome = null, name = 'a rival', pop = false } = {}) {
  if (pop) return { text: 'Too close to people: confetti', kind: 'pop' };
  if (outcome === 'explode') return { text: 'BOOM! ' + name + ' is out', kind: 'out' };
  if (outcome === 'flip') return { text: 'HIT! ' + name + ' flipped', kind: 'hit' };
  if (outcome === 'shove') return { text: 'Hit! ' + name + ' knocked aside', kind: 'hit' };
  return { text: 'Miss', kind: 'miss' };
}

/** The how-to-fire words for the controls in the player's hands: 'pad', 'keys' or 'touch'. X on both: a controller's Y fires too, but beside a stopped rival it is the door. */
export function tipWords(device = 'keys') {
  const button = device === 'touch' ? 'Rocket' : 'X';
  return { button, text: (device === 'touch' ? 'Tap Rocket' : 'Press ' + button) + ' to fire the rockets on your roof. Aim at a car: a hit flips it, two put it out.' };
}

/** Whether the callout comes in this race: until the player has fired `FEEDBACK.tip.until` rockets in all. */
export const tipWanted = (firedInAll = 0) => firedInAll < FEEDBACK.tip.until;

/**
 * The rival rocket nearest to hitting the player, or null: rockets [{ by, target, x, z, vx, vz }], me { x, z, heading }.
 * Returns { seconds, metres, side: -1 (from the left) .. 1 (from the right), behind: true when it comes from behind }.
 */
export function incoming(rockets, me) {
  if (!me) return null;
  let best = null;
  for (const r of rockets ?? []) {
    if (r.by === 'player' || r.target !== 'player') continue;
    const dx = me.x - r.x, dz = me.z - r.z, metres = Math.hypot(dx, dz), v = Math.max(1, Math.hypot(r.vx ?? 0, r.vz ?? 0));
    const seconds = metres / v;
    if (metres > FEEDBACK.incoming.m && seconds > FEEDBACK.incoming.s) continue;
    if (best && best.seconds <= seconds) continue;
    // (where it is, seen from the car: +x right, forward is -z in the car's frame)
    const s = Math.sin(me.heading ?? 0), c = Math.cos(me.heading ?? 0), ox = r.x - me.x, oz = r.z - me.z;
    const right = ox * c + oz * s, ahead = ox * s - oz * c;
    best = { seconds, metres, side: Math.max(-1, Math.min(1, right / Math.max(1, metres))), behind: ahead < 0 };
  }
  return best;
}

/** The words of the warning: how to dodge, the way the owner asked ("very clear how to avoid missiles"). */
export function dodgeWords(threat, device = 'keys') {
  if (!threat) return null;
  const boost = device === 'pad' ? 'A' : device === 'touch' ? 'NOS' : 'Shift';
  const where = threat.behind ? 'behind you' : 'ahead';
  return 'MISSILE ' + where.toUpperCase() + '! Swerve hard or boost (' + boost + ') to dodge';
}

/** The car's health in a race: hit(outcome), step(dt), value 0..100, wrecked (s left limping, or 0). */
export function createHealth() {
  let value = 100, since = Infinity, wrecked = 0;
  return {
    get value() { return value; },
    get wrecked() { return wrecked; },
    /** A blast on the player's car: 'explode' (a direct hit), 'flip' or 'shove'. Returns true when this one wrecked it. */
    hit(outcome) {
      if (wrecked > 0) return false;
      value = Math.max(0, value - (FEEDBACK.health[outcome] ?? 0));
      since = 0;
      if (value > 0) return false;
      wrecked = FEEDBACK.wrecked.s;
      return true;
    },
    step(dt) {
      if (wrecked > 0) { wrecked = Math.max(0, wrecked - dt); if (wrecked === 0) { value = 100; since = Infinity; } return; }
      since += dt;
      if (since >= FEEDBACK.health.wait) value = Math.min(100, value + FEEDBACK.health.mend * dt);
    },
    reset() { value = 100; since = Infinity; wrecked = 0; },
  };
}

/** A limping car's speed: at most FEEDBACK.wrecked.limp m/s forward while it is wrecked. */
export const limp = (speed, wrecked) => (wrecked > 0 ? Math.min(speed, FEEDBACK.wrecked.limp) : speed);
