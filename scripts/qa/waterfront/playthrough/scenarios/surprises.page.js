// What the street brings while a robot drives (waterfront/street-events). Runs in the page with `pt` in reach (session.mjs addonScript). It looks ten times a second and
// steers the robot's line across the street toward what wants to be met, as a player does who likes it. It starts nothing.
// pt.surprises = { on: does this game have them, rows, others, rests, error }
//   rows    one for each surprise: { id, kind: 'street' | 'answer' (the judges), began, over (s of game), how it ended, cents, least (mph beside it), words, wrong }
//   others  what else is new beside the road: { id, kind: 'silly' | 'mission calls', began, over }
//   rests   the quiet minutes after a race, a ride, a mission or a challenge, in which nothing may start by itself: { began, over }
{
  const S = pt.surprises = { on: false, rows: [], others: [], rests: [], error: null, side: 3 };
  const open = { street: null, answer: null }, silly = new Set();
  let called = null;
  const place = (on) => (Number.isFinite(on.x) ? on : on.aim && Number.isFinite(on.aim.x) ? on.aim : null);
  /** The line of the goal 'points' goes through the place where the thing is met, up to 3 m left and 9 m right of the middle of the street. */
  const steer = (goal, aim) => {
    let side = S.side;
    if (aim && Number.isFinite(aim.x)) {
      const from = goal.at ?? 0;
      let near = null;
      for (let k = from; k < Math.min(goal.points.length - 1, from + 60); k++) {
        const d = Math.hypot(goal.points[k][0] - aim.x, goal.points[k][1] - aim.z);
        if (!near || d < near.d) near = { d, k };
      }
      if (near && near.d < 12 && near.k > from) {
        const [ax, az] = goal.points[near.k], [bx, bz] = goal.points[near.k + 1], h = Math.atan2(bx - ax, -(bz - az));
        side = Math.max(-3, Math.min(9, (aim.x - ax) * Math.cos(h) + (aim.z - az) * Math.sin(h)));
      }
    }
    goal.offset = side;
  };
  const follow = (kind, on, street, now) => {
    let row = open[kind];
    const began = on ? now.t - on.s : 0;
    if (row && (!on || row.id !== on.id || Math.abs(began - row.began) > 1.5)) {
      const past = street.past.at(-1);
      row.over = +now.t.toFixed(1);
      row.how = kind === 'street' ? (past?.id === row.id ? past.how : 'cleared') : 'answered';
      row.cents = street.pay.banked + street.pay.total - row.paid;
      delete row.paid;
      row = open[kind] = null;
    }
    if (on && !row) {
      const at = place(on);
      row = open[kind] = { id: on.id, kind, began: +began.toFixed(1), over: null, how: null, cents: 0, paid: street.pay.banked + street.pay.total, x: Math.round(now.car.x), z: Math.round(now.car.z), mph: Math.round(now.mph),
        ahead: at ? Math.round(Math.hypot(at.x - now.car.x, at.z - now.car.z)) : on.gap ?? null, least: now.mph, words: 0, wrong: now.rest && kind === 'street' ? { 'the quiet minute': true } : null };
      S.rows.push(row);
    }
    if (!row) return;
    row.least = +Math.min(row.least, now.mph).toFixed(1);
    row.words = Math.max(row.words, now.words);
    // (never with a rider aboard, on foot, in a race or in a mission)
    if (now.fare === 'drop' || now.foot || ['grid', 'countdown', 'racing'].includes(now.race) || now.mission === 'live') row.wrong ??= { fare: now.fare, foot: now.foot, race: now.race, mission: now.mission };
  };
  const look = () => {
    const i = window.__waterfront?.info?.();
    if (!i || i.mode === 'intro') return;
    const street = globalThis.__fogLoops?.module?.('street')?.info?.() ?? null;
    S.on = Boolean(street);
    if (!street) return;
    const t = i.simTick / 60, goal = pt.bot?.goal;
    if (goal?.kind === 'points') steer(goal, street.live?.aim);
    const now = { t, car: i.car, mph: Math.abs(i.car.speed) * 2.237, fare: i.phase ?? null, foot: Boolean(i.onFoot), race: i.race?.phase ?? null, mission: globalThis.__fogMissions?.phase?.() ?? null,
      words: (pt.wordsNow?.() ?? []).filter((w) => w.where === 'street-pay').reduce((n, w) => n + w.count, 0) };
    now.rest = Boolean(globalThis.__fogLoops.resting?.());
    const quiet = S.rests.at(-1);
    if (now.rest) { if (quiet?.over !== null) S.rests.push({ began: +t.toFixed(1), over: null }); } else if (quiet?.over === null) quiet.over = +t.toFixed(1);
    follow('street', street.live, street, now);
    follow('answer', street.aside, street, now);
    for (const thing of globalThis.__fogLoops.module('silly')?.info?.()?.live ?? []) {
      if (thing.near > 45 || silly.has(thing.id)) continue;
      silly.add(thing.id);
      S.others.push({ id: thing.kind, kind: 'silly', began: +t.toFixed(1), over: +(t + 3).toFixed(1) });
    }
    const calls = globalThis.__fogMissions?.state?.()?.offer?.offer?.id ?? null;
    if (calls && calls !== called) S.others.push({ id: String(calls), kind: 'mission calls', began: +t.toFixed(1), over: +(t + 14).toFixed(1) });
    called = calls;
  };
  setInterval(() => { try { look(); } catch (error) { S.error = String(error?.stack ?? error).slice(0, 300); } }, 100);
}
