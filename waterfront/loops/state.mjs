// What the game is doing this frame, as the loops need it (waterfront/loops/index.js). Pure: no DOM.

/**
 * `g` is main.js's ctx.get(); `racing` the race owns the car; `run` the Playground run in progress ({ id, kind }) or null;
 * `shift` a fare shift or the daily shift is on; `card` the Playground shows a challenge's start or result card.
 */
export function loopState(g, { racing = false, run = null, shift = false, card = false } = {}) {
  const intro = g.mode === 'intro';
  const menu = Boolean(g.menuOpen);
  const onFoot = Boolean(g.walking);
  const atWheel = g.mode === 'driver' && Boolean(g.car) && !onFoot && g.riding !== 'tram';
  const fare = g.fare && (g.fare.phase === 'pickup' || g.fare.phase === 'drop') ? g.fare.phase : null;
  return {
    intro, menu, onFoot, racing: Boolean(racing), run, fare, shift: Boolean(shift), card: Boolean(card),
    driving: atWheel && !intro,
    free: atWheel && !intro && !menu && !racing && !run && !fare && !shift && !g.autopilot,
    roam: atWheel && !intro && !menu && !racing && !run && fare !== 'drop' && !shift && !g.autopilot,
    // (the HUD columns step aside: a Playground card has buttons where the columns are on a small window)
    hold: intro || menu || Boolean(racing) || Boolean(run) || Boolean(card),
  };
}
