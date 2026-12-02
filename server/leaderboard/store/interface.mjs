// The storage interface the leaderboard app talks to. Every method returns a Promise, so a
// managed database (Postgres, a hosted SQLite, a key-value store) can stand behind it later
// with no change to app.mjs. sqlite.mjs is the local implementation; the contract test in
// test/store.spec-node.mjs runs against any adapter passed to it.
//
// Records (all times are epoch milliseconds):
//   Player  { id, name, nameKey, secretHash, createdAt }
//   Run     { id, playerId, courseId, issuedAt, usedAt }        one per signed run token
//   Best    { playerId, courseId, ms, at }                      the best time per player and course
//   Email   { playerId, email, status: 'pending' | 'confirmed', consentAt, consentVersion,
//             confirmHash, unsubscribeHash, confirmedAt }       hashes of the mailed tokens only
//
// Methods:
//   createPlayer(player)                     throws { code: 'name_taken' } on a name clash
//   getPlayer(id) -> Player | null
//   renamePlayer(id, name, nameKey)          throws { code: 'name_taken' }
//   deletePlayer(id) -> boolean              removes the player, runs, bests and email
//   issueRun(run)
//   claimRun(id, usedAt) -> Run | null       marks the run used; null if unknown or already used
//   pruneRuns(issuedBefore) -> number
//   saveBest(best) -> { improved, best }     keeps the lower time
//   getBest(playerId, courseId) -> Best | null
//   rankOf(courseId, ms) -> { rank, of }     rank 1 is fastest; of = players on the course
//   top(courseId, limit) -> [{ rank, name, ms, at }]
//   putEmail(email)                          replaces any earlier address for that player
//   getEmail(playerId) -> Email | null
//   confirmEmail(confirmHash, at) -> boolean
//   unsubscribe(unsubscribeHash) -> boolean  deletes the address and its consent record
//   deleteEmail(playerId) -> boolean
//   close()
export const STORE_METHODS = Object.freeze(['createPlayer', 'getPlayer', 'renamePlayer', 'deletePlayer', 'issueRun',
  'claimRun', 'pruneRuns', 'saveBest', 'getBest', 'rankOf', 'top', 'putEmail', 'getEmail', 'confirmEmail',
  'unsubscribe', 'deleteEmail', 'close']);

export function assertStore(store) {
  const missing = STORE_METHODS.filter((m) => typeof store?.[m] !== 'function');
  if (missing.length) throw Error('Store is missing: ' + missing.join(', '));
  return store;
}
