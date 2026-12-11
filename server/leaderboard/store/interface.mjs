// The storage interface the leaderboard app talks to. Every method returns a Promise, so a
// managed database (Postgres, a hosted SQLite, a key-value store) can stand behind it later
// with no change to app.mjs. sqlite.mjs is the local implementation; the contract test in
// test/units.spec-node.mjs shows what an adapter must do.
//
// Records (all times are epoch milliseconds; a day is a San Francisco calendar day, "YYYY-MM-DD"):
//   Player     { id, name, nameKey, secretHash, createdAt }
//   Run        { id, playerId, courseId, issuedAt, usedAt }     one per signed run token; courseId is a
//                                                               course id, or "daily:<day>" for a daily shift
//   Best       { playerId, courseId, ms, at }                   the best time per player and course
//   Ghost      { playerId, courseId, ms, data, at }             the packed run of a best time (ghosts.mjs); it counts
//                                                               only while `ms` is still that player's best on the course
//   DailyBest  { playerId, day, totalCents, parts, at }         the best shift total per player and day;
//                                                               parts is a small plain object of whole cents
//   Email      { playerId, email, status: 'pending' | 'confirmed', consentAt, consentVersion,
//                confirmHash, unsubscribeHash, confirmedAt }    hashes of the mailed tokens only
//   DesktopLink { emailKey, email, createdAt, consentVersion, notify, sentAt, tries }
//                                                               a phone visitor who asked for the game link by mail;
//                                                               emailKey is the address in lower case, one row per address
//
// The order of a day's board: the higher total first; equal totals, the earlier `at` first; if
// those are equal too, the lower player id first. dailyRankOf and dailyTop both use it, so a
// player's rank is their place in the list.
//
// Methods:
//   createPlayer(player)                     throws { code: 'name_taken' } on a name clash
//   getPlayer(id) -> Player | null
//   renamePlayer(id, name, nameKey)          throws { code: 'name_taken' }
//   deletePlayer(id) -> boolean              removes the player, runs, bests, ghosts, daily bests and email
//   issueRun(run)
//   claimRun(id, usedAt) -> Run | null       marks the run used; null if unknown or already used
//   pruneRuns(issuedBefore) -> number
//   saveBest(best) -> { improved, best }     keeps the lower time
//   getBest(playerId, courseId) -> Best | null
//   rankOf(courseId, ms) -> { rank, of }     rank 1 is fastest; of = players on the course
//   top(courseId, limit) -> [{ rank, name, ms, at }]
//   saveGhost(ghost)                         replaces the player's ghost on that course
//   getGhost(playerId, courseId) -> { playerId, name, ms, data } | null
//   leaderGhost(courseId) -> the same        the fastest time that has a ghost
//   ghostAhead(courseId, ms, playerId) -> the same   the slowest ghost faster than `ms`, not this player's
//   saveDailyBest(best) -> { improved, best } keeps the higher total; an equal total keeps the earlier one
//   getDailyBest(playerId, day) -> DailyBest | null
//   dailyRankOf(best) -> { rank, players }   the place of a stored DailyBest; players = players that day
//   dailyTop(day, limit) -> [{ rank, name, totalCents }]
//   dailyHistory(playerId, beforeDay, limit) -> [DailyBest]   the player's days before `beforeDay`, newest first
//   putEmail(email)                          replaces any earlier address for that player
//   getEmail(playerId) -> Email | null
//   confirmEmail(confirmHash, at) -> boolean
//   unsubscribe(unsubscribeHash) -> boolean  deletes the address and its consent record (an update email or a desktop link)
//   deleteEmail(playerId) -> boolean
//   putDesktopLink(link)                     a new request replaces the row of that address: unsent again, no token
//   pendingDesktopLinks(limit, maxTries) -> [DesktopLink]   unsent, oldest first, tried fewer than maxTries times
//   desktopLinkSent(emailKey, unsubscribeHash, at) -> boolean   the mail went out with that remove-me token
//   desktopLinkFailed(emailKey)              one more failed try
//   pruneDesktopLinks(sentBefore) -> number  deletes rows sent before then that did not ask for launch news
//   close()
export const STORE_METHODS = Object.freeze(['createPlayer', 'getPlayer', 'renamePlayer', 'deletePlayer', 'issueRun',
  'claimRun', 'pruneRuns', 'saveBest', 'getBest', 'rankOf', 'top', 'saveGhost', 'getGhost', 'leaderGhost', 'ghostAhead', 'saveDailyBest', 'getDailyBest', 'dailyRankOf',
  'dailyTop', 'dailyHistory', 'putEmail', 'getEmail', 'confirmEmail', 'unsubscribe', 'deleteEmail',
  'putDesktopLink', 'pendingDesktopLinks', 'desktopLinkSent', 'desktopLinkFailed', 'pruneDesktopLinks', 'close']);

export function assertStore(store) {
  const missing = STORE_METHODS.filter((m) => typeof store?.[m] !== 'function');
  if (missing.length) throw Error('Store is missing: ' + missing.join(', '));
  return store;
}
