// A digest of the shop lights' placement sources (shop_lights.rs, its cache
// shop_light_cache.rs, eo-sky's trade table shops.rs), baked into the crate
// as SHOP_LIGHTS_SOURCE_HASH so a placement cached by other placement code is
// never read (shop_light_cache.rs `key`). Only these files: an edit anywhere
// else in the renderer leaves the cache valid. The kit planner's and the
// street's own digests reach the key through the kit's inputs key.
use std::hash::{Hash, Hasher};

fn main() {
    let root = std::path::PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let mut files = vec![root.join("src/shop_lights.rs"), root.join("src/shop_light_cache.rs"), root.join("../eo-sky/src/shops.rs")];
    files.sort();
    let mut h = std::collections::hash_map::DefaultHasher::new();
    for f in &files {
        println!("cargo:rerun-if-changed={}", f.display());
        f.strip_prefix(&root).unwrap_or(f).to_string_lossy().replace('\\', "/").hash(&mut h);
        std::fs::read(f).unwrap_or_default().hash(&mut h);
    }
    println!("cargo:rustc-env=SHOP_LIGHTS_SOURCE_HASH={:016x}", h.finish());
}
