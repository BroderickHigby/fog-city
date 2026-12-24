// Progress S5: the shop's parts of the garage screen: the closed shop when the player is in debt,
// the action button of an item (Buy, Use, In use, the reason it cannot be bought) and the line that
// says what the next purchase costs. Loaded with the garage, never at boot.
import { canBuy, shopClosed, nextPurchase, REASONS } from './shop.mjs';
import { priceText, forSale, earnText, earnHow } from './catalog.mjs';
import { signedDollars } from '../taximeter.mjs';

// What a fare shift pays, about: the bots earn $100 to $320 in a 5-minute shift, an expert driver about $220
// (playthrough rewards crew, finding 4; the owner decision of 2026-12-23: the text and the count say about $200).
export const SHIFT_CENTS = 20000;

/** The closed shop (in debt): the balance, why, and what pays the debt. */
export function renderClosed(root, balance, ctx) {
  const box = document.createElement('section');
  box.className = 'pg-closed';
  box.setAttribute('role', 'status');
  const amount = Object.assign(document.createElement('strong'), { className: 'pg-debt', textContent: signedDollars(balance) });
  const title = Object.assign(document.createElement('h3'), { textContent: 'Pay off the race debt first' });
  const why = Object.assign(document.createElement('p'), { textContent: 'The shop opens again when your balance is back to $0. Fares pay about $200 a shift; a ladder race pays $1,000 to $3,250 for first and $500 for second, and beating Dax pays $1,000.' });
  const row = document.createElement('div');
  row.className = 'pg-closed-actions';
  const fares = Object.assign(document.createElement('button'), { className: 'pg-primary', textContent: 'Take fares' });
  fares.dataset.action = 'fares';
  fares.addEventListener('click', () => (ctx.takeFares ? ctx.takeFares() : ctx.close?.()));
  const race = Object.assign(document.createElement('button'), { textContent: 'Race' });
  race.dataset.action = 'race';
  race.addEventListener('click', () => (ctx.startRace ? ctx.startRace() : ctx.close?.()));
  row.append(fares, race);
  box.append(amount, title, why, row);
  root.replaceChildren(box);
}

export { shopClosed };

/**
 * The action for item `it`: { label, enabled, kind ('buy' | 'use' | 'using' | 'locked'), reason }.
 * `chosenId`: the id in use for a paint, horn or car. An earned item not owned yet says what earns it.
 */
export function actionFor(it, data, balance, chosenId) {
  const owned = data.owned[it.kind]?.includes(it.id);
  if (owned) {
    if (it.kind === 'upgrade') return { label: 'Fitted', enabled: false, kind: 'using' };
    return chosenId === it.id ? { label: 'In use', enabled: false, kind: 'using' } : { label: 'Use', enabled: true, kind: 'use' };
  }
  if (it.earn) return { label: earnText(it.earn), enabled: false, kind: 'locked', reason: 'Not for sale: ' + earnHow(it.earn) + ' to earn it.' };
  const why = canBuy(it, balance, data.owned, data.settings);
  if (why.ok) return { label: 'Buy · ' + priceText(it.price), enabled: true, kind: 'buy' };
  if (why.reason === 'money') return { label: priceText(it.price) + ' · ' + priceText(why.short) + ' to go', enabled: false, kind: 'locked', reason: REASONS.money };
  return { label: REASONS[why.reason] ?? 'Not for sale', enabled: false, kind: 'locked', reason: REASONS[why.reason] };
}

/** The line on top of the shop: what the next purchase costs, and how far away it is. */
export function nextLine(data, balance) {
  const next = nextPurchase(forSale(), data.owned);
  if (!next) return 'You own everything in the shop.';
  if (balance < 0) return 'Next: ' + next.name + ' for ' + priceText(next.price) + ', once the debt is paid.';
  if (balance >= next.price) return 'You can buy ' + next.name + ' now for ' + priceText(next.price) + '.';
  return 'Next: ' + next.name + ' for ' + priceText(next.price) + ' · ' + priceText(next.price - balance) + ' to go (about ' + Math.max(1, Math.ceil((next.price - balance) / SHIFT_CENTS)) + ' shift' + (next.price - balance > SHIFT_CENTS ? 's' : '') + ').';
}
