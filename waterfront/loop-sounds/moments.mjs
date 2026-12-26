// Which cue a moment of the loops is. Pure: no DOM, no WebAudio.
//
//   the game's events     rank -> 'rank', gig -> 'gig' (a large one fuller), district -> 'district' (every block of
//                         it: fuller), flow (a banked chain) -> 'bank' (the multiplier sets its size); a rider's
//                         request met -> 'gig' (one not met: nothing), a happening done -> 'gig' (fuller), a feat ->
//                         'district' (a milestone: several feats at once are one cue, as the schedule merges them);
//                         around town: a regular's ride that paid -> 'gig' (a story's end: fuller), a lost item given
//                         back -> 'gig' (fuller; one kept: nothing), a cable car run that paid -> 'gig' (gold: fuller),
//                         a coin viewer's look that paid -> 'gig', a startup's exit that paid -> 'gig' (2x or more:
//                         fuller; 10x: 'district', fullest); a stake bought or a startup folded: nothing; a cold
//                         chain run delivered that paid -> 'gig' (grade A: fuller), a mixer slipped that paid -> 'gig'
//                         (never seen: fuller); a run lost and a cornered mixer: nothing; a mission won -> 'district'
//                         (three stars: fuller)
//   a relic picked up     'find', or 'set' when it filled a set of ten (all fifty: the fullest)
//   the flow chain        followed frame by frame (flow/index.js chain(): the live chain, the same object every
//                         frame): a move -> 'tick' at the multiplier's step, a move that raised the multiplier ->
//                         'lift', a chain that ended without being banked -> 'loss'
// A new block of a street is nothing: there are thousands.

/** The cue of a game event as [id, p], written into `into` (no allocation), or null for an event with no sound. */
export function cueOfEvent(e, into = ['', 0]) {
  switch (e?.type) {
    case 'rank': into[0] = 'rank'; into[1] = 0; return into;
    case 'gig': into[0] = 'gig'; into[1] = e.size === 'L' ? 1 : 0; return into;
    case 'district': into[0] = 'district'; into[1] = Number(e.percent) >= 100 ? 1 : 0; return into;
    case 'flow': into[0] = 'bank'; into[1] = Math.max(1, Math.min(5, Math.round(Number(e.chain) || 1))); return into;
    case 'request': if (!e.met) return null; into[0] = 'gig'; into[1] = 0; return into;
    case 'happening': into[0] = 'gig'; into[1] = 1; return into;
    case 'feat': into[0] = 'district'; into[1] = 0; return into;
    case 'regular': if (!(Number(e.cents) > 0)) return null; into[0] = 'gig'; into[1] = e.ending ? 1 : 0; return into;
    case 'lost': if (!e.returned) return null; into[0] = 'gig'; into[1] = 1; return into;
    case 'grip': if (!(Number(e.cents) > 0)) return null; into[0] = 'gig'; into[1] = e.medal === 'gold' ? 1 : 0; return into;
    case 'viewer': if (!(Number(e.cents) > 0)) return null; into[0] = 'gig'; into[1] = 0; return into;
    case 'angel': {
      if (e.kind !== 'exit' || !(Number(e.cents) > 0)) return null;
      const mult = Number(e.mult) || 0;
      if (mult >= 10) { into[0] = 'district'; into[1] = 1; return into; }
      into[0] = 'gig'; into[1] = mult >= 2 ? 1 : 0; return into;
    }
    case 'coldchain': if (!e.delivered || !(Number(e.cents) > 0)) return null; into[0] = 'gig'; into[1] = e.grade === 'A' ? 1 : 0; return into;
    case 'mixer': if (!e.escaped || !(Number(e.cents) > 0)) return null; into[0] = 'gig'; into[1] = e.unseen ? 1 : 0; return into;
    case 'mission': if (!e.won) return null; into[0] = 'district'; into[1] = e.stars >= 3 ? 1 : 0; return into;
    default: return null;
  }
}

/**
 * A relic was picked up: 'find', or 'set' when the sets done went up with it. `sets` = [done before, done now]
 * (relics' summary rows, read before and after); `found`/`total` from the relic event. p: 1 for all fifty.
 */
export function relicCue(setsBefore, setsAfter, found, total, into = ['', 0]) {
  const all = Number.isFinite(found) && Number.isFinite(total) && total > 0 && found >= total;
  if (all || (Number.isFinite(setsBefore) && Number.isFinite(setsAfter) && setsAfter > setsBefore)) { into[0] = 'set'; into[1] = all ? 1 : 0; }
  else { into[0] = 'find'; into[1] = 0; }
  return into;
}

/** What the follower remembers of the chain between two frames. */
export function createChainMemo() {
  return { primed: false, live: false, points: 0, moves: 0, multiplier: 1, banks: 0, p: 0 };
}

/**
 * The chain's sound this frame: '' (nothing), 'tick', 'lift' or 'loss', with its multiplier in memo.p.
 * `chain` is flow's live chain ({ live, points, moves, multiplier }); `banks` counts the banked chains (the
 * `flow` events heard so far): a chain that ended while `banks` stayed the same was lost.
 */
export function followChain(memo, chain, banks) {
  let cue = '';
  if (!chain) return cue;
  if (memo.primed) {
    const ended = memo.live && (!chain.live || chain.moves < memo.moves || chain.points < memo.points);
    if (ended && banks === memo.banks) { cue = 'loss'; memo.p = memo.multiplier; }
    // (a new chain begins from nothing: its first move is a tick at x1)
    const fresh = ended || !memo.live;
    const points = fresh ? 0 : memo.points, mult = fresh ? 1 : memo.multiplier;
    if (!cue && chain.live && chain.points > points) {
      cue = chain.multiplier > mult ? 'lift' : 'tick';
      memo.p = chain.multiplier;
    }
  }
  memo.primed = true;
  memo.live = Boolean(chain.live); memo.points = chain.points; memo.moves = chain.moves; memo.multiplier = chain.multiplier; memo.banks = banks;
  return cue;
}
