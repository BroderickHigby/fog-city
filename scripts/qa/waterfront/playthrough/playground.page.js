// Page part of the playground and stunt scenarios (scenarios/playground.mjs). Runs once in the page, after
// the bot, with `pt` (window.__pt) in reach. It only looks at the game (globalThis.__fogPlayground state and
// info()); every action of the player is a key, a click or the bot's pad.
/* global pt */

// view.extra.pg: the playground's phase, its card, the run's HUD, the last result and the bests, and the car's
// air and roll (for jumps and stunts).
pt.views.pg = (i) => {
  const p = globalThis.__fogPlayground;
  const s = p?.state() ?? null;
  const card = document.querySelector('#pg-layer .pg-card');
  const sel = document.querySelector('#pg-map .sel');
  const t = i.suspension?.tumble ?? null;
  const toast = document.getElementById('pg-toast'), line = document.getElementById('pg-offer');
  return {
    // (the line at a marker, as the player sees it: it waits while somebody talks, and till then its keys are not its own)
    offered: Boolean(line && !line.hidden && globalThis.__fogLoops?.onScreen?.(line) !== false),
    hooked: Boolean(p),
    phase: s?.phase ?? null, id: s?.id ?? null, t: s?.t ?? null,
    hud: s?.hud ? { clock: s.hud.clock, progress: s.hud.progress, lines: s.hud.lines } : null,
    last: s?.last ?? null, bests: s?.bests ?? null, mapOpen: s?.mapOpen ?? false, hopping: p?.hopping?.() ?? false, waypoint: s?.waypoint ?? null, dismissed: s?.dismissed ?? null,
    card: card ? card.textContent.replace(/\s+/g, ' ').trim().slice(0, 240) : null,
    cardResult: Boolean(card?.classList.contains('pg-result')),
    openButton: Boolean(document.getElementById('pg-open') && !document.getElementById('pg-open').hidden),
    mapItems: document.querySelectorAll('#pg-map .item[data-id]').length,
    selection: sel && !sel.hidden ? sel.textContent.replace(/\s+/g, ' ').trim().slice(0, 200) : null,
    toast: toast && toast.style.opacity === '1' ? toast.textContent : null,
    car: { y: i.car.y, grounded: i.car.grounded, airTicks: i.car.airTicks ?? null, roll: i.car.roll ?? null, pitch: i.car.pitch ?? null, landingSpeed: i.car.landingSpeed ?? null, lateral: i.car.lateral ?? null },
    tumble: t ? { axis: t.axis, t: +t.t.toFixed(2), settled: t.settled, flipped: t.flipped, reset: t.reset } : null,
    fare: i.phase ?? null,
  };
};
