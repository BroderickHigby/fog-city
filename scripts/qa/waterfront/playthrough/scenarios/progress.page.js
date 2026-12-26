// Page part of the progress scenarios (scenarios/progress.mjs): what the garage, the shop and the
// rival stories show a player, read from the DOM and from the game's own progress API. For looking only:
// the scenarios press the buttons a player presses.
const visible = (el) => {
  if (!el || el.hidden || el.closest('[hidden]')) return false;
  const box = el.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== 'hidden';
};

pt.views.progress = () => {
  const api = globalThis.fogCityProgress;
  const garage = document.getElementById('pg-garage');
  const open = Boolean(garage && !garage.hidden);
  const text = (sel) => garage?.querySelector(sel)?.textContent?.trim() ?? null;
  const tiles = open ? [...garage.querySelectorAll('.pg-tile')].map((b) => ({ id: b.dataset.item, text: b.textContent.trim() })) : [];
  const main = open ? garage.querySelector('[data-action="main"]') : null;
  const info = api?.info?.() ?? null;
  const ls = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const wallet = (() => { try { return JSON.parse(ls('fog-city-waterfront.wallet.v2') ?? 'null'); } catch { return null; } })();
  return {
    api: Boolean(api),
    open,
    tab: open ? garage.querySelector('[role="tab"][aria-selected="true"]')?.dataset.tab ?? null : null,
    wallet: text('.pg-wallet b'),
    next: open && visible(garage.querySelector('.pg-next')) ? text('.pg-next') : null,
    tiles,
    main: main ? { text: main.textContent.trim(), disabled: main.disabled } : null,
    detail: text('.pg-detail'),
    closed: open ? Boolean(garage.querySelector('.pg-closed')) : false,
    closedText: text('.pg-closed'),
    toast: text('.pg-toast'),
    rivals: open ? [...garage.querySelectorAll('.pg-rival')].map((r) => ({ id: r.dataset.rival, text: r.textContent.trim(), button: r.querySelector('[data-action="rematch"]') ? { text: r.querySelector('[data-action="rematch"]').textContent, disabled: r.querySelector('[data-action="rematch"]').disabled } : null })) : [],
    cars: open ? [...garage.querySelectorAll('.pg-cars [data-car]')].map((b) => b.dataset.car) : [],
    park: open ? Boolean(garage.querySelector('[data-action="park"]')) : false,
    pauseEntry: Boolean(document.getElementById('progress-garage')),
    introEntry: visible(document.getElementById('intro-garage')),
    rematchButton: (() => { const b = document.getElementById('progress-rematch'); return b && visible(b) ? b.textContent : null; })(),
    raceCard: (() => { const c = document.getElementById('race-card'); return c && visible(c) ? c.textContent.trim().slice(0, 600) : null; })(),
    store: info && { owned: info.store.owned, chosen: info.store.chosen, rivals: info.store.rivals, pending: info.store.pending, grants: info.store.grants },
    balance: info?.balance ?? null,
    loadout: info?.loadout ?? null,
    lastRace: info?.lastRace ? { events: info.lastRace.events, rematch: info.lastRace.rematch } : null,
    marker: info?.marker ?? null,
    nextId: info?.next ?? null,
    walletSaved: wallet ? { cents: wallet.cents, rides: wallet.rides } : null,
    // (a won car set down by the taxi is a stray: a car that came after the start, drawn by its own view)
    parkedWon: (() => { const c = info ? globalThis.__waterfront.info().car : { x: 0, z: 0 }, near = globalThis.__waterfront?.vehiclesNear?.(c.x, c.z, 40);
      return [...(near?.parked ?? []), ...(near?.strays ?? [])].filter((v) => String(v.id).startsWith('parked:won:')).map((v) => ({ id: v.id, model: v.model, x: v.x, z: v.z, d: +v.d.toFixed(1) })); })(),
  };
};

/** Everything in localStorage (to boot a second visit with the same storage). */
pt.storage = () => { const out = {}; try { for (let k = 0; k < localStorage.length; k++) { const key = localStorage.key(k); out[key] = localStorage.getItem(key); } } catch { /* none */ } return out; };

/** Press the garage button whose text starts with `text` (a tile, a tab, Buy, Use, Rematch, Park): as a click, the way a player does. */
pt.garagePress = (selector, text = null) => {
  const garage = document.getElementById('pg-garage');
  if (!garage || garage.hidden) return 'closed';
  const list = [...garage.querySelectorAll(selector)].filter((b) => text === null || b.textContent.trim().startsWith(text));
  const b = list[0];
  if (!b) return 'missing';
  if (b.disabled) return 'disabled';
  if (!visible(b)) return 'hidden';
  b.click();
  return 'ok';
};
