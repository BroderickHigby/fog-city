// What the finish line pays (race/index.js 'finish'), kept pure so it can be tested without three.js.
// The stake (state.mjs, e.deltaCents) settles on the race's money id; the purse goes by the player's place
// in the field (field.mjs PURSE) on a sibling ':purse' id. A rematch carries no stake and no purse, and a
// forfeit earns no purse.
// The opening race pays its finish, unless it was started again without pay (`openingPays` false).
// A ladder race (a course with a `level`, ladder.mjs) pays by place alone, on the race's money id: no Dax
// stake and no purse. A forfeit costs what last place does.
import { purseFor } from './field.mjs';
import { prizeFor, FORFEIT_CENTS } from './ladder.mjs';

export function settleFinish({ event, order, rematch = null, moneyId, openingRun = false, openingPays = true, level = 0 }) {
  const position = order.indexOf('player') + 1;
  const nextRematch = rematch
    ? { ...rematch, won: event.how !== 'forfeit' && position < order.indexOf('race:' + rematch.rival) + 1 }
    : null;
  const won = nextRematch ? nextRematch.won : event.winner === 'player';
  const rewardCents = openingRun && openingPays && !rematch && event.how === 'line' ? event.deltaCents : 0;
  if (level >= 1 && !openingRun && !rematch) {
    const cents = event.how === 'forfeit' ? -FORFEIT_CENTS : prizeFor(position, level, order.length);
    return { position, won: event.how !== 'forfeit' && position === 1, rematch: null, purseCents: 0, rewardCents: 0, prizeCents: cents,
      stake: { id: moneyId, cents }, reward: null, purse: null };
  }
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
