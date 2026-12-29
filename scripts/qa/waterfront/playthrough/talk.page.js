// People on the street who answer (scenarios/talk.mjs): the page part. Runs after the bot and on-foot.page.js with `pt` in reach.
//
//  - Goal `meet`: on foot, walk up to the nearest person on the player's level, slowly for the last steps, and stand as soon as the game
//    offers a word with somebody. A person who walks on is followed; one who gives no line for 14 s (a jogger) is left alone. `not`: ids
//    of people who are not wanted.
//  - `pt.talk.look()`: the game's own account of the talk, and what the player sees of it: the line with the button, the words over the
//    person's head and whether all of them are on the screen.
/* global pt */
(() => {
  const HZ = 60, REACH = 3.5, PATIENCE = 14 * HZ;
  const still = () => ({ pad: { axes: [0, 0, 0, 0], buttons: {} } });
  let who = null, since = 0;
  const useless = new Set();
  pt.goals.meet = (i, w, bot) => {
    const g = bot.goal, p = i.onFoot, talk = w.talk?.info?.();
    if (!p || !talk || talk.target !== null) { who = null; return still(); }
    const near = w.guns.people().filter((q) => Math.abs(q.y - p.y) < 1 && !useless.has(q.id) && !g.not?.includes(q.id));
    const next = near.find((q) => q.id === who) ?? near[0];
    if (!next) { who = null; return still(); }
    if (next.id !== who) { who = next.id; since = i.simTick; } else if (i.simTick - since > PATIENCE) { useless.add(who); who = null; return still(); }
    Object.assign(g, { points: [[next.x, next.z]], at: 0, within: .7 });
    const { pad } = pt.goals['foot-path'](i, w, bot);
    if (next.feet / 3.281 < REACH) pad.axes[1] *= .45;
    return { pad };
  };
  const shown = (id) => { const e = document.getElementById(id); return e && !e.hidden && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' ? e : null; };
  const words = (e) => e?.textContent.replace(/\s+/g, ' ').replaceAll('\u2011', '-').trim() || null;
  pt.talk = {
    look() {
      const w = window.__waterfront, i = w.info(), t = w.talk?.info?.() ?? null, bubble = shown('small-talk'), box = bubble?.getBoundingClientRect();
      const person = t && t.target !== null ? w.guns.people().find((q) => q.id === t.target) ?? null : null;
      return {
        t: +(i.simTick / HZ).toFixed(2), there: Boolean(t), target: t?.target ?? null, held: t?.held ?? null, offers: t?.prompt ?? null, says: t?.says ?? null, key: t?.key ?? null, kind: t?.kind ?? null, talks: t?.talks ?? 0,
        bubble: words(bubble), whole: box ? box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight : null, line: words(shown('act-prompt')),
        person: person && { x: +person.x.toFixed(2), z: +person.z.toFixed(2), feet: +person.feet.toFixed(1) }, onFoot: i.onFoot ? { x: +i.onFoot.x.toFixed(2), z: +i.onFoot.z.toFixed(2) } : null,
        gun: Boolean(w.guns?.info?.()?.held), fare: i.phase ?? null, cents: i.earnings.cents,
      };
    },
  };
})();
