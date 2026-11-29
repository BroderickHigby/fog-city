//! A byte-bounded, least-recently-used cache of shared tiles that forgets idle tiles.
//!
//! The street world's tile caches (near meshes, walking surfaces, paving,
//! drawn meshes, ground overlays) are filled from any thread and read on the
//! frame path (collision, the agents' footing, the props' seating). They were
//! capped by entry count and cleared wholesale when full, so the load's
//! city-wide sweeps (the structures' joins and walls, the shop lights) left up
//! to the cap's worth of tiles held for the process's life, and a full cache
//! dropped the tiles in use with the rest. This cache holds at most `budget`
//! bytes, forgetting the tiles read longest ago past it, and forgets a tile
//! nobody read for `IDLE_S` seconds: the sweeps keep their working set while
//! they run, and what stays after them is what is read now (round the
//! camera). A tile is rebuilt deterministically, so a forgotten tile comes
//! back the same.
//!
//! Measured (2026-11-28): budgets of 96/48/48/64/48 MB without the idle rule
//! made the structures' joins thrash (70.8 s to 164 s of the load, the mesh
//! cache hitting 46 %), so each budget is close to the old cap's bytes.
use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex};

type Key = (i32, i32);

/// The heap a cached value holds (its own size included), estimated from its
/// buffers' capacities.
pub(crate) trait HeapBytes {
    fn heap_bytes(&self) -> usize;
}

/// `capacity * size_of::<T>()` of a vector's buffer.
pub(crate) fn vec_bytes<T>(v: &Vec<T>) -> usize {
    v.capacity() * std::mem::size_of::<T>()
}

impl<T: HeapBytes> HeapBytes for Option<Arc<T>> {
    fn heap_bytes(&self) -> usize {
        std::mem::size_of::<Self>() + self.as_ref().map_or(0, |v| v.heap_bytes())
    }
}

impl<T: HeapBytes> HeapBytes for Arc<T> {
    fn heap_bytes(&self) -> usize {
        T::heap_bytes(self)
    }
}

/// A tile nobody read for this long (s) is forgotten.
pub(crate) const IDLE_S: u32 = 30;
/// The clock is read once per this many reads (an entry records the clock
/// then: a tile's idle time is late by at most that many reads).
const CLOCK_EVERY: u32 = 256;

struct Entry<V> {
    value: V,
    stamp: u64,
    bytes: usize,
    /// The clock (s) at its last read.
    used_s: u32,
}

struct Inner<V> {
    map: HashMap<Key, Entry<V>>,
    /// Entries by last use, oldest first.
    order: BTreeMap<u64, Key>,
    clock: u64,
    bytes: usize,
    /// Seconds since the cache was made, as last read; reads since then.
    now_s: u32,
    ops: u32,
    /// reads that found their tile, and tiles built and kept (`insert`).
    hits: u64,
    misses: u64,
}

impl<V> Inner<V> {
    fn touch(&mut self, key: Key) -> Option<&Entry<V>> {
        self.clock += 1;
        let (clock, now_s) = (self.clock, self.now_s);
        let e = self.map.get_mut(&key)?;
        self.order.remove(&e.stamp);
        e.stamp = clock;
        e.used_s = now_s;
        self.order.insert(clock, key);
        Some(e)
    }

    /// Forget the oldest tiles while more than `budget` bytes are held (the
    /// newest stays, whatever its size) or while the oldest is idle.
    fn evict(&mut self, budget: usize) {
        while let Some((&stamp, &key)) = self.order.first_key_value() {
            let e = &self.map[&key];
            let idle = e.used_s.saturating_add(IDLE_S) < self.now_s;
            if !(idle || (self.bytes > budget && self.map.len() > 1)) {
                break;
            }
            self.order.remove(&stamp);
            if let Some(e) = self.map.remove(&key) {
                self.bytes -= e.bytes;
            }
        }
    }
}

/// What a cache holds now and how its reads went.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Held {
    pub tiles: usize,
    pub bytes: usize,
    pub hits: u64,
    pub misses: u64,
}

pub(crate) struct TileCache<V> {
    budget: usize,
    started: std::time::Instant,
    inner: Mutex<Inner<V>>,
}

impl<V: Clone + HeapBytes> TileCache<V> {
    /// A cache holding at most `budget` bytes (always the newest tile, whatever its size).
    pub(crate) fn new(budget: usize) -> Self {
        let inner = Inner { map: HashMap::new(), order: BTreeMap::new(), clock: 0, bytes: 0, now_s: 0, ops: 0, hits: 0, misses: 0 };
        Self { budget, started: std::time::Instant::now(), inner: Mutex::new(inner) }
    }

    /// Every `CLOCK_EVERY` reads: read the clock, forget the idle tiles.
    fn tick(&self, c: &mut Inner<V>) {
        c.ops += 1;
        if c.ops >= CLOCK_EVERY {
            c.ops = 0;
            c.now_s = self.started.elapsed().as_secs().min(u32::MAX as u64) as u32;
            c.evict(self.budget);
        }
    }

    /// The tile at `key`, now the most recently used.
    pub(crate) fn get(&self, key: Key) -> Option<V> {
        let mut c = self.inner.lock().unwrap();
        self.tick(&mut c);
        let v = c.touch(key)?.value.clone();
        c.hits += 1;
        Some(v)
    }

    /// Keep `value` at `key` and forget the tiles read longest ago while the
    /// cache holds more than its budget. A tile another thread cached
    /// meanwhile stays and is returned instead (both are built from the same
    /// inputs; the first keeps any ordinals already handed out).
    pub(crate) fn insert(&self, key: Key, value: V) -> V {
        let mut c = self.inner.lock().unwrap();
        self.tick(&mut c);
        if let Some(e) = c.touch(key) {
            return e.value.clone();
        }
        c.misses += 1;
        let bytes = value.heap_bytes();
        let (stamp, used_s) = (c.clock, c.now_s);
        c.map.insert(key, Entry { value: value.clone(), stamp, bytes, used_s });
        c.order.insert(stamp, key);
        c.bytes += bytes;
        c.evict(self.budget);
        value
    }

    /// Forget every tile.
    pub(crate) fn clear(&self) {
        let mut c = self.inner.lock().unwrap();
        c.map.clear();
        c.order.clear();
        c.bytes = 0;
    }

    pub(crate) fn held(&self) -> Held {
        let c = self.inner.lock().unwrap();
        Held { tiles: c.map.len(), bytes: c.bytes, hits: c.hits, misses: c.misses }
    }

    /// (tests) Set the clock to `s` and forget what is idle then.
    #[cfg(test)]
    fn set_clock(&self, s: u32) {
        let mut c = self.inner.lock().unwrap();
        c.now_s = s;
        c.evict(self.budget);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Clone)]
    struct Blob(usize);
    impl HeapBytes for Blob {
        fn heap_bytes(&self) -> usize {
            self.0
        }
    }

    #[test]
    fn the_cache_forgets_the_tiles_read_longest_ago_past_its_budget() {
        let c = TileCache::new(300);
        for i in 0..3 {
            c.insert((i, 0), Blob(100));
        }
        assert_eq!((c.held().tiles, c.held().bytes), (3, 300));
        // reading (0, 0) makes (1, 0) the oldest.
        assert!(c.get((0, 0)).is_some());
        c.insert((3, 0), Blob(100));
        assert_eq!((c.held().tiles, c.held().bytes), (3, 300));
        assert!(c.get((1, 0)).is_none(), "the least recently read tile goes first");
        assert!(c.get((0, 0)).is_some() && c.get((2, 0)).is_some() && c.get((3, 0)).is_some());
        // a tile larger than the budget is kept alone.
        c.insert((4, 0), Blob(1000));
        assert_eq!((c.held().tiles, c.held().bytes), (1, 1000));
        // a tile cached meanwhile stays (and counts once).
        assert_eq!(c.insert((4, 0), Blob(200)).0, 1000);
        assert_eq!((c.held().tiles, c.held().bytes), (1, 1000));
        c.insert((5, 0), Blob(200));
        assert_eq!((c.held().tiles, c.held().bytes), (1, 200), "the newest tile stays");
        let h = c.held();
        assert_eq!((h.hits, h.misses), (4, 6), "{h:?}");
        c.clear();
        assert_eq!((c.held().tiles, c.held().bytes), (0, 0));
    }

    #[test]
    fn the_cache_forgets_tiles_nobody_read_for_its_idle_time() {
        let c = TileCache::new(1 << 20);
        c.insert((0, 0), Blob(10)); // read at 0 s
        c.set_clock(20);
        c.insert((1, 0), Blob(10)); // at 20 s
        c.set_clock(25);
        assert!(c.get((0, 0)).is_some(), "25 s: (0, 0) read again");
        c.set_clock(20 + IDLE_S);
        assert_eq!(c.held().tiles, 2, "each was read within the idle time");
        c.set_clock(20 + IDLE_S + 1);
        assert!(c.get((1, 0)).is_none(), "(1, 0), last read at 20 s, is forgotten");
        assert!(c.get((0, 0)).is_some(), "(0, 0), read at 25 s, stays");
        assert_eq!(c.held().bytes, 10);
        c.set_clock(1000);
        assert_eq!(c.held(), Held { tiles: 0, bytes: 0, hits: 2, misses: 2 }, "everything idle goes");
    }
}
