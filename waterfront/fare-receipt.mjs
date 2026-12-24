// The note under the car when a fare was not paid in full: for some seconds, then it goes. A fare paid in full needs no
// note, because the tip and the whole pay stand over the road then (lively-fares, sticky). The last receipt itself stays
// in the game until the next fare.
import { dollars } from './taximeter.mjs';

export const RECEIPT_SECONDS = 6;

/** "Fare paid · $58.10 of $64.06" when damage or lateness took some of it, '' when all of it was paid. */
export function receiptText({ amount, quote, depleted }) {
  if (depleted) return 'Passenger bailed · $0.00';
  return amount < quote ? 'Fare paid · ' + dollars(amount) + ' of ' + dollars(quote) : '';
}

/** line(receipt, now in seconds): the text of a new receipt for RECEIPT_SECONDS, '' after that and when there is none. */
export function createReceiptLine() {
  let shown = null, until = 0;
  return (receipt, now) => {
    if (receipt !== shown) { shown = receipt; until = now + RECEIPT_SECONDS; }
    return receipt && now < until ? receiptText(receipt) : '';
  };
}
