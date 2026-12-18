// Progress S5 specs: a storage in memory (localStorage's calls) and a taximeter on it.
export function memoryStorage(init = {}, { failWrites = false } = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (failWrites) throw new Error('QuotaExceededError'); m.set(k, String(v)); },
    removeItem: (k) => m.delete(k),
    dump: () => Object.fromEntries(m),
  };
}
