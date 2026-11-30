//! Plan every street tile of the city and print a SHA-256 of everything placed: a check
//! that a switch left off gives the props output it gave before, byte for byte.
//!
//!   cargo run --release -p eo-props --example props_digest [threads]
//!
//! Prints the digest over every tile's placement (props, parked cars, district lights,
//! signal fittings: their `Debug` text, tiles in key order), the digest over the trees
//! alone (`Model::Tree`, `Model::Palm`), and the counts. `EO_TREE_KEEP=1`,
//! `EO_TREE_SIZES=1`, `EO_TREE_SPECIES=1`, `EO_SPECIES_TABLE=1`, `EO_ALLOMETRY_FIX=1`,
//! `EO_YOUNG_TREES=1` plan as eo-app's `--tree-keep`, `--tree-sizes`, `--tree-species`,
//! `--species-table`, `--allometry-fix`, `--young-trees` do.
use sha2::{Digest, Sha256};

fn main() {
    let on = |k: &str| std::env::var(k).is_ok_and(|v| v == "1");
    eo_props::furniture::set_tree_keep(on("EO_TREE_KEEP"));
    eo_props::furniture::set_tree_sizes(on("EO_TREE_SIZES"));
    eo_props::furniture::set_tree_species(on("EO_TREE_SPECIES"));
    eo_props::furniture::set_species_table(on("EO_SPECIES_TABLE"));
    eo_props::furniture::set_allometry_fix(on("EO_ALLOMETRY_FIX"));
    eo_props::furniture::set_young_trees(on("EO_YOUNG_TREES"));
    let t0 = std::time::Instant::now();
    let paths = eo_data::DataPaths::discover().unwrap();
    let w = std::sync::Arc::new(eo_props::load_world(&paths).unwrap());
    let f = w.furniture().clone();
    eprintln!("world and furniture {:.1} s (furniture index {:.0} ms)", t0.elapsed().as_secs_f64(), f.build_ms);
    let mut keys = w.tile_keys();
    keys.sort();
    let threads: usize = std::env::args().nth(1).and_then(|s| s.parse().ok()).unwrap_or(6);
    let chunk = keys.len().div_ceil(threads.max(1));
    let parts: Vec<Vec<(String, String, usize)>> = std::thread::scope(|s| {
        keys.chunks(chunk)
            .map(|c| {
                let w = w.clone();
                s.spawn(move || {
                    c.iter()
                        .map(|&k| {
                            let p = w.plan_tile(k);
                            let trees: Vec<_> = p.props.iter().filter(|x| matches!(x.model, eo_props::Model::Tree | eo_props::Model::Palm)).collect();
                            (format!("{k:?} {p:?}\n"), format!("{k:?} {trees:?}\n"), trees.len())
                        })
                        .collect()
                })
            })
            .collect::<Vec<_>>()
            .into_iter()
            .map(|h| h.join().unwrap())
            .collect()
    });
    let (mut all, mut tree, mut n_trees) = (Sha256::new(), Sha256::new(), 0usize);
    for (a, t, n) in parts.into_iter().flatten() {
        all.update(a.as_bytes());
        tree.update(t.as_bytes());
        n_trees += n;
    }
    println!("tiles {} trees {n_trees}", keys.len());
    println!("all   {}", hex(&all.finalize()));
    println!("trees {}", hex(&tree.finalize()));
    eprintln!("{:.1} s", t0.elapsed().as_secs_f64());
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}
