// What the finish line pays (race/index.js 'finish'), kept pure so it can be tested without three.js.
// The stake (state.mjs, e.deltaCents) settles on the race's money id; the purse goes by the player's place
// in the field (field.mjs PURSE) on a sibling ':purse' id. A rematch carries no stake and no purse, and a
// forfeit earns none either.
// A ladder race (a course with a `level`, ladder.mjs) pays by place alone, on the race's money id: no Dax
// stake and no purse.
// Leaving a race (how 'forfeit') moves no money at all.
// The opening race pays its $1,000 for a finish once per player (`openingPaid`, opening-prize.mjs); a later
// opening race pays the purse by place for a finish, and nothing for a race it did not finish. Started again
// without pay (`openingPays` false: "Race again" in the ten-minute loop) it pays neither.
import { purseFor } from './field.mjs';
import { prizeFor } from './ladder.mjs';

export function settleFinish({ event, order, rematch = null, moneyId, openingRun = false, openingPays = true, openingPaid = false, level = 0 }) {
  const position = order.indexOf('player') + 1;
  const nextRematch = rematch
    ? { ...rematch, won: event.how !== 'forfeit' && position < order.indexOf('race:' + rematch.rival) + 1 }
    : null;
  const won = nextRematch ? nextRematch.won : event.winner === 'player';
  const prizeRun = openingRun && openingPays && !openingPaid;
  const rewardCents = prizeRun && !rematch && event.how === 'line' ? event.deltaCents : 0;
  if (level >= 1 && !openingRun && !rematch) {
    const cents = event.how === 'forfeit' ? 0 : prizeFor(position, level, order.length);
    return { position, won: event.how !== 'forfeit' && position === 1, rematch: null, purseCents: 0, rewardCents: 0, prizeCents: cents,
      stake: cents ? { id: moneyId, cents } : null, reward: null, purse: null };
  }
  const purseCents = prizeRun || event.how === 'forfeit' || rematch || (openingRun && (!openingPays || event.how !== 'line')) ? 0 : purseFor(position);
  return {
    position,
    won,
    rematch: nextRematch,
    purseCents,
    rewardCents,
    stake: rematch || openingRun || event.how === 'forfeit' ? null : { id: moneyId, cents: event.deltaCents },
    reward: rewardCents ? { id: moneyId.replace(/:leg1$/, ':finish'), cents: rewardCents } : null,
    purse: purseCents ? { id: moneyId.replace(/:leg1$/, ':purse'), cents: purseCents } : null,
  };
}
