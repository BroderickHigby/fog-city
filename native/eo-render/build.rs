// LAWN_BLADES_SOURCE_HASH: a digest of the code and compiled-in data the lawn
// blades' build can run (lawn_blades.rs, its sward and cache, the scene's
// layout, eo-landmarks' ground cover and vegetation with their tables,
// eo-data's ground scale), baked into the crate so a lawn cached by other
// code is never read (lawn_blades_cache.rs `key`). An edit anywhere else in
// the renderer leaves the cache valid.
use std::hash::{Hash, Hasher};

fn walk(dir: &std::path::Path, out: &mut Vec<std::path::PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        if p.is_dir() {
            walk(&p, out);
        } else {
            out.push(p);
        }
    }
}

fn main() {
    let root = std::path::PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let mut files = vec![
        root.join("src/lawn_blades.rs"),
        root.join("src/lawn_blades_sward.rs"),
        root.join("src/lawn_blades_cache.rs"),
        root.join("src/scene.rs"),
        root.join("../eo-data/src/groundscale.rs"),
    ];
    walk(&root.join("../eo-landmarks/src"), &mut files);
    walk(&root.join("../eo-landmarks/data"), &mut files);
    files.sort();
    let mut h = std::collections::hash_map::DefaultHasher::new();
    for f in &files {
        println!("cargo:rerun-if-changed={}", f.display());
        f.strip_prefix(&root).unwrap_or(f).to_string_lossy().replace('\\', "/").hash(&mut h);
        std::fs::read(f).unwrap_or_default().hash(&mut h);
    }
    println!("cargo:rerun-if-changed=../eo-landmarks/src");
    println!("cargo:rerun-if-changed=../eo-landmarks/data");
    println!("cargo:rustc-env=LAWN_BLADES_SOURCE_HASH={:016x}", h.finish());
}
