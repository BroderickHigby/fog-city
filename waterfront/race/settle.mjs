// What the finish line pays (race/index.js 'finish'), kept pure so it can be tested without three.js.
// The stake (state.mjs, e.deltaCents) settles on the race's money id; the purse goes by the player's place
// in the field (field.mjs PURSE) on a sibling ':purse' id. A rematch carries no stake and no purse, and a
// forfeit earns no purse.
import { purseFor } from './field.mjs';

export function settleFinish({ event, order, rematch = null, moneyId, openingRun = false }) {
  const position = order.indexOf('player') + 1;
  const nextRematch = rematch
    ? { ...rematch, won: event.how !== 'forfeit' && position < order.indexOf('race:' + rematch.rival) + 1 }
    : null;
  const won = nextRematch ? nextRematch.won : event.winner === 'player';
  const rewardCents = openingRun && !rematch && event.how === 'line' ? event.deltaCents : 0;
  const purseCents = openingRun || event.how === 'forfeit' || rematch ? 0 : purseFor(position);
  return {
    position,
    won,
    rematch: nextRematch,
    purseCents,
    rewardCents,
    stake: rematch || openingRun ? null : { id: moneyId, cents: event.deltaCents },
    reward: rewardCents ? { id: moneyId.replace(/:leg1$/, ':finish'), cents: rewardCents } : null,
    purse: purseCents ? { id: moneyId.replace(/:leg1$/, ':purse'), cents: purseCents } : null,
  };
}
