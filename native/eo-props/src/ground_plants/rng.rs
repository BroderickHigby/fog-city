//! The generator's seeded randomness: SplitMix64 (Steele, Lea and Flood 2014),
//! the same sequence on every platform, and the position hash every ground
//! plant instance is seeded from (compatible with the arbor generator's rule:
//! a seed is a hash of the instance's position).

#[derive(Clone, Debug)]
pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Self {
        Rng(seed ^ 0x9e37_79b9_7f4a_7c15)
    }

    pub fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }

    /// Uniform in [0, 1).
    pub fn f(&mut self) -> f32 {
        (self.next_u64() >> 40) as f32 / (1u64 << 24) as f32
    }

    /// Uniform in [r0, r1].
    pub fn range(&mut self, r: [f32; 2]) -> f32 {
        r[0] + (r[1] - r[0]) * self.f()
    }

    /// An integer uniform in [r0, r1] (the range's ends rounded).
    pub fn int(&mut self, r: [f32; 2]) -> u32 {
        let (a, b) = (r[0].round() as i64, r[1].round().max(r[0].round()) as i64);
        (a + (self.next_u64() % (b - a + 1) as u64) as i64).max(0) as u32
    }

    /// Uniform in [-a, a].
    pub fn sym(&mut self, a: f32) -> f32 {
        (self.f() * 2.0 - 1.0) * a
    }

    pub fn pick<'a, T>(&mut self, v: &'a [T]) -> &'a T {
        &v[(self.next_u64() % v.len() as u64) as usize]
    }
}

/// A 32-bit hash of a string (FNV-1a).
pub fn hash_str(s: &str) -> u32 {
    let mut h: u32 = 0x811c_9dc5;
    for b in s.bytes() {
        h ^= b as u32;
        h = h.wrapping_mul(0x0100_0193);
    }
    h
}

/// A 32-bit hash of a point on the drawn plan (its centimetres) and a salt.
pub fn hash_pos(x: f64, z: f64, salt: u32) -> u32 {
    let (i, j) = ((x * 100.0).round() as i64, (z * 100.0).round() as i64);
    let mut h = (i as u64).wrapping_mul(0x8da6_b343) ^ (j as u64).wrapping_mul(0xd816_3841) ^ (salt as u64).wrapping_mul(0xcb1a_b31f);
    h ^= h >> 29;
    h = h.wrapping_mul(0xbf58_476d_1ce4_e5b9);
    h ^= h >> 32;
    h as u32
}

/// A hash as a unit number in [0, 1).
pub fn unit(h: u32) -> f32 {
    (h >> 8) as f32 / (1u32 << 24) as f32
}
