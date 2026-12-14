// "Delete my online data": each online service on the page (the multiplayer account, the leaderboard
// player) says here how to delete its account, so one button deletes them all. Apple asks that an app
// which makes accounts lets the player delete them inside the app (App Store Review Guideline
// 5.1.1(v)); the game makes both accounts by itself, so the button sits beside every place that shows
// them (the Multiplayer panel, the Leaderboard panel). No DOM.
const services = new Map(); // id -> { label, remove }

/** The game inside the Mac, iPhone and iPad apps (macos/Sources/GameSite.swift: the copy the app carries). */
export const inApp = () => globalThis.location?.protocol === 'fogcity-game:';

/**
 * A service with an online account. label: what the player knows it as ("your multiplayer account");
 * remove(): deletes it on the server and on this device, resolving to { ok } or { offline } or { ok: false, message }.
 * Returns the function that takes it off the list.
 */
export function registerOnlineService(id, { label, remove }) {
  const entry = { label, remove };
  services.set(id, entry);
  // (only this registration: a later one under the same id stays)
  return () => { if (services.get(id) === entry) services.delete(id); };
}
export const onlineServices = () => [...services].map(([id, s]) => ({ id, label: s.label }));

/** Deletes every account. Resolves to { ok (all of them gone), results: [{ id, label, ok, offline, message }] }. */
export async function deleteOnlineData() {
  const results = [];
  for (const [id, s] of services) {
    let r;
    try { r = await s.remove(); } catch (error) { r = { ok: false, message: String(error?.message ?? error) }; }
    results.push({ id, label: s.label, ok: Boolean(r?.ok), offline: Boolean(r?.offline), message: r?.ok ? null : r?.message ?? null });
  }
  return { ok: results.every((r) => r.ok), results };
}

const join = (labels) => (labels.length < 2 ? labels.join('') : labels.slice(0, -1).join(', ') + ' and ' + labels.at(-1));
/** The sentence the player reads after a delete. */
export function deleteSummary({ ok, results }) {
  if (!results.length) return 'This device has no online data to delete.';
  if (ok) return 'Deleted ' + join(results.map((r) => r.label)) + '. To play online again, join the lobby or the leaderboard.';
  const failed = results.filter((r) => !r.ok), done = results.filter((r) => r.ok);
  return (done.length ? 'Deleted ' + join(done.map((r) => r.label)) + '. ' : '') + 'Not deleted yet: ' + join(failed.map((r) => r.label))
    + (failed.some((r) => r.offline) ? '. The server did not answer. Try again in a moment.' : '. ' + (failed.find((r) => r.message)?.message ?? 'Try again.'));
}
