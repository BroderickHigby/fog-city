// What the game is doing this frame, as the loops need it (waterfront/loops/index.js). Pure: no DOM.

/**
 * `g` is main.js's ctx.get(); `racing` the race owns the car; `run` the Playground run in progress ({ id, kind }) or null;
 * `shift` a fare shift or the daily shift is on, `daily` the daily one; `card` the Playground shows a challenge's result card, or
 * the list after a race is up;
 * `mission` a mission has the screen (missions/), `paid` its result card is up;
 * `map` the city map is open (it covers the whole HUD, the notes too); `quiet` the ten-minute loop has the screen
 * (quiet.mjs): nothing of the loops shows and nothing new starts; `calm` an ordinary fare or shift keeps a calm screen
 * (quiet.mjs isCalm): the loops go on, only the HUD and the notes hold back. (Not on the cable car, where the grip's
 * card is the game: a shift can still run there.)
 */
export function loopState(g, { racing = false, run = null, mission = false, paid = false, shift = false, daily = false, card = false, map = false, quiet = false, calm = false } = {}) {
  const intro = g.mode === 'intro';
  const menu = Boolean(g.menuOpen);
  const onFoot = Boolean(g.walking);
  const atWheel = g.mode === 'driver' && Boolean(g.car) && !onFoot && g.riding !== 'tram';
  const fare = g.fare && (g.fare.phase === 'pickup' || g.fare.phase === 'drop') ? g.fare.phase : null;
  return {
    intro, menu, onFoot, racing: Boolean(racing), run, mission: Boolean(mission), paid: Boolean(paid), fare, shift: Boolean(shift), card: Boolean(card), map: Boolean(map), quiet: Boolean(quiet), calm: Boolean(calm) && !quiet && g.riding !== 'tram',
    driving: atWheel && !intro,
    free: atWheel && !intro && !menu && !racing && !run && !mission && !fare && !shift && !g.autopilot && !quiet,
    roam: atWheel && !intro && !menu && !racing && !run && !mission && fare !== 'drop' && !shift && !g.autopilot && !quiet,
    // (a rider who is booked starts a shift by themself (sticky/), so `free` and `roam` are off on every way to a rider and between two
    // fares. Nobody is on board there, and nothing keeps the player from doing something else)
    loose: atWheel && !intro && !menu && !racing && !run && !mission && fare !== 'drop' && !daily && !g.autopilot && !quiet,
    // (the HUD columns step aside: a Playground card has buttons where the columns are on a small window, and the list after a
    // race stands on the left one; the city map covers them, and a note shown under it would run out unseen, so the notes wait
    // until it closes)
    hold: intro || menu || Boolean(racing) || Boolean(run) || Boolean(mission) || Boolean(card) || Boolean(map) || Boolean(quiet),
    // (over time, so loops/index.js fills them in: quiet.mjs createRest, createRolling)
    rest: false, rolling: false,
  };
}
/** Is a game on, or its result up? The quiet minute after it (`rest`) begins when this is over. */
export const gameOn = (s) => Boolean(s.racing || s.run || s.card || s.mission || s.fare || s.shift || s.quiet || s.calm);

/**
 * The Playground's phase, challenge and map this frame, from its hook (globalThis.__fogPlayground), written into `out`
 * ({ phase, id, map }) and returned. Its phase(), currentId() and mapOpen() build nothing; an older Playground has only
 * state(), which builds a whole object. A missing hook, or one that throws, reads as no phase, no challenge, no map.
 */
export function readPlayground(p, out = { phase: null, id: null, map: false }) {
  try {
    if (p?.phase) { out.phase = p.phase() ?? null; out.id = p.currentId?.() ?? null; out.map = Boolean(p.mapOpen?.()); }
    else { const s = p?.state?.(); out.phase = s?.phase ?? null; out.id = s?.id ?? null; out.map = Boolean(s?.mapOpen); }
  } catch { out.phase = null; out.id = null; out.map = false; }
  return out;
}
