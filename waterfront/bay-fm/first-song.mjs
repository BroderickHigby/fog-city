// The song a new game starts with: a random one, and never the one of the last visit (owner, 2026-12-24:
// "start a random song. It doesn't always need to be the same exact song").
const KEY = 'bayFmFirstSong';
export function firstSong(titles, { random = Math.random, storage } = {}) {
  let store = storage, last = -1;
  try { store ??= globalThis.localStorage; last = titles.indexOf(store.getItem(KEY)); } catch { /* Storage is optional. */ }
  const others = titles.map((_, i) => i).filter(i => i !== last);
  const index = others[Math.min(others.length - 1, Math.floor(random() * others.length))] ?? 0;
  try { store.setItem(KEY, titles[index]); } catch { /* Storage is optional. */ }
  return index;
}
