// The fun of an explosion (owner, 2026-12-29: "explosions need to be more fun", issue 713), pure: what view.js draws.
//  - Pieces: a car that explodes throws its wheels and body panels; they tumble, bounce on the road and lie there a moment.
//  - A shockwave ring runs out along the road from the blast.
//  - A warm flash on the screen for a blast near the player, stronger the nearer.
//  - Follow-up pops: two or three smaller bursts on the wreck just after the big one.
// Visual only: pieces push nothing and are never thrown far (people are never hurt: a blast near people is confetti already).

export const BLAST_FX = Object.freeze({
  /** Pieces in the pool (one draw for them all), and per explosion: wheels and panels. */
  pieces: Object.freeze({ pool: 28, small: 12, wheels: 2, panels: 5, glass: 3 }),
  /** Farthest a piece lands from the blast (m), how long it lives (s), gravity (m/s²), bounce. */
  reach: 18, life: 5.5, gravity: 16, bounce: .38, rest: .6,
  /** The shockwave ring: radius at its widest (m) and how long it runs (s). */
  ring: Object.freeze({ radius: 12, span: .6 }), // (wider than the fireball, 7.5 m, or it is lost inside it)
  /** The flash: seen within this many metres, for this long (s), at most this strong (0..1). */
  flash: Object.freeze({ within: 45, span: .22, most: .55 }),
  /** Follow-up pops after an explosion: how many (2 or 3) and when (s after it). */
  pops: Object.freeze({ least: 2, most: 3, from: .25, to: 1.2, spread: 2.2 }),
});

/** A seeded random in [0, 1). */
export function seeded(seed = 1) {
  let s = (Math.imul(seed >>> 0 || 1, 2654435761) ^ 0x9e3779b9) >>> 0;
  const next = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  next(); next(); // (small seeds start close together)
  return next;
}

/**
 * The pieces a car at `p` ({ x, y, z, heading }) throws when it explodes: [{ kind, x, y, z, vx, vy, vz, spin: [x, y, z], t }].
 * `count`: how many may go (the pool's free places). Wheels first, so a short pool still throws them.
 */
export function piecesOf(p, rand, count = Infinity) {
  const { wheels, panels, glass } = BLAST_FX.pieces;
  const kinds = [...Array(wheels).fill('wheel'), ...Array(panels).fill('panel'), ...Array(glass).fill('glass')].slice(0, Math.max(0, count));
  const T = flightTime(9), most = BLAST_FX.reach * .7 / T; // (the fastest sideways speed that still lands inside the reach, bounces and all)
  return kinds.map((kind, i) => {
    const a = (i / kinds.length) * Math.PI * 2 + rand() * .8, h = (.35 + .65 * rand()) * most * (kind === 'wheel' ? .8 : 1);
    return { kind, x: p.x + Math.cos(a) * .6, y: p.y + .8 + rand() * .5, z: p.z + Math.sin(a) * .6, vx: Math.cos(a) * h, vy: 6 + rand() * 3, vz: Math.sin(a) * h,
      spin: [(rand() - .5) * 18, (rand() - .5) * 12, (rand() - .5) * 18], rot: [0, rand() * 6.28, 0], t: 0, rest: 0, floor: p.y };
  });
}

/** Seconds a piece thrown up at vy spends in the air before its first landing. */
const flightTime = (vy) => 2 * vy / BLAST_FX.gravity;

/**
 * One step of a piece: it flies, tumbles, bounces on the ground (ground(x, z) → y, or a number) and comes to rest. Returns the piece,
 * or null once its time is up. Never below the ground.
 */
export function stepPiece(q, dt, ground = 0) {
  const t = q.t + dt;
  if (t >= BLAST_FX.life) return null;
  let { x, y, z, vx, vy, vz, rest } = q;
  const lying = rest > 0;
  if (!lying) { vy -= BLAST_FX.gravity * dt; x += vx * dt; y += vy * dt; z += vz * dt; }
  const at = typeof ground === 'function' ? ground(x, z) : ground, floor = Number.isFinite(at) ? at : q.floor ?? 0; // (no ground known there: the car's own)
  const rot = lying ? q.rot : q.rot.map((r, i) => r + q.spin[i] * dt);
  if (y <= floor) {
    y = floor;
    if (!lying && vy < 0) {
      // (a bounce: up a little, slowed along the road; too slow to bounce, it lies down flat)
      vy = -vy * BLAST_FX.bounce; vx *= .55; vz *= .55;
      if (vy < 1.2) { vy = 0; vx = 0; vz = 0; rest = dt; return { ...q, t, x, y, z, vx, vy, vz, rest, rot: [0, rot[1], q.kind === 'wheel' ? Math.PI / 2 : 0] }; }
    }
  }
  return { ...q, t, x, y, z, vx, vy, vz, rot, rest: lying ? rest + dt : 0 };
}

/** The ring's radius (m) and strength (0..1) `t` s after the blast; null once it is over. */
export function ringAt(t, big = true) {
  const { radius, span } = BLAST_FX.ring;
  if (t < 0 || t >= span) return null;
  const k = t / span;
  return { radius: radius * (big ? 1 : .5) * (1 - (1 - k) ** 3), alpha: (1 - k) ** 1.5 };
}

/** The flash's strength (0..1) for a blast `d` m from the player, `t` s after it. 0 past BLAST_FX.flash.within. */
export function flashAt(d, t, big = true) {
  const { within, span, most } = BLAST_FX.flash;
  if (!(d < within) || t < 0 || t >= span) return 0;
  return most * (big ? 1 : .5) * (1 - d / within) * (1 - t / span);
}

/** The follow-up pops of an explosion at p: [{ at (s after it), x, y, z }], 2 or 3 of them. */
export function popsAfter(p, rand) {
  const { least, most, from, to, spread } = BLAST_FX.pops;
  const n = least + Math.floor(rand() * (most - least + 1));
  return Array.from({ length: n }, (_, i) => ({ at: from + (to - from) * (i + rand()) / n, x: p.x + (rand() - .5) * spread, y: p.y + .4 + rand() * .8, z: p.z + (rand() - .5) * spread }));
}
