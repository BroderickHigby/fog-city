// The hands of the scenarios pad-bindings and touch-bindings: what the scenario presses, and nothing else.
// Goal { kind: 'pad', axes: [x, y, right x, right y], buttons: { 7: 1 } }: these sticks and buttons of a controller stay down until the next goal.
// Goal { kind: 'hands', throttle, brake, steer, boost, drift, reverse }: the driver's input as it stands here, for thumbs on a screen.
// pt.plain(true): the robot that drives a race uses the stick and the pedals only. Its own boost, drift and rockets rest, so what
// a button does comes from the scenario's press of that button.
// pt.push('boost' | 'drift' | 'rocket', seconds): the driver of the race presses this one for so many seconds of the game.
// pt.count(): how often the page was asked for the controller since the last call, and in how many of those looks the horn sounded and
// the player was on foot: { looks, horn, foot }. It looks at the game itself every time from the first call on, so nothing gets lost
// between two looks of the robot.
// Runs in the page before the game, with `pt` in reach (session.mjs addonScript). After straight.page.js, whose hook goes first.
/* global pt */
{
  const before = pt.inputHook, pushed = new Map(), none = () => ({ looks: 0, horn: 0, foot: 0 });
  let plain = false, counting = false, counted = none();
  pt.goals.pad = (info, game, bot) => ({ pad: { axes: [0, 1, 2, 3].map((n) => bot.goal.axes?.[n] ?? 0), buttons: { ...(bot.goal.buttons ?? {}) } } });
  pt.goals.hands = (info, game, bot) => ({ throttle: 0, brake: 0, steer: 0, ...bot.goal, own: true });
  pt.plain = (on) => { plain = pt.plainHands = Boolean(on); pushed.clear(); return true; };
  pt.count = () => { const c = counted; counted = none(); counting = true; return c; };
  pt.push = (name, seconds) => { pushed.set(name, { seconds, until: null }); return true; };
  pt.inputHook = (input, info, polls) => {
    const seen = counting ? window.__waterfront?.info() : null;
    if (seen) { counted.looks++; counted.horn += Number(Boolean(seen.horn)); counted.foot += Number(Boolean(seen.onFoot)); }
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
