// The part of ./keep.mjs that runs first: menu-starts/index.js imports this before it reads the page's address.
// The record of a run that was cut off puts `?view=come-back` into the address, and an address whose record is
// gone loses it. So everything that reads the address (the opening race, its packs, its people) knows from the
// start that this page does not open on the first race's grid.
import { COME_BACK, dropRecord, mayComeBack, takeRecord } from './keep.mjs';

const page = typeof location !== 'undefined' && typeof document !== 'undefined';

/** The apps, phones and tablets find the place again after the app itself was closed. On a computer each tab keeps its own: a second tab is a new visit. */
function placeStore() {
  try {
    return location.protocol === 'fogcity-game:' || matchMedia('(pointer: coarse)').matches ? localStorage : sessionStorage;
  } catch { return null; } // (storage is optional)
}
export const store = page ? placeStore() : null;

function arrive() {
  if (!page) return null;
  const params = new URLSearchParams(location.search);
  const kept = mayComeBack(params) ? takeRecord(store, Date.now()) : null;
  if (!kept) dropRecord(store);
  if (Boolean(kept) !== (params.get('view') === COME_BACK.view)) {
    // (a page whose address may not be changed opens as on a first visit: nothing here may stop the game)
    try { setView(params, kept ? COME_BACK.view : null); } catch { return null; }
  }
  return kept;
}
function addressWith(params, view) {
  if (view) params.set('view', view); else params.delete('view');
  const search = params.toString();
  return location.pathname + (search ? '?' + search : '') + location.hash;
}
function setView(params, view) { history.replaceState(history.state, '', addressWith(params, view)); }

/** The place this page goes on from (keep.mjs readRecord), or null. */
export const comeBack = arrive();

/** The player wants the usual start: the place is forgotten and the page opens as on a first visit. */
export function startFresh() {
  dropRecord(store);
  location.assign(addressWith(new URLSearchParams(location.search), null));
}
