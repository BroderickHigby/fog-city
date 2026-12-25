// The hands of the scenarios pad-bindings and touch-bindings: what the scenario presses, and nothing else.
// Goal { kind: 'pad', axes: [x, y, right x, right y], buttons: { 7: 1 } }: these sticks and buttons of a controller stay down until the next goal.
// Goal { kind: 'hands', throttle, brake, steer, boost, drift, reverse }: the driver's input as it stands here, for thumbs on a screen.
// pt.plain(true): the robot that drives a race uses the stick and the pedals only. Its own boost, drift and rockets rest, so what
// a button does comes from the scenario's press of that button.
// pt.push('boost' | 'drift' | 'rocket', seconds): the driver of the race presses this one for so many seconds of the game.
// Runs in the page before the game, with `pt` in reach (session.mjs addonScript). After straight.page.js, whose hook goes first.
/* global pt */
{
  const before = pt.inputHook, pushed = new Map();
  let plain = false;
  pt.goals.pad = (info, game, bot) => ({ pad: { axes: [0, 1, 2, 3].map((n) => bot.goal.axes?.[n] ?? 0), buttons: { ...(bot.goal.buttons ?? {}) } } });
  pt.goals.hands = (info, game, bot) => ({ throttle: 0, brake: 0, steer: 0, ...bot.goal, own: true });
  pt.plain = (on) => { plain = pt.plainHands = Boolean(on); pushed.clear(); return true; };
  pt.push = (name, seconds) => { pushed.set(name, { seconds, until: null }); return true; };
  pt.inputHook = (input, info, polls) => {
    const given = before ? before(input, info, polls) : input, tick = info?.simTick ?? 0;
    if (!plain || !given || given.pad || given.foot || given.own) return given;
    const out = { ...given, boost: false, drift: false, rocket: false };
    for (const [name, p] of pushed) {
      p.until ??= tick + p.seconds * 60;
      if (tick < p.until) out[name] = true; else pushed.delete(name);
    }
    return out;
  };
}
