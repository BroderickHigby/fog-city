//! A byte-bounded, least-recently-used cache of shared tiles.
//!
//! The street world's tile caches (near meshes, walking surfaces, paving,
//! drawn meshes, ground overlays) are filled from any thread and read on the
//! frame path (collision, the agents' footing, the props' seating). They were
//! capped by entry count and cleared wholesale when full, so a sweep across
//! the city both held the cap's worth of tiles for good (~0.5 GB) and then
//! dropped the tiles in use with the rest. This cache holds at most `budget`
//! bytes and, past it, forgets the tiles read longest ago. A tile is rebuilt
//! deterministically, so an evicted tile comes back the same.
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

struct Entry<V> {
    value: V,
    stamp: u64,
    bytes: usize,
}

struct Inner<V> {
    map: HashMap<Key, Entry<V>>,
    /// Entries by last use, oldest first.
    order: BTreeMap<u64, Key>,
    clock: u64,
    bytes: usize,
    /// reads that found their tile, and tiles built and kept (`insert`).
    hits: u64,
    misses: u64,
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
    inner: Mutex<Inner<V>>,
}

impl<V: Clone + HeapBytes> TileCache<V> {
    /// A cache holding at most `budget` bytes (always the newest tile, whatever its size).
    pub(crate) fn new(budget: usize) -> Self {
        Self { budget, inner: Mutex::new(Inner { map: HashMap::new(), order: BTreeMap::new(), clock: 0, bytes: 0, hits: 0, misses: 0 }) }
    }

    /// The tile at `key`, now the most recently used.
    pub(crate) fn get(&self, key: Key) -> Option<V> {
        let mut c = self.inner.lock().unwrap();
        let Inner { map, order, clock, hits, .. } = &mut *c;
        let e = map.get_mut(&key)?;
        *clock += 1;
        *hits += 1;
        order.remove(&e.stamp);
        e.stamp = *clock;
        order.insert(e.stamp, key);
        Some(e.value.clone())
    }

    /// Keep `value` at `key` and forget the tiles read longest ago while the
    /// cache holds more than its budget. A tile another thread cached
    /// meanwhile stays and is returned instead (both are built from the same
    /// inputs; the first keeps any ordinals already handed out).
    pub(crate) fn insert(&self, key: Key, value: V) -> V {
        let mut c = self.inner.lock().unwrap();
        let Inner { map, order, clock, bytes: held, misses, .. } = &mut *c;
        *clock += 1;
        if let Some(e) = map.get_mut(&key) {
            order.remove(&e.stamp);
            e.stamp = *clock;
            order.insert(e.stamp, key);
            return e.value.clone();
        }
        *misses += 1;
        let bytes = value.heap_bytes();
        map.insert(key, Entry { value: value.clone(), stamp: *clock, bytes });
        order.insert(*clock, key);
        *held += bytes;
        while *held > self.budget && map.len() > 1 {
            let Some((_, oldest)) = order.pop_first() else { break };
            if let Some(e) = map.remove(&oldest) {
                *held -= e.bytes;
            }
        }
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
}
