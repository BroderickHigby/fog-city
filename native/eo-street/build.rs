// A digest of the street port's sources and data, baked into the crate as
// STREET_SOURCE_HASH: the kit tile cache names it, since a kit building's
// floor and skirt stand on the street surface this crate draws.
//
// STREET_WORLD_SOURCE_HASH, the street world cache's code key (`world_cache`):
// the code and compiled-in data the first street world build can run, which is
// this crate's sources and data and those of the crates it builds on
// (eo-data's loaders and tables, eo-streetscape), the street-standards tables,
// and every file those sources compile in (`include_str!`, `include_bytes!`).
// A change anywhere else (the renderer, the props, another crate's data)
// leaves it, and so the cached street world, as it was.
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

fn digest(root: &std::path::Path, files: &mut Vec<std::path::PathBuf>) -> u64 {
    files.sort();
    files.dedup();
    let mut h = std::collections::hash_map::DefaultHasher::new();
    for f in files.iter() {
        println!("cargo:rerun-if-changed={}", f.display());
        f.strip_prefix(root).unwrap_or(f).to_string_lossy().replace('\\', "/").hash(&mut h);
        std::fs::read(f).unwrap_or_default().hash(&mut h);
    }
    h.finish()
}

/// The files a Rust source compiles in: each `include_str!("..")` /
/// `include_bytes!("..")` path, relative to the source's folder.
fn included(src: &std::path::Path) -> Vec<std::path::PathBuf> {
    let Ok(text) = std::fs::read_to_string(src) else { return vec![] };
    let dir = src.parent().unwrap_or(std::path::Path::new("."));
    let mut out = vec![];
    for mac in ["include_str!(\"", "include_bytes!(\""] {
        for (at, _) in text.match_indices(mac) {
            let rest = &text[at + mac.len()..];
            if let Some(end) = rest.find('"') {
                let p = dir.join(&rest[..end]);
                if p.is_file() {
                    out.push(p);
                }
            }
        }
    }
    out
}

fn main() {
    let root = std::path::PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let mut files = vec![];
    walk(&root.join("src"), &mut files);
    files.push(root.join("data/street-city.json.gz"));
    files.push(root.join("data/street-options.json"));
    files.push(root.join("../eo-data/src/bridge_readings.rs"));
    files.push(root.join("../eo-data/src/bridge_survey.rs"));
    files.push(root.join("../../scripts/world-data/sources/california-street-standards.json"));
    let h = digest(&root, &mut files);
    println!("cargo:rerun-if-changed=src");
    println!("cargo:rustc-env=STREET_SOURCE_HASH={h:016x}");

    let mut world = vec![];
    for dir in ["src", "data", "../eo-data/src", "../eo-data/data", "../eo-streetscape/src", "../../scripts/world-data/sources"] {
        walk(&root.join(dir), &mut world);
    }
    let compiled_in: Vec<_> = world.iter().filter(|p| p.extension().is_some_and(|e| e == "rs")).flat_map(|p| included(p)).collect();
    world.extend(compiled_in);
    // named from the repository root, so every checkout of the same code has the same key.
    let repo = root.join("../..").canonicalize().unwrap_or_else(|_| root.join("../.."));
    let mut world: Vec<_> = world.into_iter().map(|p| p.canonicalize().unwrap_or(p)).collect();
    let h = digest(&repo, &mut world);
    for dir in ["../eo-data/src", "../eo-data/data", "../eo-streetscape/src", "../../scripts/world-data/sources"] {
        println!("cargo:rerun-if-changed={}", root.join(dir).display());
    }
    println!("cargo:rustc-env=STREET_WORLD_SOURCE_HASH={h:016x}");
}
