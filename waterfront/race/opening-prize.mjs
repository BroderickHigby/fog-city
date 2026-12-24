// The opening race's prize: $1,000 for the first finish of each player, kept in this browser. Later opening
// races pay the purse by place, as other races do (field.mjs PURSE). Owner decision of 2026-12-23
// (playthrough rewards crew, finding 3): before, the prize had a new money id on each page load, so every
// reload paid the $1,000 again, at any place.
//
// A save from before the prize was kept counts too: a finished opening race in the sticky loop's record
// (sticky/store.mjs, runs) means the prize was paid then. With no storage (a private window) the prize
// is kept for the page only, like the wallet itself. Pure apart from the storage object handed in.
import { STORE_KEY } from '../sticky/store.mjs';
import { OPENING_RECORD } from '../sticky/board.mjs';

export const OPENING_PRIZE_KEY = 'fog-city-opening-prize.v1';
/** field.mjs PURSE[0]: what first place pays once the prize is paid (opening-prize.spec-node.mjs compares them). */
export const OPENING_FIRST_PURSE_CENTS = 50000;

const read = (storage, key) => { try { return JSON.parse(storage?.getItem(key) ?? 'null'); } catch { return null; } };

/** True when this browser has paid the opening race's $1,000 before. */
export function openingPrizePaid(storage = null) {
  if (read(storage, OPENING_PRIZE_KEY)?.paid === true) return true;
  const runs = read(storage, STORE_KEY)?.[OPENING_RECORD.id]?.runs;
  return Number.isInteger(runs) && runs > 0;
}

/** The prize of one page: paid() before the finish, pay() once the $1,000 is booked. */
export function createOpeningPrize(storage = null) {
  let paid = openingPrizePaid(storage);
  return {
    /** True once the prize is paid. `fresh` reads the storage again: another tab may have paid it since. */
    paid(fresh = false) {
      if (!paid && fresh) paid = openingPrizePaid(storage);
      return paid;
    },
    pay() {
      paid = true;
      try { storage?.setItem(OPENING_PRIZE_KEY, JSON.stringify({ paid: true })); } catch { /* full or blocked: kept for the page */ }
    },
  };
}

/** The start menu's line under the opening race's button. */
export const openingHint = (paid) => (paid ? '1st pays $' + OPENING_FIRST_PURSE_CENTS / 100 : 'Earn $1,000');

/** The menu's line for the storage of this page (a blocked storage reads as a first visit). */
export function openingHintNow() {
  let storage = null;
  try { storage = globalThis.localStorage ?? null; } catch { storage = null; }
  return openingHint(openingPrizePaid(storage));
}
