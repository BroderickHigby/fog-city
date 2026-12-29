// Which street acts play music, which tune, and how loud each is for a car or a walker who goes by. Pure: no sound, no
// DOM, no clock. index.js plays what this says; embarcadero-fun.spec-node.mjs holds the rules a drive must pass.

/** Act (park-life/street-acts.mjs) -> tune (assets/street-music/<tune>.mp3, written by scripts/audio/make-street-music.mjs). */
export const STYLES = Object.freeze({
  busker: 'folk', 'busker-duo': 'jazz', 'street-dancers': 'funk',
  'brass-band': 'brass', 'bucket-drummers': 'buckets', 'steel-pan': 'steel', fiddlers: 'fiddle',
});
/** Groups elsewhere in the city that already play or dance (park-life/activities.mjs), with the tune that fits them. */
export const PARK_STYLES = Object.freeze({ band: 'funk', 'drum-circle': 'buckets', 'swing-class': 'jazz', conga: 'steel',
  'town-player': 'folk', 'town-dancers': 'funk' });

export const MIX = Object.freeze({
  /** Full volume to `near` m, nothing past `reach` m. */
  near: 14, reach: 75, curve: 1.5,
  /** At most this many bands at once. */
  voices: 2,
  /** Bay FM keeps this share of its level beside a band, and how fast it goes and comes back (s). */
  radioLeft: 0.24, down: 0.3, up: 0.8,
  /** A car that comes at a band faster than `scareSpeed` m/s, within `scare` m, makes it lose the beat; once in `calm` s. */
  scare: 9, scareSpeed: 5, calm: 7,
});

/** The bands among park life's groups. */
export const bandsOf = (groups) => groups.flatMap((g) => {
  const tune = STYLES[g.activity] ?? PARK_STYLES[g.activity];
  return tune ? [{ id: g.id, tune, x: g.x, z: g.z }] : [];
});

/** How loud a band is `d` metres away, 0 to 1. */
export const loudness = (d) => Math.max(0, Math.min(1, (MIX.reach - d) / (MIX.reach - MIX.near))) ** MIX.curve;

/** True when a mover at (x, z) going along (fx, fz) at `speed` m/s runs at a point: near it, and not past it on the road. */
export function runsAt({ x, z, fx, fz, speed = 0 }, at) {
  if (!(speed > MIX.scareSpeed)) return false;
  const dx = at.x - x, dz = at.z - z, along = dx * fx + dz * fz, d = Math.hypot(dx, dz);
  return d < MIX.scare && along > 0 && Math.abs(dx * fz - dz * fx) < 4.5;
}

/** Tells which acts a car just ran at, each at most once in MIX.calm s. step(mover, acts, dt) gives them. */
export function createStartle() {
  const scared = new Map();
  let clock = 0;
  return { step(mover, acts, dt) {
    clock += dt;
    if (!mover || !(mover.speed > MIX.scareSpeed)) return [];
    return acts.filter((g) => {
      if (clock - (scared.get(g.id) ?? -99) < MIX.calm || !runsAt(mover, g)) return false;
      scared.set(g.id, clock);
      return true;
    });
  } };
}

export function createLiveMix() {
  const levels = new Map();
  let radio = 1;
  return {
    /**
     * One frame for a listener at (x, z) who looks along (fx, fz). Returns { voices: [{ id, tune, level, pan, d }], radio (the
     * share of its level Bay FM keeps) }.
     */
    step({ x, z, fx, fz, bands, dt }) {
      const near = [];
      for (const b of bands) {
        const dx = b.x - x, dz = b.z - z;
        if (Math.abs(dx) > MIX.reach || Math.abs(dz) > MIX.reach) continue;
        const d = Math.hypot(dx, dz), want = loudness(d);
        if (want > 0) near.push({ id: b.id, tune: b.tune, d, want, pan: (0.75 * Math.min(1, d / 8) * (dx * -fz + dz * fx)) / (d || 1) });
      }
      near.sort((a, b) => a.d - b.d);
      // (the nearer band covers the further one)
      near.forEach((v, i) => { v.want = i >= MIX.voices ? 0 : i ? v.want * (1 - 0.7 * near[0].want) : v.want; });
      const voices = [], k = 1 - Math.exp(-dt / 0.12);
      for (const v of near) {
        const level = (levels.get(v.id) ?? 0) + (v.want - (levels.get(v.id) ?? 0)) * k;
        levels.set(v.id, level);
        if (level > 0.003) voices.push({ id: v.id, tune: v.tune, level, pan: v.pan, d: v.d });
      }
      for (const id of levels.keys()) if (!near.some((v) => v.id === id)) levels.delete(id);
      const give = 1 - (1 - MIX.radioLeft) * Math.min(1, 1.15 * (near[0]?.want ?? 0));
      radio += (give - radio) * (1 - Math.exp(-dt / (give < radio ? MIX.down : MIX.up)));
      return { voices, radio };
    },
  };
}
